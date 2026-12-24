"""courses - business rules and transaction boundaries

Catalogue, purchase, completion, +30 contribution.

Services own the transaction. They never touch `Request`, and anything that
reveals private data writes its audit row on the same session before the
transaction closes.

**A purchase is recorded by billing, after a verified callback, and nowhere
else** (`record_purchase`). The database refuses a purchase row whose payment
is not verified, so there is no second way in.

**A completion moves a score (invariant 3), so it is written here and by no
route.** Since 2026-09-29 the rule is the client's: every published lesson
watched (`domain.evaluate_completion`). A candidate reports where they are in
a lesson (`record_progress`); the server decides whether that lesson is
watched (`domain.lesson_watched`) and, when the last one is, records the
completion **as the system**. `record_completion` still refuses any caller
that is not the system or platform staff, and **no endpoint records a
completion directly**.

**Lessons are built by staff** (`create_module`, `create_lesson`, ...), each a
YouTube video or an uploaded file, and the course goes on sale only when staff
publish it with at least one playable lesson (`set_published`).

**This module imports nothing from `scoring`** (invariant 4'). Scoring reads
`contributions_for` when it computes a score.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.audit import AuditAction, audit_event
from app.core.deps import PLATFORM_STAFF
from app.core.errors import ConflictError, NotFoundError, PermissionDeniedError
from app.core.errors import ValidationError as AppValidationError
from app.core.logging import get_logger
from app.core.outbox import emit
from app.modules.courses import assessment_repository, repository
from app.modules.courses.catalogue import COURSE_CODE, COURSE_TITLE
from app.modules.courses.domain import (
    ACCEPTED_VIDEO_TYPES,
    MAX_COURSE_CONTRIBUTION,
    MAX_VIDEO_BYTES,
    MEDIA_UPLOAD,
    MEDIA_YOUTUBE,
    MIN_VIDEO_BYTES,
    CourseProgress,
    ProgressItem,
    clamp_contribution,
    clamp_position,
    course_code,
    displayed_percent,
    evaluate_completion,
    lesson_media_key,
    lesson_watched,
    resolve_weights,
    sniff_video,
    youtube_embed_url,
    youtube_video_id,
)
from app.modules.courses.events import COMPLETION_RECORDED
from app.modules.courses.models import (
    Course,
    CourseCompletion,
    CourseLesson,
    CourseLessonProgress,
    CourseModule,
)
from app.modules.notifications.domain import CourseNudgeRules, DueCourse, course_nudge_delay
from app.modules.subscriptions.catalogue import COURSE_PRODUCT
from app.settings import Settings, get_settings

logger = get_logger(__name__)

#: The actor role for writes the platform makes itself -- a graded assessment,
#: when one exists.
SYSTEM_ACTOR: Final = "SYSTEM"

#: Who may record a completion. Never CANDIDATE.
COMPLETION_WRITER_ROLES: Final = frozenset({SYSTEM_ACTOR, PLATFORM_STAFF})


class CourseNotFoundError(NotFoundError):
    code = "course_not_found"
    title = "Course not found"


class CourseAlreadyPurchasedError(ConflictError):
    code = "course_already_purchased"
    title = "This course is already yours"


class CourseNotPurchasedError(ConflictError):
    code = "course_not_purchased"
    title = "This course has not been bought"


class CourseModuleNotFoundError(NotFoundError):
    code = "course_module_not_found"
    title = "Course module not found"


class CourseLessonNotFoundError(NotFoundError):
    code = "course_lesson_not_found"
    title = "Lesson not found"


class CourseLessonMediaInvalidError(AppValidationError):
    """`params.reason`: `youtube_url_invalid`, `media_kind_mismatch`,
    `upload_missing`, `upload_not_video`, `upload_too_large`, `upload_too_small`."""

    code = "course_lesson_media_invalid"
    title = "The lesson's video cannot be used"


class CourseTitleTakenError(ConflictError):
    code = "course_title_taken"
    title = "A course with this title already exists"


class CourseOrderStaleError(ConflictError):
    code = "course_order_stale"
    title = "The list has changed since it was loaded"


class CourseNotPublishableError(ConflictError):
    """A course goes on sale only with at least one playable lesson."""

    code = "course_not_publishable"
    title = "Add a playable lesson before publishing"


class AssessmentAnchorActiveError(ConflictError):
    """A video or module that a published assessment follows cannot be switched
    off: learners would be left with an assessment whose videos they cannot
    reach. Take the assessment down first."""

    code = "assessment_anchor_active"
    title = "A published assessment follows this video or module"


class CourseNotCompleteError(AppValidationError):
    """`params.reason` is the completion rule's code, e.g. `assessment_not_passed`."""

    code = "course_not_complete"
    title = "The course is not complete"


@dataclass(frozen=True, slots=True)
class Progress:
    """Where a learner stands in a course. `percent` is what the lessons and
    required assessments add up to (`domain.displayed_percent`: below 100 until
    the completion rule says complete); `shown(completed)` is what a screen
    prints."""

    lessons_total: int
    lessons_completed: int
    assessments_total: int
    assessments_passed: int
    percent: int

    @property
    def counts(self) -> CourseProgress:
        return CourseProgress(
            lessons_total=self.lessons_total,
            lessons_completed=self.lessons_completed,
            assessments_total=self.assessments_total,
            assessments_passed=self.assessments_passed,
        )

    def shown(self, completed: bool) -> int:
        """100 whenever a completion is on record. A completion is a latch:
        an assessment staff add afterwards must not turn someone's finished
        course into 90%."""
        return 100 if completed else self.percent


@dataclass(frozen=True, slots=True)
class CatalogueEntry:
    course: Course
    purchased: bool
    completed: bool
    progress: Progress

    @property
    def lessons_total(self) -> int:
        return self.progress.lessons_total

    @property
    def lessons_completed(self) -> int:
        return self.progress.lessons_completed

    @property
    def assessments_total(self) -> int:
        return self.progress.assessments_total

    @property
    def assessments_passed(self) -> int:
        return self.progress.assessments_passed

    @property
    def percent_complete(self) -> int:
        return self.progress.shown(self.completed)


@dataclass(frozen=True, slots=True)
class CompletionResult:
    completion: CourseCompletion
    created: bool


@dataclass(frozen=True, slots=True)
class CourseContribution:
    """One completion as scoring folds it in."""

    completion_id: uuid.UUID
    course_id: uuid.UUID
    points: int
    contribution_version: str


async def _published_lessons(session: AsyncSession, *, code: str) -> list[CourseLesson]:
    modules = await repository.modules_for(session, course_code=code)
    return await repository.lessons_for(session, module_ids=[m.id for m in modules])


async def _watched_ids(
    session: AsyncSession, *, user_id: uuid.UUID, lessons: list[CourseLesson]
) -> set[uuid.UUID]:
    rows = await repository.progress_for(
        session, user_id=user_id, lesson_ids=[lesson.id for lesson in lessons]
    )
    return {r.lesson_id for r in rows if r.completed_at is not None}


async def list_catalogue(session: AsyncSession, *, user_id: uuid.UUID) -> list[CatalogueEntry]:
    """Courses on sale, each saying whether this candidate owns it. **A course
    is on sale only once staff publish it** with a playable lesson
    (`set_published`), so an empty course is never sold: +30 points for
    watching nothing is the refund and the review this exists to prevent.

    Ownership is by course code, so a buyer of an earlier price keeps it."""
    courses = await repository.active_courses(session)
    purchased = await repository.purchased_course_codes(session, user_id=user_id)
    completed = await repository.completed_course_codes(session, user_id=user_id)
    entries: list[CatalogueEntry] = []
    seen: set[str] = set()
    for course in courses:
        if course.code in seen:
            continue
        seen.add(course.code)
        progress = await course_progress(session, user_id=user_id, code=course.code)
        entries.append(
            CatalogueEntry(course, course.code in purchased, course.code in completed, progress)
        )
    return entries


async def purchasable_course(
    session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID
) -> Course:
    """An active course this user does not own. Purchasable once (client,
    2026-08-27), and the unique key on purchases holds that too."""
    course = await repository.get_course(session, course_id=course_id)
    if course is None or not course.active:
        raise CourseNotFoundError()
    if await repository.purchase_for_code(session, user_id=user_id, code=course.code) is not None:
        raise CourseAlreadyPurchasedError()
    return course


async def record_purchase(
    session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID, payment_id: uuid.UUID
) -> bool:
    """Called by billing after a verified callback. False if already owned --
    a second verified payment for the same course grants nothing twice."""
    created = await repository.insert_purchase(
        session, user_id=user_id, course_id=course_id, payment_id=payment_id
    )
    if not created:
        logger.warning("course_purchase_already_recorded", course_id=str(course_id))
    return created


async def record_completion(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    progress: CourseProgress,
    actor_id: uuid.UUID | None,
    actor_role: str,
    request_id: str | None = None,
) -> CompletionResult:
    """**A score-moving write.** Role-restricted, purchase-gated, judged by the
    versioned completion rule, audited in this transaction, and announced to
    scoring through the outbox -- so a rolled-back completion never re-scores.

    Idempotent: a second call returns the recorded completion and writes, audits
    and emits nothing.
    """
    if actor_role not in COMPLETION_WRITER_ROLES:
        raise PermissionDeniedError(code="course_completion_not_writable")
    course = await repository.get_course(session, course_id=course_id)
    if course is None:
        raise CourseNotFoundError()
    if not await repository.has_purchase(session, user_id=user_id, course_id=course_id):
        raise CourseNotPurchasedError()

    existing = await repository.get_completion(session, user_id=user_id, course_id=course_id)
    if existing is not None:
        return CompletionResult(existing, created=False)

    decision = evaluate_completion(progress)
    if not decision.complete:
        raise CourseNotCompleteError(params={"reason": decision.reason})

    points = clamp_contribution(course.contribution_points)
    row = await repository.insert_completion(
        session,
        user_id=user_id,
        course_id=course_id,
        contribution_version=decision.rule_version,
        points_awarded=points,
    )
    if row is None:
        # Recorded by a concurrent call between the read and the insert.
        raced = await repository.get_completion(session, user_id=user_id, course_id=course_id)
        if raced is None:  # pragma: no cover - the conflict means it exists
            raise CourseNotPurchasedError()
        return CompletionResult(raced, created=False)

    await audit_event(
        session,
        action=AuditAction.COURSE_COMPLETION_RECORDED,
        actor_id=actor_id,
        actor_role=actor_role,
        target_type="course_completion",
        target_id=row.id,
        request_id=request_id,
        metadata={
            "candidate_id": str(user_id),
            "course_id": str(course_id),
            "points_awarded": points,
            "rule_version": decision.rule_version,
        },
    )
    await emit(
        session,
        event_type=COMPLETION_RECORDED,
        aggregate_type="course_completion",
        aggregate_id=row.id,
        payload={
            "user_id": str(user_id),
            "course_id": str(course_id),
            "completion_id": str(row.id),
            "points_awarded": points,
        },
    )
    logger.info("course_completion_recorded", course_id=str(course_id), points=points)
    return CompletionResult(row, created=True)


async def contributions_for(
    session: AsyncSession, *, user_id: uuid.UUID
) -> list[CourseContribution]:
    """Every completion this candidate has, at the points frozen on each."""
    return [
        CourseContribution(
            completion_id=row.id,
            course_id=row.course_id,
            points=clamp_contribution(row.points_awarded),
            contribution_version=row.contribution_version,
        )
        for row in await repository.completions_for(session, user_id=user_id)
    ]


async def sync_catalogue(session: AsyncSession) -> int:
    """Write the one course from `catalogue.py`. Returns the rows written.

    A changed title, price or contribution is a new version, never an edit,
    as for plans. **Whether it is on sale is not decided here**: it is off
    when first written and staff turn it on with `set_published` once it has
    a playable lesson. A new version keeps whatever the previous one was, so
    re-running the seed never takes a published course off sale or puts an
    empty one on.
    """
    desired = (COURSE_TITLE, COURSE_PRODUCT.price_minor, MAX_COURSE_CONTRIBUTION)
    latest = await repository.latest_course_version(session, code=COURSE_CODE)
    if (
        latest is not None
        and (latest.title, latest.price_minor, latest.contribution_points) == desired
    ):
        return 0
    active = latest.active if latest is not None else False
    if latest is not None:
        latest.active = False
    await repository.insert_course(
        session,
        code=COURSE_CODE,
        title=COURSE_TITLE,
        price_minor=COURSE_PRODUCT.price_minor,
        contribution_points=MAX_COURSE_CONTRIBUTION,
        active=active,
        version=latest.version + 1 if latest is not None else 1,
    )
    return 1


# ---------------------------------------------------------------------------
# Lessons, as a candidate sees them (2026-09-29)
# ---------------------------------------------------------------------------
#: A presigned lesson link lasts as long as the longest lesson, so seeking
#: late in a video does not fail on an expired signature.
LESSON_URL_TTL_SECONDS: Final = 4 * 60 * 60


@dataclass(frozen=True, slots=True)
class LessonView:
    lesson: CourseLesson
    #: None while the course is locked -- never a link to a video not bought.
    media_url: str | None
    position_seconds: int
    completed_at: datetime | None


@dataclass(frozen=True, slots=True)
class ModuleView:
    module: CourseModule
    lessons: tuple[LessonView, ...]


@dataclass(frozen=True, slots=True)
class CourseView:
    course: Course
    purchased: bool
    completed: bool
    modules: tuple[ModuleView, ...]
    progress: Progress

    @property
    def lessons_total(self) -> int:
        return self.progress.lessons_total

    @property
    def lessons_completed(self) -> int:
        return self.progress.lessons_completed

    @property
    def assessments_total(self) -> int:
        return self.progress.assessments_total

    @property
    def assessments_passed(self) -> int:
        return self.progress.assessments_passed

    @property
    def percent_complete(self) -> int:
        return self.progress.shown(self.completed)


async def _media_url(lesson: CourseLesson, *, settings: Settings) -> str | None:
    if lesson.media_kind == MEDIA_YOUTUBE and lesson.youtube_video_id:
        return youtube_embed_url(lesson.youtube_video_id)
    if lesson.media_kind == MEDIA_UPLOAD and lesson.s3_key and lesson.media_ready_at:
        return await storage.presign_get(
            bucket=settings.s3_bucket_course_media,
            key=lesson.s3_key,
            expires_in=LESSON_URL_TTL_SECONDS,
            content_type=lesson.mime,
        )
    return None


async def course_detail(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    settings: Settings | None = None,
) -> CourseView:
    """The syllabus of a course on sale, or of one this candidate bought.

    **Locked until bought**: module and lesson titles and lengths are shown so
    the candidate can see what they would get, and `media_url` is None on
    every lesson until the purchase is recorded.

    Opening one not bought is remembered (`course_views`): it is what the
    reminder about it, and the console's funnel, are built on.
    """
    settings = settings or get_settings()
    course = await repository.get_course(session, course_id=course_id)
    if course is None:
        raise CourseNotFoundError()
    purchase = await repository.purchase_for_code(session, user_id=user_id, code=course.code)
    if not course.active and purchase is None:
        raise CourseNotFoundError()
    if purchase is None:
        await repository.touch_view(
            session, user_id=user_id, course_code=course.code, now=datetime.now(UTC)
        )
    completed = course.code in await repository.completed_course_codes(session, user_id=user_id)
    modules = await repository.modules_for(session, course_code=course.code)
    lessons = await repository.lessons_for(session, module_ids=[m.id for m in modules])
    progress = {
        p.lesson_id: p
        for p in await repository.progress_for(
            session, user_id=user_id, lesson_ids=[lesson.id for lesson in lessons]
        )
    }
    views: list[ModuleView] = []
    for module in modules:
        mine: list[LessonView] = []
        for lesson in (x for x in lessons if x.module_id == module.id):
            row = progress.get(lesson.id)
            mine.append(
                LessonView(
                    lesson=lesson,
                    media_url=await _media_url(lesson, settings=settings) if purchase else None,
                    position_seconds=row.position_seconds if row else 0,
                    completed_at=row.completed_at if row else None,
                )
            )
        if mine:
            views.append(ModuleView(module, tuple(mine)))
    return CourseView(
        course=course,
        purchased=purchase is not None,
        completed=completed,
        modules=tuple(views),
        progress=await course_progress(session, user_id=user_id, code=course.code),
    )


@dataclass(frozen=True, slots=True)
class ProgressResult:
    progress: CourseLessonProgress
    #: This report made the lesson count as watched.
    lesson_completed_now: bool
    course: Progress
    #: The course completion this report recorded, if it was the last thing owed.
    course_completed_now: bool
    #: A completion is on record, this report's or an earlier one's.
    course_completed: bool

    @property
    def lessons_total(self) -> int:
        return self.course.lessons_total

    @property
    def lessons_completed(self) -> int:
        return self.course.lessons_completed

    @property
    def percent_complete(self) -> int:
        return self.course.shown(self.course_completed)


async def record_progress(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    lesson_id: uuid.UUID,
    position_seconds: int,
    now: datetime | None = None,
    request_id: str | None = None,
) -> ProgressResult:
    """Where the candidate is in a lesson. The app reports it every few
    seconds while playing and when it pauses or closes.

    **The server decides "watched"** (`domain.lesson_watched`): long enough
    since first opened. When that makes every published
    lesson watched, the completion is recorded here, **as the system**, in the
    same transaction -- the score moves because of what the rule saw, never
    because a candidate said they were done.
    """
    now = now or datetime.now(UTC)
    course = await repository.get_course(session, course_id=course_id)
    if course is None:
        raise CourseNotFoundError()
    purchase = await repository.purchase_for_code(session, user_id=user_id, code=course.code)
    if purchase is None:
        raise CourseNotPurchasedError()
    lessons = await _published_lessons(session, code=course.code)
    lesson = next((x for x in lessons if x.id == lesson_id), None)
    if lesson is None:
        raise CourseLessonNotFoundError()

    row = await repository.lock_progress(session, user_id=user_id, lesson_id=lesson_id)
    position = clamp_position(position_seconds, duration_seconds=lesson.duration_seconds)
    row.position_seconds = position
    row.furthest_seconds = max(row.furthest_seconds, position)
    newly = row.completed_at is None and lesson_watched(
        duration_seconds=lesson.duration_seconds,
        furthest_seconds=row.furthest_seconds,
        first_opened_at=row.first_opened_at,
        now=now,
    )
    if newly:
        row.completed_at = now
    await repository.save(session, row)

    course_done = False
    if newly:
        course_done = await complete_if_done(
            session, user_id=user_id, course_id=purchase.course_id, request_id=request_id
        )
        from app.modules.notifications.outcomes import record as record_marketing_action

        await record_marketing_action(session, user_id, "lesson", target=purchase.course_id)
    completed = course_done or course.code in await repository.completed_course_codes(
        session, user_id=user_id
    )
    return ProgressResult(
        row,
        newly,
        await course_progress(session, user_id=user_id, code=course.code),
        course_done,
        completed,
    )


async def course_progress(session: AsyncSession, *, user_id: uuid.UUID, code: str) -> Progress:
    """**The only place a course percentage is computed.** Items are the
    published lessons and the required, published assessments; each counts the
    same in AUTOMATIC and by its weight in MANUAL (a weight nobody set is the
    average of those that were). Weights shape the number only: whether the
    course is complete is `evaluate_completion`'s, and until it says so the
    number stays below 100."""
    lessons = await _published_lessons(session, code=code)
    watched = await _watched_ids(session, user_id=user_id, lessons=lessons)
    assessments = [
        a for a in await assessment_repository.live_assessments(session, code=code) if a.required
    ]
    passed = await assessment_repository.passed_assessment_ids(
        session, user_id=user_id, assessment_ids=[a.id for a in assessments]
    )
    mode = await assessment_repository.marks_mode(session, code=code)
    typed = [lesson.weight for lesson in lessons] + [a.weight for a in assessments]
    weights = resolve_weights(typed) if mode == "MANUAL" else [1] * len(typed)
    done = [lesson.id in watched for lesson in lessons] + [a.id in passed for a in assessments]
    counts = CourseProgress(
        lessons_total=len(lessons),
        lessons_completed=len(watched),
        assessments_total=len(assessments),
        assessments_passed=len(passed),
    )
    items = [ProgressItem(weight, is_done) for weight, is_done in zip(weights, done, strict=True)]
    return Progress(
        lessons_total=counts.lessons_total,
        lessons_completed=counts.lessons_completed,
        assessments_total=counts.assessments_total,
        assessments_passed=counts.assessments_passed,
        percent=displayed_percent(items, counts),
    )


async def complete_if_done(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    request_id: str | None = None,
) -> bool:
    """Record the completion, as the system, if the rule now says so. The one
    function both triggers call -- a lesson becoming watched and an assessment
    being passed -- so the two cannot disagree about when a course is done.

    True only when **this call** recorded it. A course already completed stays
    completed whatever has been added since: `record_completion` is idempotent.
    Serialised per learner and course, so the last video and the last pass
    arriving together cannot each judge the course unfinished."""
    course = await repository.get_course(session, course_id=course_id)
    if course is None:
        raise CourseNotFoundError()
    await repository.lock_completion(session, user_id=user_id, course_code=course.code)
    progress = await course_progress(session, user_id=user_id, code=course.code)
    if not evaluate_completion(progress.counts).complete:
        return False
    result = await record_completion(
        session,
        user_id=user_id,
        course_id=course_id,
        progress=progress.counts,
        actor_id=None,
        actor_role=SYSTEM_ACTOR,
        request_id=request_id,
    )
    return result.created


async def complete_waiting_learners(session: AsyncSession, *, code: str) -> int:
    """Record the completion of everyone staff's last change has just made done.

    Both triggers of `complete_if_done` are a learner's own act -- a lesson
    watched, an assessment passed -- so when staff stop asking for something
    (an assessment taken down, switched off or made optional), a learner who has
    done everything else has nothing left to do that would fire one. They would
    read 100 for good with no completion on record, and no points. Called from
    those changes, in their transaction; the count is how many it recorded."""
    waiting = await repository.buyers_done_by_the_rule(session, code=code)
    recorded = 0
    for user_id, course_id in waiting:
        if await complete_if_done(session, user_id=user_id, course_id=course_id):
            recorded += 1
    return recorded


@dataclass(frozen=True, slots=True)
class CourseStatus:
    """One course, as staff or a college (with consent) see a candidate's
    progress through it."""

    code: str
    title: str
    purchased: bool
    purchased_at: datetime | None
    progress: Progress
    completed_at: datetime | None

    @property
    def lessons_total(self) -> int:
        return self.progress.lessons_total

    @property
    def lessons_completed(self) -> int:
        return self.progress.lessons_completed

    @property
    def percent_complete(self) -> int:
        """The learner's own number, whoever is asking (the console's drill-down
        and the learner's list never disagree)."""
        return self.progress.shown(self.completed_at is not None)


async def status_for(session: AsyncSession, *, user_id: uuid.UUID) -> list[CourseStatus]:
    """Every course on sale or bought: whether bought, how far, whether done.
    Read by the console and by a college's consented view, on their sessions."""
    courses = {c.code: c for c in await repository.active_courses(session)}
    for code in await repository.purchased_course_codes(session, user_id=user_id):
        if code not in courses:
            latest = await repository.latest_course_version(session, code=code)
            if latest is not None:
                courses[code] = latest
    completions = {
        c.course_id: c for c in await repository.completions_for(session, user_id=user_id)
    }
    out: list[CourseStatus] = []
    for code, course in sorted(courses.items()):
        purchase = await repository.purchase_for_code(session, user_id=user_id, code=code)
        completion = completions.get(purchase.course_id) if purchase else None
        out.append(
            CourseStatus(
                code=code,
                title=course.title,
                purchased=purchase is not None,
                purchased_at=purchase.purchased_at if purchase else None,
                progress=await course_progress(session, user_id=user_id, code=code),
                completed_at=completion.completed_at if completion else None,
            )
        )
    return out


# ---------------------------------------------------------------------------
# Who has gone quiet -- the weekly reminders (2026-12-22)
# ---------------------------------------------------------------------------
# This module owns the tables, so it answers who is waiting on what. Whether to
# say so today is `notifications.service.course_nudge_page`.


async def people_with_course_interest(
    session: AsyncSession, *, after_id: uuid.UUID | None, limit: int
) -> list[uuid.UUID]:
    return await repository.people_with_course_interest(session, after_id=after_id, limit=limit)


async def course_nudge_candidates(
    session: AsyncSession, *, user_ids: list[uuid.UUID], now: datetime, rules: CourseNudgeRules
) -> list[DueCourse]:
    """Every reason to remind these people about a course, past its first wait.
    Only people who still have access, and never a course they finished."""
    if not user_ids:
        return []
    rows = await repository.waiting_courses(
        session,
        user_ids=user_ids,
        now=now,
        continue_before=now - course_nudge_delay("COURSE_CONTINUE", rules),
        checkout_before=now - course_nudge_delay("COURSE_FINISH_CHECKOUT", rules),
        viewed_before=now - course_nudge_delay("COURSE_VIEWED", rules),
    )
    return [
        DueCourse(
            user_id=row["user_id"],
            course_code=row["code"],
            kind=row["kind"],
            anchor_at=row["anchor_at"],
            course_id=row["course_id"],
            title=row["title"],
        )
        for row in rows
    ]


# ---------------------------------------------------------------------------
# Building the course -- the console (2026-09-29)
# ---------------------------------------------------------------------------
# Called by `admin.service`, which decides who may and writes the audit row.


@dataclass(frozen=True, slots=True)
class AdminCourseView:
    course: Course
    modules: tuple[tuple[CourseModule, tuple[CourseLesson, ...]], ...]


async def admin_courses(session: AsyncSession) -> list[AdminCourseView]:
    """Every course code at its latest version, with every module and lesson,
    switched off or not yet ready included."""
    out: list[AdminCourseView] = []
    for code in await repository.course_codes(session):
        course = await repository.latest_course_version(session, code=code)
        if course is None:  # pragma: no cover - the code came from a row
            continue
        modules = await repository.modules_for(session, course_code=code, include_inactive=True)
        lessons = await repository.lessons_for(
            session, module_ids=[m.id for m in modules], include_inactive=True
        )
        out.append(
            AdminCourseView(
                course,
                tuple((m, tuple(x for x in lessons if x.module_id == m.id)) for m in modules),
            )
        )
    return out


async def _course_by_code(session: AsyncSession, code: str) -> Course:
    course = await repository.latest_course_version(session, code=code)
    if course is None:
        raise CourseNotFoundError()
    return course


async def course_by_code(session: AsyncSession, *, code: str) -> Course:
    """A course at its latest version, or `CourseNotFoundError`. For callers in
    other modules that need the row (to name it in an audit entry)."""
    return await _course_by_code(session, code)


async def create_module(
    session: AsyncSession,
    *,
    code: str,
    title: str,
    sort_order: int | None,
    created_by: uuid.UUID,
) -> CourseModule:
    await _course_by_code(session, code)
    if sort_order is None:
        sort_order = await repository.last_module_order(session, course_code=code) + 1
    return await repository.insert_module(
        session, course_code=code, title=title, sort_order=sort_order, created_by=created_by
    )


async def update_module(
    session: AsyncSession,
    *,
    module_id: uuid.UUID,
    title: str | None,
    sort_order: int | None,
    active: bool | None,
) -> tuple[CourseModule, list[str]]:
    row = await repository.get_module(session, module_id=module_id, lock=True)
    if row is None:
        raise CourseModuleNotFoundError()
    if (
        active is False
        and row.active
        and await assessment_repository.holds_module(session, module_id=module_id)
    ):
        raise AssessmentAnchorActiveError()
    moved: list[str] = []
    for field, value in (("title", title), ("sort_order", sort_order), ("active", active)):
        if value is not None and getattr(row, field) != value:
            setattr(row, field, value)
            moved.append(field)
    if moved:
        await repository.save(session, row)
    return row, moved


async def _renumber(
    session: AsyncSession, rows: Sequence[CourseModule | CourseLesson], ids: list[uuid.UUID]
) -> None:
    """`ids` names every row once, in the new order. Anything else means the
    sender's list is out of date, and nothing moves."""
    by_id = {row.id: row for row in rows}
    if len(ids) != len(by_id) or set(ids) != set(by_id):
        raise CourseOrderStaleError()
    for position, item_id in enumerate(ids, start=1):
        row = by_id[item_id]
        if row.sort_order != position:
            row.sort_order = position
            await repository.save(session, row)


async def reorder_modules(session: AsyncSession, *, code: str, ids: list[uuid.UUID]) -> Course:
    course = await _course_by_code(session, code)
    rows = await repository.modules_for(session, course_code=code, include_inactive=True, lock=True)
    await _renumber(session, rows, ids)
    return course


async def reorder_lessons(
    session: AsyncSession, *, module_id: uuid.UUID, ids: list[uuid.UUID]
) -> CourseModule:
    module = await repository.get_module(session, module_id=module_id)
    if module is None:
        raise CourseModuleNotFoundError()
    rows = await repository.lessons_for(
        session, module_ids=[module_id], include_inactive=True, lock=True
    )
    await _renumber(session, rows, ids)
    return module


def _youtube_id_or_refuse(url: str) -> str:
    video_id = youtube_video_id(url)
    if video_id is None:
        raise CourseLessonMediaInvalidError(params={"reason": "youtube_url_invalid"})
    return video_id


async def create_lesson(
    session: AsyncSession,
    *,
    module_id: uuid.UUID,
    title: str,
    description: str | None,
    duration_seconds: int,
    sort_order: int | None,
    youtube_url: str | None,
    created_by: uuid.UUID,
    now: datetime | None = None,
) -> CourseLesson:
    """A YouTube lesson is playable at once. Without a link the lesson waits
    for its upload: `issue_lesson_upload`, PUT the file, then
    `confirm_lesson_upload`, and only then do candidates see it."""
    module = await repository.get_module(session, module_id=module_id)
    if module is None:
        raise CourseModuleNotFoundError()
    if sort_order is None:
        sort_order = await repository.last_lesson_order(session, module_id=module_id) + 1
    lesson_id = uuid.uuid4()
    if youtube_url is not None:
        media: dict[str, object] = {
            "media_kind": MEDIA_YOUTUBE,
            "youtube_video_id": _youtube_id_or_refuse(youtube_url),
            "media_ready_at": now or datetime.now(UTC),
        }
    else:
        media = {
            "media_kind": MEDIA_UPLOAD,
            "s3_key": lesson_media_key(course_code=module.course_code, lesson_id=str(lesson_id)),
        }
    return await repository.insert_lesson(
        session,
        id=lesson_id,
        module_id=module_id,
        title=title,
        description=description,
        duration_seconds=duration_seconds,
        sort_order=sort_order,
        created_by=created_by,
        **media,
    )


async def update_lesson(
    session: AsyncSession,
    *,
    lesson_id: uuid.UUID,
    changes: dict[str, object],
    now: datetime | None = None,
) -> tuple[CourseLesson, list[str]]:
    """`changes` may name title, description, duration_seconds, sort_order,
    active and youtube_url. A YouTube link replaces a YouTube lesson's video;
    an uploaded lesson is re-uploaded instead."""
    row = await repository.get_lesson(session, lesson_id=lesson_id, lock=True)
    if row is None:
        raise CourseLessonNotFoundError()
    if (
        changes.get("active") is False
        and row.active
        and await assessment_repository.holds_lesson(session, lesson_id=lesson_id)
    ):
        raise AssessmentAnchorActiveError()
    moved: list[str] = []
    url = changes.pop("youtube_url", None)
    if url is not None:
        if row.media_kind != MEDIA_YOUTUBE:
            raise CourseLessonMediaInvalidError(params={"reason": "media_kind_mismatch"})
        video_id = _youtube_id_or_refuse(str(url))
        if video_id != row.youtube_video_id:
            row.youtube_video_id = video_id
            row.media_ready_at = now or datetime.now(UTC)
            moved.append("youtube_video_id")
    for field, value in changes.items():
        if value is not None and getattr(row, field) != value:
            setattr(row, field, value)
            moved.append(field)
    if moved:
        await repository.save(session, row)
    return row, moved


@dataclass(frozen=True, slots=True)
class LessonUploadTicket:
    url: str
    expires_in_seconds: int
    max_bytes: int
    accepted_types: tuple[str, ...]


async def issue_lesson_upload(
    session: AsyncSession, *, lesson_id: uuid.UUID, settings: Settings | None = None
) -> LessonUploadTicket:
    """A presigned PUT for an uploaded lesson's video. Re-issuing replaces the
    video: the lesson leaves the course until the new file is confirmed."""
    settings = settings or get_settings()
    row = await repository.get_lesson(session, lesson_id=lesson_id, lock=True)
    if row is None:
        raise CourseLessonNotFoundError()
    if row.media_kind != MEDIA_UPLOAD or row.s3_key is None:
        raise CourseLessonMediaInvalidError(params={"reason": "media_kind_mismatch"})
    row.media_ready_at = None
    await repository.save(session, row)
    ttl = settings.presigned_url_ttl_seconds
    url = await storage.presign_put(
        bucket=settings.s3_bucket_course_media, key=row.s3_key, expires_in=ttl
    )
    return LessonUploadTicket(url, ttl, MAX_VIDEO_BYTES, ACCEPTED_VIDEO_TYPES)


async def confirm_lesson_upload(
    session: AsyncSession,
    *,
    lesson_id: uuid.UUID,
    now: datetime | None = None,
    settings: Settings | None = None,
) -> CourseLesson:
    """Judge what landed: size from S3, format from the bytes. A file that is
    not a video is deleted and the lesson stays unplayable."""
    settings = settings or get_settings()
    row = await repository.get_lesson(session, lesson_id=lesson_id, lock=True)
    if row is None:
        raise CourseLessonNotFoundError()
    if row.media_kind != MEDIA_UPLOAD or row.s3_key is None:
        raise CourseLessonMediaInvalidError(params={"reason": "media_kind_mismatch"})
    bucket = settings.s3_bucket_course_media
    meta = await storage.head_object(bucket=bucket, key=row.s3_key)
    if meta is None:
        raise CourseLessonMediaInvalidError(params={"reason": "upload_missing"})
    size = int(meta["size_bytes"])
    mime = sniff_video(await storage.read_head_bytes(bucket=bucket, key=row.s3_key, count=64))
    reason = (
        "upload_too_large"
        if size > MAX_VIDEO_BYTES
        else "upload_too_small"
        if size < MIN_VIDEO_BYTES
        else "upload_not_video"
        if mime is None
        else None
    )
    if reason is not None:
        await storage.delete_object(bucket=bucket, key=row.s3_key)
        raise CourseLessonMediaInvalidError(params={"reason": reason})
    row.mime, row.size_bytes, row.media_ready_at = mime, size, now or datetime.now(UTC)
    await repository.save(session, row)
    return row


async def create_course(session: AsyncSession, *, title: str, price_minor: int) -> Course:
    """A new course: off sale and empty until staff add a playable lesson and
    publish it. **Its title and price cannot be changed, nor the course
    removed, yet**, so a title another course has is refused: that is a double
    entry, and it would stay for good."""
    title = " ".join(title.split())
    if await repository.course_title_exists(session, title=title):
        raise CourseTitleTakenError()
    return await repository.insert_course(
        session,
        code=course_code(title, uuid.uuid4().hex[:6]),
        title=title,
        price_minor=price_minor,
        contribution_points=MAX_COURSE_CONTRIBUTION,
        active=False,
        version=1,
    )


async def set_published(session: AsyncSession, *, code: str, published: bool) -> Course:
    """Put the course on sale, or take it off. **On sale needs a playable
    lesson.** Taking it off sale stops new purchases; everyone who bought it
    keeps their lessons."""
    course = await _course_by_code(session, code)
    if published and not await _published_lessons(session, code=code):
        raise CourseNotPublishableError()
    return await repository.set_course_active(session, course=course, active=published)
