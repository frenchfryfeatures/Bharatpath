"""Every job, internship, project and study of a student: one read, one save.

The profile's own screen. Before anything is published these lists are the
builder draft's, the one working copy there is. Afterwards they are the
published document's, and a change to them is a change to the resume: ours is
drawn again, and a file of their own is theirs to keep or to replace."""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, ValidationError
from app.core.pagination import IST
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.candidate import career_service, professional, records, repository
from app.modules.candidate.career import CareerDetails, CareerResponse, progress
from app.modules.candidate.onboarding_policy import longest_study
from app.modules.candidate.service import _candidate
from app.modules.education_taxonomy.domain import level_heading
from app.modules.resume import service as resume_service
from app.modules.resume.structuring import (
    Long,
    ResumeCertification,
    ResumeEducation,
    ResumeExperience,
    ResumeLanguage,
    ResumeOtherSection,
    ResumeProject,
    Short,
    structured_view,
)

Doc = dict[str, Any]
ResumeKind = Literal["NONE", "BUILT", "FILE", "TEXT"]
#: What the resume says beside the jobs and studies, with nothing private beside
#: it: the "More" of the builder, read and saved here as it stands.
MORE = ("certifications", "languages", "achievements", "interests", "other_sections")
SHOWN = (*professional.LISTS, *MORE)


class CareerLists(ApiSchema):
    experience: Annotated[list[ResumeExperience], Field(max_length=40)]
    projects: Annotated[list[ResumeProject], Field(max_length=40)]
    education: Annotated[list[ResumeEducation], Field(max_length=20)]
    records: records.CareerRecords
    team_size_managed: Annotated[int | None, Field(ge=0, le=100_000)] = None


class CareerListsResponse(CareerLists):
    """In the order they are printed. `study_levels` has one for each study."""

    certifications: Annotated[list[ResumeCertification], Field(max_length=40)]
    languages: Annotated[list[ResumeLanguage], Field(max_length=20)]
    achievements: Annotated[list[Long], Field(max_length=60)]
    interests: Annotated[list[Short], Field(max_length=40)]
    other_sections: Annotated[list[ResumeOtherSection], Field(max_length=20)]
    study_levels: list[str]
    revision: str
    #: What a changed list does to the resume: nothing is published yet, ours is
    #: drawn again, or they are asked about the file or the text they gave us.
    resume: ResumeKind


class CareerListsSaved(CareerListsResponse):
    profile: CareerResponse


class CareerListsRequest(CareerLists):
    expected_revision: str
    #: Each absent from an app that does not know of it: it stays as it is.
    certifications: Annotated[list[ResumeCertification] | None, Field(max_length=40)] = None
    languages: Annotated[list[ResumeLanguage] | None, Field(max_length=20)] = None
    achievements: Annotated[list[Long] | None, Field(max_length=60)] = None
    interests: Annotated[list[Short] | None, Field(max_length=40)] = None
    other_sections: Annotated[list[ResumeOtherSection] | None, Field(max_length=20)] = None
    no_job_yet: bool = False
    resume_choice: Literal["NEW", "KEEP"] | None = None


async def _shown(
    session: AsyncSession, ctx: TenantContext
) -> tuple[CareerListsResponse, Doc, CareerResponse, Any, Any]:
    """What they see, the document behind it, their profile, its resume and the
    draft (only while the draft is what they see)."""
    from app.modules.resume_builder import service as builder

    row = await repository.get_profile(session, user_id=ctx.user_id)
    profile = career_service._response(row)
    version = await career_service.current_version(session, ctx, profile)
    draft = None
    beside = career_service._records(row)
    if career_service.unpublished(row, version):
        kind: ResumeKind = "NONE"
        doc, draft = await builder.working_copy(session, ctx)
        if draft is None:
            doc = await _with_typed(session, doc, profile.details, beside)
    else:
        assert version is not None
        doc = await career_service.master(session, ctx, profile)
        if version.source == "BUILDER" or (
            not version.resume_file_id and structured_view(version.parsed)[0]
        ):
            kind = "BUILT"
        else:
            kind = "FILE" if version.resume_file_id else "TEXT"
    levels = await career_service._levels(session, doc, beside)
    order = professional.study_order(doc["education"], levels)
    printed, levels = professional.in_order(doc, levels), [levels[i] for i in order]
    answers = records.with_answers(beside, profile.details, printed, levels)
    said = {
        **{key: printed[key] for key in SHOWN},
        "records": answers.model_dump(mode="json"),
        "team_size_managed": profile.details.team_size_managed,
    }
    revision = hashlib.sha256(json.dumps(said, sort_keys=True).encode()).hexdigest()
    shown = CareerListsResponse(
        **said,
        study_levels=[level_heading(level) for level in levels],
        revision=revision,
        resume=kind,
    )
    return shown, doc, profile, version, draft


async def _with_typed(
    session: AsyncSession, doc: Doc, details: CareerDetails, beside: records.CareerRecords
) -> Doc:
    """The first copy, with the job and the study they typed on the profile
    where the resume we read has neither."""
    from app.modules.resume_builder.domain import prefill

    typed = professional.checked(
        prefill(full_name="", email="", details=details.model_dump(mode="json"))
    )
    result = dict(doc)
    if typed["experience"] and professional.job_named(details, doc["experience"]) is None:
        result["experience"] = [*typed["experience"], *doc["experience"]]
    if typed["education"]:
        levels = await career_service._levels(session, doc, beside)
        if professional.study_named(details, doc["education"], levels) is None:
            result["education"] = [*typed["education"], *doc["education"]]
    return result


async def read(session: AsyncSession, *, ctx: TenantContext) -> CareerListsResponse:
    _candidate(ctx)
    return (await _shown(session, ctx))[0]


async def save(
    session: AsyncSession, *, ctx: TenantContext, payload: CareerListsRequest
) -> CareerListsSaved:
    from app.modules.resume_builder import domain
    from app.modules.resume_builder import service as builder

    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    shown, base, profile, version, draft = await _shown(session, ctx)
    if payload.expected_revision != shown.revision:
        raise ConflictError(
            code="profile_changed", title="The profile changed. Reopen it before saving."
        )
    sent = payload.model_dump(mode="json")
    new = {
        **base,
        # Another order of jobs or studies alone is no change: it is worked out
        # when they are shown. The rest is kept in the order they gave it.
        **{
            key: base[key]
            if key in professional.LISTS and _counted(sent[key]) == _counted(base[key])
            else sent[key]
            for key in SHOWN
            if sent[key] is not None
        },
    }
    levels = await career_service._levels(session, new, payload.records)
    _check(base, new, levels)
    _check_more(base, new)
    builder.check_size(new)
    old = _answered(profile.details, base, new, payload)
    row = await repository.get_profile(session, user_id=ctx.user_id)
    stored = career_service._records(row)
    career = dict(row.career) if row else {}
    drawn = None
    settled = False
    others: list[Doc] = []

    if shown.resume == "NONE":
        if any(new[key] != base[key] for key in SHOWN):
            unread = None if draft else await _unread_upload(session, ctx)
            await builder.save_working_copy(session, ctx, new, draft, unread)
        doc = new
    else:
        assert row is not None  # it points at the resume
        doc = domain.filled(new)
        if domain.content_hash(doc) != domain.content_hash(base):
            if shown.resume in ("FILE", "TEXT") and not payload.resume_choice:
                raise ConflictError(
                    code="resume_choice_needed",
                    title="Choose whether to keep your resume or make a new one.",
                    params={"resume": shown.resume},
                )
            settled = await builder.settled_on(session, ctx, row.approved_version_id)
            keep = shown.resume != "BUILT" and payload.resume_choice == "KEEP"
            if not keep:
                look = (
                    career_service.look_of(career, version)
                    if shown.resume == "BUILT"
                    else await builder.draft_look(session, ctx)
                )
                doc = _to_draw(doc, profile.details)
                drawn = await builder.render_version(
                    session, ctx, doc, look["template_key"], look["style"]
                )
                career["publication"] = look
            conflicts = await builder.rebase_draft(
                session, ctx, base, doc, drawn.id if drawn else None
            )
            career["draft_conflicts"] = sorted({*conflicts, *profile.draft_conflicts})
            career["external_resume_unchanged"] = keep
            career["professional"] = doc
        if waiting := await builder.onboarding_draft(session, ctx):
            others = [professional.checked(waiting.content)]

    said = await career_service.listed(session, payload.records, profile.details, ctx.user_id)
    beside = records.kept(said, stored, doc, *others)
    details = await career_service.settle(
        session,
        old=old,
        base=base,
        doc=domain.filled(doc),
        beside=beside,
        approving=False,
        whole=True,
    )
    details = await career_service._from_the_lists(session, details, profile.details, ctx.user_id)
    if (
        payload.records.experience_years is None
        and old.work_status == profile.details.work_status == "EXPERIENCED"
        and professional.duration(new["experience"]) == professional.duration(base["experience"])
    ):
        # A total they typed is counted again only when the dates change.
        total = ("experience_years", "experience_months")
        details = details.model_copy(update={key: getattr(profile.details, key) for key in total})
    details = details.model_copy(
        update={
            "work_status": old.work_status,
            "team_size_managed": payload.team_size_managed,
        }
    )
    _, missing = progress(details, row.full_name if row else None)
    career |= {
        "records": beside.model_dump(mode="json"),
        "details": details.model_dump(mode="json"),
        "completed": not missing,
    }
    city = details.current_city or (row.city if row else None)
    row = await repository.set_career(session, user_id=ctx.user_id, career=career, city=city)
    approved = row.approved_version_id
    if drawn:
        await career_service.attach_resume(
            session,
            reason="PROFILE",
            ctx=ctx,
            resume_version_id=drawn.id,
            resume_file_id=drawn.resume_file_id,
            resume_filename=await resume_service.original_filename(
                session, user_id=ctx.user_id, version=drawn
            ),
        )
        if approved and settled:
            await builder.start_from(session, ctx, drawn.id)
    elif approved and career.get("professional") == doc and doc != base:
        if settled:
            await builder.start_from(session, ctx, approved)
        else:
            await builder.follow_published(session, ctx, doc, approved)
    after = (await _shown(session, ctx))[0]
    return CareerListsSaved(
        **after.model_dump(), profile=await career_service.get_details(session, ctx=ctx)
    )


def _counted(rows: list[Doc]) -> Counter[str]:
    return Counter(json.dumps(row, sort_keys=True) for row in rows)


def _to_draw(doc: Doc, details: CareerDetails) -> Doc:
    """What a resume can print. A number that is not one gives way to the
    account's, as on approval: neither was touched here, so neither refuses."""
    from app.modules.resume_builder.domain import indian_mobile, printable

    doc = printable(doc)
    phone = indian_mobile(doc["contacts"]["phone"]) or indian_mobile(details.phone or "")
    return {**doc, "contacts": {**doc["contacts"], "phone": phone}}


async def _unread_upload(session: AsyncSession, ctx: TenantContext) -> datetime | None:
    """A waiting upload we could not read: onboarding goes on offering it."""
    newest, _ = await resume_service.onboarding_versions(session, user_id=ctx.user_id)
    if not newest:
        return None
    version = await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=newest[0]
    )
    if structured_view(version.parsed)[0]:
        return None
    return newest[1].astimezone(UTC) - timedelta(milliseconds=1)


def _answered(
    details: CareerDetails, base: Doc, new: Doc, payload: CareerListsRequest
) -> CareerDetails:
    """Their answers with the work status this save gives. A first job makes
    them experienced, as one more does for a "fresher" with a job on the
    resume, and taking out the last one a fresher. Nothing else says
    anything about it: a placement they counted as work stays work."""
    earlier, now = _filled(base), _filled(new)
    before, after = (
        any(not professional.is_internship(job) for job in jobs) for jobs in (earlier, now)
    )
    if records.job_added(earlier, now):
        return details.model_copy(update={"work_status": "EXPERIENCED"})
    if before and not after:
        gone = professional.emptied(
            details,
            (*professional.JOB_ANSWERS, *records.SALARY, "notice_period", *records.TAXONOMY),
        )
        return gone.model_copy(update={"work_status": "FRESHER"})
    if payload.no_job_yet and not details.work_status:
        return details.model_copy(update={"work_status": "FRESHER"})
    return details


def _filled(doc: Doc) -> list[Doc]:
    from app.modules.resume_builder.domain import filled

    rows: list[Doc] = filled(doc)["experience"]
    return rows


_LINK = re.compile(r"(https?://)?[^\s/@]+\.[^\s/@]+(/\S*)?", re.IGNORECASE)


def _check(base: Doc, new: Doc, levels: list[str]) -> None:
    """Only an entry they changed is checked, and the answer names it."""
    today = datetime.now(IST).date()
    for section in professional.LISTS:
        known = _counted(base[section])
        for i, entry in enumerate(new[section]):
            if json.dumps(entry, sort_keys=True) in known:
                continue
            level = levels[i] if section == "education" else ""
            if found := _wrong(section, _unlike(entry, base[section]), level, today):
                field, reason = found
                raise ValidationError(
                    code="career_entry_invalid",
                    title="Check the dates, the link and the grade of this entry.",
                    params={"section": section, "entry": i, "field": field, "reason": reason},
                )


def _check_more(base: Doc, new: Doc) -> None:
    """The builder's two rules, held only to what they wrote now."""
    from app.modules.resume_builder.domain import malformed_date_fields, personal_detail_fields
    from app.modules.resume_builder.service import PersonalDetailError

    written = {
        key: [each for each in new[key] if each not in base[key]]
        for key in ("other_sections", "interests")
    }
    if personal := personal_detail_fields(written):
        raise PersonalDetailError(params={"fields": personal})
    for i, entry in enumerate(new["certifications"]):
        if entry in base["certifications"]:
            continue
        if bad := malformed_date_fields({"certifications": [entry]}):
            raise ValidationError(
                code="career_entry_invalid",
                title="Check the dates of this entry.",
                params={
                    "section": "certifications",
                    "entry": i,
                    "field": bad[0].split("].")[1],
                    "reason": "NOT_A_DATE",
                },
            )


def _unlike(entry: Doc, earlier: list[Doc]) -> Doc:
    """The entry without the marks or the link it was read with. They did not
    write those now, so those do not refuse what they did write."""
    return {
        **entry,
        **{
            key: ""
            for key in ("grade", "url")
            if entry.get(key) and any(entry[key] == each[key] for each in earlier)
        },
    }


#: Marks with a scale of their own. "450/500" and "First class" are their words.
_GRADE = re.compile(r"\s*(\d+(?:\.\d+)?)\s*(cgpa|%)?\s*", re.IGNORECASE)


def _wrong(section: str, entry: Doc, level: str, today: date) -> tuple[str, str] | None:
    from app.modules.resume_builder.domain import malformed_date_fields

    start, end = entry["start_date"], entry["end_date"]
    if bad := malformed_date_fields({section: [entry]}):
        field = bad[0].split("].")[1]
        ordered = field == "end_date" and not malformed_date_fields(
            {section: [{**entry, "start_date": ""}]}
        )
        return field, "END_BEFORE_START" if ordered else "NOT_A_DATE"
    if section == "education":
        longest = longest_study(level or entry["qualification"])
        if start and int(start[:4]) > today.year:
            return "start_date", "TOO_FAR_AHEAD"
        if end and int(end[:4]) > (int(start[:4]) if start else today.year) + longest:
            return "end_date", "TOO_LONG"
        grade = _GRADE.fullmatch(entry["grade"])
        if grade and grade[2] and float(grade[1]) > (100 if grade[2] == "%" else 10):
            return "grade", "TOO_HIGH"
        return None
    month = today.strftime("%Y-%m")
    if section == "experience" and entry["is_current"]:
        end = ""
    for field, value in (("start_date", start), ("end_date", end)):
        if value and value[:7] > month[: len(value[:7])]:
            return field, "TOO_FAR_AHEAD"
    if section == "projects" and entry["url"] and not _LINK.fullmatch(entry["url"].strip()):
        return "url", "NOT_A_LINK"
    return None
