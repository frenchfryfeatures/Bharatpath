"""Career profile transactions and resume prefill, with no scoring side effects."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime
from typing import Any

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import connection_given_back
from app.core.errors import AppError, ConflictError, ValidationError
from app.core.pagination import IST
from app.core.tenant import TenantContext
from app.modules.candidate import professional, records, repository
from app.modules.candidate.career import (
    CareerDetails,
    CareerResponse,
    CareerSaveRequest,
    education_years_fit,
    employment_dates_ordered,
    future_dates,
    match_terms,
    progress,
    stored_details,
    trimmed,
    without_refused_dates,
)
from app.modules.candidate.domain import normalise_city
from app.modules.candidate.extraction import extract_career
from app.modules.candidate.models import CandidateProfile
from app.modules.candidate.onboarding_policy import longest_study
from app.modules.candidate.preferences import (
    JOB_TYPE_OPTIONS,
    WORK_MODE_OPTIONS,
    JobPreferences,
    Option,
    PreferenceOptions,
    PreferencesPayload,
    PreferencesResponse,
    stored_preferences,
    typed_languages,
)
from app.modules.candidate.service import _candidate
from app.modules.jobs import service as jobs_service
from app.modules.jobs.schemas import RecommendedJobs
from app.modules.resume import service as resume_service

#: Blocks of `career` that live beside the onboarding answers and must survive
#: every save of them (2026-11-23: job preferences).
KEPT_CAREER_BLOCKS: tuple[str, ...] = (
    "preferences",
    "work_profile",
    "name_checks",
    "professional",
    "publication",
    "records",
    "draft_conflicts",
    "external_resume_unchanged",
)


def _kept_blocks(profile: CandidateProfile | None) -> dict[str, object]:
    career = (profile.career if profile else None) or {}
    return {key: career[key] for key in KEPT_CAREER_BLOCKS if key in career}


class CareerIncompleteError(AppError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "career_profile_incomplete"
    title = "Complete the required profile details"


def _response(profile: CandidateProfile | None) -> CareerResponse:
    saved = profile.career if profile else {}
    saved = saved or {}
    details = stored_details(saved, profile.city if profile else None)
    return CareerResponse(
        details=details,
        details_revision=hashlib.sha256(details.model_dump_json().encode()).hexdigest(),
        professional=saved.get("professional"),
        external_resume_unchanged=saved.get("external_resume_unchanged", False),
        draft_conflicts=saved.get("draft_conflicts", []),
        resume_version_id=saved.get("resume_version_id"),
        resume_file_id=saved.get("resume_file_id"),
        resume_filename=saved.get("resume_filename"),
        completed=saved.get("completed", False),
        updated_at=profile.updated_at.isoformat() if profile else None,
    )


async def get_details(session: AsyncSession, *, ctx: TenantContext) -> CareerResponse:
    _candidate(ctx)
    from app.modules.candidate.name_check import REVIEW, active_attempts

    profile = await repository.get_profile(session, user_id=ctx.user_id)
    result = _response(profile)
    if profile and len(await active_attempts(session, ctx.user_id, profile.career)) >= 3:
        result.resume_name_notice = REVIEW
    return result


def _records(profile: CandidateProfile | None) -> records.CareerRecords:
    saved = (profile.career if profile else None) or {}
    return records.stored(saved.get("records"), _response(profile).details)


async def get_records(session: AsyncSession, ctx: TenantContext) -> records.CareerRecords:
    """What each job and course holds beside its resume entry. Their own only."""
    return _records(await repository.get_profile(session, user_id=ctx.user_id))


async def save_records(
    session: AsyncSession,
    ctx: TenantContext,
    said: records.CareerRecords,
    content: dict[str, Any],
) -> bool:
    """What they say about each entry of `content`, the draft being saved. What
    is only on the profile keeps its answers. Whether anything changed: the
    profile's own answers wait until it is published."""
    row = await repository.get_profile(session, user_id=ctx.user_id)
    stored = _records(row)
    published = (row.career if row else {}).get("professional")
    said = records.kept(
        said,
        stored,
        professional.checked(content),
        *([professional.checked(published)] if published else []),
    )
    if said == stored:
        return False
    career = {**(row.career if row else {}), "records": said.model_dump(mode="json")}
    await repository.set_career(
        session, user_id=ctx.user_id, career=career, city=row.city if row else None
    )
    return True


async def open_studies(session: AsyncSession, ctx: TenantContext, doc: dict[str, Any]) -> None:
    """Each course of an uploaded resume found in the lists, so that it can be
    edited as a choice and not as loose text."""
    from app.modules.education_taxonomy.service import match_education

    kept = await get_records(session, ctx)
    known = records.fitted(kept, doc).education
    found = {}
    for i, entry in enumerate(doc["education"]):
        if entry["qualification"] and not known[i].highest_qualification:
            typed = CareerDetails(
                highest_qualification=entry["qualification"], specialization=entry["field_of_study"]
            )
            found[i] = await match_education(session, typed)
    if found:
        await save_records(session, ctx, records.with_studies(kept, doc, found), doc)


def _followed(
    career: dict[str, Any], before: CareerDetails, details: CareerDetails
) -> dict[str, Any]:
    """The career document after an answer on the profile changed."""
    if "records" not in career:
        return career
    kept = records.CareerRecords.model_validate(career["records"])
    doc = professional.checked(career["professional"]) if career.get("professional") else None
    followed = records.follow(kept, before, details, doc)
    return {**career, "records": followed.model_dump(mode="json")}


async def jobs_matching_profile(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    limit: int | None = None,
    eligible_only: bool = False,
    offset: int = 0,
    min_relevance: int = 0,
) -> RecommendedJobs:
    """Board jobs that fit the candidate's career profile, ranked by the job
    engine; `offset` pages further into the same ranking. The profile is read
    as saved, finished or not: a half-filled form with skills in it is
    already something to match on."""
    _candidate(ctx)
    profile = await repository.get_profile(session, user_id=ctx.user_id)
    terms = match_terms(
        _response(profile).details,
        city=profile.city if profile else None,
        state_code=profile.state_code if profile else None,
        preferences=stored_preferences(profile.career if profile else None),
    )
    return await jobs_service.recommend(
        session,
        ctx=ctx,
        terms=terms,
        limit=limit,
        eligible_only=eligible_only,
        offset=offset,
        min_relevance=min_relevance,
    )


async def save_details(
    session: AsyncSession, *, ctx: TenantContext, payload: CareerSaveRequest
) -> CareerResponse:
    _candidate(ctx)
    await lock_profile(session, ctx)
    old = await get_details(session, ctx=ctx)
    if (
        payload.expected_details_revision
        and old.details_revision != payload.expected_details_revision
    ):
        raise ConflictError(
            code="profile_changed", title="The profile changed. Reopen it before saving."
        )
    if "team_size_managed" not in payload.details.model_fields_set:
        # An app from before the field drops it from what it sends back.
        payload.details.team_size_managed = old.details.team_size_managed
    # Both, so that the spaces an older save kept are not a change either.
    payload.details, old.details = trimmed(payload.details), trimmed(old.details)
    from app.modules.taxonomy.service import validate_profile

    changed = _date_changes(payload.details, old.details)
    if changed & {"starting_year", "passing_year"} and not education_years_fit(payload.details):
        longest = longest_study(payload.details.highest_qualification)
        raise ValidationError(
            code="education_years_invalid",
            title=f"Graduation must be within {longest} years of the starting year.",
            params={"fields": ["passing_year"]},
        )
    if changed & {"employment_start", "employment_end"} and not employment_dates_ordered(
        payload.details
    ):
        raise ValidationError(
            code="employment_dates_invalid",
            title="The ending month cannot be before the starting month.",
            params={"fields": ["employment_end"]},
        )
    if ahead := [
        key for key in future_dates(payload.details, datetime.now(IST).date()) if key in changed
    ]:
        raise ValidationError(
            code="profile_date_in_future",
            title="A work or study date is too far ahead.",
            params={"fields": ahead},
        )
    await validate_profile(session, payload.details, old.details, ctx.user_id)
    from app.modules.education_taxonomy.service import validate_profile as validate_education

    await validate_education(session, payload.details, old.details, ctx.user_id)
    profile = await repository.get_profile(session, user_id=ctx.user_id)
    if profile and not payload.details.current_city:
        payload.details.current_city = profile.city or ""
    _, missing = progress(payload.details, profile.full_name if profile else None)
    if payload.complete and missing:
        raise CareerIncompleteError(params={"fields": missing})
    # Keep the selected document until shared edits are applied below.
    version_id = (
        (profile.primary_resume_id if profile else None)
        or payload.resume_version_id
        or old.resume_version_id
    )
    file_id = old.resume_file_id
    if version_id and not (profile and profile.primary_resume_id):
        version = await resume_service.latest_version_for_profile(
            session, user_id=ctx.user_id, resume_version_id=version_id
        )
        version_id = version.id
        file_id = version.resume_file_id
    saved = {
        **_kept_blocks(profile),
        "details": payload.details.model_dump(mode="json"),
        "resume_version_id": str(version_id) if version_id else None,
        "resume_file_id": str(file_id) if file_id else None,
        "resume_filename": old.resume_filename
        if profile and profile.primary_resume_id
        else payload.resume_filename or old.resume_filename,
        "completed": not missing,
    }
    row = await repository.set_career(
        session,
        user_id=ctx.user_id,
        career=_followed(saved, old.details, payload.details),
        city=normalise_city(payload.details.current_city) if payload.details.current_city else None,
    )
    return await refresh_document(session, ctx, old, row)


def _date_changes(new: CareerDetails, old: CareerDetails) -> set[str]:
    """The dates this save changes. Only those are held to a rule: a long PhD
    or a one-month job already on the profile never stops another answer."""
    if (
        not new.employment_end
        and new.currently_employed != "YES"
        and new.employment_start == old.employment_start == old.employment_end
    ):
        # An installed app empties an end that equals the start it shows.
        new.employment_end = old.employment_end
    dates = ("employment_start", "employment_end", "starting_year", "passing_year")
    return {key for key in dates if getattr(new, key) != getattr(old, key)}


async def lock_profile(session: AsyncSession, ctx: TenantContext) -> None:
    await repository.lock_profile(session, ctx.user_id)


async def master(
    session: AsyncSession,
    ctx: TenantContext,
    profile: CareerResponse,
    *,
    answers_only: bool = False,
) -> dict[str, Any]:
    """`answers_only`: for a profile from before it kept a document, only what
    its answers hold. Approving compares with that, so what an older resume
    says and the answers never took still reaches them."""
    from app.modules.identity.service import email_of
    from app.modules.resume.structuring import structured_view
    from app.modules.resume_builder.domain import prefill, with_languages

    if profile.professional is not None:
        return professional.checked(profile.professional)
    account = await repository.get_profile(session, user_id=ctx.user_id)
    name = account.full_name if account else ""
    doc = professional.checked(
        prefill(
            full_name=name or "",
            email=await email_of(session, user_id=ctx.user_id) or "",
            details=profile.details.model_dump(mode="json"),
        )
    )
    if profile.resume_version_id and not answers_only:
        version = await resume_service.get_version_for_profile(
            session, user_id=ctx.user_id, resume_version_id=profile.resume_version_id
        )
        view, _ = structured_view(version.parsed)
        if view and version.source == "BUILDER":
            return view.model_dump(mode="json")
        if view and ((account and account.primary_resume_id) or version.confirmed_at):
            doc = professional.import_document(doc, view.model_dump(mode="json"))
    return with_languages(doc, typed_languages(account.career if account else None))


async def current_version(
    session: AsyncSession, ctx: TenantContext, profile: CareerResponse
) -> Any:
    """The resume the profile points at, if there is one."""
    if not profile.resume_version_id:
        return None
    return await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=profile.resume_version_id
    )


def unpublished(row: CandidateProfile | None, version: Any) -> bool:
    """Whether no resume is theirs yet, so that the draft is all there is."""
    return not (row and row.primary_resume_id) and not (version and version.confirmed_at)


def look_of(career: dict[str, Any], version: Any) -> dict[str, Any]:
    """How the resume we drew looks, for drawing it again."""
    saved = career.get("publication") or {}
    meta = version.parsed.get("extractor") or {}
    return {
        "template_key": saved.get("template_key", meta.get("template_key", "classic")),
        "style": saved.get(
            "style",
            {
                "font": meta.get("font"),
                "accent": meta.get("accent"),
                "show_photo": meta.get("photo_printed", False),
            },
        ),
    }


async def _working(
    session: AsyncSession, ctx: TenantContext, old: CareerResponse, base: dict[str, Any]
) -> dict[str, Any]:
    """The document an upload is added to. Until something is published, the
    jobs, projects and studies they typed are in the draft and nowhere else."""
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.domain import filled

    row = await repository.get_profile(session, user_id=ctx.user_id)
    if not unpublished(row, await current_version(session, ctx, old)):
        return base
    draft = await builder.onboarding_draft(session, ctx)
    if draft is None:
        return base
    typed = filled(professional.checked(draft.content))
    return {**base, **{key: typed[key] for key in professional.LISTS}}


async def refresh_document(
    session: AsyncSession,
    ctx: TenantContext,
    old: CareerResponse,
    row: CandidateProfile,
    *,
    name: str | None = None,
) -> CareerResponse:
    from app.modules.resume_builder import service as builder

    after = _response(row)
    version = await current_version(session, ctx, old)
    pending = unpublished(row, version)
    if pending and not await builder.has_draft(session, ctx):
        return after
    base = await master(session, ctx, old)
    levels = await _levels(session, base, _records(row))
    doc = professional.apply_profile(base, old.details, after.details, levels)
    if name is not None:
        doc["full_name"] = name
    if doc == base:
        return after
    career = dict(row.career)
    if not pending:
        career["professional"] = doc
    generated = not pending and version is not None and version.source == "BUILDER"
    career["external_resume_unchanged"] = not pending and not generated
    if generated and version is not None:
        look = look_of(career, version)
        version = await builder.render_version(
            session, ctx, doc, look["template_key"], look["style"]
        )
    settled = await builder.settled_on(session, ctx, row.approved_version_id)
    conflicts = await builder.rebase_draft(
        session, ctx, base, doc, version.id if generated and version is not None else None
    )
    career["draft_conflicts"] = sorted(set(conflicts + old.draft_conflicts))
    row = await repository.set_career(session, user_id=ctx.user_id, career=career, city=row.city)
    if row.approved_version_id and settled and not generated:
        # Typed answers beside a kept file change with the profile, not on it.
        await builder.start_from(session, ctx, row.approved_version_id)
    elif row.approved_version_id and not generated:
        await builder.follow_published(session, ctx, doc, row.approved_version_id)
    if generated and version is not None:
        return await attach_resume(
            session,
            reason="PROFILE",
            ctx=ctx,
            resume_version_id=version.id,
            resume_file_id=version.resume_file_id,
            resume_filename=await resume_service.original_filename(
                session, user_id=ctx.user_id, version=version
            ),
        )
    return _response(row)


async def clear_draft_conflicts(session: AsyncSession, ctx: TenantContext) -> None:
    """Explicit refill discards all private alternatives."""
    row = await repository.get_profile(session, user_id=ctx.user_id)
    if row and row.career.get("draft_conflicts"):
        await repository.set_career(
            session,
            user_id=ctx.user_id,
            city=row.city,
            career={**row.career, "draft_conflicts": []},
        )


async def resume_gave_facts(
    session: AsyncSession, ctx: TenantContext, approved: uuid.UUID | None
) -> bool:
    """Whether an approved resume already put facts on the profile. A file we
    could not read put none there, so what it holds is what they typed."""
    from app.modules.resume.structuring import structured_view

    if approved is None:
        return False
    version = await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=approved
    )
    return structured_view(version.parsed)[0] is not None


async def _levels(
    session: AsyncSession, doc: dict[str, Any], beside: records.CareerRecords
) -> list[str]:
    """For the single answers, where what the student chose from our list
    says more than the resume."""
    from app.modules.education_taxonomy.service import study_levels

    chosen = [study.highest_qualification for study in records.fitted(beside, doc).education]
    return await study_levels(session, doc["education"], chosen)


async def for_staff(
    session: AsyncSession, saved: Any, details: CareerDetails, doc: dict[str, Any]
) -> tuple[records.CareerRecords, int | None, int | None]:
    """See `records.for_staff`. `doc` in the order it is shown."""
    beside = records.CareerRecords.model_validate(saved) if saved else records.CareerRecords()
    return records.for_staff(saved, details, doc, await _levels(session, doc, beside))


async def settle(
    session: AsyncSession,
    *,
    old: CareerDetails,
    base: dict[str, Any],
    doc: dict[str, Any],
    beside: records.CareerRecords,
    approving: bool,
    from_resume: bool = False,
    whole: bool = False,
) -> CareerDetails:
    """The profile's single answers for this document: those of the latest job
    and the highest study. Reads and returns them; nothing is saved here.

    `beside` is what they answered about each job and course that no resume
    holds. `whole`: they had all of it before them, so an answer it does not
    hold was emptied.

    `approving`: the student has just checked it in onboarding. What an
    earlier resume said about work goes. Where `base` is their own typing and
    not a resume (`from_resume`), what they typed about the same job or
    college stays wherever this document is silent."""
    from app.modules.education_taxonomy.service import match_education

    base = professional.in_order(base, await _levels(session, base, beside))
    levels = await _levels(session, doc, beside)
    order = professional.study_order(doc["education"], levels)
    doc, levels = professional.in_order(doc, levels), [levels[i] for i in order]
    before = old
    if approving:
        before = professional.without_earlier_job(old, base, doc, from_resume=from_resume)
    details = professional.project(before, base, doc)
    if (
        details.highest_qualification != old.highest_qualification
        or details.specialization != old.specialization
    ):
        details = await match_education(session, details)
    if approving and not from_resume:
        details = professional.with_typed_answers(old, details, doc)
    jobs, education = doc["experience"], doc["education"]
    if jobs and details.work_status == "EXPERIENCED" and professional.job_named(old, jobs) != 0:
        # Compared with what the answers name and not with the last document:
        # a profile from before the order was decided is put right here.
        if old.company_name:
            private = (*records.SALARY, "notice_period", *records.TAXONOMY)
            details = professional.emptied(details, private)
            details = professional.about_the_job(details, jobs[0])
        elif not details.company_name:
            details = professional.about_the_job(details, jobs[0])
    if education and professional.study_named(old, education, levels) != 0:
        named = old.institution or old.course or old.highest_qualification
        if named or not (details.institution or details.highest_qualification):
            details = professional.about_the_study(details, education[0])
            details = await match_education(session, details)
    details = professional.asking_notice(old, details)
    return records.onto(details, beside, doc, whole=whole)


async def _from_the_lists[T: (CareerDetails, records.JobRecord, records.EducationRecord)](
    session: AsyncSession, answers: T, before: Any, user_id: uuid.UUID
) -> T:
    """The choices checked against the lists. One that is gone is left out for
    them to answer again: nothing may refuse them on the way to Payment."""
    from app.modules.education_taxonomy.service import validate_profile as validate_education
    from app.modules.taxonomy.service import validate_profile

    empty = type(answers)()
    for validate, keys in (
        (validate_profile, records.TAXONOMY),
        (validate_education, records.COURSE),
    ):
        if not hasattr(answers, keys[0]) or all(
            getattr(answers, key) == getattr(empty, key) for key in keys
        ):
            continue
        tried = answers.model_copy(deep=True)
        try:
            await validate(session, tried, before, user_id, forgiving=True)
        except ValidationError:
            tried = answers.model_copy(update={key: getattr(empty, key) for key in keys})
        answers = tried
    return answers


async def listed(
    session: AsyncSession, said: records.CareerRecords, before: CareerDetails, user_id: uuid.UUID
) -> records.CareerRecords:
    """The same for every job and study, so that what they typed under "Others"
    on an earlier job is reviewed like the latest one's."""
    jobs = []
    for job in said.jobs:
        named = professional.job_named(before, [records.as_job(job)]) == 0
        known = before if named else records.JobRecord()
        jobs.append(await _from_the_lists(session, job, known, user_id))
    education = []
    for study in said.education:
        named = (
            professional.study_named(
                before, [records.as_study(study)], [study.highest_qualification]
            )
            == 0
        )
        chosen = before if named else records.EducationRecord()
        education.append(await _from_the_lists(session, study, chosen, user_id))
    return said.model_copy(update={"jobs": jobs, "education": education})


async def publish_facts(
    session: AsyncSession,
    ctx: TenantContext,
    base: dict[str, Any],
    doc: dict[str, Any],
    publication: dict[str, Any] | None,
    *,
    conflicts: list[str] | None = None,
    approving: bool = False,
    answers: CareerDetails | None = None,
) -> None:
    """`answers` replaces what the document would give, for a resume we could
    not read. See `settle` for `approving`."""
    from app.modules.candidate.domain import normalise_full_name
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.domain import filled

    row = await repository.get_profile(session, user_id=ctx.user_id)
    career = dict(row.career if row else {})
    old = _response(row)
    earlier = row.approved_version_id if row and approving else None
    # An entry left empty is kept in the draft and is nobody's job or course.
    given, doc = doc, filled(doc)
    beside = await listed(session, _records(row), old.details, ctx.user_id)
    details = answers or await settle(
        session,
        old=old.details,
        base=base,
        doc=doc,
        beside=beside,
        approving=approving,
        from_resume=await resume_gave_facts(session, ctx, earlier),
    )
    if not answers:
        details = await _from_the_lists(session, details, old.details, ctx.user_id)
    # What belonged to an entry they took out goes with it.
    draft = await builder.onboarding_draft(session, ctx)
    drafted = [professional.checked(draft.content)] if draft else []
    career["records"] = records.kept(beside, beside, given, *drafted).model_dump(mode="json")
    if publication and doc["full_name"] != base["full_name"]:
        try:
            name = normalise_full_name(doc["full_name"])
        except ValueError as exc:
            raise ValidationError(
                code="invalid_profile_name", title="Check your full name before saving."
            ) from exc
        await repository.set_full_name(session, user_id=ctx.user_id, full_name=name)
    career.update(
        details=details.model_dump(mode="json"),
        professional=doc,
        publication=publication or {},
        draft_conflicts=conflicts or [],
        external_resume_unchanged=False,
    )
    await repository.set_career(
        session, user_id=ctx.user_id, career=career, city=details.current_city or None
    )


async def settle_answers(session: AsyncSession, ctx: TenantContext) -> None:
    """Approved again with the resume unchanged: only what stands beside it can
    have been answered since, and no resume is made for that."""
    row = await repository.get_profile(session, user_id=ctx.user_id)
    doc = row.career.get("professional") if row else None
    if row is None or not doc:
        return
    old, doc = _response(row).details, professional.checked(doc)
    beside = await listed(session, _records(row), old, ctx.user_id)
    details = await settle(session, old=old, base=doc, doc=doc, beside=beside, approving=False)
    details = await _from_the_lists(session, details, old, ctx.user_id)
    await repository.set_career(
        session,
        user_id=ctx.user_id,
        career={
            **row.career,
            "details": details.model_dump(mode="json"),
            "records": beside.model_dump(mode="json"),
        },
        city=row.city,
    )


async def attach_resume(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    resume_version_id: uuid.UUID,
    resume_file_id: uuid.UUID | None,
    resume_filename: str,
    reason: str | None = None,
    restored_from: int | None = None,
) -> CareerResponse:
    """Point to the immutable document saved in this transaction."""
    _candidate(ctx)
    row = await repository.link_primary(
        session,
        user_id=ctx.user_id,
        version_id=resume_version_id,
        file_id=resume_file_id,
        filename=resume_filename,
    )
    from app.modules.resume import history

    await history.record(session, ctx.user_id, resume_version_id, reason, row.career, restored_from)
    if row.approved_version_id and row.approved_version_id != resume_version_id:
        # Their own later save replaced the resume they approved.
        await mark_approved(session, ctx, resume_version_id)
    return _response(row)


async def mark_approved(session: AsyncSession, ctx: TenantContext, version_id: uuid.UUID) -> None:
    """This version is the one the student stands behind. A draft that says
    the same has nothing left to check."""
    from app.modules.resume_builder import service as builder

    await repository.set_approved(session, user_id=ctx.user_id, version_id=version_id)
    row = await repository.get_profile(session, user_id=ctx.user_id)
    if row and row.career.get("professional"):
        await builder.follow_published(session, ctx, row.career["professional"], version_id)


async def review_upload(
    session: AsyncSession, ctx: TenantContext, version_id: uuid.UUID
) -> dict[str, Any]:
    from app.modules.resume.structuring import structured_view

    _candidate(ctx)
    version = await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=version_id
    )
    old = await get_details(session, ctx=ctx)
    primary = await resume_service.saved_primary(session, user_id=ctx.user_id)
    if primary and primary.id == version_id:
        return {"changes": {}, "revision": old.updated_at, "readable": True}
    base = await _working(session, ctx, old, await master(session, ctx, old))
    view, _ = structured_view(version.parsed)
    doc = professional.import_document(base, view.model_dump(mode="json")) if view else base
    return {
        "changes": professional.changes(base, doc),
        "revision": old.updated_at,
        "readable": view is not None,
    }


async def save_primary(
    session: AsyncSession, *, ctx: TenantContext, version_id: uuid.UUID, revision: str | None = None
) -> CareerResponse:
    from app.modules.resume.structuring import structured_view
    from app.modules.resume_builder import service as builder

    _candidate(ctx)
    await lock_profile(session, ctx)
    version = await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=version_id
    )
    old = await get_details(session, ctx=ctx)
    if revision and old.updated_at != revision:
        raise ConflictError(
            code="profile_changed", title="Your profile changed. Review the upload again."
        )
    primary = await resume_service.saved_primary(session, user_id=ctx.user_id)
    if primary and primary.id == version.id:
        return old
    from app.modules.resume import history

    if await history.published(session, ctx.user_id, version.id):
        raise ConflictError(
            code="use_history", title="Restore this version from your resume history."
        )
    if version.source == "BUILDER":
        raise ConflictError(code="use_builder", title="Save this resume from the builder.")
    base = await master(session, ctx, old)
    working = await _working(session, ctx, old, base)
    view, _ = structured_view(version.parsed)
    if view:
        doc = professional.import_document(working, view.model_dump(mode="json"))
        conflicts = await builder.rebase_draft(session, ctx, working, doc, None)
        await publish_facts(
            session, ctx, base, doc, None, conflicts=sorted(set(old.draft_conflicts + conflicts))
        )
    else:
        row = await repository.get_profile(session, user_id=ctx.user_id)
        if row:
            await repository.set_career(
                session,
                user_id=ctx.user_id,
                city=row.city,
                career={
                    **row.career,
                    "professional": working,
                    "publication": {},
                    "external_resume_unchanged": False,
                },
            )
    return await attach_resume(
        session,
        ctx=ctx,
        resume_version_id=version.id,
        resume_file_id=version.resume_file_id,
        resume_filename=await resume_service.original_filename(
            session, user_id=ctx.user_id, version=version
        ),
    )


#: Fields a CV may never fill on the automatic prefill path: who the account
#: holder is and how to reach them.
CV_NEVER_SUPPLIES: tuple[str, ...] = ("phone",)

#: The education answers, which move together.
EDUCATION_CHAIN: tuple[str, ...] = (
    "highest_qualification",
    "highest_qualification_id",
    "course",
    "course_id",
    "specialization",
    "specialization_id",
    "education_others",
)

#: Two dates of one period. The person's start beside the CV's end would be a
#: job or a course that ended before it began.
DATE_PAIRS: tuple[tuple[str, str], ...] = (
    ("employment_start", "employment_end"),
    ("starting_year", "passing_year"),
)


async def prefill(
    session: AsyncSession, *, ctx: TenantContext, resume_version_id: uuid.UUID
) -> CareerResponse:
    _candidate(ctx)
    # The newest version of this CV, as in `save_details`: prefilling from an
    # older version of the CV already linked is the no-op below, not a 409.
    version = await resume_service.latest_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=resume_version_id
    )
    resume_version_id = version.id
    old = await get_details(session, ctx=ctx)
    if old.completed or old.resume_version_id == resume_version_id:
        return old
    parsed = version.parsed or {}
    text = parsed.get("raw_text") or str(
        {key: value for key, value in parsed.items() if key not in ("hidden_text", "extractor")}
    )
    async with connection_given_back(session):
        facts = await extract_career(text, parsed)
    # Read again: they may have typed an answer, or finished, while the CV was
    # being read, and what they enter wins.
    old = await get_details(session, ctx=ctx)
    if old.completed or old.resume_version_id == resume_version_id:
        return old
    details = CareerDetails.model_validate(
        {
            key: value
            for key, value in facts.model_dump().items()
            if key in CareerDetails.model_fields
        }
    )
    # **Identity never comes from a CV here** (2026-11-23). This runs without
    # a review step, and the file may be someone else's: it used to save the
    # CV's name as the account's name (which employers see on cards) and its
    # phone as the contact number. The name is asked at sign-up and the phone
    # is the candidate's own; both stay as the candidate entered them.
    from app.modules.education_taxonomy.service import match_education

    details = await match_education(session, details)
    extracted = details.model_dump()
    for identity_field in CV_NEVER_SUPPLIES:
        extracted[identity_field] = ""
    # Candidate-entered values win. A replacement CV never silently erases them.
    extracted.update(
        {
            key: value
            for key, value in old.details.model_dump().items()
            if value not in ("", None, [], 0)
        }
    )
    # Education is one chain, so it is kept or replaced whole: a candidate's
    # own qualification beside the CV's course would be a course under the
    # wrong parent, which `validate_profile` refuses.
    previous = old.details.model_dump()
    for together in (EDUCATION_CHAIN, *DATE_PAIRS):
        if any(previous.get(key) for key in together):
            extracted.update({key: previous.get(key) for key in together})
    if extracted["work_status"] == "FRESHER":
        extracted.update(experience_years=0, experience_months=0)
    details = without_refused_dates(
        CareerDetails.model_validate(extracted), datetime.now(IST).date()
    )
    result = await save_details(
        session,
        ctx=ctx,
        payload=CareerSaveRequest(details=details, resume_version_id=resume_version_id),
    )
    return result


# ---------------------------------------------------------------------------
# Job preferences (2026-11-23)
# ---------------------------------------------------------------------------
def _preferences_response(profile: CandidateProfile | None) -> PreferencesResponse:
    career = (profile.career if profile else None) or {}
    details = _response(profile).details
    return PreferencesResponse(
        **stored_preferences(career).model_dump(),
        notice_period=details.notice_period,
        preferred_locations=details.preferred_locations,
        preferred_salary=details.preferred_salary,
        preferred_salary_currency=details.preferred_salary_currency,
        updated_at=profile.updated_at.isoformat() if profile else None,
    )


async def own_typed_languages(session: AsyncSession, *, ctx: TenantContext) -> list[str]:
    _candidate(ctx)
    profile = await repository.get_profile(session, user_id=ctx.user_id)
    return typed_languages(profile.career if profile else None)


async def get_preferences(session: AsyncSession, *, ctx: TenantContext) -> PreferencesResponse:
    _candidate(ctx)
    return _preferences_response(await repository.get_profile(session, user_id=ctx.user_id))


async def save_preferences(
    session: AsyncSession, *, ctx: TenantContext, payload: PreferencesPayload
) -> PreferencesResponse:
    """Update the supplied preferences. Locations and salary are written into the
    profile details they already belong to; nothing else in the profile, its
    completion or its resume link moves. Open however little of the profile is
    filled in (the user, 2026-12-29)."""
    _candidate(ctx)
    await lock_profile(session, ctx)
    profile = await repository.get_profile(session, user_id=ctx.user_id)
    career = dict((profile.career if profile else None) or {})
    details = _response(profile).details.model_copy(
        update=payload.model_dump(
            include={"preferred_locations", "preferred_salary", "preferred_salary_currency"},
            exclude_unset=True,
        )
    )
    # Older apps do not send the new fields. Preserve any previously saved choices.
    values = stored_preferences(career).model_dump()
    values.update(payload.model_dump(include=set(JobPreferences.model_fields), exclude_unset=True))
    if "relocation" in payload.model_fields_set:
        values["open_to_relocation"] = payload.relocation == "YES"
    elif (
        "open_to_relocation" in payload.model_fields_set
        and payload.open_to_relocation != stored_preferences(career).open_to_relocation
    ):
        values["relocation"] = "YES" if payload.open_to_relocation else "NO"
    block = JobPreferences.model_validate(values)
    career["details"] = details.model_dump(mode="json")
    career["preferences"] = block.model_dump(mode="json")
    row = await repository.set_career(
        session, user_id=ctx.user_id, career=career, city=profile.city if profile else None
    )
    return _preferences_response(row)


async def preference_options(session: AsyncSession, *, ctx: TenantContext) -> PreferenceOptions:
    """Every dropdown on the tab, so both apps show the full list."""
    _candidate(ctx)
    from app.modules.taxonomy import service as taxonomy_service

    industries = await taxonomy_service.visible_names(session, "industry")
    roles = await taxonomy_service.visible_names(session, "role")
    return PreferenceOptions(
        work_modes=[Option(value=v, label=label) for v, label in WORK_MODE_OPTIONS],
        job_types=[Option(value=v, label=label) for v, label in JOB_TYPE_OPTIONS],
        industries=[Option(value=name, label=name) for name in industries],
        roles=[Option(value=name, label=name) for name in roles],
        salary_currencies=[
            Option(value="INR", label="₹ INR"),
            Option(value="USD", label="$ USD"),
        ],
    )
