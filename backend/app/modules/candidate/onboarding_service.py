"""The signed-in candidate's next screen, and the two steps that move them on."""

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationError
from app.core.tenant import TenantContext
from app.modules.applications import service as applications
from app.modules.candidate import career_service, onboarding, professional, repository
from app.modules.candidate.career import CareerDetails, CareerResponse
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
    ctx: TenantContext,
    saved: CareerResponse,
    account: CandidateProfile | None,
    content: dict[str, Any] | None,
) -> tuple[CareerDetails, str | None]:
    """What the profile would hold after "Continue", so that nothing is asked
    for that approving would keep. Read only: nothing is published here."""
    from app.modules.resume_builder.domain import filled, indian_mobile, printable

    name = account.full_name if account else None
    if not content:
        return saved.details, name
    doc = filled(printable(professional.checked(content)))
    details = await career_service.settle(
        session,
        old=saved.details,
        base=await career_service.master(session, ctx, saved, answers_only=True),
        doc=doc,
        approving=True,
        from_resume=await career_service.resume_gave_facts(
            session, ctx, account.approved_version_id if account else None
        ),
        beside=career_service._records(account),
    )
    if not details.phone:
        details.phone = indian_mobile(doc["contacts"]["phone"])
    return details, name or doc["full_name"]


async def state(
    session: AsyncSession, ctx: TenantContext, *, checking: bool = False
) -> OnboardingState:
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
    if not (joined or approved or draft or review):
        # Saved before approving existed, and never opened in the builder.
        review = primary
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
        applications_yesterday=await applications.applications_yesterday(session),
    )
    if approved or (joined and (primary or confirmed)):
        result.resume_state = "SAVED"
    elif review or pending:
        result.resume_state = "WAITING"

    details, name = await _preview(session, ctx, career, account, None)
    # Somebody already in is counted on what their profile holds, as the profile
    # and insights pages do. A preview of approving is for a check page ahead.
    if (review or pending) and (checking or not (joined and result.resume_state == "SAVED")):
        content = draft.content if draft else None
        if review:
            version = await resumes.get_version_for_profile(
                session, user_id=user_id, resume_version_id=review
            )
            view, _ = structured_view(version.parsed)
            content = await builder.opening(session, ctx, view) if view else None
        try:
            details, name = await _preview(session, ctx, career, account, content)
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
    from app.modules.resume import history
    from app.modules.resume_builder import domain
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.schemas import FromResumeRequest

    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    account = await repository.get_profile(session, user_id=ctx.user_id)
    file_id = payload.resume_version_id
    if not file_id:
        draft = await builder.onboarding_draft(session, ctx)
        builder.check_revision(draft, payload.expected_updated_at)
        if draft is None and account:
            # Saved before approving existed: what they see is that resume.
            file_id = account.primary_resume_id
    if file_id:
        opened = await builder.from_resume(
            session, ctx=ctx, payload=FromResumeRequest(resume_version_id=file_id, replace=True)
        )
        if opened.readable:
            file_id = None
    account = await repository.get_profile(session, user_id=ctx.user_id)
    career = career_service._response(account)
    approved = account.approved_version_id if account else None
    # One read again since can never be scored, so it is approved afresh.
    stands = approved is not None and not await history.replaced(session, approved)
    draft = await builder.onboarding_draft(session, ctx)

    if file_id:
        if not (stands and await _same_file(session, ctx, approved, file_id)):
            approved = await _keep_unread_file(session, ctx, career, file_id, approved)
        assert approved is not None
        # The file was chosen over the draft, so the draft waits for nothing.
        await builder.start_from(session, ctx, approved)
    elif not (stands and await builder.settled_on(session, ctx, approved)):
        if draft is None:
            raise builder.DraftMissingError()
        keep = await _unchanged_source(session, ctx, career, account, draft)
        doc = await _named(session, ctx, dict(draft.content), account)
        typed_phone = payload.details.phone
        phone = domain.indian_mobile(doc["contacts"]["phone"])
        doc["contacts"] = {
            **doc["contacts"],
            "phone": phone or domain.indian_mobile(career.details.phone or typed_phone),
        }
        approved = await _publish(session, ctx, career, doc, keep=keep)
    else:
        await career_service.settle_answers(session, ctx)

    await _save_answers(session, ctx, payload)
    assert approved is not None
    await career_service.mark_approved(session, ctx, approved)
    return await finish(session, ctx)


async def finish(session: AsyncSession, ctx: TenantContext) -> OnboardingState:
    """After payment, send the approved resume for its first score. The confirm
    gate stays the only way in, and someone already scored spends nothing."""
    from app.modules.resume import history
    from app.modules.resume_builder import service as builder

    current = await state(session, ctx)
    if not current.score_due:
        return current
    account = await repository.get_profile(session, user_id=ctx.user_id)
    assert account is not None and account.approved_version_id is not None
    approved = account.approved_version_id
    if await history.replaced(session, approved):
        # Read again after they approved it. What they approved is scored.
        settled = await builder.settled_on(session, ctx, approved)
        approved = await _attach_file(
            session,
            ctx,
            await resumes.get_version_for_profile(
                session, user_id=ctx.user_id, resume_version_id=approved
            ),
        )
        if settled:
            await builder.start_from(session, ctx, approved)
    await resumes.confirm_version(session, user_id=ctx.user_id, resume_version_id=approved)
    return await state(session, ctx)


async def _same_file(
    session: AsyncSession, ctx: TenantContext, approved: UUID | None, chosen: UUID
) -> bool:
    """A file used before is approved as a copy, so its id alone does not say
    that the same choice was sent twice."""
    if approved is None or approved == chosen:
        return approved == chosen
    files = [
        (
            await resumes.get_version_for_profile(
                session, user_id=ctx.user_id, resume_version_id=version_id
            )
        ).resume_file_id
        for version_id in (approved, chosen)
    ]
    return files[0] is not None and files[0] == files[1]


async def _unchanged_source(
    session: AsyncSession,
    ctx: TenantContext,
    career: CareerResponse,
    account: CandidateProfile | None,
    draft: Any,
) -> UUID | None:
    """The resume this draft still says word for word, if there is one."""
    from app.modules.resume_builder.domain import content_hash

    said = content_hash(draft.content)
    if draft.source_version_id:
        return draft.source_version_id if draft.source_hash == said else None
    primary = account.primary_resume_id if account else None
    if not primary or not career.professional or content_hash(career.professional) != said:
        return None
    # An upload saved before drafts remembered where they came from.
    version = await resumes.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=primary
    )
    return None if version.source == "BUILDER" else primary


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
    base = await career_service.master(session, ctx, career, answers_only=True)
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
    session: AsyncSession,
    ctx: TenantContext,
    career: CareerResponse,
    file_id: UUID,
    approved: UUID | None,
) -> UUID:
    """ "Use my file as it is": we could not read it, so it adds no answers.
    Those we read from a file it replaces go. Typed ones stay, and so does
    what they typed or corrected in a resume of ours."""
    from app.modules.resume_builder import service as builder

    source = await resumes.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=file_id
    )
    earlier = (
        await resumes.get_version_for_profile(
            session, user_id=ctx.user_id, resume_version_id=approved
        )
        if approved and await career_service.resume_gave_facts(session, ctx, approved)
        else None
    )
    again = earlier is not None and earlier.source != "BUILDER"
    base = await career_service.master(session, ctx, career)
    draft = await builder.onboarding_draft(session, ctx)
    doc = base
    if draft and not draft.source_version_id and not again:
        doc = await career_service._working(session, ctx, career, base)
    if again:
        blank = StructuredResume().model_dump(mode="json")
        contacts = {key: base["contacts"][key] for key in ("email", "phone")}
        doc = {
            **blank,
            "full_name": base["full_name"],
            "contacts": {**blank["contacts"], **contacts},
        }
    answers = professional.without_resume(career.details) if again else career.details
    await career_service.publish_facts(session, ctx, base, doc, None, answers=answers)
    if draft and (again or draft.source_version_id):
        await builder.replace_content(session, ctx, doc)
    return await _attach_file(session, ctx, source)


async def _save_answers(session: AsyncSession, ctx: TenantContext, payload: ApproveRequest) -> None:
    from app.modules.resume_builder import service as builder
    from app.modules.resume_builder.domain import indian_mobile

    typed = payload.details.model_dump(include=set(APPROVAL_ANSWERS & payload.sent))
    career = await career_service.get_details(session, ctx=ctx)
    draft = await builder.onboarding_draft(session, ctx)
    printed = indian_mobile(draft.content["contacts"]["phone"]) if draft else ""
    typed["phone"] = career.details.phone or typed.get("phone") or printed
    await _set_details(session, ctx, typed)


async def _set_details(session: AsyncSession, ctx: TenantContext, answers: dict[str, Any]) -> None:
    """The answers the resume does not hold, straight to the profile: they are
    printed nowhere, so no document is drawn again."""
    row = await repository.get_profile(session, user_id=ctx.user_id)
    saved = before = career_service._response(row).details
    doc = (row.career if row else {}).get("professional") or {}
    if answers.get("work_status") == "EXPERIENCED" != saved.work_status and doc.get("experience"):
        # They say the placement was work, so it is read as work.
        before = saved.model_copy(update={"work_status": "EXPERIENCED"})
        before = professional.project(before, {**doc, "experience": []}, doc)
        before = professional.asking_notice(saved, before)
    if answers.get("work_status") == "FRESHER":
        # Their word, over the months a dated placement or job adds up to.
        answers = {**answers, "experience_years": 0, "experience_months": 0}
    if answers.get("course") and answers["course"] != before.course:
        answers = {**answers, "course_id": None, "specialization_id": None}
        answers["highest_qualification_id"] = None
    details = CareerDetails.model_validate(before.model_dump() | answers)
    if answers.get("course"):
        matched = await match_education(session, details)
        if not matched.course:
            # It comes back empty where a resume's text would be a guess.
            # This was typed, so it stays, as the form keeps an "Others".
            others = {**details.education_others, "course": details.course}
            matched = details.model_copy(update={"education_others": others})
        details = matched
    await repository.set_career(
        session,
        user_id=ctx.user_id,
        career=career_service._followed(
            {**(row.career if row else {}), "details": details.model_dump(mode="json")},
            saved,
            details,
        ),
        city=row.city if row else None,
    )
