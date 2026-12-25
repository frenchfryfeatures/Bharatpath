"""interview - pure domain logic

Audio sessions, chunk upload, evaluation, +20/session.

No I/O. No database, no HTTP, no clock, no randomness that is not passed in.
mypy runs in strict mode here and import-linter forbids I/O imports, because
this is the layer the invariant property tests exercise directly.

**Four rules live here**, and the session machine has a twin below the service
(`guard_interview_session_write`, generated from `SESSION_TRANSITIONS`):

  1. **The device check runs before payment** (SRS 1.10.1) and is judged here,
     never by the client. The client reports what it measured; whether that
     passes is ours to decide, versioned, so a threshold change is visible.
     Audio only: no camera row, no lighting row.
  2. **A completed session records +20, and the +60 cap is not here.** It lives
     in `scoring/domain.py`. This module records that a session finished and
     what one is worth; clamping the total is scoring's job, so a fourth
     completion still records +20 and scoring folds in none of it.
  3. **A purchase never earns score points** (`purchase_earns_points`).
     The app says "this session will not increase your score" and requires
     that to be acknowledged before payment. Completing a session still
     records its own points for history; scoring does not add them.
  4. **An answer is judged by what was stored**, not by what the client says
     it uploaded: size from S3, format sniffed from the bytes.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from app.modules.interview.bank import (
    ANSWER_SECONDS,
    DIMENSIONS,
    QUESTION_SETS,
    QUESTIONS_PER_SESSION,
    RATING_MAX,
    RATING_MIN,
    InterviewQuestion,
    set_for_session,
)
from app.modules.interview.coaching import Coaching

# ---------------------------------------------------------------------------
# The contribution
# ---------------------------------------------------------------------------
#: What one completed session records. Also a CHECK on `interview_sessions`.
POINTS_PER_SESSION: Final = 20

#: Stored on every completed session. **Bump when what a completion is worth,
#: or what counts as one, changes** -- a replay reads the version it was
#: computed under, not today's.
CONTRIBUTION_VERSION: Final = "interview-1"

# ---------------------------------------------------------------------------
# The device check
# ---------------------------------------------------------------------------
DEVICE_CHECK_RULE_VERSION: Final = "device-2"
DEVICE_PROBE_BYTES: Final = 16 * 1024
DEVICE_PROBE_TTL_SECONDS: Final = 300
DEVICE_PROBE_PREFIX: Final = "device-probes"

#: Opus mono at 16 kHz is 16-24 kbps. Answers upload after each one is
#: recorded, so the link only has to carry one ~20 KB-per-30s file at a time;
#: this refuses a dead connection, not a slow one. 2G EDGE clears it.
MIN_NETWORK_KBPS: Final = 16

#: Six answers of two minutes at a generous bitrate is ~6 MB. The client keeps
#: answers locally until each upload is confirmed (SRS 1.10.5), so it needs
#: room for all of them at once, plus headroom.
MIN_STORAGE_MB: Final = 20

#: A passed check is good for this long. Long enough to pay by UPI and start;
#: short enough that "passed yesterday on home Wi-Fi" does not start a session
#: on a bus. Re-running it costs the candidate seconds.
DEVICE_CHECK_VALID_FOR: Final = timedelta(minutes=60)


@dataclass(frozen=True, slots=True)
class DeviceReadings:
    """What the app measured. Audio only -- there is nothing about a camera."""

    mic_ok: bool
    audio_out_ok: bool
    network_kbps: int | None
    storage_mb: int | None
    quiet_env_ok: bool


@dataclass(frozen=True, slots=True)
class DeviceCheckDecision:
    passed: bool
    #: Codes, in a fixed order, for the app to render in the candidate's
    #: language. Empty when passed.
    failures: tuple[str, ...]
    rule_version: str = DEVICE_CHECK_RULE_VERSION


def evaluate_device_check(readings: DeviceReadings) -> DeviceCheckDecision:
    """Every failing check is reported, not just the first, so a candidate
    fixes everything in one go rather than discovering problems one retry at
    a time.

    A reading the app could not take (`None`) fails: a check that passes on
    missing data is not a check, and the point of running it before payment
    is that nobody pays and then cannot start.
    """
    failures: list[str] = []
    if not readings.mic_ok:
        failures.append("microphone_unavailable")
    if not readings.audio_out_ok:
        failures.append("audio_output_unavailable")
    if readings.network_kbps is None or readings.network_kbps < MIN_NETWORK_KBPS:
        failures.append("network_too_slow")
    if readings.storage_mb is None or readings.storage_mb < MIN_STORAGE_MB:
        failures.append("storage_insufficient")
    if not readings.quiet_env_ok:
        failures.append("environment_too_noisy")
    return DeviceCheckDecision(passed=not failures, failures=tuple(failures))


def device_check_is_fresh(*, checked_at: datetime, now: datetime) -> bool:
    return checked_at <= now < checked_at + DEVICE_CHECK_VALID_FOR


# ---------------------------------------------------------------------------
# Buying a session
# ---------------------------------------------------------------------------
def purchase_earns_points(*, sessions_held: int) -> bool:
    """A mock interview never moves the Resume Score.

    `sessions_held` stays in the signature so checkout does not change shape.
    It does not affect the answer. The candidate is told, and must acknowledge,
    that the session will not increase the score. Completions are still stored.
    A score written under the older formula still replays with its points.
    """
    return False


# ---------------------------------------------------------------------------
# The session
# ---------------------------------------------------------------------------
#: Sessions a candidate is still recording.
OPEN_STATES: Final = frozenset({"CREATED", "IN_PROGRESS"})
#: Sessions that were completed, and so carry a contribution. FAILED is an
#: evaluation that could not produce feedback: the session was still
#: completed, and points are for completing (`bank.py`), so it keeps them.
COMPLETED_STATES: Final = frozenset({"COMPLETED", "EVALUATED", "FAILED"})
SESSION_STATES: Final = OPEN_STATES | COMPLETED_STATES | {"ABANDONED"}

#: `from -> to`. Compiled into `guard_interview_session_write`.
SESSION_TRANSITIONS: Final[frozenset[tuple[str, str]]] = frozenset(
    {
        ("CREATED", "IN_PROGRESS"),
        ("CREATED", "ABANDONED"),
        ("IN_PROGRESS", "ABANDONED"),
        ("IN_PROGRESS", "COMPLETED"),
        ("COMPLETED", "EVALUATED"),
        ("COMPLETED", "FAILED"),
    }
)


def can_complete(*, stored_indexes: set[int]) -> bool:
    """Every question answered and stored. Not how well: completing is what
    awards points (`bank.py`)."""
    return stored_indexes >= set(range(QUESTIONS_PER_SESSION))


# ---------------------------------------------------------------------------
# Answers
# ---------------------------------------------------------------------------
#: Two minutes at 128 kbps, which is what a browser records when it ignores the
#: bitrate asked for, is 1.9 MB (the app's own recording is under 1 MB). There is
#: room for three, which answers were for two days. A presigned PUT cannot enforce
#: a size, so this is checked on the stored object.
MAX_ANSWER_BYTES: Final = 3 * 1024 * 1024
#: A second of Opus is a few KB. Anything smaller is not a spoken answer.
MIN_ANSWER_BYTES: Final = 1024
MIN_ANSWER_MS: Final = 1_000
#: The recording stops at `ANSWER_SECONDS`; a few seconds of slack for the
#: container and a clock that started late.
MAX_ANSWER_MS: Final = (ANSWER_SECONDS + 5) * 1000

#: Opus in Ogg or WebM, AAC as ADTS or in MP4. What Android and iOS record to.
ACCEPTED_AUDIO_TYPES: Final = ("audio/ogg", "audio/webm", "audio/aac", "audio/mp4")


def answer_key(*, user_id: uuid.UUID, session_id: uuid.UUID, question_index: int) -> str:
    """Derived from ids the server issued. **The client never names a key**:
    a presigned PUT authorises exactly the key it signs, so a client-chosen key
    is a candidate writing over someone else's answer."""
    return f"interview-audio/{user_id}/{session_id}/{question_index}"


def question_audio_key(*, user_id: uuid.UUID, session_id: uuid.UUID, question_index: int) -> str:
    """Where a question's spoken audio is kept (2026-10-16). **No row records
    it**: a question is insert-only, so its words never change and the key
    follows from the question row alone. Erasure rebuilds the same key in SQL
    (`privacy.repository.erasable_object_keys`), and a test holds the two equal."""
    return f"interview-audio/{user_id}/{session_id}/questions/{question_index}"


def valid_question_index(index: int) -> bool:
    return 0 <= index < QUESTIONS_PER_SESSION


def sniff_audio(head: bytes) -> str | None:
    """The container, from its magic bytes. Never from a client's Content-Type."""
    if head.startswith(b"OggS"):
        return "audio/ogg"
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return "audio/webm"
    if len(head) >= 12 and head[4:8] == b"ftyp":
        return "audio/mp4"
    # ADTS: a 12-bit sync word, then layer bits that are always 00.
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xF6) == 0xF0:
        return "audio/aac"
    return None


@dataclass(frozen=True, slots=True)
class AnswerRejection:
    code: str
    detail: str


def validate_answer(*, head: bytes, size_bytes: int, duration_ms: int) -> AnswerRejection | None:
    if size_bytes > MAX_ANSWER_BYTES:
        return AnswerRejection("answer_too_large", f"at most {MAX_ANSWER_BYTES} bytes")
    if size_bytes < MIN_ANSWER_BYTES:
        return AnswerRejection("answer_too_small", "the recording holds no answer")
    if sniff_audio(head) is None:
        return AnswerRejection("answer_not_audio", "Opus or AAC audio only")
    if not MIN_ANSWER_MS <= duration_ms <= MAX_ANSWER_MS:
        return AnswerRejection(
            "answer_duration_out_of_range", f"between {MIN_ANSWER_MS} and {MAX_ANSWER_MS} ms"
        )
    return None


# ---------------------------------------------------------------------------
# Evaluation -- feedback, never a number
# ---------------------------------------------------------------------------
#: Stored on every evaluation. **Bump when the report's shape or the level
#: thresholds change**, so an old report can still be read as it was written.
REPORT_VERSION: Final = "report-2"

#: The two outcomes an evaluation records. A session moves to the same state.
EVALUATION_OUTCOMES: Final = frozenset({"EVALUATED", "FAILED"})

#: Why an evaluation produced no feedback. Codes, for the app to render.
FAILURE_NO_SPEECH: Final = "no_speech"
FAILURE_EVALUATION_INVALID: Final = "evaluation_invalid"

#: A transcript shorter than this, stripped, is treated as no answer. A few
#: characters is what a speech model returns for a cough or a click.
MIN_SPOKEN_CHARS: Final = 3

MAX_COMMENT_CHARS: Final = 600

#: What a candidate is shown per dimension. **Words, not numbers**: a 0-4
#: rating averaged across six answers and shown beside a three-digit score is
#: a second score, and a second unexplained one (R11). The ratings are stored
#: for disputes and never leave the service.
LEVEL_STRONG: Final = "STRONG"
LEVEL_DEVELOPING: Final = "DEVELOPING"
LEVEL_FOCUS_AREA: Final = "FOCUS_AREA"


class EvaluationInvalid(ValueError):
    """The evaluator's output does not fit the rubric. Never repaired: a
    report built from guessed ratings is feedback nobody gave."""


@dataclass(frozen=True, slots=True)
class QuestionEvaluation:
    question_code: str
    #: Dimension code -> 0..4. Every rubric dimension, no others.
    ratings: dict[str, int]
    comment: str


def is_spoken(transcript: str | None) -> bool:
    return transcript is not None and len(transcript.strip()) >= MIN_SPOKEN_CHARS


def parse_evaluation(
    raw: object, *, question_codes: tuple[str, ...], dimension_codes: frozenset[str]
) -> tuple[QuestionEvaluation, ...]:
    """Read an evaluator's response, exactly, or refuse it.

    Expected: `{"questions": [{"question_code", "ratings": {DIM: 0-4}, "comment"}]}`
    with one entry per question in `question_codes` -- the spoken ones; a silent
    answer is not sent, so it cannot be rated. A missing question, an extra
    one, a missing or unknown dimension, a non-integer or out-of-range rating
    all refuse the whole response. `bool` is not an integer here, although
    Python says it is.
    """
    if not isinstance(raw, dict) or not isinstance(raw.get("questions"), list):
        raise EvaluationInvalid("expected an object with a `questions` list")
    by_code: dict[str, QuestionEvaluation] = {}
    for item in raw["questions"]:
        if not isinstance(item, dict):
            raise EvaluationInvalid("each question must be an object")
        code = item.get("question_code")
        if not isinstance(code, str) or code not in question_codes:
            raise EvaluationInvalid(f"unexpected question {code!r}")
        if code in by_code:
            raise EvaluationInvalid(f"question {code} rated twice")
        ratings = item.get("ratings")
        if not isinstance(ratings, dict) or set(ratings) != dimension_codes:
            raise EvaluationInvalid(f"question {code} must rate exactly the rubric dimensions")
        for dimension, value in ratings.items():
            if isinstance(value, bool) or not isinstance(value, int):
                raise EvaluationInvalid(f"{code}.{dimension} is not an integer")
            if not RATING_MIN <= value <= RATING_MAX:
                raise EvaluationInvalid(f"{code}.{dimension} is out of range")
        comment = item.get("comment", "")
        if not isinstance(comment, str) or len(comment) > MAX_COMMENT_CHARS:
            raise EvaluationInvalid(f"question {code} has an unusable comment")
        by_code[code] = QuestionEvaluation(code, dict(ratings), comment.strip())
    missing = [code for code in question_codes if code not in by_code]
    if missing:
        raise EvaluationInvalid(f"questions not rated: {missing}")
    return tuple(by_code[code] for code in question_codes)


def level_for(ratings: list[int]) -> str:
    """A dimension's level across the answers that were rated.

    Mean of at least 3 is STRONG, at least 2 DEVELOPING, else FOCUS_AREA.
    Integer arithmetic on purpose (`total >= 3 * n`), so no float boundary
    decides which word a candidate reads.
    """
    if not ratings:
        return LEVEL_FOCUS_AREA
    total, n = sum(ratings), len(ratings)
    if total >= 3 * n:
        return LEVEL_STRONG
    if total >= 2 * n:
        return LEVEL_DEVELOPING
    return LEVEL_FOCUS_AREA


@dataclass(frozen=True, slots=True)
class DimensionFeedback:
    code: str
    key: str
    label: str
    level: str
    #: What the top of this dimension sounds like -- the thing to aim at.
    what_good_looks_like: str


@dataclass(frozen=True, slots=True)
class QuestionFeedback:
    index: int
    code: str
    prompt: str
    looking_for: str
    transcript: str
    spoken: bool
    comment: str | None
    levels: dict[str, str]


@dataclass(frozen=True, slots=True)
class InterviewReport:
    report_version: str
    dimensions: tuple[DimensionFeedback, ...]
    strengths: tuple[str, ...]
    focus_areas: tuple[str, ...]
    questions: tuple[QuestionFeedback, ...]
    coaching: Coaching | None


#: Fields of the coaching that are references or quotations, not our prose.
_NOT_PROSE: Final = frozenset({"question_code", "question_codes", "evidence"})


def _by_number(value: object, questions: tuple[InterviewQuestion, ...]) -> object:
    """The evaluator cites questions by their internal code ("S7Q1") inside its
    sentences. The candidate knows them by number, so prose says "Q1"."""
    if isinstance(value, str):
        for index, question in enumerate(questions):
            value = re.sub(rf"\b{re.escape(question.code)}\b", f"Q{index + 1}", value)
        return value
    if isinstance(value, list):
        return [_by_number(item, questions) for item in value]
    if isinstance(value, dict):
        return {
            key: item if key in _NOT_PROSE else _by_number(item, questions)
            for key, item in value.items()
        }
    return value


def assemble_report(
    *,
    questions: tuple[InterviewQuestion, ...],
    transcripts: dict[int, str],
    evaluations: tuple[QuestionEvaluation, ...],
    coaching: Coaching | None = None,
) -> InterviewReport:
    """The candidate's feedback, from stored transcripts and stored ratings.

    Deterministic and pure: the same rows always produce the same report, so a
    report is re-assembled on every read rather than stored twice. **No total,
    no average, no rating** leaves this function -- only levels, in words.

    `questions` are the ones this session actually asked, in order: written
    for the candidate since 2026-09-29, a bank set before that.
    """
    rated = {e.question_code: e for e in evaluations}
    dimensions = tuple(
        DimensionFeedback(
            code=d.code,
            key=d.key,
            label=d.label,
            level=level_for([e.ratings[d.code] for e in evaluations]),
            what_good_looks_like=d.anchor_high,
        )
        for d in DIMENSIONS
    )
    feedback = tuple(
        QuestionFeedback(
            index=index,
            code=q.code,
            prompt=q.prompt,
            looking_for=q.looking_for,
            transcript=(transcripts.get(index) or "").strip(),
            spoken=is_spoken(transcripts.get(index)),
            levels={k: level_for([v]) for k, v in rated[q.code].ratings.items()}
            if q.code in rated
            else {},
            comment=str(_by_number(rated[q.code].comment, questions)) or None
            if q.code in rated
            else None,
        )
        for index, q in enumerate(questions)
    )
    return InterviewReport(
        report_version=REPORT_VERSION if coaching else "report-1",
        coaching=Coaching.model_validate(_by_number(coaching.model_dump(), questions))
        if coaching
        else None,
        dimensions=dimensions,
        strengths=tuple(d.code for d in dimensions if d.level == LEVEL_STRONG),
        focus_areas=tuple(d.code for d in dimensions if d.level == LEVEL_FOCUS_AREA),
        questions=feedback,
    )


# ---------------------------------------------------------------------------
# Questions written for the candidate (2026-09-29)
# ---------------------------------------------------------------------------
# The client asked for questions drawn from the candidate's CV and onboarding
# answers, each one either following up what they just said or opening new
# ground -- and **never a question they were asked in an earlier session**,
# because a second paid rehearsal that repeats the first is money wasted.
#
# A model writes every question -- there are no fixed ones (client,
# 2026-09-29) -- and these rules decide whether what it wrote may be asked.
# The model is told every earlier question and asked not to repeat one, and
# `parse_drafted_question` refuses a repeat anyway, because a rule that lives
# only in a prompt is a request. A repeat is the same words after
# `normalise_prompt`, or **the same question in other words** (`same_ground`,
# 2026-12-24): one student was asked about the same project first in three
# interviews running, never twice in the same words.

#: The session-level code of a session whose questions were written for it.
ADAPTIVE_SET_CODE: Final = "ADAPTIVE"
ADAPTIVE_SET_TITLE: Final = "Questions written for you"

#: Where a question came from. Every question since 2026-09-29 is MODEL; BANK
#: is kept for the schema's sake and never written now.
KIND_OPENING: Final = "OPENING"
KIND_FOLLOW_UP: Final = "FOLLOW_UP"
KIND_NEW_TOPIC: Final = "NEW_TOPIC"
KIND_BANK: Final = "BANK"
QUESTION_KINDS: Final = (KIND_OPENING, KIND_FOLLOW_UP, KIND_NEW_TOPIC, KIND_BANK)
SOURCE_MODEL: Final = "MODEL"
SOURCE_BANK: Final = "BANK"
QUESTION_SOURCES: Final = (SOURCE_MODEL, SOURCE_BANK)

#: What a student can choose to be interviewed in (the user, 2026-12-25).
#: `hi-Latn` is Hinglish: spoken Hindi with its English words, in English letters.
INTERVIEW_LANGUAGES: Final = ("en", "hi", "hi-Latn")

MIN_PROMPT_CHARS: Final = 12
MAX_PROMPT_CHARS: Final = 400
MIN_LOOKING_FOR_CHARS: Final = 12
MAX_LOOKING_FOR_CHARS: Final = 600

#: Drafts the model gets per question before the request is a 503 the app
#: retries. Each retry is told what was refused and why.
MAX_DRAFT_ATTEMPTS: Final = 3

#: Whole answers asked of the evaluator before a report is FAILED. That is
#: final and the session was paid for, so one slip must not decide it.
MAX_EVALUATION_ATTEMPTS: Final = 3

#: How much CV the model is shown. A long CV is mostly repetition, and the
#: prompt is paid per token on every question of every session.
MAX_RESUME_CHARS_FOR_QUESTIONS: Final = 12_000

_NON_WORD = re.compile(r"[^\w\s]", re.UNICODE)
_SPACES = re.compile(r"\s+")
# The same shapes the log redactor catches, applied to a CV before it leaves
# for a model. The question writer needs someone's work, not how to reach them.
# Bounded, so a long text without an address costs no more than reading it.
_EMAIL = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+")
_PHONE = re.compile(r"\+?\d[\d\s\-()]{8,14}\d")
_URL = re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)
REDACTED: Final = "[removed]"


class QuestionInvalid(ValueError):
    """What the model wrote cannot be asked. The service asks the model again,
    saying why; nothing is written until a question may be asked."""


class QuestionBelowPar(QuestionInvalid):
    """Refused, and written again. Carries the draft, because a student who has
    paid is not to be stopped by it: see `questions.draft_question`."""

    def __init__(self, drafted: DraftedQuestion, reason: str) -> None:
        super().__init__(reason)
        self.drafted = drafted


class QuestionAskedBefore(QuestionBelowPar):
    """An earlier question in other words, or in another language."""

    def __init__(self, drafted: DraftedQuestion, earlier: str) -> None:
        super().__init__(drafted, f"this asks again what they were asked before: {earlier}")


@dataclass(frozen=True, slots=True)
class DraftedQuestion:
    kind: str
    prompt: str
    looking_for: str
    #: What the question means in English, for one written in another language.
    #: Kept to compare questions by, never shown.
    in_english: str | None = None


def normalise_prompt(prompt: str) -> str:
    """The comparison form of a question: lower case, no punctuation, single
    spaces. Two prompts equal here are the same question."""
    return _SPACES.sub(" ", _NON_WORD.sub(" ", prompt.casefold())).strip()


#: Shared words that make two questions one: at least this many, and at least
#: this share of the shorter one's. Measured on a real student's seventeen
#: questions: the repeats shared 0.44 to 1.0, everything else 0.33 or less.
MIN_SHARED_WORDS: Final = 3
SAME_GROUND_SHARE: Final = 0.4
#: From this many earlier questions on, a word found in a third of them says
#: nothing about any one of them, whatever the language.
ENOUGH_TO_KNOW_COMMON_WORDS: Final = 6
COMMON_WORD_SHARE: Final = 1 / 3

#: English words that say how a question is put, not what it is about.
_ASKING: Final = """
a about actually after also an and any are as asked at be been before better but by can
could describe did do does done each example exactly explain first for from gave get give
had has have how if in into is it its job kind last led made main make making me mention
mentioned more most my next not of on one or our out over part role said say should so some
still tell than that the their them then these they thing things this those through time to
up us use used using walk want was way we went were what when where which who why will with
without work worked working would you your yours yourself
"""
_ASKING_WORDS: Final = frozenset(_ASKING.split())
#: Enough of a word to match "changed" with "changes" without a stemmer.
_WORD_START: Final = 5


def _subject_words(prompt: str) -> set[str]:
    """What a question is about. Splits on punctuation by Unicode category, not
    on `\\w`, which breaks a Hindi or Bengali word at every vowel sign."""
    spaced = "".join(
        " " if unicodedata.category(char)[0] in "PSZ" else char for char in prompt.casefold()
    )
    return {
        word[:_WORD_START] for word in spaced.split() if len(word) > 1 and word not in _ASKING_WORDS
    }


def same_ground(prompt: str, already_asked: Iterable[str]) -> str | None:
    """The earlier question this one asks again in other words, if there is
    one: the closest."""
    asked = {earlier: _subject_words(earlier) for earlier in already_asked}
    common: set[str] = set()
    if len(asked) >= ENOUGH_TO_KNOW_COMMON_WORDS:
        seen_in = Counter(word for words in asked.values() for word in words)
        common = {w for w, count in seen_in.items() if count > len(asked) * COMMON_WORD_SHARE}
    wanted = _subject_words(prompt) - common
    closest: tuple[float, str] | None = None
    for earlier, words in asked.items():
        subject = words - common
        shared = len(wanted & subject)
        if shared < MIN_SHARED_WORDS:
            continue
        share = shared / min(len(wanted), len(subject))
        if share >= SAME_GROUND_SHARE and (closest is None or share > closest[0]):
            closest = (share, earlier)
    return closest[1] if closest else None


#: The letters each language is written in; the rest use English ones.
_LETTERS: Final = {
    "hi": "DEVANAGARI",
    "mr": "DEVANAGARI",
    "bn": "BENGALI",
    "pa": "GURMUKHI",
    "gu": "GUJARATI",
    "ta": "TAMIL",
    "te": "TELUGU",
    "kn": "KANNADA",
}


def in_the_wrong_letters(text: str, language: str) -> list[str]:
    """The words of a text that are not written the way its language is read
    here, in order. Names and products may be in English letters in any of them,
    which is what a capital says; "night shift" may not, nor a word half in each
    alphabet. A text with no word in its own letters is wrong throughout."""
    expected = _LETTERS.get(language)
    wrong: list[str] = []
    own = False
    words = [word for word in re.split(r"[^\w\u0900-\u0D7F]+", text) if word]
    for word in words:
        used = {unicodedata.name(char, "").split(" ")[0] for char in word if char.isalpha()}
        own |= expected in used
        if expected is None:
            misplaced = not used.isdisjoint(_LETTERS.values())
        else:
            misplaced = len(used) > 1 or (len(word) > 1 and word.islower() and word.isascii())
        if misplaced and word not in wrong:
            wrong.append(word)
    return wrong if own or expected is None else words


def redact_contacts(text: str, *, known: Iterable[str | None] = ()) -> str:
    """Remove email addresses, phone numbers, links, and any `known` value
    (the account's own phone, email and name) from CV text."""
    for value in known:
        if value and len(value.strip()) >= 3:
            text = re.sub(re.escape(value.strip()), REDACTED, text, flags=re.IGNORECASE)
    text = _EMAIL.sub(REDACTED, text)
    text = _URL.sub(REDACTED, text)
    return _PHONE.sub(REDACTED, text)


def allowed_kinds(index: int) -> tuple[str, ...]:
    """The first question opens; every later one follows up or moves on."""
    return (KIND_OPENING,) if index == 0 else (KIND_FOLLOW_UP, KIND_NEW_TOPIC)


def parse_drafted_question(
    raw: object,
    *,
    index: int,
    already_asked: Iterable[str],
    asked_in_english: Iterable[str] | None = None,
    language: str = "en",
) -> DraftedQuestion:
    """Read what the model wrote, exactly, or refuse it.

    Expected: `{"kind", "prompt", "looking_for"}`. Refused: a kind this
    position cannot have, text too short or too long, the wrong letters for
    `language`, and **anything the candidate has been asked before**, in the
    same words or in others -- in this session or any earlier one, audio or
    video.

    `asked_in_english` is what was asked, in English. Given it, "in other words"
    is judged on what this question means in English (`in_english`), so neither
    a change of language nor a language's ordinary words can mislead it.
    """
    if not isinstance(raw, dict):
        raise QuestionInvalid("expected an object")
    kind, prompt, looking_for = raw.get("kind"), raw.get("prompt"), raw.get("looking_for")
    if kind not in allowed_kinds(index):
        raise QuestionInvalid(f"kind {kind!r} is not allowed at question {index}")
    if not isinstance(prompt, str) or not isinstance(looking_for, str):
        raise QuestionInvalid("prompt and looking_for must be text")
    prompt, looking_for = prompt.strip(), looking_for.strip()
    if not MIN_PROMPT_CHARS <= len(prompt) <= MAX_PROMPT_CHARS:
        raise QuestionInvalid("prompt length out of range")
    if not MIN_LOOKING_FOR_CHARS <= len(looking_for) <= MAX_LOOKING_FOR_CHARS:
        raise QuestionInvalid("looking_for length out of range")
    asked = list(already_asked)
    if normalise_prompt(prompt) in {normalise_prompt(p) for p in asked}:
        raise QuestionInvalid("the candidate has been asked this before")
    meaning = raw.get("in_english")
    meaning = meaning.strip() or None if isinstance(meaning, str) else None
    drafted = DraftedQuestion(str(kind), prompt, looking_for, meaning)
    wrong = in_the_wrong_letters(prompt, language)
    if wrong:
        words = ", ".join(wrong)
        raise QuestionBelowPar(drafted, f"in the wrong letters for its language: {words}")
    if asked_in_english is None:
        earlier = same_ground(prompt, asked)
    else:
        earlier = same_ground(meaning or prompt, asked_in_english)
    if earlier is not None:
        raise QuestionAskedBefore(drafted, earlier)
    return drafted


def generated_question_code(*, session_number: int, index: int) -> str:
    """Unique within a session, and says where it sits: `S2Q4`."""
    return f"S{session_number}Q{index + 1}"


def bank_questions_for(
    *, question_set_code: str, session_number: int
) -> tuple[InterviewQuestion, ...]:
    """The questions a session asked before questions were stored per session:
    the bank set it names. A written (ADAPTIVE) session always stores its
    questions, so without rows it has asked none yet."""
    if question_set_code == ADAPTIVE_SET_CODE:
        return ()
    for question_set in QUESTION_SETS:
        if question_set.code == question_set_code:
            return question_set.questions
    return set_for_session(session_number).questions
