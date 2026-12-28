"""Read the signed-in candidate's next screen without changing their profile."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationError
from app.core.pagination import IST
from app.core.tenant import TenantContext
from app.modules.candidate import career_service, onboarding, professional, repository
from app.modules.candidate.career import CareerDetails, CareerResponse, without_refused_dates
from app.modules.candidate.schemas import OnboardingState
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
                or not domain.missing_for_push(draft.content)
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
