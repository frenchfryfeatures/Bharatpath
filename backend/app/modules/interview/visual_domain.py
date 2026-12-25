"""interview - what the camera adds to a video interview, as pure rules

The mock interview was audio only until 2026-12-23, when the client agreed to
a second, higher-priced kind with the camera on. This file holds what is
decided from the photos; it does no I/O and calls no model.

**The model describes, this decides.** A vision model says what is in each
photo, choosing from the closed lists in `PHOTO_FIELDS`. The code below decides
what is a pattern and which level an area gets, so the same photos always give
the same feedback and nothing in a picture can talk its way to a better one.

**Only things a student can change.** There is no field for a face, a body,
an expression, a feeling, an age, a gender, a religion or a disability, and a
test keeps it that way. OpenAI's usage policy forbids inferring emotion in
education and at work; we would not do it anyway.

**Patterns, never a single frame.** An issue is mentioned only when it is
there in several photos across at least two answers.

**In words.** STRONG, DEVELOPING, FOCUS_AREA, and never a number about the
student. Nothing here reaches the score, the `integrity` module, an employer,
a college or staff.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Final

from app.modules.interview.bank import ANSWER_SECONDS

MODE_AUDIO: Final = "AUDIO"
MODE_VIDEO: Final = "VIDEO"

#: The client's, 2026-12-23. The app reads it from the session.
PHOTO_INTERVAL_SECONDS: Final = 5
MAX_PHOTOS_PER_ANSWER: Final = ANSWER_SECONDS // PHOTO_INTERVAL_SECONDS
#: What an upload may weigh. A phone's 480x640 JPEG is about 45 KB.
MIN_PHOTO_BYTES: Final = 1024
MAX_PHOTO_BYTES: Final = 400 * 1024

#: Photos are deleted as soon as they are reviewed, and always by this age.
PHOTOS_KEPT_HOURS: Final = 24
#: How long after an interview ends its last photos may still arrive.
PHOTOS_WAIT_MINUTES: Final = 15

VISUAL_RULES_VERSION: Final = "camera-3-2026-12-25"


def photo_prefix(*, user_id: object, session_id: object, question_index: int) -> str:
    """Under `core.storage.UPLOAD_PREFIX`, and never moved out of it: a photo is
    read once and deleted, and what lies there goes within a day whatever we do."""
    return f"uploads/interview-photos/{user_id}/{session_id}/{question_index}/"


def photo_key(*, user_id: object, session_id: object, question_index: int, slot: int) -> str:
    """Never shown to a client. `privacy.repository.erasable_object_keys`
    rebuilds it in SQL and a test holds the two equal."""
    prefix = photo_prefix(user_id=user_id, session_id=session_id, question_index=question_index)
    return f"{prefix}{slot}"


def photo_id(question_index: int, slot: int) -> str:
    """How the model is told which photo is which."""
    return f"Q{question_index + 1}-{slot + 1}"


def valid_photo_sizes(sizes: Sequence[int]) -> bool:
    return 1 <= len(sizes) <= MAX_PHOTOS_PER_ANSWER and all(
        MIN_PHOTO_BYTES <= size <= MAX_PHOTO_BYTES for size in sizes
    )


def video_enabled_from_config(value: object) -> bool:
    """`interview.video` is `{"enabled": bool}` and nothing else. A malformed
    row is an error: defaulting either way would switch a camera on or off."""
    if not isinstance(value, dict) or set(value) != {"enabled"}:
        raise ValueError("interview.video must be exactly {'enabled': bool}")
    enabled = value["enabled"]
    if not isinstance(enabled, bool):
        raise ValueError("interview.video 'enabled' must be a boolean")
    return enabled


# ---------------------------------------------------------------------------
# What the model may say about one photo
# ---------------------------------------------------------------------------
#: Every field and its only values, in the order the model fills them in.
#: `other_faces` comes before `real_people` on purpose: it looks for posters
#: and screens before it counts anybody.
PHOTO_FIELDS: Final[Mapping[str, tuple[str, ...]]] = {
    "unusable_reason": ("none", "too_dark", "blurred", "blocked"),
    "other_faces": ("none", "poster_photo_or_screen", "unsure"),
    "real_people": ("none", "one", "two_or_more", "unsure"),
    "posture": ("upright", "slouching", "reclining", "lying_down", "not_visible"),
    "facing": ("towards_camera", "partly_away", "away", "not_visible"),
    # The eyes apart from the head. Added 2026-12-24: photos described before
    # that have no such field, and say nothing about it.
    "eyes": ("towards_screen", "to_one_side", "down", "not_visible"),
    "framing": ("good", "too_close", "too_far", "cut_off", "off_centre", "not_visible"),
    "camera_height": ("eye_level", "below_eye_level", "above_eye_level", "unclear"),
    "lighting": ("clear", "dim", "bright_behind", "uneven"),
    "background": ("tidy", "distracting", "unclear"),
    "attire": ("ready", "not_ready", "not_visible"),
    "confidence": ("high", "low"),
}
DISTRACTIONS: Final = (
    "phone_in_hand",
    "eating_or_drinking",
    "hand_covering_mouth",
    # Added 2026-12-25; the client covered theirs and nothing was said.
    "hand_covering_eyes",
    "looking_down_at_notes",
)
_KEYS: Final = frozenset({*PHOTO_FIELDS, "photo_id", "distractions", "detail"})

Observation = Mapping[str, Any]


class ObservationsInvalid(ValueError):
    """The model answered outside the shape. Asked again, never repaired."""


def parse_observations(raw: object, *, photo_ids: tuple[str, ...]) -> list[dict[str, Any]]:
    """Exactly one entry per photo sent, every value from its list."""
    entries = raw.get("photos") if isinstance(raw, dict) else None
    if not isinstance(entries, list):
        raise ObservationsInvalid("no photos")
    found: dict[str, dict[str, Any]] = {}
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != _KEYS:
            raise ObservationsInvalid("wrong fields")
        name = entry["photo_id"]
        if name not in photo_ids or name in found:
            raise ObservationsInvalid("unknown or repeated photo")
        for field, allowed in PHOTO_FIELDS.items():
            if entry[field] not in allowed:
                raise ObservationsInvalid(f"unknown value for {field}")
        seen = entry["distractions"]
        if not isinstance(seen, list) or not set(map(str, seen)) <= set(DISTRACTIONS):
            raise ObservationsInvalid("unknown distraction")
        if entry["detail"] is not None and not isinstance(entry["detail"], str):
            raise ObservationsInvalid("detail is not text")
        found[name] = {**entry, "detail": safe_detail(entry["detail"])}
    if len(found) != len(photo_ids):
        raise ObservationsInvalid("a photo is missing")
    return [found[name] for name in photo_ids]


MAX_DETAIL_CHARS: Final = 120
#: A detail is about the room, the light, the framing or an object. One that
#: names a person, a body, a feeling, a religion or an age is dropped whole:
#: the fixed advice still says what to do.
_ABOUT_A_PERSON: Final = re.compile(
    r"\b(man|men|woman|women|boy|girl|male|female|lady|he|she|his|her|him|child|kid|"
    r"young|old|older|elderly|teen\w*|age[ds]?|skin|complexion|fair|dark-skinned|face|facial|"
    r"beard\w*|moustache|hair\w*|body|weight|fat|thin|slim|overweight|tall|short|"
    r"attractive|beautiful|handsome|pretty|ugly|poor|rich|cheap|wealth\w*|slum|"
    r"hijab|burqa|niqab|veil|turban|pagri|bindi|tilak|cross|skullcap|religio\w*|hindu|muslim|"
    r"sikh|christian|caste|disab\w*|wheelchair|blind|deaf|scar\w*|ill|sick|pregnan\w*|"
    r"nervous\w*|anxious|confiden\w*|happy|sad|angry|bored|tired|scared|honest\w*|lying)\b",
    re.IGNORECASE,
)


def safe_detail(detail: str | None) -> str | None:
    text = " ".join((detail or "").split())
    if not text or len(text) > MAX_DETAIL_CHARS or _ABOUT_A_PERSON.search(text):
        return None
    return text


# ---------------------------------------------------------------------------
# From photos to words
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class IssueRule:
    code: str
    applies: Callable[[Observation], bool]


@dataclass(frozen=True, slots=True)
class AreaRule:
    """One area of feedback. `counts` says whether a photo is evidence about it
    at all: a photo that does not show the shoulders says nothing on posture."""

    code: str
    counts: Callable[[Observation], bool]
    issues: tuple[IssueRule, ...]


def _is(field: str, *values: str) -> Callable[[Observation], bool]:
    return lambda photo: photo.get(field) in values


def _doing(*names: str) -> Callable[[Observation], bool]:
    return lambda photo: any(name in photo["distractions"] for name in names)


def _usable(photo: Observation) -> bool:
    return (
        photo["unusable_reason"] == "none"
        and photo["confidence"] == "high"
        and photo["real_people"] in ("one", "two_or_more")
    )


def _shows(field: str) -> Callable[[Observation], bool]:
    return lambda photo: _usable(photo) and photo[field] not in ("not_visible", "unclear")


def _eyes_covered(photo: Observation) -> bool:
    return "hand_covering_eyes" in photo["distractions"]


def _eyes_away(photo: Observation) -> bool:
    """Reading notes is said in its own words, and nothing is said twice."""
    return (
        photo.get("eyes") in ("to_one_side", "down")
        and photo["facing"] != "away"
        and "looking_down_at_notes" not in photo["distractions"]
    )


def _turned_away(photo: Observation) -> bool:
    """A head turned a little is judged by its eyes where they were seen: on
    the lens, there is nothing to say."""
    unseen = photo.get("eyes", "not_visible") == "not_visible"
    return bool(photo["facing"] == "away" or (photo["facing"] == "partly_away" and unseen))


AREAS: Final = (
    AreaRule(
        "SETTING",
        # A picture too dark to read is itself evidence about the light.
        lambda photo: _usable(photo) or photo["unusable_reason"] == "too_dark",
        (
            IssueRule("LIGHT_BEHIND", _is("lighting", "bright_behind")),
            IssueRule(
                "LIGHT_DIM",
                lambda p: p["unusable_reason"] == "too_dark" or p["lighting"] == "dim",
            ),
            IssueRule("LIGHT_UNEVEN", _is("lighting", "uneven")),
            IssueRule("BACKGROUND_BUSY", _is("background", "distracting")),
        ),
    ),
    AreaRule(
        "FRAMING",
        _shows("framing"),
        (
            IssueRule("CAMERA_LOW", _is("camera_height", "below_eye_level")),
            IssueRule("CAMERA_HIGH", _is("camera_height", "above_eye_level")),
            IssueRule("TOO_CLOSE", _is("framing", "too_close")),
            IssueRule("TOO_FAR", _is("framing", "too_far")),
            IssueRule("CUT_OFF", _is("framing", "cut_off", "off_centre")),
        ),
    ),
    AreaRule(
        "POSTURE",
        _shows("posture"),
        (
            IssueRule("LEANING_BACK", _is("posture", "reclining", "lying_down")),
            IssueRule("SLOUCHING", _is("posture", "slouching")),
        ),
    ),
    AreaRule(
        "EYE_CONTACT",
        # A face behind a hand may not show which way it points.
        lambda photo: _shows("facing")(photo) or (_usable(photo) and _eyes_covered(photo)),
        (
            IssueRule("EYES_HIDDEN", _eyes_covered),
            IssueRule("READING_NOTES", _doing("looking_down_at_notes")),
            IssueRule("EYES_AWAY", _eyes_away),
            IssueRule("LOOKING_AWAY", _turned_away),
        ),
    ),
    AreaRule(
        "PRESENTATION",
        _shows("attire"),
        (
            IssueRule("CLOTHES_CASUAL", _is("attire", "not_ready")),
            IssueRule("PHONE_IN_HAND", _doing("phone_in_hand")),
            IssueRule("EATING", _doing("eating_or_drinking")),
            IssueRule("MOUTH_COVERED", _doing("hand_covering_mouth")),
        ),
    ),
)

#: Enough photos to say anything about an area, and from enough answers.
MIN_EVIDENCE_PHOTOS: Final = 8
MIN_EVIDENCE_ANSWERS: Final = 3
#: A pattern: this many photos, in at least two answers, and at least this
#: share of the photos that show the area.
MIN_PATTERN_PHOTOS: Final = 3
MIN_PATTERN_ANSWERS: Final = 2
MIN_PATTERN_SHARE: Final = 0.15
FOCUS_SHARE: Final = 0.5

#: Seen in this many sure photos before it is noticed at all.
MIN_NOTICED_PHOTOS: Final = 2
#: Out of the frame, or with no camera, for this long in all.
MIN_ABSENT_SECONDS: Final = 15


@dataclass(frozen=True, slots=True)
class AnswerPhotos:
    """What one answer's photos showed, and how long its camera was off."""

    question_index: int
    observations: Sequence[Observation]
    camera_off_seconds: int = 0


@dataclass(frozen=True, slots=True)
class IssueSeen:
    code: str
    occurrences: int
    question_indexes: tuple[int, ...]
    example: str | None


@dataclass(frozen=True, slots=True)
class AreaFeedback:
    code: str
    samples: int
    question_indexes: tuple[int, ...]
    #: None when there was too little to go on.
    level: str | None
    issues: tuple[IssueSeen, ...]


@dataclass(frozen=True, slots=True)
class Noticed:
    code: str
    question_indexes: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class CameraFeedback:
    areas: tuple[AreaFeedback, ...]
    noticed: tuple[Noticed, ...]
    photos_reviewed: int
    question_indexes: tuple[int, ...]

    @property
    def enough(self) -> bool:
        return bool(self.noticed) or any(area.level for area in self.areas)


_Taken = list[tuple[int, Observation]]


def _answers_in(taken: _Taken) -> tuple[int, ...]:
    return tuple(sorted({index for index, _ in taken}))


def _area_feedback(area: AreaRule, taken: _Taken) -> AreaFeedback:
    evidence = [(index, photo) for index, photo in taken if area.counts(photo)]
    if len(evidence) < MIN_EVIDENCE_PHOTOS or len(_answers_in(evidence)) < MIN_EVIDENCE_ANSWERS:
        return AreaFeedback(area.code, len(evidence), _answers_in(evidence), None, ())
    found: list[tuple[int, IssueSeen]] = []
    for issue in area.issues:
        seen = [(index, photo) for index, photo in evidence if issue.applies(photo)]
        if (
            len(seen) < MIN_PATTERN_PHOTOS
            or len(_answers_in(seen)) < MIN_PATTERN_ANSWERS
            or len(seen) / len(evidence) < MIN_PATTERN_SHARE
        ):
            continue
        example = next((str(p["detail"]) for _, p in seen if p["detail"]), None)
        found.append((len(seen), IssueSeen(issue.code, len(seen), _answers_in(seen), example)))
    if not found:
        return AreaFeedback(area.code, len(evidence), _answers_in(evidence), "STRONG", ())
    found.sort(key=lambda item: -item[0])
    worst = found[0][0] / len(evidence)
    level = "FOCUS_AREA" if worst > FOCUS_SHARE else "DEVELOPING"
    return AreaFeedback(
        area.code, len(evidence), _answers_in(evidence), level, tuple(seen for _, seen in found)
    )


def _noticed(answers: Sequence[AnswerPhotos], taken: _Taken) -> list[Noticed]:
    """Observations, not verdicts: they change no level and reach nobody else."""
    sure = [(i, p) for i, p in taken if p["confidence"] == "high"]
    out: list[Noticed] = []

    others = [(i, p) for i, p in sure if p["real_people"] == "two_or_more"]
    if len(others) >= MIN_NOTICED_PHOTOS:
        out.append(Noticed("ANOTHER_PERSON", _answers_in(others)))

    lying = [(i, p) for i, p in sure if p["posture"] in ("reclining", "lying_down")]
    if len(lying) >= MIN_NOTICED_PHOTOS:
        out.append(Noticed("RECLINING", _answers_in(lying)))

    covered = [(i, p) for i, p in taken if p["unusable_reason"] == "blocked"]
    gone = [
        (i, p) for i, p in sure if p["real_people"] == "none" and p["unusable_reason"] == "none"
    ]
    if len(gone) * PHOTO_INTERVAL_SECONDS >= MIN_ABSENT_SECONDS:
        out.append(Noticed("OUT_OF_FRAME", _answers_in(gone)))

    off = sum(a.camera_off_seconds for a in answers) + len(covered) * PHOTO_INTERVAL_SECONDS
    if off >= MIN_ABSENT_SECONDS:
        during = {a.question_index for a in answers if a.camera_off_seconds > 0}
        out.append(Noticed("CAMERA_OFF", tuple(sorted(during | set(_answers_in(covered))))))
    return out


#: What can be put right during the interview and the student's own device does
#: not see for itself, most useful first. Everything else waits for the report.
LIVE_TIP_CODES: Final = (
    "EYES_HIDDEN",
    "SLOUCHING",
    "LEANING_BACK",
    "READING_NOTES",
    "EYES_AWAY",
    "MOUTH_COVERED",
    "PHONE_IN_HAND",
    "EATING",
    "BACKGROUND_BUSY",
    "CAMERA_LOW",
    "CAMERA_HIGH",
    "LIGHT_UNEVEN",
)
MAX_LIVE_TIPS: Final = 3
#: Of one answer's photos that show the area: a habit, not a moment.
LIVE_TIP_SHARE: Final = 0.25


def live_tips(answers: Sequence[AnswerPhotos]) -> list[str]:
    """What to say while the interview goes on (the client, 2026-12-25), from the
    newest answer reviewed: what was put right since an older one is not said."""
    reviewed = [answer for answer in answers if answer.observations]
    if not reviewed:
        return []
    photos = max(reviewed, key=lambda answer: answer.question_index).observations
    others = [p for p in photos if p["confidence"] == "high" and p["real_people"] == "two_or_more"]
    found = ["SOMEONE_ELSE"] if len(others) >= MIN_NOTICED_PHOTOS else []
    seen: dict[str, int] = {}
    for area in AREAS:
        evidence = [photo for photo in photos if area.counts(photo)]
        for issue in area.issues:
            count = sum(issue.applies(photo) for photo in evidence)
            if count >= MIN_PATTERN_PHOTOS and count >= LIVE_TIP_SHARE * len(evidence):
                seen[issue.code] = count
    # Sorting keeps the order above between two seen equally often.
    found += sorted((code for code in LIVE_TIP_CODES if code in seen), key=lambda c: -seen[c])
    return found[:MAX_LIVE_TIPS]


def assemble(answers: Sequence[AnswerPhotos]) -> CameraFeedback:
    """The camera section of a report, from what was seen in every answer."""
    taken: _Taken = [(a.question_index, photo) for a in answers for photo in a.observations]
    return CameraFeedback(
        areas=tuple(_area_feedback(area, taken) for area in AREAS),
        noticed=tuple(_noticed(answers, taken)),
        photos_reviewed=len(taken),
        question_indexes=_answers_in(taken),
    )
