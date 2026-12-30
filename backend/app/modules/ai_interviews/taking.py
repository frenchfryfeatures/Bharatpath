"""ai_interviews - the student's side: the invitation, the consent, six answers.

Every read and write runs with the student's own binding (`app.user_id`), so row
security answers for whose interview it is, and somebody else's is a 404.

**Never behind the student's subscription**: the employer has paid.

An answer has three steps because a video takes a while to upload: ASKED (on
screen), RECORDED (finished, uploading behind the next question), STORED (safe).
Only STORED is final. Closing the page before that brings back the same question
with all its time again, and the employer sees that it was restarted.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.db import connection_given_back
from app.core.logging import get_logger
from app.core.outbox import emit
from app.core.tenant import TenantContext
from app.modules.ai_interviews import copy, repository, reviews
from app.modules.ai_interviews.domain import (
    FINISH_HOURS,
    KEEP_AT_MOST_DAYS,
    KIND_VIDEO,
    MAX_ANSWER_MS,
    OPEN_INVITATION,
    QUESTIONS,
    SOURCE_AI,
    SOURCE_EMPLOYER,
    STARTED,
    SUBMITTED,
    kind_allowed,
    max_bytes,
    question_audio_key,
    question_plan,
    recording_key,
    recording_refusal,
    state_now,
    stored_mime,
)
from app.modules.ai_interviews.errors import (
    AnswerAlreadyStoredError,
    AnswerNotUploadedError,
    ConsentChangedError,
    InterviewNotFoundError,
    KindNotOfferedError,
    NotOpenError,
    QuestionNotAskedError,
    RecordingRejectedError,
)
from app.modules.ai_interviews.events import DECLINED
from app.modules.ai_interviews.events import SUBMITTED as SUBMITTED_EVENT
from app.modules.ai_interviews.service import event_payload
from app.modules.ai_interviews.sound import sound_of
from app.modules.applications import service as applications_service
from app.modules.candidate import interview_view
from app.modules.identity import service as identity_service
from app.modules.interview import service as interview_service
from app.modules.interview.domain import (
    ACCEPTED_AUDIO_TYPES,
    MAX_RESUME_CHARS_FOR_QUESTIONS,
    redact_contacts,
)
from app.modules.interview.evaluation import EvaluationUnavailableError, get_transcription_provider
from app.modules.interview.questions import (
    AskedInThisSession,
    JobForInterview,
    QuestionContext,
    draft_question,
    get_employer_question_provider,
)
from app.modules.interview.speech import get_speech_provider
from app.modules.jobs import service as jobs_service
from app.settings import get_settings

logger = get_logger(__name__)

#: Enough of a file to know what it is.
_SNIFF_BYTES: Final = 64
#: What a student waits, at most, for the last answers to be turned into text
#: before the next question is written without them (as in a practice interview).
HEARING_SECONDS: Final = 20.0

#: Somebody else's company, when its name cannot be read. Never blank.
_THE_EMPLOYER: Final = "the employer"


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class MyInterview:
    interview: Any
    state: str
    job_title: str | None
    employer_name: str | None
    employer_logo_url: str | None


@dataclass(frozen=True, slots=True)
class MyInterviewDetail:
    summary: MyInterview
    consents: tuple[copy.Consent, ...]
    answers: tuple[Any, ...]
    can_continue: bool
    resume_at: int | None


async def _named(
    session: AsyncSession, *, ctx: TenantContext, interviews: list[Any], now: datetime
) -> list[MyInterview]:
    jobs = await jobs_service.jobs_for_candidate(
        session, ctx=ctx, job_ids=list({i.job_id for i in interviews})
    )
    out = []
    for row in interviews:
        job = jobs.get(row.job_id) or jobs_service.CandidateJobRef()
        out.append(
            MyInterview(
                interview=row,
                state=state_now(row.state, expires_at=row.expires_at, now=now),
                job_title=job.title,
                employer_name=job.employer_name,
                employer_logo_url=job.employer_logo_url,
            )
        )
    return out


async def list_mine(
    session: AsyncSession, *, ctx: TenantContext, now: datetime | None = None
) -> list[MyInterview]:
    candidate_id = await jobs_service.bind_candidate(session, ctx)
    interviews = await repository.mine(session, candidate_id=candidate_id)
    return await _named(session, ctx=ctx, interviews=interviews, now=_now(now))


async def _get(
    session: AsyncSession, *, ctx: TenantContext, interview_id: uuid.UUID, for_update: bool = False
) -> Any:
    candidate_id = await jobs_service.bind_candidate(session, ctx)
    row = await repository.get_mine(
        session, interview_id=interview_id, candidate_id=candidate_id, for_update=for_update
    )
    if row is None:
        raise InterviewNotFoundError()
    return row


async def _why_closed(
    session: AsyncSession, *, ctx: TenantContext, row: Any, now: datetime
) -> str | None:
    """Why a question cannot be answered now, or None."""
    state = state_now(row.state, expires_at=row.expires_at, now=now)
    if state != STARTED:
        return state
    if row.finish_by is not None and row.finish_by <= now:
        return "TIME_UP"
    if await applications_service.is_closed_for_me(
        session, ctx=ctx, application_id=row.application_id
    ):
        return "APPLICATION_CLOSED"
    return None


async def _open(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    now: datetime,
    for_update: bool = False,
) -> Any:
    row = await _get(session, ctx=ctx, interview_id=interview_id, for_update=for_update)
    closed = await _why_closed(session, ctx=ctx, row=row, now=now)
    if closed is not None:
        raise NotOpenError(params={"state": closed})
    return row


async def detail(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    now: datetime | None = None,
) -> MyInterviewDetail:
    now = _now(now)
    row = await _get(session, ctx=ctx, interview_id=interview_id)
    summary = (await _named(session, ctx=ctx, interviews=[row], now=now))[0]
    answers = tuple(await repository.answers(session, interview_id=row.id))
    can_continue = await _why_closed(session, ctx=ctx, row=row, now=now) is None
    return MyInterviewDetail(
        summary=summary,
        consents=copy.consents(
            offered=row.offered_kind, company=summary.employer_name or _THE_EMPLOYER
        ),
        answers=answers,
        can_continue=can_continue,
        resume_at=(
            next((a.question_index for a in answers if a.state != "STORED"), None)
            if can_continue
            else None
        ),
    )


# ---------------------------------------------------------------------------
# Answering the invitation
# ---------------------------------------------------------------------------
async def decline(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    now: datetime | None = None,
) -> None:
    now = _now(now)
    row = await _get(session, ctx=ctx, interview_id=interview_id, for_update=True)
    state = state_now(row.state, expires_at=row.expires_at, now=now)
    if state == "DECLINED":
        return
    if state != OPEN_INVITATION:
        raise NotOpenError(params={"state": state})
    await repository.save(session, interview=row, state="DECLINED", ended_at=now)
    await emit(
        session,
        event_type=DECLINED,
        aggregate_type="ai_interview",
        aggregate_id=row.id,
        payload=event_payload(row),
    )


async def start(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    kind: str,
    consent_version: str,
    now: datetime | None = None,
) -> None:
    """The consent, and the clock. Uses the seat. The employer's questions are
    copied now, so an edit never reaches somebody part way through."""
    now = _now(now)
    row = await _get(session, ctx=ctx, interview_id=interview_id, for_update=True)
    state = state_now(row.state, expires_at=row.expires_at, now=now)
    if state == STARTED:
        return
    if state != OPEN_INVITATION:
        raise NotOpenError(params={"state": state})
    if not kind_allowed(offered=row.offered_kind, chosen=kind):
        raise KindNotOfferedError(params={"kind": row.offered_kind})
    if consent_version != copy.consent_version(kind):
        raise ConsentChangedError()
    language, questions = await repository.employer_questions(session, interview_id=row.id)
    await repository.save(
        session,
        interview=row,
        state=STARTED,
        kind=kind,
        language=language,
        plan={
            "places": list(question_plan([q["text"] for q in questions if q["priority"]])),
            "ideas": [q["text"] for q in questions if not q["priority"]],
        },
        consent_version=consent_version,
        consented_at=now,
        started_at=now,
        finish_by=now + timedelta(hours=FINISH_HOURS),
        recordings_delete_after=now + timedelta(days=KEEP_AT_MOST_DAYS),
    )
    logger.info("ai_interview_started", interview_id=str(row.id), kind=kind)


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------
def _bucket() -> str:
    return get_settings().s3_bucket_employer_interviews


def _recording_key(row: Any, index: int) -> str:
    return recording_key(candidate_id=row.candidate_id, interview_id=row.id, question_index=index)


async def _hear(
    session: AsyncSession, *, ctx: TenantContext, row: Any, answers: list[Any], now: datetime
) -> None:
    """Turn stored answers into text, newest first, so the next question can
    follow them up. **Best effort**: one that fails or is slow is simply not
    heard, and the interview goes on. `row` and `answers` are only read: no
    database connection is held while listening."""
    transcriber = get_transcription_provider()
    if transcriber.name == "none":
        return
    give_up_at = asyncio.get_running_loop().time() + HEARING_SECONDS
    for answer in sorted(answers, key=lambda a: a.question_index, reverse=True):
        if answer.state != "STORED" or answer.heard_at is not None:
            continue
        try:
            # The time limit is inside: it ends as an ordinary failure there, and
            # the connection comes back knowing who is asking.
            async with connection_given_back(session), asyncio.timeout_at(give_up_at):
                sound = await sound_of(
                    bucket=_bucket(),
                    key=_recording_key(row, answer.question_index),
                    mime=answer.mime,
                )
                if sound is None:
                    continue
                audio, mime = sound
                heard = await transcriber.transcribe(audio=audio, mime=mime)
        except TimeoutError:
            logger.warning("ai_interview_answer_too_slow", index=answer.question_index)
            return
        except (EvaluationUnavailableError, storage.ObjectTooLargeError):
            logger.warning("ai_interview_answer_not_heard", index=answer.question_index)
            continue
        # Withdrawn while we listened, and nothing of it may be written down.
        await _open(session, ctx=ctx, interview_id=row.id, now=now, for_update=True)
        kept = await repository.lock_answer(
            session, interview_id=row.id, question_index=answer.question_index
        )
        if kept is not None:
            await repository.save_answer(
                session, answer=kept, transcript=heard.text[:20_000] or None, heard_at=now
            )


async def _context(
    session: AsyncSession, *, ctx: TenantContext, row: Any, answers: list[Any]
) -> QuestionContext:
    contact = (await identity_service.contacts(session, user_ids=[row.candidate_id])).get(
        row.candidate_id
    )
    known = (contact.phone, contact.email) if contact is not None else ()
    job = await jobs_service.job_to_interview_for(session, ctx=ctx, job_id=row.job_id)
    return QuestionContext(
        session_number=1,
        index=len(answers),
        total=QUESTIONS,
        language=row.language or "en",
        resume_text=await interview_service.resume_for_questions(
            session, user_id=row.candidate_id, known=known
        ),
        onboarding=await interview_view.interview_details(session, user_id=row.candidate_id),
        earlier_questions=tuple(p for p in row.plan["places"] if p is not None),
        this_session=tuple(AskedInThisSession(a.prompt, a.transcript) for a in answers),
        job=JobForInterview(
            title=job.title,
            description=redact_contacts(job.description)[:MAX_RESUME_CHARS_FOR_QUESTIONS],
            responsibilities=job.responsibilities,
            requirements=job.requirements,
            ideas=tuple(row.plan["ideas"]),
        ),
    )


async def _next_place(
    session: AsyncSession, *, ctx: TenantContext, interview_id: uuid.UUID, now: datetime
) -> tuple[Any, list[Any]] | None:
    """The interview and what it has asked, when it is time to ask another.
    What it answers stays true until the next wait."""
    row = await _open(session, ctx=ctx, interview_id=interview_id, now=now)
    # Not the row's own lock: an answer may finish uploading while this writes.
    await repository.lock_interview(session, interview_id=row.id, purpose="next")
    answers = await repository.answers(session, interview_id=row.id)
    if len(answers) == QUESTIONS or any(a.state == "ASKED" for a in answers):
        return None
    return row, answers


async def next_question(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    now: datetime | None = None,
) -> None:
    """Ask the next question: the employer's own, or one written now.

    Nothing changes while the last question is still unanswered, so asking twice
    is safe. It waits for the last answer to be *recorded*, not uploaded: a
    slow connection never leaves somebody looking at an empty screen."""
    now = _now(now)
    look = partial(_next_place, session, ctx=ctx, interview_id=interview_id, now=now)
    place = await look()
    if place is None:
        return
    row, answers = place
    index = len(answers)
    prompt: str | None = row.plan["places"][index]
    if prompt is not None:
        await repository.insert_answer(
            session,
            interview_id=row.id,
            tenant_id=row.tenant_id,
            candidate_id=row.candidate_id,
            question_index=index,
            prompt=prompt,
            source=SOURCE_EMPLOYER,
            priority=True,
        )
        return
    provider = get_employer_question_provider()
    async with interview_service.one_request_pays(
        session, user_id=row.candidate_id, what="employer-question"
    ):
        place = await look()
        if place is None or len(place[1]) != index:
            return
        await _hear(session, ctx=ctx, row=place[0], answers=place[1], now=now)
        place = await look()
        if place is None or len(place[1]) != index:
            return
        row, answers = place
        context = await _context(session, ctx=ctx, row=row, answers=answers)
        async with connection_given_back(session):
            drafted = await draft_question(
                provider,
                context=context,
                already_asked=[
                    *context.earlier_questions,
                    *(q.prompt for q in context.this_session),
                ],
            )
        # The model was waited for without the lock, so it is looked at again.
        place = await look()
        if place is None or len(place[1]) != index:
            return
        row, _ = place
        await repository.insert_answer(
            session,
            interview_id=row.id,
            tenant_id=row.tenant_id,
            candidate_id=row.candidate_id,
            question_index=index,
            prompt=drafted.prompt,
            source=SOURCE_AI,
            priority=False,
            model_id=provider.model_id,
            prompt_version=provider.prompt_version,
        )
        logger.info("ai_interview_question_written", index=index, kind=drafted.kind)


async def question_audio(
    session: AsyncSession, *, ctx: TenantContext, interview_id: uuid.UUID, question_index: int
) -> interview_service.QuestionAudio:
    """The question read aloud by the same interviewer as a practice interview,
    spoken once and kept."""
    row = await _get(session, ctx=ctx, interview_id=interview_id)
    answers = await repository.answers(session, interview_id=row.id)
    asked = next((a for a in answers if a.question_index == question_index), None)
    if asked is None or row.recordings_deleted_at is not None:
        raise QuestionNotAskedError()
    return await interview_service.spoken(
        session,
        user_id=row.candidate_id,
        bucket=_bucket(),
        key=question_audio_key(
            candidate_id=row.candidate_id, interview_id=row.id, question_index=question_index
        ),
        text=asked.prompt,
        language=row.language or "en",
        speaker=get_speech_provider(),
        ttl=get_settings().presigned_url_ttl_seconds,
    )


# ---------------------------------------------------------------------------
# Answers
# ---------------------------------------------------------------------------
async def _unanswered(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    question_index: int,
    now: datetime,
) -> tuple[Any, Any]:
    row = await _open(session, ctx=ctx, interview_id=interview_id, now=now)
    answer = await repository.lock_answer(
        session, interview_id=row.id, question_index=question_index
    )
    if answer is None:
        raise QuestionNotAskedError()
    if answer.state == "STORED":
        raise AnswerAlreadyStoredError()
    return row, answer


async def begin(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    question_index: int,
    now: datetime | None = None,
) -> None:
    """Recording has started. More than once means the page was closed on it."""
    _, answer = await _unanswered(
        session, ctx=ctx, interview_id=interview_id, question_index=question_index, now=_now(now)
    )
    await repository.save_answer(
        session, answer=answer, state="ASKED", times_begun=answer.times_begun + 1
    )


async def recorded(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    question_index: int,
    now: datetime | None = None,
) -> None:
    """Recording has finished; the next question may be asked."""
    _, answer = await _unanswered(
        session, ctx=ctx, interview_id=interview_id, question_index=question_index, now=_now(now)
    )
    await repository.save_answer(session, answer=answer, state="RECORDED")


@dataclass(frozen=True, slots=True)
class UploadTicket:
    url: str
    expires_in_seconds: int
    max_bytes: int
    max_duration_ms: int
    accepted_types: tuple[str, ...]


async def upload(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    question_index: int,
    now: datetime | None = None,
) -> UploadTicket:
    """Where to send the recording. Asking again is how a dropped upload is
    retried: the page still holds the recording."""
    row, _ = await _unanswered(
        session, ctx=ctx, interview_id=interview_id, question_index=question_index, now=_now(now)
    )
    ttl = get_settings().presigned_url_ttl_seconds
    return UploadTicket(
        url=await storage.presign_put(
            bucket=_bucket(),
            key=storage.incoming_key(_recording_key(row, question_index)),
            expires_in=ttl,
        ),
        expires_in_seconds=ttl,
        max_bytes=max_bytes(row.kind),
        max_duration_ms=MAX_ANSWER_MS,
        accepted_types=(
            ("video/webm", "video/mp4") if row.kind == KIND_VIDEO else ACCEPTED_AUDIO_TYPES
        ),
    )


async def store(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    interview_id: uuid.UUID,
    question_index: int,
    duration_ms: int,
    now: datetime | None = None,
) -> None:
    """Judge what arrived, then keep it. The sixth submits the interview, so
    nobody loses one by closing the page before a last button. Repeating a
    confirm that went through changes nothing."""
    now = _now(now)
    # The interview's lock first: the last two answers may land together, and
    # one of them has to be the sixth.
    row = await _get(session, ctx=ctx, interview_id=interview_id, for_update=True)
    answer = await repository.lock_answer(
        session, interview_id=row.id, question_index=question_index
    )
    if answer is None:
        raise QuestionNotAskedError()
    if answer.state == "STORED":
        return
    closed = await _why_closed(session, ctx=ctx, row=row, now=now)
    if closed is not None:
        raise NotOpenError(params={"state": closed})

    bucket, key = _bucket(), _recording_key(row, question_index)
    size_bytes = await storage.take_upload(bucket=bucket, key=key, max_bytes=max_bytes(row.kind))
    if size_bytes is None:
        raise AnswerNotUploadedError()
    head = await storage.read_head_bytes(bucket=bucket, key=key, count=_SNIFF_BYTES)
    refusal = recording_refusal(
        kind=row.kind, head=head, size_bytes=size_bytes, duration_ms=duration_ms
    )
    if refusal is not None:
        await storage.delete_object(bucket=bucket, key=key)
        logger.info("ai_interview_recording_refused", reason=refusal)
        raise RecordingRejectedError(code=refusal)
    await repository.save_answer(
        session,
        answer=answer,
        state="STORED",
        mime=stored_mime(kind=row.kind, head=head),
        size_bytes=size_bytes,
        duration_ms=duration_ms,
        stored_at=now,
    )
    answers = await repository.answers(session, interview_id=row.id)
    if len(answers) == QUESTIONS and all(a.state == "STORED" for a in answers):
        await submit(session, row=row, now=now)


async def submit(session: AsyncSession, *, row: Any, now: datetime, tell: bool = True) -> None:
    """Hand it to the employer. What was heard helped to write the questions; it is
    kept only for the feedback the student was told of, which takes it over
    (`reviews.write`), and is otherwise forgotten. `tell` is off when the employer
    has already decided about the applicant."""
    answers = await repository.answers(session, interview_id=row.id)
    await repository.save(session, interview=row, state=SUBMITTED, submitted_at=now)
    if not (tell and reviews.is_wanted(row)):
        await repository.forget_what_was_heard(session, interview_id=row.id)
    if tell:
        await emit(
            session,
            event_type=SUBMITTED_EVENT,
            aggregate_type="ai_interview",
            aggregate_id=row.id,
            payload=event_payload(row, answered=str(sum(a.state == "STORED" for a in answers))),
        )
    logger.info("ai_interview_submitted", interview_id=str(row.id))
