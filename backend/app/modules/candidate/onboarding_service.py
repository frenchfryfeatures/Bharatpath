"""The signed-in candidate's next screen, and the two steps that move them on."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationError
from app.core.pagination import IST
from app.core.tenant import TenantContext
from app.modules.candidate import career_service, onboarding, professional, repository
from app.modules.candidate.career import CareerDetails, CareerResponse, without_refused_dates
from app.modules.candidate.domain import normalise_full_name
from app.modules.candidate.models import CandidateProfile
from app.modules.candidate.schemas import APPROVAL_ANSWERS, ApproveRequest, OnboardingState
from app.modules.candidate.service import _candidate
from app.modules.education_taxonomy.service import match_education
from app.modules.resume import service as resumes
from app.modules.resume.structuring import StructuredResume, structured_view
from app.modules.subscriptions import service as subscriptions


async def _preview(
    session: AsyncSession,
    saved: CareerResponse,
    name: str | None,
    content: dict[str, Any] | None,
) -> tuple[CareerDetails, str | None]:
    """A read-only projection. Private edits never become published facts here."""
    from app.modules.resume_builder.domain import indian_mobile, printable

    if not content:
        return saved.details, name
    doc = printable(professional.checked(content))
    old = StructuredResume.model_validate(saved.professional or {}).model_dump(mode="json")
    details = professional.project(saved.details, old, doc)
    details = without_refused_dates(details, datetime.now(IST).date())
    if not name:
        name = doc["full_name"]
    if not details.phone:
        details.phone = indian_mobile(doc["contacts"]["phone"])
    if old["education"] != doc["education"]:
        details = await match_education(session, details)
    return details, name


async def state(session: AsyncSession, ctx: TenantContext) -> OnboardingState:
    from app.modules.resume_builder import domain
    from app.modules.resume_builder import service as builder

    _candidate(ctx)
    user_id = ctx.user_id
    account = await repository.get_profile(session, user_id=user_id)
    career = career_service._response(account)
    approved = account.approved_version_id if account else None
    primary = account.primary_resume_id if account else None
    access = await subscriptions.status_for(session, subscriber=subscriptions.subscriber_for(ctx))
    newest, confirmed = await resumes.onboarding_versions(session, user_id=user_id)
    joined = (
        access.subscription is not None or confirmed or (access.has_access and career.completed)
    )
    draft = await builder.onboarding_draft(session, ctx)

    review: UUID | None = None
    if newest and newest[0] != primary and (not draft or newest[1] > draft.synced_at):
        review = newest[0]

    pending = primary is not None and not approved
    quick_step = draft.quick_step if draft else None
    if draft:
        if approved:
            pending = (
                draft.source_version_id != approved
                or draft.source_hash != domain.content_hash(draft.content)
            )
        else:
            pending = (
                pending
                or draft.source_version_id is not None
                or not domain.missing_for_approval(draft.content)
            )

    step = onboarding.next_step(
        joined=joined,
        new_upload=review is not None,
        quick_step=quick_step,
        pending=pending,
        approved=approved is not None,
        has_access=access.has_access,
    )
    result = OnboardingState(
        next_step=step,
        resume_state="NONE",
        review_version_id=review,
        quick_step=quick_step,
        has_access=access.has_access,
        through_college=access.through_college,
        score_due=access.has_access and approved is not None and not confirmed,
        profile_percent=0,
        missing_fields=[],
    )
    if approved or (joined and (primary or confirmed)):
        result.resume_state = "SAVED"
    elif review or pending:
        result.resume_state = "WAITING"

    details, name = career.details, account.full_name if account else None
    if review or pending:
        content = draft.content if draft else None
        if review:
            version = await resumes.get_version_for_profile(
                session, user_id=user_id, resume_version_id=review
            )
            view, _ = structured_view(version.parsed)
            content = view.model_dump(mode="json") if view else None
        try:
            details, name = await _preview(session, career, name, content)
        except ValidationError as exc:
            # A CV can exceed profile limits. The owner must still be able to review it.
            if exc.code != "profile_sync_invalid":
                raise
    result.profile_percent, result.missing_fields = onboarding.checklist(details, name)
    return result


async def approve(
    session: AsyncSession, ctx: TenantContext, payload: ApproveRequest
) -> OnboardingState:
    """The student has checked their details: this becomes their resume.

    An untouched upload keeps its own file. Anything else becomes a new PDF of
    what they saw. Nothing the resume says can refuse them here, apart from
    having no name or nothing in it: this is the only way to Payment.
    """
    from app.modules.resume_builder import domain
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.schemas import FromResumeRequest

    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    file_id = payload.resume_version_id
    if file_id:
        opened = await builder.from_resume(
            session, ctx=ctx, payload=FromResumeRequest(resume_version_id=file_id, replace=True)
        )
        if opened.readable:
            file_id = None
    account = await repository.get_profile(session, user_id=ctx.user_id)
    career = career_service._response(account)
    approved = account.approved_version_id if account else None
    draft = await builder.onboarding_draft(session, ctx)
    untouched = draft is not None and draft.source_hash == domain.content_hash(draft.content)

    if file_id:
        if file_id != approved:
            approved = await _keep_unread_file(session, ctx, career, file_id, again=bool(approved))
        # The file was chosen over the draft, so the draft waits for nothing.
        await builder.start_from(session, ctx, approved)
    elif not (approved and draft and untouched and draft.source_version_id == approved):
        if payload.resume_version_id is None:
            builder.check_revision(draft, payload.expected_updated_at)
        if draft is None:
            raise builder.DraftMissingError()
        doc = await _named(session, ctx, dict(draft.content), account)
        typed_phone = payload.details.phone
        phone = domain.indian_mobile(doc["contacts"]["phone"])
        doc["contacts"] = {
            **doc["contacts"],
            "phone": phone or domain.indian_mobile(career.details.phone or typed_phone),
        }
        approved = await _publish(
            session, ctx, career, doc, keep=draft.source_version_id if untouched else None
        )

    await _save_answers(session, ctx, payload)
    assert approved is not None
    await career_service.mark_approved(session, ctx, approved)
    return await finish(session, ctx)


async def finish(session: AsyncSession, ctx: TenantContext) -> OnboardingState:
    """After payment, send the approved resume for its first score. The confirm
    gate stays the only way in, and someone already scored spends nothing."""
    current = await state(session, ctx)
    if not current.score_due:
        return current
    account = await repository.get_profile(session, user_id=ctx.user_id)
    assert account is not None and account.approved_version_id is not None
    await resumes.confirm_version(
        session, user_id=ctx.user_id, resume_version_id=account.approved_version_id
    )
    return await state(session, ctx)


async def _named(
    session: AsyncSession,
    ctx: TenantContext,
    doc: dict[str, Any],
    account: CandidateProfile | None,
) -> dict[str, Any]:
    """The document under a name we can store. One we cannot is a misread
    line, so the account's own name is used and never changed by it."""
    from app.modules.resume_builder.service import ApprovalIncompleteError

    try:
        name = normalise_full_name(doc["full_name"])
    except ValueError:
        name = ""
    own = (account.full_name if account else None) or ""
    if not name and not own:
        raise ApprovalIncompleteError(params={"fields": ["full_name"]})
    if not own:
        await repository.set_full_name(session, user_id=ctx.user_id, full_name=name)
    return {**doc, "full_name": name or own}


async def _publish(
    session: AsyncSession,
    ctx: TenantContext,
    career: CareerResponse,
    doc: dict[str, Any],
    *,
    keep: UUID | None,
) -> UUID:
    """`keep` is the version the draft was filled from, when nothing in it was
    changed since. With a file of its own, that file is the resume."""
    from app.modules.resume_builder import service as builder

    source = (
        await resumes.get_version_for_profile(session, user_id=ctx.user_id, resume_version_id=keep)
        if keep
        else None
    )
    base = await career_service.master(session, ctx, career)
    await builder.replace_content(session, ctx, doc)
    if source is None or not source.resume_file_id:
        # Their draft is what they checked, so it also settles any conflict.
        built = await builder.push(session, ctx=ctx, resolution="draft", approving=True)
        return built.resume_version_id
    await career_service.publish_facts(session, ctx, base, doc, None, approving=True)
    return await _attach_file(session, ctx, source)


async def _attach_file(session: AsyncSession, ctx: TenantContext, source: Any) -> UUID:
    from app.modules.resume import history

    version = await history.publishable(session, ctx.user_id, source)
    await career_service.attach_resume(
        session,
        ctx=ctx,
        resume_version_id=version.id,
        resume_file_id=version.resume_file_id,
        resume_filename=await resumes.original_filename(
            session, user_id=ctx.user_id, version=version
        ),
    )
    return UUID(str(version.id))


async def _keep_unread_file(
    session: AsyncSession, ctx: TenantContext, career: CareerResponse, file_id: UUID, *, again: bool
) -> UUID:
    """ "Use my file as it is": we could not read it, so it adds no answers.
    Those from a resume it replaces go, and typed ones stay."""
    from app.modules.resume_builder import service as builder

    source = await resumes.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=file_id
    )
    base = await career_service.master(session, ctx, career)
    doc = base
    if again:
        blank = StructuredResume().model_dump(mode="json")
        contacts = {key: base["contacts"][key] for key in ("email", "phone")}
        doc = {
            **blank,
            "full_name": base["full_name"],
            "contacts": {**blank["contacts"], **contacts},
        }
    await career_service.publish_facts(session, ctx, base, doc, None, approving=True)
    draft = await builder.onboarding_draft(session, ctx)
    if draft and (again or draft.source_version_id):
        await builder.replace_content(session, ctx, doc)
    if again:
        # An unread resume says nothing about whether they have worked.
        await _set_details(session, ctx, {"work_status": career.details.work_status})
    return await _attach_file(session, ctx, source)


async def _save_answers(session: AsyncSession, ctx: TenantContext, payload: ApproveRequest) -> None:
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.domain import indian_mobile

    typed = payload.details.model_dump(
        include=set(APPROVAL_ANSWERS & payload.details.model_fields_set)
    )
    career = await career_service.get_details(session, ctx=ctx)
    draft = await builder.onboarding_draft(session, ctx)
    printed = indian_mobile(draft.content["contacts"]["phone"]) if draft else ""
    typed["phone"] = career.details.phone or typed.get("phone") or printed
    await _set_details(session, ctx, typed)


async def _set_details(session: AsyncSession, ctx: TenantContext, answers: dict[str, Any]) -> None:
    """The answers the resume does not hold, straight to the profile: they are
    printed nowhere, so no document is drawn again."""
    row = await repository.get_profile(session, user_id=ctx.user_id)
    before = career_service._response(row).details
    doc = (row.career if row else {}).get("professional") or {}
    if answers.get("work_status") == "EXPERIENCED" != before.work_status and doc.get("experience"):
        # They say the placement was work, so it is read as work.
        before = before.model_copy(update={"work_status": "EXPERIENCED"})
        before = professional.project(before, {**doc, "experience": []}, doc)
    if answers.get("course") and answers["course"] != before.course:
        answers = {**answers, "course_id": None, "specialization_id": None}
        answers["highest_qualification_id"] = None
    details = CareerDetails.model_validate(before.model_dump() | answers)
    if answers.get("course"):
        details = await match_education(session, details)
    await repository.set_career(
        session,
        user_id=ctx.user_id,
        career={**(row.career if row else {}), "details": details.model_dump(mode="json")},
        city=row.city if row else None,
    )
