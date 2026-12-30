"""ai_interviews - request and response schemas.

Two readers, kept apart. **The student's schemas never carry who else was
invited, how many seats there are, or that a question is the employer's own.**
**The employer's never carry a score, a mark or a verdict**: they watch, and read
feedback in words.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field

from app.core.schemas import ApiSchema
from app.modules.ai_interviews.domain import MAX_PRIORITY, MAX_SUGGESTED, Kind
from app.modules.interview.domain import MAX_PROMPT_CHARS

InterviewState = Literal["INVITED", "STARTED", "SUBMITTED", "DECLINED", "CANCELLED", "EXPIRED"]
CannotBuyReason = Literal["NOT_OFFERED", "NOT_VERIFIED", "APPLIES_ELSEWHERE", "JOB_CLOSED"]
FeedbackStatus = Literal["READY", "PENDING", "FAILED", "NOT_AGREED", "OFF"]
EvidenceLevel = Literal["STRONG", "DEVELOPING", "FOCUS_AREA"]
CannotInviteReason = Literal[
    "NOT_BOUGHT", "NOT_PASSED", "ALREADY_INVITED", "NO_SEATS", "JOB_CLOSED"
]


# ---------------------------------------------------------------------------
# The employer: the package and the questions
# ---------------------------------------------------------------------------
class SeatsSchema(ApiSchema):
    total: int
    used: int = Field(description="Interviews started or submitted.")
    reserved: int = Field(description="Invitations sent, not opened and not run out.")
    remaining: int


class KindSeats(SeatsSchema):
    kind: Kind


class PackageOffer(ApiSchema):
    kind: Kind
    seats: int
    price_minor: int = Field(description="Paise.")
    tax_inclusive: bool
    terms: list[str] = Field(description="Show these before payment. They are kept with it.")


class PriceListResponse(ApiSchema):
    offers: list[PackageOffer] = Field(description="Empty when interviews are not on sale.")


class EmployerQuestion(ApiSchema):
    text: str
    priority: bool = Field(description="Always asked. Otherwise an idea the AI may use.")


class JobInterviewResponse(ApiSchema):
    """Everything the job's *AI Interview* panel draws."""

    job_id: uuid.UUID
    can_buy: bool
    cannot_buy_reason: CannotBuyReason | None = None
    offers: list[PackageOffer]
    language: str | None
    seats: SeatsSchema | None = Field(
        description="Both kinds together. Null until a package is paid for."
    )
    seats_by_kind: list[KindSeats] = Field(description="Only the kinds that were bought.")
    questions: list[EmployerQuestion]
    questions_per_interview: int
    answer_seconds: int
    max_priority: int
    price_is_placeholder: bool


class PackageCheckoutRequest(ApiSchema):
    kind: Kind


class QuestionInput(ApiSchema):
    text: Annotated[str, Field(max_length=MAX_PROMPT_CHARS)]
    priority: bool = False


class SaveQuestionsRequest(ApiSchema):
    """The whole list, in the order they are asked. It replaces what was there
    and reaches only students who have not started."""

    questions: Annotated[list[QuestionInput], Field(max_length=MAX_PRIORITY + MAX_SUGGESTED)]
    language: str | None = Field(default=None, description="Left out, it stays as it is.")


# ---------------------------------------------------------------------------
# The employer: one applicant
# ---------------------------------------------------------------------------
class InterviewSummary(ApiSchema):
    id: uuid.UUID
    state: InterviewState
    offered_kind: Kind
    kind: Kind | None = Field(description="What the applicant chose. Null until they start.")
    invited_at: datetime
    expires_at: datetime
    started_at: datetime | None
    submitted_at: datetime | None
    ended_at: datetime | None

    @classmethod
    def of(cls, row: Any, state: str) -> InterviewSummary:
        """`state` apart from the row, which may not have caught up with the
        clock yet (`domain.state_now`)."""
        return cls(
            id=row.id,
            state=state,
            offered_kind=row.offered_kind,
            kind=row.kind,
            invited_at=row.invited_at,
            expires_at=row.expires_at,
            started_at=row.started_at,
            submitted_at=row.submitted_at,
            ended_at=row.ended_at,
        )


class InviteRequest(ApiSchema):
    kind: Kind = Field(description="Whose seat it uses. An applicant offered video may take audio.")


class InvitationResponse(InterviewSummary):
    seats: SeatsSchema | None = Field(description="Both kinds together.")
    seats_by_kind: list[KindSeats]


class ApplicantInterviewResponse(ApiSchema):
    """An application's interview, and whether the applicant can be invited."""

    interview: InterviewSummary | None
    can_invite: bool
    cannot_invite_reason: CannotInviteReason | None = Field(
        default=None, description="`NO_SEATS` only when neither kind has one left."
    )
    feedback_status: FeedbackStatus | None = Field(
        default=None, description="Null until the interview is finished, and once it is deleted."
    )
    seats: SeatsSchema | None = Field(description="Both kinds together.")
    seats_by_kind: list[KindSeats]


class Recording(ApiSchema):
    url: str = Field(description="Plays for `expires_in_seconds`. Not a download.")
    mime: str
    duration_ms: int


class RecordedQuestion(ApiSchema):
    index: int
    prompt: str
    priority: bool
    restarted: bool = Field(description="The page was closed on it and it was begun again.")
    recording: Recording | None = Field(description="Null for one that was not answered.")


class RecordingsResponse(ApiSchema):
    """What the employer watches. The AI feedback is its own request, because each
    is written down as an opening."""

    interview: InterviewSummary
    questions_total: int
    answered: int
    questions: list[RecordedQuestion]
    expires_in_seconds: int
    kept_until: datetime | None

    @classmethod
    def of(cls, playback: Any) -> RecordingsResponse:
        """From `recordings.Playback`, for the employer and for our staff."""
        row = playback.interview
        return cls(
            interview=InterviewSummary.of(row, row.state),
            questions_total=playback.questions_total,
            answered=playback.answered,
            questions=[
                RecordedQuestion(
                    index=a.index,
                    prompt=a.prompt,
                    priority=a.priority,
                    restarted=a.restarted,
                    recording=(
                        Recording(url=a.url, mime=a.mime, duration_ms=a.duration_ms)
                        if a.url is not None
                        else None
                    ),
                )
                for a in playback.answers
            ],
            expires_in_seconds=playback.expires_in_seconds,
            kept_until=row.recordings_delete_after,
        )


class FeedbackLevel(ApiSchema):
    code: str
    label: str
    level: EvidenceLevel = Field(description="How much of it the answers showed. Never a mark.")


class FeedbackArea(FeedbackLevel):
    observation: str
    questions: list[int] = Field(description="By `index`.")


class FeedbackPoint(ApiSchema):
    observation: str
    questions: list[int] = Field(description="By `index`.")


class FeedbackSkill(ApiSchema):
    name: str
    level: EvidenceLevel
    reasoning: str


class FeedbackStarPart(ApiSchema):
    name: Literal["Situation", "Task", "Action", "Result"]
    status: Literal["Present", "Partial", "Missing"]
    observation: str


class FeedbackAnswer(ApiSchema):
    index: int
    prompt: str
    priority: bool
    answered: bool
    transcript: str | None = Field(description="What we heard. Null when nothing could be heard.")
    comment: str | None = Field(description="Null, with all below it, for an answer not assessed.")
    levels: list[FeedbackLevel]
    evidence: str | None = Field(description="Their own words, exactly.")
    strength: str | None
    gap: str | None
    what_it_shows: str | None
    follow_up: str | None = Field(description="A question to ask them next.")
    star: list[FeedbackStarPart] = Field(description="Empty unless they told a story.")
    role_skills: list[FeedbackSkill]


class InterviewFeedbackResponse(ApiSchema):
    """AI feedback for the hiring team, in words. **No score, no verdict**, and
    nothing about how somebody spoke. It can be wrong: say so beside it."""

    status: FeedbackStatus
    failure_reason: (
        Literal["no_speech", "not_usable", "unavailable", "application_ended"] | None
    ) = None
    interview: InterviewSummary
    summary: str | None = None
    areas: list[FeedbackArea] = Field(default_factory=list)
    strengths: list[FeedbackPoint] = Field(default_factory=list)
    to_explore: list[FeedbackPoint] = Field(default_factory=list)
    answers: list[FeedbackAnswer] = Field(default_factory=list)
    kept_until: datetime | None

    @classmethod
    def of(cls, view: Any) -> InterviewFeedbackResponse:
        """From `reviews.Feedback`."""
        row = view.interview
        base: dict[str, Any] = {
            "status": view.status,
            "failure_reason": view.failure_reason,
            "interview": InterviewSummary.of(row, row.state),
            "kept_until": row.recordings_delete_after,
        }
        if view.review is None:
            return cls(**base)
        written, heard = view.review.feedback, view.review.heard
        numbers = {f"Q{a.question_index + 1}": a.question_index for a in view.answers}

        def point(item: dict[str, Any]) -> dict[str, Any]:
            questions = sorted(numbers[code] for code in set(item["question_codes"]))
            return {"observation": item["observation"], "questions": questions}

        notes = {item["question_code"]: item for item in written["answers"]}
        answers = []
        for a in view.answers:
            code = f"Q{a.question_index + 1}"
            note = notes.get(code, {})
            star = note.get("star") or {}
            answers.append(
                FeedbackAnswer(
                    index=a.question_index,
                    prompt=a.prompt,
                    priority=a.priority,
                    answered=a.state == "STORED",
                    transcript=heard.get(str(a.question_index)) or None,
                    comment=view.comment(code),
                    levels=[
                        FeedbackLevel(code=c, label=label, level=level)
                        for c, label, level in view.answer_levels(code)
                    ],
                    star=[
                        FeedbackStarPart(name=name.capitalize(), **star[name])
                        for name in ("situation", "task", "action", "result")
                        if name in star
                    ],
                    role_skills=note.get("role_skills", []),
                    **{
                        name: note.get(name)
                        for name in ("evidence", "strength", "gap", "what_it_shows", "follow_up")
                    },
                )
            )
        return cls(
            **base,
            summary=written["summary"],
            areas=[
                FeedbackArea(code=c, label=label, level=level, **point(written["dimensions"][c]))
                for c, label, level in view.levels
            ],
            strengths=[point(item) for item in written["strengths"]],
            to_explore=[point(item) for item in written["to_explore"]],
            answers=answers,
        )


# ---------------------------------------------------------------------------
# The student
# ---------------------------------------------------------------------------
class MyInterviewSummary(ApiSchema):
    id: uuid.UUID
    state: InterviewState
    offered_kind: Kind
    kind: Kind | None
    job_id: uuid.UUID
    job_title: str | None
    employer_name: str | None
    employer_logo_url: str | None = None
    invited_at: datetime
    expires_at: datetime
    finish_by: datetime | None = Field(description="Set once started: a day to finish it.")
    submitted_at: datetime | None


class ConsentSchema(ApiSchema):
    """Draw the statements, and one tick box for each confirmation."""

    kind: Kind
    version: str
    statements: list[str]
    confirmations: list[str]


class AskedQuestion(ApiSchema):
    index: int
    prompt: str
    state: Literal["ASKED", "RECORDED", "STORED"]


class MyInterviewResponse(MyInterviewSummary):
    consents: list[ConsentSchema] = Field(description="One for each way it can be answered.")
    questions_total: int
    answer_seconds: int
    read_seconds: int
    finish_hours: int = Field(description="How long there is to finish once started.")
    can_continue: bool
    questions: list[AskedQuestion]
    resume_at: int | None = Field(
        description="The first question not safely stored. Null when all asked so far are: ask "
        "for the next one."
    )


class MyInterviewList(ApiSchema):
    items: list[MyInterviewSummary]


class StartInterviewRequest(ApiSchema):
    kind: Kind
    consent_version: Annotated[str, Field(min_length=1, max_length=64)] = Field(
        description="The version of the consent that was shown and agreed to."
    )


class RecordingUpload(ApiSchema):
    url: str = Field(description="PUT the recording here.")
    expires_in_seconds: int
    max_bytes: int
    max_duration_ms: int
    accepted_types: list[str]


class ConfirmRecordingRequest(ApiSchema):
    duration_ms: Annotated[int, Field(ge=0, le=3_600_000)]


class SpokenQuestion(ApiSchema):
    url: str
    expires_in_seconds: int
    mime: str
