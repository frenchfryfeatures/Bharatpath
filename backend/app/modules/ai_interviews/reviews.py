"""ai_interviews - the AI feedback on a submitted interview, for its employer.

Two halves. The task (`app/tasks/ai_interviews.py`) turns the six answers into
text and has the feedback written; the employer reads it, which is audited like
playing the recordings, and it is deleted with them.

**Written only for a student who was told it would be** (`copy.covers_feedback`),
and only while a speech model and a writer are configured. **Nothing here reaches
a score, `integrity`, a college or our staff.**

The work is slow and paid for, so one worker claims it, no database connection is
held while it runs, and each answer turned into text is saved at once: a run that
fails half way pays for no answer twice.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import storage
from app.core.audit import AuditAction, audit_event
from app.core.db import set_transaction_tenant
from app.core.logging import get_logger
from app.core.outbox import emit
from app.core.tenant import TenantContext
from app.modules.ai_interviews import feedback, repository
from app.modules.ai_interviews.copy import covers_feedback
from app.modules.ai_interviews.domain import (
    APPLICATION_ENDED,
    NO_SPEECH,
    NOT_USABLE,
    REVIEW_FAILED,
    REVIEW_PENDING,
    REVIEW_READY,
    SUBMITTED,
    UNAVAILABLE,
    recording_key,
)
from app.modules.ai_interviews.errors import FeedbackUnavailableError, InterviewNotFoundError
from app.modules.ai_interviews.events import FEEDBACK_DUE, FEEDBACK_READY
from app.modules.ai_interviews.reviewer import (
    AnswerForReview,
    JobForReview,
    get_reviewer,
    switched_on,
)
from app.modules.ai_interviews.service import event_payload, why_not_playable
from app.modules.ai_interviews.sound import sound_of
from app.modules.applications import service as applications_service
from app.modules.discovery import service as discovery_service
from app.modules.interview.bank import DIMENSIONS, RUBRIC_VERSION
from app.modules.interview.domain import is_spoken, level_for
from app.modules.interview.evaluation import EvaluationUnavailableError, get_transcription_provider
from app.modules.jobs import service as jobs_service
from app.settings import get_settings

logger = get_logger(__name__)

Factory = async_sessionmaker[AsyncSession]

#: Six answers to listen to and a slow model asked up to three times.
CLAIM: Final = timedelta(minutes=40)
#: How often the model is asked before its answer is given up on.
MAX_ASKS: Final = 3
#: Tasks, not questions to the model. A task is tried six times in a quarter of an
#: hour and the sweep starts another after `QUIET`, so this is most of a day.
MAX_ATTEMPTS: Final = 48
#: An answer whose sound cannot be taken or turned into text is given this many
#: chances over about five hours, then left out. A damaged file and a speech
#: service that is away look the same from here.
MAX_TRIES_AT_A_SOUND: Final = 18
#: Then the run stops asking, so one that hangs does not cost five minutes an answer.
MAX_FAILURES_IN_A_RUN: Final = 2
QUIET: Final = timedelta(hours=2)
SWEEP_BATCH: Final = 50

#: What a run of the task came to.
WRITTEN: Final = "written"
TRY_AGAIN: Final = "try_again"
NOTHING_TO_DO: Final = "nothing_to_do"

#: What the employer is told, beside READY, PENDING and FAILED.
NOT_AGREED: Final = "NOT_AGREED"
OFF: Final = "OFF"


def question_code(index: int) -> str:
    """The number the employer sees, so the feedback's own words can use it."""
    return f"Q{index + 1}"


class _NoLongerWanted(Exception):
    """The student withdrew, or their account or the recordings have gone."""


def is_wanted(row: Any) -> bool:
    """Whether what was heard during the interview will be needed after it."""
    return covers_feedback(row.consent_version) and switched_on()


# ---------------------------------------------------------------------------
# The task
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class _Work:
    attempts: int
    candidate_id: uuid.UUID
    job: JobForReview
    #: `(index, prompt, priority, mime)`, for the answers that were recorded.
    answers: tuple[tuple[int, str, bool, str], ...]
    heard: dict[str, str]


async def write(
    factory: Factory, *, tenant_id: uuid.UUID, interview_id: uuid.UUID, now: datetime | None = None
) -> str:
    """Listen, write, save. Safe to run twice and at the same time."""
    if not switched_on():
        return NOTHING_TO_DO
    async with factory() as session, session.begin():
        await set_transaction_tenant(session, tenant_id)
        work = await _claim(session, interview_id=interview_id, now=now or datetime.now(UTC))
    if work is None:
        return NOTHING_TO_DO

    async def save(**changes: Any) -> bool:
        async with factory() as session, session.begin():
            await set_transaction_tenant(session, tenant_id)
            return await repository.save_review(session, interview_id=interview_id, **changes)

    async def still_wanted() -> None:
        """Before anything of theirs is sent anywhere: this takes minutes, and
        they can take their agreement back in the middle."""
        async with factory() as session, session.begin():
            await set_transaction_tenant(session, tenant_id)
            row = await repository.get_for_employer(session, interview_id=interview_id)
            if row is None or why_not_playable(row, now=datetime.now(UTC)):
                raise _NoLongerWanted

    try:
        silent = await _hear(work, interview_id=interview_id, save=save, still_wanted=still_wanted)
        spoken = {
            question_code(index): work.heard[str(index)].strip()
            for index, *_ in work.answers
            if is_spoken(work.heard.get(str(index)))
        }
        if not spoken:
            if silent:  # Not what they said: what we could not take from the file.
                raise EvaluationUnavailableError()
            await save(**_failed(NO_SPEECH))
            return NO_SPEECH
        written = await _ask(work, spoken=spoken, still_wanted=still_wanted)
    except _NoLongerWanted:
        await save(busy_until=None)
        return NOTHING_TO_DO
    except EvaluationUnavailableError:
        if work.attempts >= MAX_ATTEMPTS:
            await save(**_failed(UNAVAILABLE))
            return UNAVAILABLE
        await save(busy_until=None)
        return TRY_AGAIN
    except BaseException:
        await save(busy_until=None)
        raise

    if written is None:
        await save(**_failed(NOT_USABLE))
        return NOT_USABLE
    async with factory() as session, session.begin():
        await set_transaction_tenant(session, tenant_id)
        return await _keep(session, interview_id=interview_id, written=written)


async def _claim(session: AsyncSession, *, interview_id: uuid.UUID, now: datetime) -> _Work | None:
    row = await repository.get_for_employer(session, interview_id=interview_id)
    if row is None or why_not_playable(row, now=now) or not covers_feedback(row.consent_version):
        return None
    review = await repository.claim_review(session, interview=row, now=now, hold=CLAIM)
    if review is None:
        return None
    if await applications_service.ended_among(session, application_ids=[row.application_id]):
        # Decided, withdrawn or run out: nobody is waiting to read it.
        await repository.save_review(session, interview_id=row.id, **_failed(APPLICATION_ENDED))
        await repository.forget_what_was_heard(session, interview_id=row.id)
        return None
    job = await jobs_service.job_for_review(session, job_id=row.job_id)
    answers = [
        a for a in await repository.answers(session, interview_id=row.id) if a.state == "STORED"
    ]
    # What was heard during the interview moves here, and is kept in one place.
    heard = {str(a.question_index): a.transcript or "" for a in answers if a.heard_at is not None}
    heard = {**{k: v for k, v in heard.items() if v}, **review.heard}
    await repository.save_review(session, interview_id=row.id, heard=heard)
    await repository.forget_what_was_heard(session, interview_id=row.id)
    return _Work(
        attempts=review.attempts,
        candidate_id=row.candidate_id,
        job=JobForReview(
            title=job.title,
            description=job.description,
            responsibilities=job.responsibilities,
            requirements=job.requirements,
        ),
        answers=tuple((a.question_index, a.prompt, a.priority, a.mime or "") for a in answers),
        heard=heard,
    )


async def _hear(work: _Work, *, interview_id: uuid.UUID, save: Any, still_wanted: Any) -> bool:
    """Turn what has not been heard yet into text. True when some answer could
    not be, and is left without it. Each run starts at another answer, so the
    ones that fail never keep the others waiting."""
    transcriber = get_transcription_provider()
    silent = False
    failures = 0
    waiting = [answer for answer in work.answers if str(answer[0]) not in work.heard]
    first = (work.attempts - 1) % len(waiting) if waiting else 0
    for index, _, _, mime in waiting[first:] + waiting[:first]:
        if failures >= MAX_FAILURES_IN_A_RUN:
            break
        await still_wanted()
        key = recording_key(
            candidate_id=work.candidate_id, interview_id=interview_id, question_index=index
        )
        try:
            sound = await sound_of(
                bucket=get_settings().s3_bucket_employer_interviews, key=key, mime=mime
            )
        except storage.ObjectTooLargeError:
            sound = None
        if sound is None:
            logger.warning("ai_interview_answer_has_no_sound", index=index)
            silent = True
            continue
        audio, sound_mime = sound
        try:
            heard = await transcriber.transcribe(audio=audio, mime=sound_mime)
        except EvaluationUnavailableError:
            logger.warning("ai_interview_answer_not_heard", index=index)
            silent = True
            failures += 1
            continue
        work.heard[str(index)] = heard.text[:20_000]
        if not await save(heard=dict(work.heard)):
            raise _NoLongerWanted
    if silent and work.attempts < MAX_TRIES_AT_A_SOUND:
        raise EvaluationUnavailableError()
    return silent


async def _ask(
    work: _Work, *, spoken: dict[str, str], still_wanted: Any
) -> feedback.Written | None:
    """None when the model never once answered in a way that can be shown."""
    reviewer = get_reviewer()
    answers = [
        AnswerForReview(question_code(index), prompt, priority, spoken[question_code(index)])
        for index, prompt, priority, _ in work.answers
        if question_code(index) in spoken
    ]
    correction: str | None = None
    for ask in range(1, MAX_ASKS + 1):
        await still_wanted()
        raw = await reviewer.review(job=work.job, answers=answers, correction=correction)
        try:
            return feedback.read(raw, transcripts=spoken, last=ask == MAX_ASKS)
        except feedback.Unusable as refused:
            correction = refused.correction
            logger.warning("ai_interview_feedback_refused", ask=ask, why=refused.why)
    return None


async def _keep(
    session: AsyncSession, *, interview_id: uuid.UUID, written: feedback.Written
) -> str:
    """Saved and announced together, unless the student has withdrawn or the
    recordings have gone while it was being written."""
    reviewer = get_reviewer()
    now = datetime.now(UTC)
    row = await repository.get_for_employer(session, interview_id=interview_id)
    if row is None or why_not_playable(row, now=now):
        return NOTHING_TO_DO
    saved = await repository.save_review(
        session,
        interview_id=interview_id,
        status=REVIEW_READY,
        ratings=written.ratings,
        feedback=written.feedback,
        model_id=reviewer.model_id,
        prompt_version=reviewer.prompt_version,
        rubric_version=RUBRIC_VERSION,
        finished_at=now,
        busy_until=None,
    )
    if not saved:
        return NOTHING_TO_DO
    if not await applications_service.ended_among(session, application_ids=[row.application_id]):
        await _say(session, FEEDBACK_READY, row)
    logger.info("ai_interview_feedback_written", interview_id=str(interview_id))
    return WRITTEN


def _failed(reason: str) -> dict[str, Any]:
    return {
        "status": REVIEW_FAILED,
        "failure_reason": reason,
        "finished_at": datetime.now(UTC),
        "busy_until": None,
    }


async def _say(session: AsyncSession, event_type: str, row: Any) -> None:
    await emit(
        session,
        event_type=event_type,
        aggregate_type="ai_interview",
        aggregate_id=row.id,
        payload=event_payload(row),
    )


async def ask_again(session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime) -> int:
    """Start again for interviews whose feedback never came, for the hourly
    sweep: a lost task, a model down for longer than its retries, or a provider
    switched on after the interview."""
    if not switched_on():
        return 0
    await set_transaction_tenant(session, tenant_id)
    waiting = await repository.without_feedback(
        session, tenant_id=tenant_id, now=now, quiet_since=now - QUIET, limit=SWEEP_BATCH
    )
    for row in waiting:
        await _say(session, FEEDBACK_DUE, row)
    return len(waiting)


# ---------------------------------------------------------------------------
# The employer
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class Feedback:
    status: str
    failure_reason: str | None
    interview: Any
    #: The questions, in order, with what was heard.
    answers: tuple[Any, ...] = ()
    review: Any | None = None

    @property
    def levels(self) -> list[tuple[str, str, str]]:
        """`(code, label, level)` across the answers that were rated."""
        return [
            (d.code, d.label, level_for([r["ratings"][d.code] for r in self._ratings]))
            for d in DIMENSIONS
        ]

    @property
    def _ratings(self) -> list[dict[str, Any]]:
        return list(self.review.ratings or []) if self.review is not None else []

    def answer_levels(self, code: str) -> list[tuple[str, str, str]]:
        rated = next((r["ratings"] for r in self._ratings if r["question_code"] == code), None)
        if rated is None:
            return []
        return [(d.code, d.label, level_for([rated[d.code]])) for d in DIMENSIONS]

    def comment(self, code: str) -> str | None:
        return next((r["comment"] for r in self._ratings if r["question_code"] == code), None)


def _status(row: Any, review: Any | None) -> str:
    if review is not None and review.status != REVIEW_PENDING:
        return str(review.status)
    if not covers_feedback(row.consent_version):
        return NOT_AGREED
    return REVIEW_PENDING if switched_on() else OFF


async def status_for(
    session: AsyncSession, row: Any | None, *, now: datetime | None = None
) -> str | None:
    """Where the feedback is, for the applicant's page. It says nothing about the
    applicant, so it is not an opening. None when there is none to speak of."""
    if row is None or row.state != SUBMITTED or why_not_playable(row, now=now or datetime.now(UTC)):
        return None
    return _status(row, await repository.review_of(session, interview_id=row.id))


async def for_employer(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    application_id: uuid.UUID,
    request_id: str | None = None,
    now: datetime | None = None,
) -> Feedback:
    """The same doors as the recordings (`recordings.for_employer`): another
    organisation's is a 404, and an applicant held back by an integrity check is
    not shown. Reading finished feedback is written down as an opening."""
    application = await applications_service.for_ai_interview(
        session, ctx=ctx, application_id=application_id
    )
    row = await repository.latest_for_application(session, application_id=application.id)
    if row is None:
        raise InterviewNotFoundError()
    if reason := why_not_playable(row, now=now or datetime.now(UTC)):
        raise FeedbackUnavailableError(params={"reason": reason})
    if not await discovery_service.is_candidate_visible(session, candidate_id=row.candidate_id):
        raise FeedbackUnavailableError(params={"reason": "APPLICANT_UNAVAILABLE"})
    review = await repository.review_of(session, interview_id=row.id)
    status = _status(row, review)
    if status != REVIEW_READY:
        reason = review.failure_reason if review is not None and status == REVIEW_FAILED else None
        return Feedback(status=status, failure_reason=reason, interview=row)
    await audit_event(
        session,
        action=AuditAction.AI_INTERVIEW_FEEDBACK_OPENED,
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
    answers = await repository.answers(session, interview_id=row.id)
    return Feedback(
        status=status, failure_reason=None, interview=row, answers=tuple(answers), review=review
    )
