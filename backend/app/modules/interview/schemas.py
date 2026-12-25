"""interview - Pydantic request/response DTOs

Audio sessions, chunk upload, evaluation, +20/session.

Separate Create / Update / Read schemas. ORM models are never exposed
directly - the schema IS the API contract, and for several modules it is also
where an invariant is enforced structurally.

**No field says how many points a session is worth, or earned** (R11, and the
"points for sale" reading `courses/schemas.py` warns about). The one thing the
candidate is told about the score is `will_increase_score`, a yes or no, and
that is required: without it a fourth session is a refund request.

**The camera (a video interview, 2026-12-23) appears in three places only**: the
consent, the photo upload links, and `on_camera` in the report, which is words.
Nothing carries an image back, a number about the student, or anything asking
their age: "I am 18 or older" is a line in the consent wording, and agreeing is
sending back its version. The device check still has no camera field.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, field_validator

from app.core.schemas import ApiSchema
from app.modules.interview.coaching import Coaching
from app.modules.interview.visual_domain import (
    MAX_PHOTO_BYTES,
    MAX_PHOTOS_PER_ANSWER,
    MIN_PHOTO_BYTES,
)


class _Base(ApiSchema):
    """Every schema in this module. `ApiSchema` strips the control
    characters Postgres cannot store -- see `app/core/schemas.py`."""


class DeviceCheckRequest(_Base):
    """What the app measured. The server decides whether it passes."""

    mic_ok: bool
    audio_out_ok: bool
    probe_id: uuid.UUID | None = None
    upload_elapsed_ms: int | None = Field(default=None, ge=1, le=300_000)
    storage_mb: int | None = Field(default=None, ge=0, le=100_000_000)
    quiet_env_ok: bool


class DeviceProbeResponse(_Base):
    id: uuid.UUID
    url: str
    size_bytes: int


class DeviceCheckResponse(_Base):
    id: uuid.UUID
    passed: bool
    failures: list[str] = Field(description="Codes to render; empty when passed.")
    rule_version: str
    checked_at: datetime
    valid_until: datetime | None = Field(
        description="A passed check allows checkout and starting a session until then."
    )


InterviewLanguage = Literal["en", "hi", "hi-Latn"]


class VideoOfferSchema(_Base):
    price_minor: int = Field(ge=0, description="Paise. More than an audio interview.")


class FinishEarlyRequest(_Base):
    expected_saved: int = Field(ge=0)


class AgreementRequest(_Base):
    kind: Literal["AUDIO_PRIVACY", "VIDEO_PRIVACY", "VIDEO_RECORDING", "SCORE_NOTICE"]
    version: str = Field(min_length=1, max_length=64)
    accepted: bool = Field(strict=True, description="All required boxes for this agreement.")

    @field_validator("accepted")
    @classmethod
    def must_accept(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Explicit acceptance is required")
        return value


class OfferResponse(_Base):
    agreements: dict[str, str]
    open_session_mode: str | None = None
    answers_saved: int = Field(ge=0)
    questions_total: int = Field(gt=0)
    on_sale: bool
    price_minor: int | None = Field(default=None, ge=0, description="Paise.")
    currency: str = "INR"
    will_increase_score: bool = Field(
        description="False when this session cannot move the score. The app must "
        "say so before the payment screen and send the acknowledgement."
    )
    requires_acknowledgement: bool
    device_check_passed: bool = Field(description="A passed check that is still valid.")
    device_check_valid_until: datetime | None = None
    sessions_available: int = Field(
        ge=0, description="Audio interviews bought and not yet started."
    )
    open_session_id: uuid.UUID | None = Field(
        default=None, description="A session being recorded. Resume it."
    )
    video: VideoOfferSchema | None = Field(
        default=None, description="Absent while video interviews are not available."
    )
    video_sessions_available: int = Field(
        default=0,
        ge=0,
        description="Video interviews bought and not yet started, whether or not video is "
        "available now. Each can be used for an audio interview with `use_video_purchase`.",
    )
    language: InterviewLanguage = Field(
        description="What to select first when asking which language to be interviewed in: "
        "the one they chose last time, else their account's."
    )


InterviewMode = Literal["AUDIO", "VIDEO"]
_CONSENT_VERSION = Field(
    default=None,
    max_length=64,
    description="VIDEO only: the `version` of the wording the student agreed to, every "
    "confirmation ticked. 409 `interview_video_consent_required` when it is missing or old.",
)


class InterviewCheckoutRequest(_Base):
    mode: InterviewMode = "AUDIO"
    consent_version: str | None = _CONSENT_VERSION
    acknowledge_no_score_increase: bool = Field(
        default=False,
        description="The candidate confirmed that this session will not increase "
        "their score. Required when `will_increase_score` is false.",
    )


class VideoConsentResponse(_Base):
    """The words to show before a video interview, exactly as they are."""

    version: str
    statements: list[str]
    confirmations: list[str] = Field(description="One tick box each, none ticked for them.")


class StartSessionRequest(_Base):
    mode: InterviewMode = "AUDIO"
    consent_version: str | None = _CONSENT_VERSION
    use_video_purchase: bool = Field(
        default=False,
        description="Hold an audio interview on a video one already bought. Asked of the "
        "student first: it costs more, and nothing is refunded.",
    )
    language: InterviewLanguage | None = Field(
        default=None,
        description="What the questions are asked and read aloud in. `hi-Latn` is Hinglish, "
        "written in English letters. The account's language when left out. Answers may be in "
        "any language.",
    )


class QuestionSchema(_Base):
    index: int = Field(ge=0)
    code: str
    key: str | None = Field(
        description="Translation key of a bank question; `prompt` is the English fallback. "
        "None for a question written for this candidate, which is already in their language."
    )
    prompt: str
    audio_offered: bool = Field(
        description="Whether this question is eligible for interviewer audio."
    )
    preparation_seconds: int
    answer_seconds: int
    looking_for: str | None = Field(
        default=None,
        description="What a good answer contains. Present only once this answer is "
        "stored: shown first, it turns the exercise into reading aloud.",
    )


class QuestionAudioResponse(_Base):
    """One question read aloud (2026-10-16). `url` is a presigned GET that
    expires: ask again for a fresh one rather than storing it."""

    url: str
    expires_in_seconds: int
    mime: str = Field(description="`audio/mpeg` from the real provider.")


class AnswerSchema(_Base):
    question_index: int = Field(ge=0)
    upload_state: Literal["PENDING", "UPLOADING", "STORED", "FAILED"]
    duration_ms: int | None = None
    uploaded_at: datetime | None = None


class SessionSummary(_Base):
    id: uuid.UUID
    session_number: int
    mode: InterviewMode = "AUDIO"
    state: Literal["CREATED", "IN_PROGRESS", "COMPLETED", "EVALUATED", "ABANDONED", "FAILED"]
    question_set_code: str
    created_at: datetime
    completed_at: datetime | None = None


class CameraSchema(_Base):
    """How the app uses the camera while an answer is being recorded."""

    photo_interval_seconds: int
    max_photos: int = Field(description="Per answer.")
    max_photo_bytes: int


class SessionResponse(SessionSummary):
    """The answer manifest: one entry per question, whatever its state, so a
    client recovering from a crash can see exactly which answers to resend."""

    question_set_title: str
    question_set_version: str
    language: str = Field(
        description="What the questions are asked and read aloud in, as a BCP 47 code."
    )
    started_at: datetime | None = None
    questions_total: int = Field(
        description="How many questions the session will ask. `questions` holds those asked "
        "so far: all of them for a bank session, one more after each answer for a session "
        "whose questions are written for the candidate (`question_set_code` ADAPTIVE)."
    )
    questions: list[QuestionSchema]
    answers: list[AnswerSchema]
    camera: CameraSchema | None = Field(
        default=None,
        description="Absent for an audio interview, and once the student has turned the "
        "camera off.",
    )


class AnswerUploadResponse(_Base):
    """Where to PUT one answer. **No key**: it is derived server-side."""

    url: str
    method: Literal["PUT"] = "PUT"
    expires_in_seconds: int
    max_bytes: int = Field(description="Checked on the stored object, not trusted to the PUT.")
    max_duration_ms: int
    accepted_types: list[str]


class PhotoUploadRequest(_Base):
    sizes: list[Annotated[int, Field(ge=MIN_PHOTO_BYTES, le=MAX_PHOTO_BYTES)]] = Field(
        min_length=1,
        max_length=MAX_PHOTOS_PER_ANSWER,
        description="Each photo's exact size in bytes, in the order they were taken.",
    )


class PhotoUploadResponse(_Base):
    """Where to PUT each photo. **No key**: it is derived server-side."""

    urls: list[str] = Field(
        description="One per photo, in order. Empty when this answer's photos are already in."
    )
    method: Literal["PUT"] = "PUT"
    expires_in_seconds: int


class CompletePhotosRequest(_Base):
    camera_off_seconds: int = Field(
        default=0,
        ge=0,
        le=3600,
        description="How long the camera was stopped or covered while this answer was recorded.",
    )


class LiveTipSchema(_Base):
    code: str = Field(description="Say each code once in an interview.")
    text: str


class LiveTipsResponse(_Base):
    """What the review saw in the newest answer it has finished, most useful
    first. Never more than three, and usually none."""

    tips: list[LiveTipSchema]


class CompleteAnswerRequest(_Base):
    duration_ms: int = Field(ge=0, le=3_600_000)


class AnswerResponse(AnswerSchema):
    looking_for: str | None = None


class DimensionFeedbackSchema(_Base):
    code: str
    key: str = Field(description="Translation key. `label` is the English fallback.")
    label: str
    level: Literal["STRONG", "DEVELOPING", "FOCUS_AREA"] = Field(
        description="In words, deliberately. No number about the candidate is shown."
    )
    what_good_looks_like: str


class QuestionFeedbackSchema(_Base):
    index: int = Field(ge=0)
    code: str
    prompt: str
    looking_for: str
    transcript: str = Field(description="What the speech model heard. Empty when nothing was.")
    spoken: bool
    comment: str | None = None
    levels: dict[str, str] = Field(default_factory=dict)


class CameraIssueSchema(_Base):
    frequency: str
    code: str
    seen: str = Field(description="What was seen, and in which questions.")
    why: str
    fix: str
    question_indexes: list[int]
    example: str | None = Field(
        default=None, description="A few words about the room or an object. Never the person."
    )


class CameraAreaSchema(_Base):
    evidence: str
    practice: str
    code: str
    label: str
    level: Literal["STRONG", "DEVELOPING", "FOCUS_AREA"] | None = Field(
        description="Null when there was too little to go on."
    )
    issues: list[CameraIssueSchema]


class CameraNoticeSchema(_Base):
    code: str
    text: str
    question_indexes: list[int]


class OnCameraSchema(_Base):
    """What the photos of a video interview showed, for the student alone.

    PENDING while photos are arriving or being reviewed: poll. NOT_ENOUGH when
    too few could be used, FAILED when none could be reviewed, REMOVED when the
    student turned the camera off. None of these delays the answer feedback.
    """

    status: Literal["PENDING", "READY", "NOT_ENOUGH", "FAILED", "REMOVED"]
    photos_reviewed: int = 0
    simulated: bool = False
    top_fix: str | None = Field(default=None, description="The one thing to change first.")
    areas: list[CameraAreaSchema] = Field(default_factory=list)
    noticed: list[CameraNoticeSchema] = Field(
        default_factory=list, description="Observations, not verdicts. Nobody else sees them."
    )


class InterviewReportResponse(_Base):
    """Feedback on one completed session.

    **Nothing here moves or describes the score.** The session's contribution
    was fixed when it was completed, whatever this says. PENDING until an
    evaluator has run; FAILED with `failure_reason` (`no_speech`,
    `evaluation_invalid`) when it could not produce feedback.
    """

    session_id: uuid.UUID
    status: Literal["PENDING", "READY", "FAILED"]
    failure_reason: str | None = None
    evaluated_at: datetime | None = None
    report_version: str | None = None
    coaching: Coaching | None = None
    dimensions: list[DimensionFeedbackSchema] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list, description="Dimension codes.")
    focus_areas: list[str] = Field(default_factory=list, description="Dimension codes.")
    questions: list[QuestionFeedbackSchema] = Field(default_factory=list)
    on_camera: OnCameraSchema | None = Field(
        default=None, description="Absent for an audio interview."
    )


class SessionHistoryItem(SessionSummary):
    """One session on the history screen."""

    question_set_title: str
    questions_asked: int
    answers_stored: int
    report_status: Literal["NOT_COMPLETED", "PENDING", "READY", "FAILED"]


class RecordingSchema(_Base):
    """One stored answer, to play back. `url` is a presigned GET that expires."""

    question_index: int = Field(ge=0)
    question_code: str
    prompt: str
    url: str
    expires_in_seconds: int
    mime: str | None = None
    duration_ms: int | None = None
    uploaded_at: datetime | None = None
    transcript: str | None = Field(
        default=None, description="What the speech model heard, once transcribed."
    )
