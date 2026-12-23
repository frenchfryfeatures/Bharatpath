"""courses - pure domain logic

Catalogue, lessons, progress, completion, +30 contribution.

No I/O. No database, no HTTP, no clock, no randomness that is not passed in.
mypy runs in strict mode here and import-linter forbids I/O imports, because
this is the layer the invariant property tests exercise directly.

**Completing a course means every published lesson watched and every
required, published assessment passed** (2026-12-21). Until then the rule was
lessons alone, the client's decision of 2026-09-29 ("there is no assessment");
that line is superseded, and the rule version below moved with it. A course with
no assessments is judged exactly as before.

That matters more than it sounds: a completion moves a real consumer's score by
up to 30 points, so the rule below is a *scoring* rule wearing the clothes of a
progress tracker. It is **versioned**. Every `course_completions` row stores
the `contribution_version` in force when it was written, so replacing this rule
re-scores from a known point instead of silently changing numbers under
existing candidates (invariant 1).
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal
from urllib.parse import parse_qs, urlparse

#: The completion rule in force. **Bump this whenever the rule changes.**
#:
#: Stored on every completion row. Two candidates who completed the same course
#: under different rules are not comparable, and this is what makes that
#: visible rather than invisible. Rows written before 2026-12-21 keep
#: `lessons-watched-1-2026-09-29`.
COMPLETION_RULE_VERSION: Final = "lessons-and-assessments-1-2026-12-21"

#: How a course shares its progress between its items (lessons and required
#: assessments): equally, or by weights staff set. Weights shape the displayed
#: percentage only; they never decide completion.
MarksMode = Literal["AUTOMATIC", "MANUAL"]

#: Invariant 4-prime. Also enforced by a CHECK constraint on `courses`, because
#: a cap that exists only in Python is a cap until someone writes SQL.
MAX_COURSE_CONTRIBUTION: Final = 30


@dataclass(frozen=True, slots=True)
class CourseProgress:
    """What we know about one candidate's progress through one course: of the
    lessons published now, how many they have watched, and of the required,
    published assessments, how many they have passed."""

    lessons_total: int
    lessons_completed: int
    assessments_total: int = 0
    assessments_passed: int = 0


@dataclass(frozen=True, slots=True)
class CompletionDecision:
    complete: bool
    rule_version: str
    reason: str


def evaluate_completion(progress: CourseProgress) -> CompletionDecision:
    """Every published lesson watched and every required assessment passed.
    Nothing else, and nothing less.

    A course with no lessons can never be completed: +30 for watching nothing
    is the refund and the review the catalogue exists to prevent. Passing
    assessments does not make up for it.

    `reason` is a code, not a sentence -- it is read by an admin drill-down
    and rendered in the candidate's language.
    """
    if progress.lessons_total <= 0:
        return CompletionDecision(False, COMPLETION_RULE_VERSION, "course_has_no_lessons")
    if progress.lessons_completed < progress.lessons_total:
        return CompletionDecision(False, COMPLETION_RULE_VERSION, "lessons_incomplete")
    if progress.assessments_passed < progress.assessments_total:
        return CompletionDecision(False, COMPLETION_RULE_VERSION, "assessments_incomplete")
    return CompletionDecision(True, COMPLETION_RULE_VERSION, "complete")


@dataclass(frozen=True, slots=True)
class ProgressItem:
    """One lesson or one required assessment, as the percentage sees it."""

    weight: int  # >= 1
    done: bool


def progress_percent(items: Sequence[ProgressItem]) -> int:
    """Whole percent of the weight that is done, rounded down, so 99.9% never
    reads as done. 100 only when every item is done. No items is 0."""
    if any(item.weight < 1 for item in items):
        raise ValueError("a progress weight is at least 1")
    total = sum(item.weight for item in items)
    if total == 0:
        return 0
    return (100 * sum(item.weight for item in items if item.done)) // total


def resolve_weights(typed: Sequence[int | None]) -> list[int]:
    """MANUAL mode: a weight nobody set counts as the average of those that were
    (half rounds up, never below 1; all unset is 1 each). So an item added to a
    live course neither vanishes from the percentage nor dominates it."""
    set_weights = [w for w in typed if w is not None]
    if not set_weights:
        return [1] * len(typed)
    average = max(1, (sum(set_weights) + len(set_weights) // 2) // len(set_weights))
    return [average if w is None else w for w in typed]


def percent_complete(progress: CourseProgress) -> int:
    """Every lesson and every required assessment counts the same, so a course
    with no assessments reads exactly as it always has."""
    lessons_done = min(progress.lessons_completed, progress.lessons_total)
    passed = min(progress.assessments_passed, progress.assessments_total)
    items = [ProgressItem(1, True)] * max(lessons_done, 0)
    items += [ProgressItem(1, False)] * max(progress.lessons_total - lessons_done, 0)
    items += [ProgressItem(1, True)] * max(passed, 0)
    items += [ProgressItem(1, False)] * max(progress.assessments_total - passed, 0)
    return progress_percent(items)


def displayed_percent(items: Sequence[ProgressItem], progress: CourseProgress) -> int:
    """The number every screen shows (2026-12-21): `progress_percent`, held to
    99 until `evaluate_completion` says the course is complete. So 100 means
    complete and nothing else -- not even for a course with no lesson whose
    assessment is passed."""
    percent = progress_percent(items)
    return percent if evaluate_completion(progress).complete else min(percent, 99)


# ---------------------------------------------------------------------------
# Where a learner stands, and how long they have been away (2026-12-22)
# ---------------------------------------------------------------------------
# What the console's course analytics call a learner. The SQL in
# `admin.course_analytics_repository` mirrors `learner_status` in one CASE and a
# test holds the two equal -- change one, change both. The console takes the
# seven from the reminders' own config (`notifications.course_nudges`), so a
# learner it calls stalled is one being reminded; this is that default.
STALLED_AFTER_DAYS: Final = 7
INACTIVE_AFTER_DAYS: Final = 30

LearnerStatus = Literal["NOT_STARTED", "IN_PROGRESS", "STALLED", "INACTIVE", "COMPLETED"]


def days_inactive(
    *, last_activity_at: datetime | None, purchased_at: datetime, now: datetime
) -> int:
    """Whole elapsed 24-hour periods since the last activity, or since the
    purchase for someone who never opened the course. Never negative."""
    since = last_activity_at if last_activity_at is not None else purchased_at
    return max((now - since) // timedelta(days=1), 0)


def learner_status(
    *,
    completed: bool,
    last_activity_at: datetime | None,
    now: datetime,
    stalled_after_days: int = STALLED_AFTER_DAYS,
    inactive_after_days: int = INACTIVE_AFTER_DAYS,
) -> LearnerStatus:
    """Exclusive: a completion on record wins; no activity at all is
    NOT_STARTED (a purchase is not activity); otherwise how long idle decides.
    The boundaries are `>=`, so "idle for 7 days" and STALLED agree."""
    if completed:
        return "COMPLETED"
    if last_activity_at is None:
        return "NOT_STARTED"
    idle = now - last_activity_at
    if idle >= timedelta(days=inactive_after_days):
        return "INACTIVE"
    if idle >= timedelta(days=stalled_after_days):
        return "STALLED"
    return "IN_PROGRESS"


def clamp_contribution(points: int) -> int:
    """Bound a course's contribution. Invariant 4-prime.

    A pure function so the property tests can throw any ordering or quantity of
    completions at it: no sequence of them may exceed the cap.
    """
    return max(0, min(points, MAX_COURSE_CONTRIBUTION))


# ---------------------------------------------------------------------------
# Watching a lesson
# ---------------------------------------------------------------------------
#: Watched means reaching this far into it. The last seconds of a lesson are
#: usually a sign-off, and a player rarely reports the very end.
WATCHED_FRACTION: Final = 0.9

#: ...and at least this share of the lesson's length having passed since it
#: was first opened. A lesson counts toward a score, so dragging the slider to
#: the end is not watching it. Generous on purpose: people watch at 1.5x.
MIN_ELAPSED_FRACTION: Final = 0.5


#: A course made in the console costs at least a rupee: a free checkout needs a
#: 100% discount code (`ck_payments_complimentary`), so a price of nothing
#: could not be bought.
MIN_COURSE_PRICE_MINOR: Final = 100
MAX_COURSE_PRICE_MINOR: Final = 10_000_000


def course_code(title: str, suffix: str) -> str:
    """The code of a course made in the console: the title in capitals, so a
    person can tell two apart, and a random tail so it is unique. Purchases,
    completions and lessons are keyed on it, so it never changes."""
    slug = "_".join(re.findall(r"[A-Z0-9]+", title.upper()))[:40].strip("_")
    return "_".join(part for part in ("COURSE", slug, suffix.upper()) if part)


def clamp_position(position_seconds: int, *, duration_seconds: int) -> int:
    return max(0, min(position_seconds, duration_seconds))


def lesson_watched(
    *,
    duration_seconds: int,
    furthest_seconds: int,
    first_opened_at: datetime,
    now: datetime,
) -> bool:
    """Whether a lesson counts as watched: far enough in, for long enough.

    The client reports where the player is; it cannot report that time has
    passed, so the elapsed half is measured from our own first record of the
    lesson being opened.
    """
    if duration_seconds <= 0:
        return False
    reached = furthest_seconds >= math.ceil(WATCHED_FRACTION * duration_seconds)
    elapsed = now - first_opened_at >= timedelta(seconds=MIN_ELAPSED_FRACTION * duration_seconds)
    return reached and elapsed


# ---------------------------------------------------------------------------
# Lesson media (2026-09-29)
# ---------------------------------------------------------------------------
# A lesson is either a YouTube video, embedded, or a file uploaded to our own
# bucket and served by presigned GET. The client asked for both.
#
# **An unlisted YouTube video is not behind the paywall.** Anyone holding the
# link can watch it. It is convenient, and it is the client's choice; an
# upload is the option that actually keeps a lesson for paying candidates.

MEDIA_YOUTUBE: Final = "YOUTUBE"
MEDIA_UPLOAD: Final = "UPLOAD"
MEDIA_KINDS: Final = (MEDIA_YOUTUBE, MEDIA_UPLOAD)

#: An embed that sets no tracking cookie until the video plays.
YOUTUBE_EMBED_BASE: Final = "https://www.youtube-nocookie.com/embed/"
_YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_YOUTUBE_HOSTS: Final = frozenset(
    {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"}
)

#: MP4 and WebM: what every browser and both phone platforms play natively.
ACCEPTED_VIDEO_TYPES: Final = ("video/mp4", "video/webm")
#: A lesson of an hour at a good bitrate. Checked on the stored object: a
#: presigned PUT cannot enforce a size.
MAX_VIDEO_BYTES: Final = 2 * 1024 * 1024 * 1024
MIN_VIDEO_BYTES: Final = 10 * 1024

MAX_LESSON_SECONDS: Final = 4 * 60 * 60


def youtube_video_id(url: str) -> str | None:
    """The 11-character video id from a YouTube link, or None.

    Accepts watch, share (`youtu.be`), embed, shorts and live links. **Only
    YouTube's own hosts**: anything else is refused rather than embedded,
    because an embed is a page we put in front of a candidate.
    """
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("https", "http") or (parsed.hostname or "") not in _YOUTUBE_HOSTS:
        return None
    host = parsed.hostname or ""
    parts = [p for p in parsed.path.split("/") if p]
    candidate: str | None = None
    if host == "youtu.be":
        candidate = parts[0] if parts else None
    elif parts[:1] == ["watch"]:
        values = parse_qs(parsed.query).get("v") or []
        candidate = values[0] if values else None
    elif len(parts) >= 2 and parts[0] in ("embed", "shorts", "live", "v"):
        candidate = parts[1]
    return candidate if candidate is not None and _YOUTUBE_ID.match(candidate) else None


def youtube_embed_url(video_id: str) -> str:
    return f"{YOUTUBE_EMBED_BASE}{video_id}"


def sniff_video(head: bytes) -> str | None:
    """The container, from its magic bytes. Never from a Content-Type."""
    if len(head) >= 12 and head[4:8] == b"ftyp":
        return "video/mp4"
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return "video/webm"
    return None


def lesson_media_key(*, course_code: str, lesson_id: str) -> str:
    """Derived from ids the server issued; staff never name a key."""
    return f"course-media/{course_code}/{lesson_id}"
