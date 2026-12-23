"""What the database holds about assessments (2026-12-21).

A pass can complete a course, and a completion moves a score. So the rules a
service enforces are enforced again where no service can skip them: an attempt
exists only for an assessment that is published and whose videos were watched,
a submitted attempt never changes, and the verdict agrees with the marks.

Seeding is as the migrator; the app role is used wherever a grant is the thing
under test. Each test builds its own course code, so nothing here is shared.
"""

from __future__ import annotations

import json
import os
import uuid
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from tests.conftest import _seed_url, sessions

pytestmark = pytest.mark.integration

APP_URL = os.environ.get("DATABASE_URL_APP") or os.environ["DATABASE_URL"]
GUARD = "COURSE_ASSESSMENT_GUARD"
DEFINITION = json.dumps({"marks_mode": "AUTOMATIC", "questions": []})


async def _run(sql: str, url: str | None = None, **params: Any) -> Any:
    async with sessions(url or _seed_url())() as session, session.begin():
        result = await session.execute(text(sql), params)
        return result.scalar() if result.returns_rows else None


async def _refused(sql: str, marker: str, url: str | None = None, **params: Any) -> None:
    with pytest.raises((IntegrityError, DBAPIError, ProgrammingError)) as caught:
        await _run(sql, url, **params)
    assert marker in str(caught.value), str(caught.value)


async def _user() -> uuid.UUID:
    user_id = uuid.uuid4()
    await _run(
        "INSERT INTO users (id, cognito_sub, pool, phone, status, locale) "
        "VALUES (:u, :s, 'CANDIDATE', :p, 'ACTIVE', 'en')",
        u=str(user_id),
        s=f"local-test-{uuid.uuid4()}",
        p=f"+9195{uuid.uuid4().int % 10**8:08d}",
    )
    return user_id


class _Course:
    """Two modules of two videos each, on a code of its own."""

    def __init__(self) -> None:
        self.code = f"TEST_COURSE_{uuid.uuid4().hex[:12].upper()}"
        self.modules: list[uuid.UUID] = []
        self.lessons: list[list[uuid.UUID]] = []

    async def build(self) -> _Course:
        for order in range(2):
            module_id = uuid.uuid4()
            await _run(
                "INSERT INTO course_modules (id, course_code, title, sort_order, active) "
                "VALUES (:m, :c, 'Module', :o, true)",
                m=str(module_id),
                c=self.code,
                o=order,
            )
            self.modules.append(module_id)
            self.lessons.append([await self._lesson(module_id, n) for n in range(2)])
        return self

    async def _lesson(self, module_id: uuid.UUID, order: int, **extra: Any) -> uuid.UUID:
        """A YouTube lesson is playable on creation; an upload is not until it
        has landed (`media_ready_at`), which is how a lesson comes to exist
        without being something a learner could have watched."""
        lesson_id = uuid.uuid4()
        ready = extra.get("ready", True)
        await _run(
            "INSERT INTO course_lessons (id, module_id, title, sort_order, duration_seconds, "
            "media_kind, youtube_video_id, s3_key, media_ready_at, active) "
            "VALUES (:l, :m, 'Video', :o, 600, :kind, :yt, :key, "
            "CASE WHEN :ready THEN now() END, :active)",
            l=str(lesson_id),
            m=str(module_id),
            o=order,
            kind="YOUTUBE" if ready else "UPLOAD",
            yt="dQw4w9WgXcQ" if ready else None,
            key=None if ready else f"course-media/test/{lesson_id}",
            ready=ready,
            active=extra.get("active", True),
        )
        return lesson_id

    async def assessment(
        self,
        kind: str = "COURSE",
        *,
        lesson: uuid.UUID | None = None,
        module: uuid.UUID | None = None,
        status: str = "PUBLISHED",
        active: bool = True,
    ) -> uuid.UUID:
        assessment_id = uuid.uuid4()
        await _run(
            "INSERT INTO course_assessments (id, course_code, anchor_kind, lesson_id, module_id, "
            "title, sort_order, status, active) "
            "VALUES (:a, :c, :k, :l, :m, 'Check', 0, :s, :act)",
            a=str(assessment_id),
            c=self.code,
            k=kind,
            l=str(lesson) if lesson else None,
            m=str(module) if module else None,
            s=status,
            act=active,
        )
        await _run(
            "INSERT INTO course_assessment_versions (id, assessment_id, version, definition) "
            "VALUES (:v, :a, 1, CAST(:d AS jsonb))",
            v=str(uuid.uuid4()),
            a=str(assessment_id),
            d=DEFINITION,
        )
        return assessment_id


async def _watch(user_id: uuid.UUID, *lessons: uuid.UUID) -> None:
    for lesson_id in lessons:
        await _run(
            "INSERT INTO course_lesson_progress (user_id, lesson_id, position_seconds, "
            "furthest_seconds, completed_at) VALUES (:u, :l, 600, 600, now())",
            u=str(user_id),
            l=str(lesson_id),
        )


_OPEN = (
    "INSERT INTO course_assessment_attempts (id, user_id, assessment_id, version_id, number, "
    "pass_percent, started_at) "
    "VALUES (:id, :u, :a, (SELECT id FROM course_assessment_versions WHERE assessment_id = :a), "
    ":n, 70, now())"
)


async def _open(user_id: uuid.UUID, assessment_id: uuid.UUID, number: int = 1) -> uuid.UUID:
    attempt_id = uuid.uuid4()
    await _run(_OPEN, id=str(attempt_id), u=str(user_id), a=str(assessment_id), n=number)
    return attempt_id


_SUBMIT = (
    "UPDATE course_assessment_attempts SET submitted_at = now(), marks_awarded = :m, "
    "marks_total = :t, percent = :p, passed = :passed, rule_version = 'test' WHERE id = :id"
)


async def _ready_attempt() -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    """A learner who watched everything, and their open attempt."""
    course = await _Course().build()
    assessment_id = await course.assessment()
    user_id = await _user()
    await _watch(user_id, *(lesson for module in course.lessons for lesson in module))
    return user_id, assessment_id, await _open(user_id, assessment_id)


# ---------------------------------------------------------------------------
# A submitted attempt is a record
# ---------------------------------------------------------------------------
async def test_a_submitted_attempt_cannot_be_edited() -> None:
    _, _, attempt_id = await _ready_attempt()
    await _run(_SUBMIT, id=str(attempt_id), m=1, t=2, p=50, passed=False)

    for url in (_seed_url(), APP_URL):
        await _refused(
            "UPDATE course_assessment_attempts SET marks_awarded = 2, passed = true WHERE id = :id",
            GUARD,
            url,
            id=str(attempt_id),
        )
        await _refused(
            "UPDATE course_assessment_attempts SET submitted_at = NULL WHERE id = :id",
            GUARD,
            url,
            id=str(attempt_id),
        )


async def test_submitting_cannot_change_what_the_attempt_was_opened_on() -> None:
    """A lower pass line, another version or another learner at submit would turn
    a failure into a pass, so the key fields are frozen from the moment of opening."""
    _, _, attempt_id = await _ready_attempt()
    for change in ("pass_percent = 1", "number = 9", "started_at = now() + interval '1 day'"):
        await _refused(
            f"UPDATE course_assessment_attempts SET {change}, submitted_at = now(), "
            "marks_awarded = 2, marks_total = 2, percent = 100, passed = true WHERE id = :id",
            GUARD,
            id=str(attempt_id),
        )


async def test_passed_must_agree_with_marks() -> None:
    _, _, attempt_id = await _ready_attempt()
    # One of two is 50%, under the 70 the attempt was opened with.
    await _refused(_SUBMIT, "ck_attempt_settled", id=str(attempt_id), m=1, t=2, p=50, passed=True)
    await _refused(_SUBMIT, "ck_attempt_settled", id=str(attempt_id), m=2, t=2, p=100, passed=False)
    await _refused(_SUBMIT, "ck_attempt_settled", id=str(attempt_id), m=3, t=2, p=100, passed=True)
    await _run(_SUBMIT, id=str(attempt_id), m=1, t=2, p=50, passed=False)


async def test_an_open_attempt_can_only_be_submitted() -> None:
    """No verdict, no marks, nothing is written to an open attempt except by the
    one move that closes it."""
    _, _, attempt_id = await _ready_attempt()
    for change in ("passed = true", "marks_awarded = 2", "percent = 100"):
        await _refused(
            f"UPDATE course_assessment_attempts SET {change} WHERE id = :id",
            GUARD,
            id=str(attempt_id),
        )


async def test_only_one_open_attempt_per_learner_and_assessment() -> None:
    user_id, assessment_id, _ = await _ready_attempt()
    await _refused(
        _OPEN,
        "uq_course_assessment_attempts_open",
        id=str(uuid.uuid4()),
        u=str(user_id),
        a=str(assessment_id),
        n=2,
    )


async def test_an_attempt_number_is_used_once() -> None:
    user_id, assessment_id, attempt_id = await _ready_attempt()
    await _run(_SUBMIT, id=str(attempt_id), m=0, t=2, p=0, passed=False)
    await _refused(
        _OPEN,
        "uq_course_assessment_attempts_number",
        id=str(uuid.uuid4()),
        u=str(user_id),
        a=str(assessment_id),
        n=1,
    )
    await _open(user_id, assessment_id, number=2)


# ---------------------------------------------------------------------------
# An attempt exists only for an assessment that can be attempted
# ---------------------------------------------------------------------------
async def test_an_attempt_needs_a_published_active_assessment() -> None:
    course = await _Course().build()
    user_id = await _user()
    await _watch(user_id, *(lesson for module in course.lessons for lesson in module))

    draft = await course.assessment(status="DRAFT")
    await _refused(_OPEN, GUARD, id=str(uuid.uuid4()), u=str(user_id), a=str(draft), n=1)

    off = await course.assessment(active=False)
    await _refused(_OPEN, GUARD, id=str(uuid.uuid4()), u=str(user_id), a=str(off), n=1)

    live = await course.assessment()
    await _open(user_id, live)


async def test_an_attempt_cannot_be_opened_already_submitted() -> None:
    course = await _Course().build()
    assessment_id = await course.assessment()
    user_id = await _user()
    await _watch(user_id, *(lesson for module in course.lessons for lesson in module))
    await _refused(
        "INSERT INTO course_assessment_attempts (id, user_id, assessment_id, version_id, number, "
        "pass_percent, started_at, submitted_at, marks_awarded, marks_total, percent, passed) "
        "VALUES (gen_random_uuid(), :u, :a, (SELECT id FROM course_assessment_versions "
        "WHERE assessment_id = :a), 1, 70, now(), now(), 2, 2, 100, true)",
        GUARD,
        u=str(user_id),
        a=str(assessment_id),
    )


async def test_an_attempt_needs_its_lessons_watched() -> None:
    """Lesson, module and course anchors, each refused until the last video in
    scope is watched. Another learner's progress opens nothing."""
    course = await _Course().build()
    (m1_a, m1_b), (m2_a, m2_b) = course.lessons
    on_lesson = await course.assessment("LESSON", lesson=m1_a)
    on_module = await course.assessment("MODULE", module=course.modules[0])
    on_course = await course.assessment("COURSE")
    me, someone_else = await _user(), await _user()
    await _watch(someone_else, m1_a, m1_b, m2_a, m2_b)

    async def refused(assessment_id: uuid.UUID) -> None:
        await _refused(_OPEN, GUARD, id=str(uuid.uuid4()), u=str(me), a=str(assessment_id), n=1)

    await refused(on_lesson)
    await refused(on_module)
    await refused(on_course)

    await _watch(me, m1_a)
    await _open(me, on_lesson)  # the lesson itself is all the lesson anchor needs
    await refused(on_module)  # its other video is still unwatched
    await refused(on_course)

    await _watch(me, m1_b)
    await _open(me, on_module)
    await refused(on_course)

    await _watch(me, m2_a)
    await refused(on_course)
    await _watch(me, m2_b)
    await _open(me, on_course)


async def test_a_video_that_cannot_be_played_does_not_block_an_attempt() -> None:
    """Scope is the published videos, as the completion rule counts them: a
    switched-off lesson or one whose upload never landed is not something the
    learner could have watched."""
    course = await _Course().build()
    await _course_extra_lessons(course)
    assessment_id = await course.assessment()
    me = await _user()
    await _watch(me, *(lesson for module in course.lessons for lesson in module[:2]))
    await _open(me, assessment_id)


async def _course_extra_lessons(course: _Course) -> None:
    module_id = course.modules[0]
    course.lessons[0] += [
        await course._lesson(module_id, 5, active=False),
        await course._lesson(module_id, 6, ready=False),
    ]


# ---------------------------------------------------------------------------
# What the app role may and may not do
# ---------------------------------------------------------------------------
async def test_versions_answers_and_resets_cannot_be_changed_by_the_app_role() -> None:
    user_id, assessment_id, attempt_id = await _ready_attempt()
    await _run(
        "INSERT INTO course_assessment_answers (attempt_id, question_key, answer, marks_awarded, "
        "correct) VALUES (:t, 'q1', CAST('\"a\"' AS jsonb), 1, true)",
        t=str(attempt_id),
    )
    await _run(
        "INSERT INTO course_assessment_resets (id, user_id, assessment_id) VALUES (:r, :u, :a)",
        r=str(uuid.uuid4()),
        u=str(user_id),
        a=str(assessment_id),
    )

    forbidden = {
        "UPDATE course_assessment_versions SET version = 2": "permission denied",
        "DELETE FROM course_assessment_versions": "permission denied",
        "UPDATE course_assessment_answers SET correct = false": "permission denied",
        "DELETE FROM course_assessment_answers": "permission denied",
        "UPDATE course_assessment_resets SET reset_at = now()": "permission denied",
        "DELETE FROM course_assessment_resets": "permission denied",
        "DELETE FROM course_assessment_attempts": "permission denied",
    }
    for statement, marker in forbidden.items():
        await _refused(statement + " WHERE false", marker, APP_URL)

    # ...and what it must be able to do, to run the feature.
    await _run(
        "INSERT INTO course_assessment_resets (id, user_id, assessment_id) VALUES (:r, :u, :a)",
        APP_URL,
        r=str(uuid.uuid4()),
        u=str(user_id),
        a=str(assessment_id),
    )
    await _run(
        "INSERT INTO course_assessment_versions (id, assessment_id, version, definition) "
        "VALUES (:v, :a, 2, CAST(:d AS jsonb))",
        APP_URL,
        v=str(uuid.uuid4()),
        a=str(assessment_id),
        d=DEFINITION,
    )


async def test_an_answer_belongs_to_one_question_of_one_attempt() -> None:
    _, _, attempt_id = await _ready_attempt()
    insert = (
        "INSERT INTO course_assessment_answers (attempt_id, question_key, answer, marks_awarded, "
        "correct) VALUES (:t, 'q1', CAST('[\"a\"]' AS jsonb), 0, false)"
    )
    await _run(insert, t=str(attempt_id))
    await _refused(insert, "course_assessment_answers_pkey", t=str(attempt_id))


# ---------------------------------------------------------------------------
# Shape
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("kind", "lesson", "module"),
    [
        ("LESSON", False, False),  # a lesson anchor with no lesson
        ("LESSON", True, True),  # ...and with a module as well
        ("LESSON", False, True),  # ...and with only a module
        ("MODULE", False, False),
        ("MODULE", True, True),
        ("MODULE", True, False),
        ("COURSE", True, False),  # the whole course names no lesson
        ("COURSE", False, True),  # ...and no module
        ("COURSE", True, True),
    ],
)
async def test_an_anchor_names_exactly_one_target(kind: str, lesson: bool, module: bool) -> None:
    course = await _Course().build()
    await _refused(
        "INSERT INTO course_assessments (id, course_code, anchor_kind, lesson_id, module_id, "
        "title, sort_order) VALUES (gen_random_uuid(), :c, :k, :l, :m, 'Check', 0)",
        "ck_course_assessments_anchor",
        c=course.code,
        k=kind,
        l=str(course.lessons[0][0]) if lesson else None,
        m=str(course.modules[0]) if module else None,
    )


async def test_an_anchor_kind_is_one_of_three() -> None:
    course = await _Course().build()
    await _refused(
        "INSERT INTO course_assessments (id, course_code, anchor_kind, title, sort_order) "
        "VALUES (gen_random_uuid(), :c, 'VIDEO', 'Check', 0)",
        "ck_course_assessments_anchor",
        c=course.code,
    )


@pytest.mark.parametrize(
    ("column", "value", "constraint"),
    [
        ("pass_percent", 0, "ck_course_assessments_pass_percent"),
        ("pass_percent", 101, "ck_course_assessments_pass_percent"),
        ("max_attempts", 0, "ck_course_assessments_max_attempts"),
        ("cooldown_hours", -1, "ck_course_assessments_cooldown"),
        ("weight", 0, "ck_course_assessments_weight"),
        ("weight", 101, "ck_course_assessments_weight"),
        ("status", "ARCHIVED", "ck_course_assessments_status"),
        ("review_policy", "ALWAYS", "ck_course_assessments_review_policy"),
    ],
)
async def test_an_assessment_setting_is_held_in_range(
    column: str, value: Any, constraint: str
) -> None:
    course = await _Course().build()
    await _refused(
        "INSERT INTO course_assessments "
        f"(id, course_code, anchor_kind, title, sort_order, {column}) "
        "VALUES (gen_random_uuid(), :c, 'COURSE', 'Check', 0, :v)",
        constraint,
        c=course.code,
        v=value,
    )


async def test_the_defaults_are_the_clients_rule() -> None:
    course = await _Course().build()
    assessment_id = await course.assessment(status="DRAFT")
    async with sessions(_seed_url())() as session:
        row = (
            await session.execute(
                text(
                    "SELECT required, pass_percent, max_attempts, cooldown_hours, review_policy, "
                    "weight FROM course_assessments WHERE id = :a"
                ),
                {"a": str(assessment_id)},
            )
        ).one()
    assert tuple(row) == (True, 70, 3, 24, "AFTER_PASS_OR_EXHAUSTED", None)


async def test_a_course_marks_mode_is_automatic_until_staff_choose() -> None:
    code = f"TEST_COURSE_{uuid.uuid4().hex[:12].upper()}"
    await _run("INSERT INTO course_settings (course_code) VALUES (:c)", c=code)
    assert (
        await _run("SELECT marks_mode FROM course_settings WHERE course_code = :c", c=code)
        == "AUTOMATIC"
    )
    await _refused(
        "UPDATE course_settings SET marks_mode = 'RANDOM' WHERE course_code = :c",
        "ck_course_settings_marks_mode",
        c=code,
    )


async def test_a_lesson_weight_is_between_1_and_100() -> None:
    course = await _Course().build()
    lesson = str(course.lessons[0][0])
    for bad in (0, 101, -5):
        await _refused(
            "UPDATE course_lessons SET weight = :w WHERE id = :l",
            "ck_course_lessons_weight",
            w=bad,
            l=lesson,
        )
    for good in (1, 100, None):
        await _run("UPDATE course_lessons SET weight = :w WHERE id = :l", w=good, l=lesson)


async def test_a_version_number_is_used_once_per_assessment() -> None:
    course = await _Course().build()
    assessment_id = await course.assessment()
    await _refused(
        "INSERT INTO course_assessment_versions (id, assessment_id, version, definition) "
        "VALUES (gen_random_uuid(), :a, 1, CAST(:d AS jsonb))",
        "uq_course_assessment_versions_number",
        a=str(assessment_id),
        d=DEFINITION,
    )


async def test_a_completion_can_record_the_rule_version_in_force() -> None:
    """A completion stores the rule it was judged by. The column once held 32
    characters, and moving the rule to `lessons-and-assessments-...` made every
    completion fail to insert, which no unit test could see."""
    from app.modules.courses.domain import COMPLETION_RULE_VERSION

    width = await _run(
        "SELECT character_maximum_length FROM information_schema.columns "
        "WHERE table_name = 'course_completions' AND column_name = 'contribution_version'"
    )
    assert width >= len(COMPLETION_RULE_VERSION)
    assert width >= 64, "room for the next version name as well"
