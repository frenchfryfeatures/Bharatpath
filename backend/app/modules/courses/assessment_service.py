"""courses - building assessments (2026-12-21).

Staff make an assessment, edit its questions, publish it, and choose how the
course shares out progress. What a learner does with one is later in this
module (attempts); nothing here touches a learner.

* **The definition is append-only.** Editing questions inserts the next
  version; nothing is updated. A learner is graded on the version their attempt
  opened on, so an edit never moves a verdict that already exists.
* **A published assessment is always publishable.** Publishing runs
  `publish_issues` and so does every edit of a published one: an edit that would
  leave the live assessment with no right answer is refused whole.
* **The kill-switch is read only when publishing**, and strictly. Taking an
  assessment down never needs it, so staff can always pull one.
* **A video or module carrying a live assessment cannot be switched off**
  (`courses.service`), and publishing locks the anchor so the two cannot pass
  each other in flight.

What a learner does is in the second half: `assessment_states` (what is open),
`start_attempt`, `submit_attempt`. **An attempt counts only when submitted**, an
open attempt is graded on the version it opened on, and the answers are checked
whole before anything is written, so a malformed one costs nothing. A pass is a
latch. Nothing here writes a score: a pass reaches one only as the course
completion, through `courses.service.complete_if_done`.
"""

from __future__ import annotations

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final, Literal, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.core.errors import ValidationError as AppValidationError
from app.modules.courses import assessment_repository as repository
from app.modules.courses import repository as courses_repository
from app.modules.courses import service as courses_service
from app.modules.courses.assessment_domain import (
    AnswerInvalid,
    AssessmentDefinition,
    LearnerQuestion,
    QuestionReview,
    ReviewPolicy,
    assessments_enabled_from_config,
    attempt_gate,
    grade,
    is_unlocked,
    learner_questions,
    publish_issues,
    review,
    review_allowed,
)
from app.modules.courses.assessment_models import CourseAssessment, CourseAssessmentAttempt
from app.modules.courses.domain import COMPLETION_RULE_VERSION, MarksMode
from app.modules.courses.models import Course
from app.modules.courses.service import (
    AssessmentAnchorActiveError as AssessmentAnchorActiveError,
)
from app.modules.courses.service import (
    CourseLessonNotFoundError,
    CourseModuleNotFoundError,
    CourseNotFoundError,
)

ASSESSMENTS_CONFIG_KEY: Final = "courses.assessments"

ANCHOR_KINDS: Final = ("LESSON", "MODULE", "COURSE")
MARKS_MODES: Final = ("AUTOMATIC", "MANUAL")
REVIEW_POLICIES: Final = ("NEVER", "AFTER_PASS_OR_EXHAUSTED", "AFTER_EVERY_ATTEMPT")

#: What staff may change after an assessment exists. Where it sits (course,
#: anchor) and whether it is live (`status`) are never changed by an edit.
EDITABLE_FIELDS: Final = frozenset(
    {
        "title",
        "required",
        "pass_percent",
        "max_attempts",
        "cooldown_hours",
        "review_policy",
        "weight",
        "active",
        "sort_order",
    }
)

#: The bounds the database holds (`ck_course_assessments_*`) with a sanity
#: ceiling where it holds none, so a request is a 422 and not a crash.
_RANGES: Final = {
    "pass_percent": (1, 100),
    "max_attempts": (1, 100),
    "cooldown_hours": (0, 8760),
    "weight": (1, 100),
    "sort_order": (0, 10_000),
}
MAX_TITLE_CHARS: Final = 200


class AssessmentNotFoundError(NotFoundError):
    code = "assessment_not_found"
    title = "Assessment not found"


class AssessmentsDisabledError(ConflictError):
    """The platform switch (`courses.assessments`) is off: nothing is published
    until it is turned on, after the apps that take assessments are out."""

    code = "assessments_disabled"
    title = "Assessments are not switched on yet"


class AssessmentNotPublishableError(ConflictError):
    """`params.issues`: the codes from `assessment_domain.publish_issues`, plus
    `anchor_inactive` when its video or module is not live."""

    code = "assessment_not_publishable"
    title = "The assessment cannot be published as it is"


class AssessmentAnchorInvalidError(AppValidationError):
    """`params.reason`: `kind_unknown` or `target_mismatch`."""

    code = "assessment_anchor_invalid"
    title = "An assessment follows a video, a module or the course"


class AssessmentSettingInvalidError(AppValidationError):
    """`params.field` names the setting."""

    code = "assessment_setting_invalid"
    title = "A setting is out of range"


class CourseMarksInvalidError(AppValidationError):
    """`params.reason`: `mode_unknown`, `weight_out_of_range` or `unknown_item`."""

    code = "course_marks_invalid"
    title = "The marks setting cannot be saved"


@dataclass(frozen=True, slots=True)
class AssessmentRecord:
    """An assessment and its newest version. `definition` is None unless asked
    for: staff lists carry summaries, and the answers go only where they are
    needed."""

    id: uuid.UUID
    course_code: str
    anchor_kind: str
    lesson_id: uuid.UUID | None
    module_id: uuid.UUID | None
    title: str
    sort_order: int
    required: bool
    pass_percent: int
    max_attempts: int
    cooldown_hours: int
    review_policy: str
    weight: int | None
    status: str
    active: bool
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    version: int
    definition: AssessmentDefinition | None


def _record(
    row: CourseAssessment, *, version: int, definition: AssessmentDefinition | None
) -> AssessmentRecord:
    return AssessmentRecord(
        id=row.id,
        course_code=row.course_code,
        anchor_kind=row.anchor_kind,
        lesson_id=row.lesson_id,
        module_id=row.module_id,
        title=row.title,
        sort_order=row.sort_order,
        required=row.required,
        pass_percent=row.pass_percent,
        max_attempts=row.max_attempts,
        cooldown_hours=row.cooldown_hours,
        review_policy=row.review_policy,
        weight=row.weight,
        status=row.status,
        active=row.active,
        created_by=row.created_by,
        created_at=row.created_at,
        updated_at=row.updated_at,
        version=version,
        definition=definition,
    )


def _document(definition: AssessmentDefinition) -> dict[str, object]:
    """What is stored: JSON all the way down (a number is text, not a float)."""
    return definition.model_dump(mode="json")


def _check_setting(field: str, value: object) -> object:
    """The value as it will be stored, or a 422 naming the setting."""
    if field == "title":
        title = " ".join(str(value).split())
        if not title or len(title) > MAX_TITLE_CHARS:
            raise AssessmentSettingInvalidError(params={"field": field})
        return title
    if field == "review_policy":
        if value not in REVIEW_POLICIES:
            raise AssessmentSettingInvalidError(params={"field": field})
        return value
    if field in ("required", "active"):
        if not isinstance(value, bool):
            raise AssessmentSettingInvalidError(params={"field": field})
        return value
    low, high = _RANGES[field]
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise AssessmentSettingInvalidError(params={"field": field})
    return value


async def _course_exists(session: AsyncSession, code: str) -> None:
    if await courses_repository.latest_course_version(session, code=code) is None:
        raise CourseNotFoundError()


# ---------------------------------------------------------------------------
# Making and editing
# ---------------------------------------------------------------------------
async def create_assessment(
    session: AsyncSession,
    *,
    code: str,
    anchor_kind: str,
    lesson_id: uuid.UUID | None,
    module_id: uuid.UUID | None,
    title: str,
    required: bool,
    pass_percent: int,
    max_attempts: int,
    cooldown_hours: int,
    review_policy: str,
    weight: int | None,
    definition: AssessmentDefinition,
    created_by: uuid.UUID,
) -> AssessmentRecord:
    """A new assessment, a DRAFT, with its first version. A draft may be
    unfinished: only publishing asks for questions and answers."""
    await _course_exists(session, code)
    if anchor_kind not in ANCHOR_KINDS:
        raise AssessmentAnchorInvalidError(params={"reason": "kind_unknown"})
    wants = {
        "LESSON": (lesson_id is not None, module_id is None),
        "MODULE": (module_id is not None, lesson_id is None),
        "COURSE": (lesson_id is None, module_id is None),
    }[anchor_kind]
    if not all(wants):
        raise AssessmentAnchorInvalidError(params={"reason": "target_mismatch"})
    if (
        lesson_id is not None
        and await repository.lesson_in_course(session, lesson_id=lesson_id, code=code) is None
    ):
        raise CourseLessonNotFoundError()
    if (
        module_id is not None
        and await repository.module_in_course(session, module_id=module_id, code=code) is None
    ):
        raise CourseModuleNotFoundError()

    given: dict[str, object] = {
        "title": title,
        "required": required,
        "pass_percent": pass_percent,
        "max_attempts": max_attempts,
        "cooldown_hours": cooldown_hours,
        "review_policy": review_policy,
    }
    if weight is not None:
        given["weight"] = weight
    settings = {field: _check_setting(field, value) for field, value in given.items()}

    row = await repository.insert_assessment(
        session,
        course_code=code,
        anchor_kind=anchor_kind,
        lesson_id=lesson_id,
        module_id=module_id,
        sort_order=await repository.last_assessment_order(session, code=code) + 1,
        status="DRAFT",
        created_by=created_by,
        **settings,
    )
    await repository.insert_version(
        session,
        assessment_id=row.id,
        version=1,
        definition=_document(definition),
        created_by=created_by,
    )
    return _record(row, version=1, definition=definition)


async def update_assessment(
    session: AsyncSession,
    *,
    assessment_id: uuid.UUID,
    changes: dict[str, object],
    definition: AssessmentDefinition | None,
    created_by: uuid.UUID | None,
) -> tuple[AssessmentRecord, list[str]]:
    """`changes` names settings (`EDITABLE_FIELDS`); a value of None means
    "leave it". A `definition` always inserts the next version, and the
    returned list names what moved (`definition` among them)."""
    for field in changes:
        if field not in EDITABLE_FIELDS:
            raise ValueError(f"assessment field not editable: {field}")
    row = await repository.get_assessment(session, assessment_id=assessment_id, lock=True)
    if row is None:
        raise AssessmentNotFoundError()

    new_values = {
        field: _check_setting(field, value) for field, value in changes.items() if value is not None
    }
    if definition is not None and row.status == "PUBLISHED":
        issues = publish_issues(definition)
        if issues:
            raise AssessmentNotPublishableError(params={"issues": issues})

    moved: list[str] = []
    for field, value in new_values.items():
        if getattr(row, field) != value:
            setattr(row, field, value)
            moved.append(field)
    versions = await repository.latest_versions(session, assessment_ids=[row.id])
    version = versions[row.id].version
    if definition is not None:
        version += 1
        await repository.insert_version(
            session,
            assessment_id=row.id,
            version=version,
            definition=_document(definition),
            created_by=created_by,
        )
        row.updated_at = datetime.now(UTC)
        moved.append("definition")
    if moved:
        await repository.save(session, row)
    if ("active" in moved and not row.active) or ("required" in moved and not row.required):
        await courses_service.complete_waiting_learners(session, code=row.course_code)
    return _record(row, version=version, definition=definition), moved


async def _anchor_is_live(session: AsyncSession, row: CourseAssessment) -> bool:
    """Is the video or module it follows one a learner can reach? Locks the
    rows it reads: a switch-off (`courses.service`) takes the same locks, so the
    two cannot both succeed."""
    if row.anchor_kind == "LESSON" and row.lesson_id is not None:
        lesson = await courses_repository.get_lesson(session, lesson_id=row.lesson_id, lock=True)
        if lesson is None:
            return False
        module = await courses_repository.get_module(session, module_id=lesson.module_id, lock=True)
        return (
            module is not None
            and module.active
            and lesson.active
            and lesson.media_ready_at is not None
        )
    if row.anchor_kind == "MODULE" and row.module_id is not None:
        module = await courses_repository.get_module(session, module_id=row.module_id, lock=True)
        return module is not None and module.active
    return True


async def set_assessment_published(
    session: AsyncSession,
    *,
    assessment_id: uuid.UUID,
    published: bool,
    now: datetime | None = None,
) -> AssessmentRecord:
    """Publish (needs the switch on, a complete definition, a live anchor) or
    take down (always allowed). Idempotent either way."""
    row = await repository.get_assessment(session, assessment_id=assessment_id, lock=True)
    if row is None:
        raise AssessmentNotFoundError()
    versions = await repository.latest_versions(session, assessment_ids=[row.id])
    newest = versions[row.id]
    if published:
        config = await repository.current_config(
            session, key=ASSESSMENTS_CONFIG_KEY, now=now or datetime.now(UTC)
        )
        if config is None or not assessments_enabled_from_config(config.value):
            raise AssessmentsDisabledError()
        definition = AssessmentDefinition.model_validate(newest.definition)
        issues = publish_issues(definition)
        if not await _anchor_is_live(session, row):
            issues.append("anchor_inactive")
        if issues:
            raise AssessmentNotPublishableError(params={"issues": issues})
    target = "PUBLISHED" if published else "DRAFT"
    if row.status != target:
        row.status = target
        await repository.save(session, row)
        if not published:
            await courses_service.complete_waiting_learners(session, code=row.course_code)
    return _record(row, version=newest.version, definition=None)


async def admin_assessments(
    session: AsyncSession, *, code: str, with_definitions: bool
) -> list[AssessmentRecord]:
    rows = await repository.assessments_for_course(session, code=code)
    versions = await repository.latest_versions(session, assessment_ids=[row.id for row in rows])
    return [
        _record(
            row,
            version=versions[row.id].version,
            definition=(
                AssessmentDefinition.model_validate(versions[row.id].definition)
                if with_definitions
                else None
            ),
        )
        for row in rows
    ]


async def get_assessment_record(
    session: AsyncSession, *, assessment_id: uuid.UUID
) -> AssessmentRecord:
    """One assessment as staff see it: settings and the newest version's whole
    document, answers included."""
    row = await repository.get_assessment(session, assessment_id=assessment_id)
    if row is None:
        raise AssessmentNotFoundError()
    newest = (await repository.latest_versions(session, assessment_ids=[row.id]))[row.id]
    return _record(
        row,
        version=newest.version,
        definition=AssessmentDefinition.model_validate(newest.definition),
    )


@dataclass(frozen=True, slots=True)
class PreviewResult:
    percent: int
    passed: bool
    review: list[QuestionReview]


async def preview_assessment(
    session: AsyncSession, *, assessment_id: uuid.UUID, answers: Mapping[str, object]
) -> PreviewResult:
    """Grade answers against the newest version **in memory**: no attempt, no
    answer row, no audit. For staff to try their own questions, a draft included.
    Always shows the review: the person asking wrote the answers."""
    record = await get_assessment_record(session, assessment_id=assessment_id)
    assert record.definition is not None
    try:
        result = grade(record.definition, answers, pass_percent=record.pass_percent)
    except AnswerInvalid as invalid:
        raise _answer_refused(invalid) from invalid
    return PreviewResult(result.percent, result.passed, review(record.definition, result))


# ---------------------------------------------------------------------------
# Marks
# ---------------------------------------------------------------------------
async def marks_mode_of(session: AsyncSession, *, code: str) -> MarksMode:
    """AUTOMATIC until staff choose otherwise."""
    stored = await repository.marks_mode(session, code=code)
    return "MANUAL" if stored == "MANUAL" else "AUTOMATIC"


async def set_marks_setting(
    session: AsyncSession,
    *,
    code: str,
    mode: MarksMode,
    weights: dict[uuid.UUID, int] | None,
) -> None:
    """How the course shares out progress. AUTOMATIC counts every item the same
    and **keeps** the weights staff typed; MANUAL uses them. `weights` names
    lessons and assessments of this course, 1 to 100, and only the items named
    change. Checked whole before anything is written. Weights shape the
    percentage only; they never decide completion."""
    await _course_exists(session, code)
    if mode not in MARKS_MODES:
        raise CourseMarksInvalidError(params={"reason": "mode_unknown"})
    named = weights or {}
    if any(isinstance(w, bool) or not 1 <= w <= 100 for w in named.values()):
        raise CourseMarksInvalidError(params={"reason": "weight_out_of_range"})
    lessons = await repository.lessons_of_course(session, code=code, ids=named, lock=True)
    assessments = await repository.assessments_of_course(session, code=code, ids=named, lock=True)
    found = {lesson.id for lesson in lessons} | {assessment.id for assessment in assessments}
    if found != set(named):
        raise CourseMarksInvalidError(params={"reason": "unknown_item"})
    for lesson in lessons:
        lesson.weight = named[lesson.id]
    for assessment in assessments:
        assessment.weight = named[assessment.id]
    await repository.set_marks_mode(session, code=code, mode=mode)
    await session.flush()


# ===========================================================================
# The learner
# ===========================================================================
class AssessmentLockedError(ConflictError):
    """The videos it follows are not all watched yet."""

    code = "assessment_locked"
    title = "Watch the videos first"


class AssessmentCooldownError(ConflictError):
    """Every attempt of this round is used. `params.available_at` (ISO 8601)
    says when the next round opens: never a permanent lock."""

    code = "assessment_cooldown"
    title = "The next round is not open yet"


class AssessmentAlreadyPassedError(ConflictError):
    """A pass is final: nothing further to take."""

    code = "assessment_already_passed"
    title = "This assessment is already passed"


class AttemptNotOpenError(ConflictError):
    """The attempt was already submitted (a second tap, a second tab)."""

    code = "assessment_attempt_not_open"
    title = "This attempt is already submitted"


class AnswerInvalidError(AppValidationError):
    """An answer that is not an answer, as opposed to a wrong one. `params.reason`:
    `unknown_question`, `unknown_option`, `wrong_shape`, `duplicate_option` or
    `not_a_number`; `params.question_key` the question, when it is one of this
    assessment's. Nothing was written."""

    code = "assessment_answer_invalid"
    title = "An answer is not in a form this question accepts"


def _answer_refused(invalid: AnswerInvalid) -> AnswerInvalidError:
    params = {"reason": invalid.reason}
    if invalid.question_key is not None:
        params["question_key"] = invalid.question_key
    return AnswerInvalidError(params=params)


@dataclass(frozen=True, slots=True)
class AttemptRecord:
    id: uuid.UUID
    assessment_id: uuid.UUID
    number: int
    #: The version it opened on, and the one it is graded against.
    version: int
    pass_percent: int
    started_at: datetime
    submitted_at: datetime | None
    percent: int | None
    passed: bool | None


@dataclass(frozen=True, slots=True)
class AssessmentState:
    """One assessment as a learner sees it in a list. No answers, no questions."""

    assessment: AssessmentRecord
    state: Literal["LOCKED", "AVAILABLE", "COOLDOWN", "PASSED"]
    attempts_left: int
    available_at: datetime | None
    best_percent: int | None
    question_count: int


@dataclass(frozen=True, slots=True)
class SubmitResult:
    percent: int
    passed: bool
    attempts_left: int
    available_at: datetime | None
    #: Per-question verdicts, answers and reasons: None unless the assessment's
    #: review policy allows it now (`assessment_domain.review_allowed`).
    review: list[QuestionReview] | None
    course_completed: bool


def _attempt_record(row: CourseAssessmentAttempt, *, version: int) -> AttemptRecord:
    return AttemptRecord(
        id=row.id,
        assessment_id=row.assessment_id,
        number=row.number,
        version=version,
        pass_percent=row.pass_percent,
        started_at=row.started_at,
        submitted_at=row.submitted_at,
        percent=row.percent,
        passed=row.passed,
    )


async def _bought_course_and_assessment(
    session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID, assessment_id: uuid.UUID
) -> tuple[Course, CourseAssessment]:
    """The learner's own course and a live assessment of it. Anything else is
    one not-found: a draft, a switched-off one, another course's."""
    course = await courses_repository.get_course(session, course_id=course_id)
    if course is None:
        raise CourseNotFoundError()
    if (
        await courses_repository.purchase_for_code(session, user_id=user_id, code=course.code)
        is None
    ):
        raise courses_service.CourseNotPurchasedError()
    row = await repository.get_assessment(session, assessment_id=assessment_id)
    if row is None or row.course_code != course.code or row.status != "PUBLISHED" or not row.active:
        raise AssessmentNotFoundError()
    return course, row


async def _states(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    code: str,
    rows: list[CourseAssessment],
    now: datetime,
) -> list[AssessmentState]:
    if not rows:
        return []
    ids = [row.id for row in rows]
    modules = await courses_repository.modules_for(session, course_code=code)
    published = await courses_repository.lessons_for(session, module_ids=[m.id for m in modules])
    named = [row.lesson_id for row in rows if row.lesson_id is not None]
    progress = await courses_repository.progress_for(
        session, user_id=user_id, lesson_ids=[lesson.id for lesson in published] + named
    )
    watched = {p.lesson_id for p in progress if p.completed_at is not None}
    pairs = [(lesson.id, lesson.module_id) for lesson in published]

    attempts = await repository.attempts_for(session, user_id=user_id, assessment_ids=ids)
    resets = await repository.resets_for(session, user_id=user_id, assessment_ids=ids)
    versions = await repository.latest_versions(session, assessment_ids=ids)

    out: list[AssessmentState] = []
    for row in rows:
        mine = [a for a in attempts if a.assessment_id == row.id and a.submitted_at is not None]
        passed = any(a.passed for a in mine)
        best = max((a.percent for a in mine if a.percent is not None), default=None)
        gate = attempt_gate(
            failed_submissions=[
                a.submitted_at for a in mine if a.passed is False and a.submitted_at
            ],
            resets=[r.reset_at for r in resets if r.assessment_id == row.id],
            max_attempts=row.max_attempts,
            cooldown_hours=row.cooldown_hours,
            now=now,
        )
        unlocked = is_unlocked(
            row.anchor_kind,
            lesson_id=row.lesson_id,
            module_id=row.module_id,
            published_lessons=pairs,
            watched=watched,
        )
        state: Literal["LOCKED", "AVAILABLE", "COOLDOWN", "PASSED"]
        if passed:
            state, left, available = "PASSED", 0, None
        elif not unlocked:
            state, left, available = "LOCKED", row.max_attempts, None
        else:
            state, left, available = gate.state, gate.attempts_left, gate.available_at
        newest = versions[row.id]
        out.append(
            AssessmentState(
                assessment=_record(row, version=newest.version, definition=None),
                state=state,
                attempts_left=left,
                available_at=available,
                best_percent=best,
                question_count=len(newest.definition.get("questions", [])),
            )
        )
    return out


async def assessment_states(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    code: str,
    now: datetime | None = None,
) -> list[AssessmentState]:
    """Every live assessment of the course and where this learner stands in it,
    in the order staff arranged them. Required or not: an optional one is shown
    and graded like any other."""
    rows = await repository.live_assessments(session, code=code)
    return await _states(
        session, user_id=user_id, code=code, rows=rows, now=now or datetime.now(UTC)
    )


async def start_attempt(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    assessment_id: uuid.UUID,
    now: datetime | None = None,
) -> tuple[AttemptRecord, list[LearnerQuestion]]:
    """Open an attempt, or return the one already open (the recovery path after
    a closed app: it costs nothing). Refused while the videos are unwatched, in a
    cooldown, or once passed. The attempt is pinned to the newest version and the
    pass line as they stand now."""
    now = now or datetime.now(UTC)
    _, row = await _bought_course_and_assessment(
        session, user_id=user_id, course_id=course_id, assessment_id=assessment_id
    )
    await repository.lock_attempts(session, user_id=user_id, assessment_id=assessment_id)

    attempts = await repository.attempts_for(session, user_id=user_id, assessment_ids=[row.id])
    open_attempt = next((a for a in attempts if a.submitted_at is None), None)
    if open_attempt is not None:
        version = await repository.version_by_id(session, version_id=open_attempt.version_id)
        assert version is not None  # the foreign key holds it
        questions = learner_questions(AssessmentDefinition.model_validate(version.definition))
        return _attempt_record(open_attempt, version=version.version), questions

    (state,) = await _states(session, user_id=user_id, code=row.course_code, rows=[row], now=now)
    if state.state == "PASSED":
        raise AssessmentAlreadyPassedError()
    if state.state == "LOCKED":
        raise AssessmentLockedError()
    if state.state == "COOLDOWN":
        assert state.available_at is not None
        raise AssessmentCooldownError(params={"available_at": state.available_at.isoformat()})

    newest = (await repository.latest_versions(session, assessment_ids=[row.id]))[row.id]
    created = await repository.insert_attempt(
        session,
        user_id=user_id,
        assessment_id=row.id,
        version_id=newest.id,
        number=max((a.number for a in attempts), default=0) + 1,
        pass_percent=row.pass_percent,
        started_at=now,
    )
    questions = learner_questions(AssessmentDefinition.model_validate(newest.definition))
    return _attempt_record(created, version=newest.version), questions


async def submit_attempt(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    assessment_id: uuid.UUID,
    attempt_id: uuid.UUID,
    answers: Mapping[str, object],
    now: datetime | None = None,
    request_id: str | None = None,
) -> SubmitResult:
    """Grade an open attempt, once. Two submits together grade once: the second
    waits on the attempt's row and finds it settled (409). **A malformed answer
    refuses the whole submit before anything is written** (422) and the attempt
    stays open. A question left out is simply wrong."""
    now = now or datetime.now(UTC)
    _, row = await _bought_course_and_assessment(
        session, user_id=user_id, course_id=course_id, assessment_id=assessment_id
    )
    attempt = await repository.get_attempt(
        session, attempt_id=attempt_id, user_id=user_id, assessment_id=assessment_id, lock=True
    )
    if attempt is None:
        raise AssessmentNotFoundError()
    if attempt.submitted_at is not None:
        raise AttemptNotOpenError()

    version = await repository.version_by_id(session, version_id=attempt.version_id)
    assert version is not None
    definition = AssessmentDefinition.model_validate(version.definition)
    try:
        result = grade(definition, answers, pass_percent=attempt.pass_percent)
    except AnswerInvalid as invalid:
        raise _answer_refused(invalid) from invalid

    await repository.insert_answers(
        session,
        [
            {
                "attempt_id": attempt.id,
                "question_key": per.question_key,
                "answer": answers.get(per.question_key),
                "marks_awarded": per.marks_awarded,
                "correct": per.correct,
            }
            for per in result.per_question
        ],
    )
    # The one UPDATE the database guard permits: it settles the attempt.
    attempt.submitted_at = now
    attempt.marks_awarded = result.marks_awarded
    attempt.marks_total = result.marks_total
    attempt.percent = result.percent
    attempt.passed = result.passed
    attempt.rule_version = COMPLETION_RULE_VERSION
    await repository.save(session, attempt)

    (state,) = await _states(session, user_id=user_id, code=row.course_code, rows=[row], now=now)
    exhausted = state.state == "COOLDOWN"
    shown = (
        review(definition, result)
        if review_allowed(
            cast(ReviewPolicy, row.review_policy), passed=result.passed, exhausted=exhausted
        )
        else None
    )
    completed = False
    if result.passed:
        completed = await courses_service.complete_if_done(
            session, user_id=user_id, course_id=course_id, request_id=request_id
        )
    return SubmitResult(
        percent=result.percent,
        passed=result.passed,
        attempts_left=state.attempts_left,
        available_at=state.available_at,
        review=shown,
        course_completed=completed,
    )


async def reset_attempts(
    session: AsyncSession,
    *,
    assessment_id: uuid.UUID,
    user_id: uuid.UUID,
    reset_by: uuid.UUID,
    now: datetime | None = None,
) -> None:
    """Staff give one learner a fresh round: failures before this moment stop
    counting and any cooldown ends. A pass is not undone, and nobody else is
    touched."""
    if await repository.get_assessment(session, assessment_id=assessment_id) is None:
        raise AssessmentNotFoundError()
    await repository.insert_reset(
        session,
        user_id=user_id,
        assessment_id=assessment_id,
        reset_by=reset_by,
        reset_at=now or datetime.now(UTC),
    )


# ---------------------------------------------------------------------------
# What a learner's screens read
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class CourseAssessments:
    """A course's live assessments, placed where a learner finds them: under the
    module of the video or module they follow, or on the course."""

    by_module: dict[uuid.UUID, tuple[AssessmentState, ...]]
    course: tuple[AssessmentState, ...]


async def course_assessments(
    session: AsyncSession, *, user_id: uuid.UUID, code: str, now: datetime | None = None
) -> CourseAssessments:
    """`assessment_states`, grouped for the syllabus. The syllabus draws only
    modules that have a published video, so an assessment whose module (or whose
    own video) is not among them is shown on the course instead: a required one
    must never be missing from the screen while it still holds the course open."""
    states = await assessment_states(session, user_id=user_id, code=code, now=now)
    modules = await courses_repository.modules_for(session, course_code=code)
    lessons = await courses_repository.lessons_for(session, module_ids=[m.id for m in modules])
    module_of = {lesson.id: lesson.module_id for lesson in lessons}
    drawn = set(module_of.values())
    placed: dict[uuid.UUID, list[AssessmentState]] = {}
    on_course: list[AssessmentState] = []
    for state in states:
        record = state.assessment
        if record.anchor_kind == "COURSE":
            on_course.append(state)
            continue
        module_id = record.module_id
        if record.anchor_kind == "LESSON" and record.lesson_id is not None:
            module_id = module_of.get(record.lesson_id)
        if module_id is not None and module_id in drawn:
            placed.setdefault(module_id, []).append(state)
        else:
            on_course.append(state)
    return CourseAssessments(
        by_module={key: tuple(value) for key, value in placed.items()},
        course=tuple(on_course),
    )


async def assessment_view(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    assessment_id: uuid.UUID,
    now: datetime | None = None,
) -> tuple[AssessmentState, tuple[AttemptRecord, list[LearnerQuestion]] | None]:
    """One assessment: where the learner stands, and the open attempt with its
    questions if there is one (so a closed app can pick up where it was)."""
    now = now or datetime.now(UTC)
    _, row = await _bought_course_and_assessment(
        session, user_id=user_id, course_id=course_id, assessment_id=assessment_id
    )
    (state,) = await _states(session, user_id=user_id, code=row.course_code, rows=[row], now=now)
    attempts = await repository.attempts_for(session, user_id=user_id, assessment_ids=[row.id])
    open_attempt = next((a for a in attempts if a.submitted_at is None), None)
    if open_attempt is None:
        return state, None
    version = await repository.version_by_id(session, version_id=open_attempt.version_id)
    assert version is not None
    questions = learner_questions(AssessmentDefinition.model_validate(version.definition))
    return state, (_attempt_record(open_attempt, version=version.version), questions)


async def attempt_history(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    assessment_id: uuid.UUID,
) -> list[AttemptRecord]:
    """The learner's submitted attempts, oldest first. An open one is not
    history, and nothing here carries an answer."""
    _, row = await _bought_course_and_assessment(
        session, user_id=user_id, course_id=course_id, assessment_id=assessment_id
    )
    attempts = await repository.attempts_for(session, user_id=user_id, assessment_ids=[row.id])
    numbers: dict[uuid.UUID, int] = {}
    out: list[AttemptRecord] = []
    for attempt in sorted(attempts, key=lambda a: a.number):
        if attempt.submitted_at is None:
            continue
        if attempt.version_id not in numbers:
            version = await repository.version_by_id(session, version_id=attempt.version_id)
            assert version is not None
            numbers[attempt.version_id] = version.version
        out.append(_attempt_record(attempt, version=numbers[attempt.version_id]))
    return out
