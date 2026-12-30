"""ai_interviews - inviting an applicant who was passed, and taking it back.

This counts seats to answer politely; `guard_ai_interview_write` counts them
again, under the same lock, to be right.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.outbox import emit
from app.core.tenant import TenantContext
from app.modules.ai_interviews import repository
from app.modules.ai_interviews.domain import (
    INVITABLE_STAGES,
    INVITATION_DAYS,
    LIVE_STATES,
    OPEN_INVITATION,
    SUBMITTED,
    Seats,
    state_now,
)
from app.modules.ai_interviews.errors import (
    AlreadyInvitedError,
    ApplicantUnavailableError,
    InterviewNotFoundError,
    NoSeatsError,
    NotBoughtError,
    NotCancellableError,
    NotForThisJobError,
    NotPassedError,
)
from app.modules.ai_interviews.events import CANCELLED, INVITED
from app.modules.ai_interviews.packages import seats_of
from app.modules.applications import service as applications_service
from app.modules.discovery import service as discovery_service

logger = get_logger(__name__)


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# Inviting
# ---------------------------------------------------------------------------
def event_payload(row: Any, **extra: str) -> dict[str, Any]:
    """Ids only. Names, dates and contacts are read when the message is sent."""
    return {
        "tenant_id": str(row.tenant_id),
        "job_id": str(row.job_id),
        "candidate_id": str(row.candidate_id),
        "application_id": str(row.application_id),
        "interview_id": str(row.id),
        "invited_by": str(row.invited_by),
        **extra,
    }


def why_not_playable(row: Any, *, now: datetime) -> str | None:
    """Why neither the recordings nor the feedback on them is shown. Past their
    day they are gone, whether or not the clean-up task has reached them."""
    if row.recordings_deleted_at is not None or (
        row.recordings_delete_after is not None and row.recordings_delete_after <= now
    ):
        return "DELETED"
    return None if row.state == SUBMITTED else "NOT_SUBMITTED"


@dataclass(frozen=True, slots=True)
class ApplicantInterview:
    interview: Any | None
    state: str | None
    cannot_invite_reason: str | None
    seats: dict[str, Seats]


async def for_application(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    application_id: uuid.UUID,
    now: datetime | None = None,
) -> ApplicantInterview:
    now = _now(now)
    application = await applications_service.for_ai_interview(
        session, ctx=ctx, application_id=application_id
    )
    row = await repository.latest_for_application(session, application_id=application.id)
    state = state_now(row.state, expires_at=row.expires_at, now=now) if row is not None else None
    seats = await seats_of(session, job_id=application.job_id, now=now)
    reason: str | None = None
    if not seats:
        reason = "NOT_BOUGHT"
    elif state in LIVE_STATES:
        reason = "ALREADY_INVITED"
    elif application.stage not in INVITABLE_STAGES:
        reason = "NOT_PASSED"
    elif application.job_status == "CLOSED":
        reason = "JOB_CLOSED"
    elif not any(kind.remaining for kind in seats.values()):
        reason = "NO_SEATS"
    return ApplicantInterview(row, state, reason, seats)


async def invite(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    application_id: uuid.UUID,
    kind: str,
    now: datetime | None = None,
) -> tuple[Any, dict[str, Seats]]:
    """Reserve a seat of this kind for an applicant who was passed, and move them
    on to the interview stage."""
    now = _now(now)
    application = await applications_service.for_ai_interview(
        session, ctx=ctx, application_id=application_id, for_update=True
    )
    if kind not in await repository.seats_bought(session, job_id=application.job_id):
        raise NotBoughtError(params={"kind": kind})
    previous = await repository.latest_for_application(
        session, application_id=application.id, for_update=True
    )
    if previous is not None:
        state = state_now(previous.state, expires_at=previous.expires_at, now=now)
        if state in LIVE_STATES:
            raise AlreadyInvitedError()
        if previous.state == OPEN_INVITATION:
            # Lapsed, and the clean-up task has not come round yet.
            await repository.save(session, interview=previous, state="EXPIRED", ended_at=now)
    if application.stage not in INVITABLE_STAGES:
        raise NotPassedError(params={"stage": application.stage})
    if application.job_status == "CLOSED":
        raise NotForThisJobError(params={"reason": "JOB_CLOSED"})
    if not await discovery_service.is_candidate_visible(
        session, candidate_id=application.candidate_id
    ):
        raise ApplicantUnavailableError()

    # The lock the guard takes, taken first, so this count is the guard's.
    await repository.lock_job(session, purpose="seats", job_id=application.job_id)
    if (await seats_of(session, job_id=application.job_id, now=now))[kind].remaining == 0:
        raise NoSeatsError(params={"kind": kind})
    row = await repository.insert_invitation(
        session,
        tenant_id=application.tenant_id,
        job_id=application.job_id,
        application_id=application.id,
        candidate_id=application.candidate_id,
        offered_kind=kind,
        invited_by=ctx.user_id,
        invited_at=now,
        expires_at=now + timedelta(days=INVITATION_DAYS),
    )
    await applications_service.enter_ai_interview(
        session, ctx=ctx, application_id=application.id, now=now
    )
    await emit(
        session,
        event_type=INVITED,
        aggregate_type="ai_interview",
        aggregate_id=row.id,
        payload=event_payload(row, expires_at=row.expires_at.isoformat()),
    )
    logger.info("ai_interview_invited", interview_id=str(row.id), job_id=str(row.job_id))
    return row, await seats_of(session, job_id=application.job_id, now=now)


async def cancel(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    application_id: uuid.UUID,
    now: datetime | None = None,
) -> tuple[Any, dict[str, Seats]]:
    """Take back an invitation nobody has opened. The seat is free at once."""
    now = _now(now)
    application = await applications_service.for_ai_interview(
        session, ctx=ctx, application_id=application_id
    )
    row = await repository.latest_for_application(
        session, application_id=application.id, for_update=True
    )
    if row is None:
        raise InterviewNotFoundError()
    if row.state != OPEN_INVITATION:
        raise NotCancellableError(params={"state": row.state})
    await repository.save(
        session, interview=row, state="CANCELLED", ended_at=now, end_reason="EMPLOYER"
    )
    await emit(
        session,
        event_type=CANCELLED,
        aggregate_type="ai_interview",
        aggregate_id=row.id,
        payload=event_payload(row, ended="EMPLOYER"),
    )
    return row, await seats_of(session, job_id=application.job_id, now=now)
