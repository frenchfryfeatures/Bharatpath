"""ai_interviews - playing what was recorded, and letting go of it.

**Two readers and nobody else**: the organisation whose job it is, and staff
holding `ai_interviews.watch`. Each opening is an audit row, written by the
caller in the same transaction. No route hands out a file: a link plays for a
few minutes, with the type we found in the bytes and never the uploader's word.

**The day they are deleted is on the row** (`recordings_delete_after`), brought
forward by the database when the application is decided, withdrawn or the job
closes. A recording past that day is not played, whether or not the clean-up
task has reached it.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.audit import AuditAction, audit_event
from app.core.db import set_transaction_tenant
from app.core.logging import get_logger
from app.core.outbox import emit
from app.core.tenant import TenantContext
from app.modules.ai_interviews import repository, taking
from app.modules.ai_interviews.domain import (
    QUESTIONS,
    REMIND_HOURS_BEFORE,
    question_audio_key,
    recording_key,
)
from app.modules.ai_interviews.errors import InterviewNotFoundError, RecordingsUnavailableError
from app.modules.ai_interviews.events import CANCELLED, EXPIRED, REMINDED
from app.modules.ai_interviews.service import event_payload, why_not_playable
from app.modules.applications import service as applications_service
from app.modules.discovery import service as discovery_service
from app.settings import get_settings

logger = get_logger(__name__)

#: Long enough to watch an answer more than twice, short enough that a copied link is
#: soon useless.
PLAY_SECONDS: Final = 600
#: One sweep's work for one organisation.
SWEEP_BATCH: Final = 200


# ---------------------------------------------------------------------------
# Playing
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class PlayableAnswer:
    index: int
    prompt: str
    priority: bool
    restarted: bool
    url: str | None
    mime: str | None
    duration_ms: int | None


@dataclass(frozen=True, slots=True)
class Playback:
    interview: Any
    answers: tuple[PlayableAnswer, ...]
    answered: int
    questions_total: int
    expires_in_seconds: int


async def _playback(session: AsyncSession, *, row: Any, now: datetime) -> Playback:
    if reason := why_not_playable(row, now=now):
        raise RecordingsUnavailableError(params={"reason": reason})
    bucket = get_settings().s3_bucket_employer_interviews
    answers = []
    for answer in await repository.answers(session, interview_id=row.id):
        url = None
        if answer.state == "STORED":
            url = await storage.presign_get(
                bucket=bucket,
                key=recording_key(
                    candidate_id=row.candidate_id,
                    interview_id=row.id,
                    question_index=answer.question_index,
                ),
                expires_in=PLAY_SECONDS,
                content_type=answer.mime,
            )
        answers.append(
            PlayableAnswer(
                index=answer.question_index,
                prompt=answer.prompt,
                priority=answer.priority,
                restarted=answer.times_begun > 1,
                url=url,
                mime=answer.mime,
                duration_ms=answer.duration_ms,
            )
        )
    return Playback(
        interview=row,
        answers=tuple(answers),
        answered=sum(a.url is not None for a in answers),
        questions_total=QUESTIONS,
        expires_in_seconds=PLAY_SECONDS,
    )


async def for_employer(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    application_id: uuid.UUID,
    request_id: str | None = None,
    now: datetime | None = None,
) -> Playback:
    """The applicant's recorded answers. Another organisation's application is a
    404, and an applicant held back by an integrity check is not played, as
    their CV is not shown."""
    now = now or datetime.now(UTC)
    application = await applications_service.for_ai_interview(
        session, ctx=ctx, application_id=application_id
    )
    row = await repository.latest_for_application(session, application_id=application.id)
    if row is None:
        raise InterviewNotFoundError()
    playback = await _playback(session, row=row, now=now)
    if not await discovery_service.is_candidate_visible(session, candidate_id=row.candidate_id):
        raise RecordingsUnavailableError(params={"reason": "APPLICANT_UNAVAILABLE"})
    await audit_event(
        session,
        action=AuditAction.AI_INTERVIEW_RECORDINGS_OPENED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="ai_interview",
        target_id=row.id,
        tenant_id=ctx.tenant_id,
        request_id=request_id,
        metadata={
            "application_id": str(row.application_id),
            "candidate_id": str(row.candidate_id),
        },
    )
    return playback


async def for_staff(
    session: AsyncSession,
    *,
    candidate_id: uuid.UUID,
    interview_id: uuid.UUID,
    now: datetime | None = None,
) -> Playback:
    """`session` is the console's read-only one; the caller has written the
    audit row."""
    row = await repository.get_mine(session, interview_id=interview_id, candidate_id=candidate_id)
    if row is None:
        raise InterviewNotFoundError()
    return await _playback(session, row=row, now=now or datetime.now(UTC))


# ---------------------------------------------------------------------------
# The clean-up task's three moves for one organisation, and the deletion
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class Moved:
    expired: int
    reminded: int
    submitted: int


async def move_on(session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime) -> Moved:
    """Write down what the clock has already decided: invitations that ran out,
    and interviews whose day to finish has passed. Remind the ones a day away.

    The tenant comes from the `tenants` table, as in the application-expiry
    sweep, and is bound so the ordinary policies apply. Rows are claimed with
    `SKIP LOCKED`, so two sweeps share the work.
    """
    await set_transaction_tenant(session, tenant_id)
    lapsed = await repository.lock_lapsed(session, tenant_id=tenant_id, now=now, limit=SWEEP_BATCH)
    for row in lapsed:
        await repository.save(session, interview=row, state="EXPIRED", ended_at=now)
        await _say(session, EXPIRED, row)

    soon = await repository.lock_to_remind(
        session,
        tenant_id=tenant_id,
        now=now,
        before=now + timedelta(hours=REMIND_HOURS_BEFORE),
        limit=SWEEP_BATCH,
    )
    for row in soon:
        await repository.save(session, interview=row, reminded_at=now)
        await _say(session, REMINDED, row, expires_at=row.expires_at.isoformat())

    unfinished = await repository.lock_overdue(
        session, tenant_id=tenant_id, now=now, limit=SWEEP_BATCH
    )
    ended = await applications_service.ended_among(
        session, application_ids=[row.application_id for row in unfinished]
    )
    for row in unfinished:
        await taking.submit(session, row=row, now=now, tell=row.application_id not in ended)
    return Moved(expired=len(lapsed), reminded=len(soon), submitted=len(unfinished))


async def _say(session: AsyncSession, event_type: str, row: Any, **extra: str) -> None:
    await emit(
        session,
        event_type=event_type,
        aggregate_type="ai_interview",
        aggregate_id=row.id,
        payload=event_payload(row, **extra),
    )


async def due_for_deletion(
    session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    """`(interview_id, candidate_id)` for every interview past its day."""
    await set_transaction_tenant(session, tenant_id)
    return await repository.due_for_deletion(
        session, tenant_id=tenant_id, now=now, limit=SWEEP_BATCH
    )


async def delete_files(*, interview_id: uuid.UUID, candidate_id: uuid.UUID) -> None:
    """Everything stored for one interview: the answers and the spoken
    questions. By folder, and where uploads land too, so one that was never
    confirmed goes with them."""
    named = {
        "candidate_id": candidate_id,
        "interview_id": interview_id,
    }
    keys = [
        build(**named, question_index=index)
        for build in (recording_key, question_audio_key)
        for index in range(QUESTIONS)
    ]
    folder = f"ai-interviews/{candidate_id}/{interview_id}/"
    for prefix, held in (
        (folder, keys),
        (storage.incoming_key(folder), [storage.incoming_key(key) for key in keys]),
    ):
        await storage.delete_prefix(
            bucket=get_settings().s3_bucket_employer_interviews, prefix=prefix, keys=held
        )


async def mark_deleted(
    session: AsyncSession, *, tenant_id: uuid.UUID, interview_id: uuid.UUID, now: datetime
) -> None:
    """Only after the files have gone, or nothing would ever look again. The words
    go with them: what was heard, and the feedback on it."""
    await set_transaction_tenant(session, tenant_id)
    await repository.forget_what_was_heard(session, interview_id=interview_id)
    await repository.delete_review(session, interview_id=interview_id)
    await repository.mark_deleted(session, interview_id=interview_id, now=now)
    logger.info("ai_interview_recordings_deleted", interview_id=str(interview_id))


async def tell_job_closed(session: AsyncSession, *, tenant_id: uuid.UUID, job_id: uuid.UUID) -> int:
    """The database cancelled this job's open invitations when it closed; the
    students have yet to hear. Safe to run twice: the message is once per
    invitation (`notifications.domain.plan_for`)."""
    await set_transaction_tenant(session, tenant_id)
    ended = await repository.cancelled_with_job(session, job_id=job_id)
    for row in ended:
        await _say(session, CANCELLED, row, ended="JOB_CLOSED")
    return len(ended)
