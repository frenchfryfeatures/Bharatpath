"""ai_interviews - pure business rules

An employer pays for a package on one job, invites the applicants they passed,
and plays back six recorded answers.

No I/O, no database, no clock. The arithmetic of seats, the order of the six
questions, what an employer may ask, and what counts as a recording.

**The employer watches and decides.** Since 2026-12-30 they are also given AI
feedback in words (`feedback.py`): never a score, a mark or a verdict. Nothing in
this module may reach `scoring` or `integrity`, and import-linter holds the first
half of that.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal

from app.modules.interview.bank import QUESTIONS_PER_SESSION
from app.modules.interview.domain import (
    MAX_ANSWER_BYTES,
    MAX_PROMPT_CHARS,
    MIN_ANSWER_BYTES,
    MIN_ANSWER_MS,
    MIN_PROMPT_CHARS,
    sniff_audio,
)
from app.modules.jobs.personal_questions import asks_about_age_or_gender, asks_about_the_person

Kind = Literal["AUDIO", "VIDEO"]
KIND_AUDIO: Final = "AUDIO"
KIND_VIDEO: Final = "VIDEO"
KINDS: Final = (KIND_AUDIO, KIND_VIDEO)

QUESTIONS: Final = QUESTIONS_PER_SESSION
#: Two minutes since 2026-12-25 (the client). What an employer is shown before
#: paying, so it is its own number and never follows the practice interview's.
#: `openai_questioner.EMPLOYER_INSTRUCTIONS` says it in words.
ANSWER_SECONDS: Final = 120
#: A few seconds of slack for the container and a clock that started late. The
#: database's own ceiling (0054) is higher on purpose.
MAX_ANSWER_MS: Final = (ANSWER_SECONDS + 5) * 1000
#: How long a student reads a question before recording starts by itself.
READ_SECONDS: Final = 30
#: An unopened invitation's life, and a started interview's.
INVITATION_DAYS: Final = 7
FINISH_HOURS: Final = 24
#: When the student is reminded, counted back from the last day.
REMIND_HOURS_BEFORE: Final = 24
#: Recordings go this long after the decision or the job closing, and never
#: later than the second. Migration 0054 holds both for every writer.
KEEP_AFTER_DECISION_DAYS: Final = 30
KEEP_AT_MOST_DAYS: Final = 180

#: Questions an employer may save: Priority ones are always asked, the others
#: are ideas the AI may use.
MAX_PRIORITY: Final = QUESTIONS
MAX_SUGGESTED: Final = 10


# ---------------------------------------------------------------------------
# States
# ---------------------------------------------------------------------------
OPEN_INVITATION: Final = "INVITED"
STARTED: Final = "STARTED"
SUBMITTED: Final = "SUBMITTED"
STATES: Final = ("INVITED", "STARTED", "SUBMITTED", "DECLINED", "CANCELLED", "EXPIRED")
#: At most one of these per application at a time.
LIVE_STATES: Final = frozenset({"INVITED", "STARTED", "SUBMITTED"})
#: Compiled into the database guard (migration 0054), which also says who may
#: make each move.
TRANSITIONS: Final[frozenset[tuple[str, str]]] = frozenset(
    {
        ("INVITED", "STARTED"),
        ("INVITED", "DECLINED"),
        ("INVITED", "CANCELLED"),
        ("INVITED", "EXPIRED"),
        ("STARTED", "SUBMITTED"),
    }
)
#: Why an invitation ended without an interview.
END_REASONS: Final = ("EMPLOYER", "JOB_CLOSED", "APPLICATION_CLOSED")

#: One answer: the question is on screen, the recording is done and uploading,
#: the recording is safely stored.
ANSWER_STATES: Final = ("ASKED", "RECORDED", "STORED")
SOURCE_EMPLOYER: Final = "EMPLOYER"
SOURCE_AI: Final = "AI"

#: The AI feedback on a submitted interview (`reviews.py`).
REVIEW_PENDING: Final = "PENDING"
REVIEW_READY: Final = "READY"
REVIEW_FAILED: Final = "FAILED"
REVIEW_STATUSES: Final = (REVIEW_PENDING, REVIEW_READY, REVIEW_FAILED)
#: Nothing was said; the model never answered usably; it could not be reached in
#: a day of trying; the application had already ended.
NO_SPEECH: Final = "no_speech"
NOT_USABLE: Final = "not_usable"
UNAVAILABLE: Final = "unavailable"
APPLICATION_ENDED: Final = "application_ended"

#: The stages an employer can invite from: they have passed the applicant.
INVITABLE_STAGES: Final = frozenset({"SHORTLISTED", "INTERVIEW"})


def state_now(state: str, *, expires_at: datetime, now: datetime) -> str:
    """An invitation past its last day is EXPIRED to everybody, whether or not
    the clean-up task has written it down."""
    return "EXPIRED" if state == OPEN_INVITATION and expires_at <= now else state


# ---------------------------------------------------------------------------
# Seats
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class HeldSeat:
    state: str
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class Seats:
    total: int
    used: int
    reserved: int

    @property
    def remaining(self) -> int:
        return max(0, self.total - self.used - self.reserved)


def count_seats(*, total: int, held: Iterable[HeldSeat], now: datetime) -> Seats:
    """Counted from the interviews, never stored, so it cannot drift. An
    invitation past its last day holds nothing, whether or not the clean-up
    task has marked it yet. `guard_ai_interview_write` counts the same way."""
    used = reserved = 0
    for seat in held:
        if seat.state in (STARTED, SUBMITTED):
            used += 1
        elif seat.state == OPEN_INVITATION and seat.expires_at > now:
            reserved += 1
    return Seats(total=total, used=used, reserved=reserved)


def all_seats(kinds: Iterable[Seats]) -> Seats:
    """A job's audio and video seats together. For reading: whether somebody can
    be invited is a question about one kind."""
    each = tuple(kinds)
    return Seats(
        total=sum(s.total for s in each),
        used=sum(s.used for s in each),
        reserved=sum(s.reserved for s in each),
    )


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------
def question_plan(priority: Sequence[str]) -> tuple[str | None, ...]:
    """The six places, in order: a Priority question's words, or None where the
    AI writes one.

    The AI opens when there is room, so an interview starts gently; then every
    Priority question in the employer's order; then the AI, who by then has
    heard some answers to follow up."""
    if len(priority) > MAX_PRIORITY:
        raise ValueError(f"at most {MAX_PRIORITY} priority questions")
    places: list[str | None] = list(priority)
    if len(places) < QUESTIONS:
        places.insert(0, None)
    places.extend([None] * (QUESTIONS - len(places)))
    return tuple(places)


#: Religion, caste, health and disability, and the words about a family that have
#: no working meaning. Age, gender, marriage, pregnancy and family are
#: `jobs.personal_questions`, which every written screening question answers to.
_PRIVATE_LATIN: Final = re.compile(
    r"\b("
    r"unmarried|your\s+(?:spouse|children)|"
    r"religion|religious|caste|sub-?caste|gotra|"
    r"disabilit\w*|disabled|handicap\w*|illness\w*|your\s+health|"
    r"medical\s+(?:condition|history|problem)s?|"
    r"aapke\s+(?:bachche|bacche)|dharm|jaati|jati"
    r")\b",
    re.IGNORECASE,
)
#: Escaped so the source stays ASCII, as in `jobs.personal_questions`: dharm
#: (religion), jaati (caste), viklang, divyang (disabled), bimari (illness).
_PRIVATE_DEVANAGARI: Final = (
    "\u0927\u0930\u094d\u092e",
    "\u091c\u093e\u0924\u093f",
    "\u0935\u093f\u0915\u0932\u093e\u0902\u0917",
    "\u0926\u093f\u0935\u094d\u092f\u093e\u0902\u0917",
    "\u092c\u0940\u092e\u093e\u0930\u0940",
)


def question_refusal(text: str) -> str | None:
    """Why this question cannot be saved, or None. The word list is narrow on
    purpose: a refusal must be about the person, never about the work."""
    words = " ".join(text.split())
    if len(words) < MIN_PROMPT_CHARS:
        return "question_too_short"
    if len(words) > MAX_PROMPT_CHARS:
        return "question_too_long"
    if (
        asks_about_age_or_gender(words)
        or asks_about_the_person(words)
        or _PRIVATE_LATIN.search(words)
        or any(word in words for word in _PRIVATE_DEVANAGARI)
    ):
        return "question_too_personal"
    return None


# ---------------------------------------------------------------------------
# Audio or video
# ---------------------------------------------------------------------------
def kind_allowed(*, offered: str, chosen: str) -> bool:
    """A student may always choose sound alone: video is for adults with a
    working camera, and neither is a reason to lose an interview. The other way
    round, the employer paid for audio."""
    return chosen == offered or (offered == KIND_VIDEO and chosen == KIND_AUDIO)


# ---------------------------------------------------------------------------
# Recordings
# ---------------------------------------------------------------------------
#: Two minutes at the 0.7 Mbit/s we ask for is 11 MB. Phones and browsers may
#: ignore the rate asked for, so this leaves room for five times it.
MAX_VIDEO_BYTES: Final = 60 * 1024 * 1024

_VIDEO_OF: Final = {"audio/webm": "video/webm", "audio/mp4": "video/mp4"}


def max_bytes(kind: str) -> int:
    return MAX_VIDEO_BYTES if kind == KIND_VIDEO else MAX_ANSWER_BYTES


def stored_mime(*, kind: str, head: bytes) -> str | None:
    """The type to store, from the file's own first bytes. WebM and MP4 hold
    either; Ogg and ADTS never hold a picture."""
    sound = sniff_audio(head)
    if kind == KIND_VIDEO:
        return _VIDEO_OF.get(sound or "")
    return sound


def recording_refusal(*, kind: str, head: bytes, size_bytes: int, duration_ms: int) -> str | None:
    if size_bytes > max_bytes(kind):
        return "answer_too_large"
    if size_bytes < MIN_ANSWER_BYTES:
        return "answer_too_small"
    if stored_mime(kind=kind, head=head) is None:
        return "answer_not_video" if kind == KIND_VIDEO else "answer_not_audio"
    if not MIN_ANSWER_MS <= duration_ms <= MAX_ANSWER_MS:
        return "answer_duration_out_of_range"
    return None


def recording_key(*, candidate_id: uuid.UUID, interview_id: uuid.UUID, question_index: int) -> str:
    """From ids the server issued; a client never names a key. **No row holds
    it**: `privacy.repository.erasable_object_keys` rebuilds it in SQL and a
    test holds the two equal, as for the mock interview's spoken questions."""
    return f"ai-interviews/{candidate_id}/{interview_id}/answers/{question_index}"


def question_audio_key(
    *, candidate_id: uuid.UUID, interview_id: uuid.UUID, question_index: int
) -> str:
    return f"ai-interviews/{candidate_id}/{interview_id}/questions/{question_index}"


# ---------------------------------------------------------------------------
# The switch
# ---------------------------------------------------------------------------
SALE_CONFIG_KEY: Final = "ai_interviews.sale"


def sale_from_config(value: object) -> bool:
    """`ai_interviews.sale` is `{"enabled": bool}` and nothing else. A malformed
    row raises rather than reading as off or on: one hides something an
    employer paid for, the other sells it too early."""
    if not isinstance(value, dict) or set(value) != {"enabled"}:
        raise ValueError("ai_interviews.sale must be exactly {'enabled': bool}")
    if not isinstance(value["enabled"], bool):
        raise ValueError("ai_interviews.sale 'enabled' must be a boolean")
    return value["enabled"]


__all__ = [
    "ANSWER_SECONDS",
    "ANSWER_STATES",
    "APPLICATION_ENDED",
    "END_REASONS",
    "FINISH_HOURS",
    "INVITABLE_STAGES",
    "INVITATION_DAYS",
    "KEEP_AFTER_DECISION_DAYS",
    "KEEP_AT_MOST_DAYS",
    "KINDS",
    "KIND_AUDIO",
    "KIND_VIDEO",
    "LIVE_STATES",
    "MAX_ANSWER_MS",
    "MAX_PRIORITY",
    "MAX_SUGGESTED",
    "MAX_VIDEO_BYTES",
    "NOT_USABLE",
    "NO_SPEECH",
    "QUESTIONS",
    "READ_SECONDS",
    "REMIND_HOURS_BEFORE",
    "REVIEW_FAILED",
    "REVIEW_PENDING",
    "REVIEW_READY",
    "REVIEW_STATUSES",
    "SALE_CONFIG_KEY",
    "SOURCE_AI",
    "SOURCE_EMPLOYER",
    "STATES",
    "TRANSITIONS",
    "UNAVAILABLE",
    "HeldSeat",
    "Kind",
    "Seats",
    "all_seats",
    "count_seats",
    "kind_allowed",
    "max_bytes",
    "question_audio_key",
    "question_plan",
    "question_refusal",
    "recording_key",
    "recording_refusal",
    "sale_from_config",
    "state_now",
    "stored_mime",
]
