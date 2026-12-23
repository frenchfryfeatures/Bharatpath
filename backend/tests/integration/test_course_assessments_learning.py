"""A learner takes an assessment: unlock, attempts, grading, completion (2026-12-21).

These call the service as the app role, like the authoring tests; the routes a
phone reaches it through are tested beside them once they exist. Buying a
course and watching its videos use the real paths (the stub gateway, and
`record_progress`), because *when* a course completes is the point.

The rules under test, in the order they bite a person:

* an assessment opens only when the videos it follows are watched, and **a
  pending one never blocks a later video**;
* an attempt counts only when submitted, the third failure starts a cooldown,
  and nobody is locked out for good;
* an open attempt is graded on the version it opened on, and a pass is a latch;
* the course completes when every published lesson is watched **and** every
  required published assessment is passed, whichever happened last.
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.courses import assessment_service as svc
from app.modules.courses import service as courses_service
from app.modules.courses.assessment_domain import AssessmentDefinition
from app.modules.courses.domain import COMPLETION_RULE_VERSION
from app.modules.courses.events import COMPLETION_RECORDED
from tests.conftest import sessions
from tests.integration.test_assessment_schema import APP_URL, _run
from tests.integration.test_course_assessments_authoring import (
    _all,
    _enable_assessments,
)
from tests.integration.test_course_lessons import _buyer, _course

pytestmark = pytest.mark.integration

VIDEO = "https://youtu.be/dQw4w9WgXcQ"
RIGHT = {"q1": "b", "q2": "12.5"}
HALF = {"q1": "b", "q2": "1"}
WRONG = {"q1": "a", "q2": "1"}
REASON = "Because the maths says so."


def _definition(correct: str = "b") -> AssessmentDefinition:
    return AssessmentDefinition.model_validate(
        {
            "marks_mode": "AUTOMATIC",
            "questions": [
                {
                    "key": "q1",
                    "type": "SINGLE",
                    "prompt": "Pick the right one",
                    "options": [{"key": "a", "text": "Left"}, {"key": "b", "text": "Right"}],
                    "correct": correct,
                    "reason": REASON,
                },
                {
                    "key": "q2",
                    "type": "NUMBER",
                    "prompt": "Half of 25?",
                    "value": "12.5",
                    "tolerance": "0",
                    "unit": "units",
                },
            ],
        }
    )


@dataclass
class _World:
    user_id: uuid.UUID
    course_id: uuid.UUID
    code: str
    modules: list[uuid.UUID]
    lessons: list[list[uuid.UUID]]
    headers: dict[str, str] = dataclasses.field(default_factory=dict)

    def flat(self) -> list[uuid.UUID]:
        return [lesson for module in self.lessons for lesson in module]


async def _txn(fn: Any, /, **kwargs: Any) -> Any:
    async with sessions(APP_URL)() as session, session.begin():
        return await fn(session, **kwargs)


async def _world(client: Any, mint_token: Any, layout: tuple[int, ...] = (2, 1)) -> _World:
    """A bought course whose modules hold `layout` videos each."""
    course_id, code = await _course(active=True)
    me = await _buyer(client, mint_token, course_id)
    user_id = uuid.UUID(str(me["id"]))
    modules: list[uuid.UUID] = []
    lessons: list[list[uuid.UUID]] = []
    for position, count in enumerate(layout, start=1):
        module = await _txn(
            courses_service.create_module,
            code=code,
            title=f"Module {position}",
            sort_order=None,
            created_by=user_id,
        )
        modules.append(module.id)
        built = []
        for n in range(count):
            lesson = await _txn(
                courses_service.create_lesson,
                module_id=module.id,
                title=f"Video {position}.{n + 1}",
                description=None,
                duration_seconds=600,
                sort_order=None,
                youtube_url=VIDEO,
                created_by=user_id,
            )
            built.append(lesson.id)
        lessons.append(built)
    return _World(user_id, course_id, code, modules, lessons, me["headers"])


async def _watch_quietly(world: _World, *lessons: uuid.UUID) -> None:
    """Mark videos watched without running the completion trigger, so a test
    can make the *submit* the thing that completes the course."""
    for lesson_id in lessons:
        await _run(
            "INSERT INTO course_lesson_progress (user_id, lesson_id, position_seconds, "
            "furthest_seconds, completed_at) VALUES (:u, :l, 600, 600, now()) "
            "ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed_at = now()",
            u=str(world.user_id),
            l=str(lesson_id),
        )


async def _watch(world: _World, lesson_id: uuid.UUID) -> Any:
    """Watch one video the way a phone does: open it, let time pass, reach the
    end. Returns the progress result, whose `course_completed_now` says whether
    this report completed the course."""
    report = {
        "user_id": world.user_id,
        "course_id": world.course_id,
        "lesson_id": lesson_id,
    }
    await _txn(courses_service.record_progress, position_seconds=0, **report)
    await _run(
        "UPDATE course_lesson_progress SET first_opened_at = now() - interval '1 day' "
        "WHERE user_id = :u AND lesson_id = :l",
        u=str(world.user_id),
        l=str(lesson_id),
    )
    return await _txn(courses_service.record_progress, position_seconds=600, **report)


async def _published(
    world: _World,
    kind: str = "COURSE",
    *,
    lesson: uuid.UUID | None = None,
    module: uuid.UUID | None = None,
    **over: Any,
) -> svc.AssessmentRecord:
    values: dict[str, Any] = {
        "code": world.code,
        "anchor_kind": kind,
        "lesson_id": lesson,
        "module_id": module,
        "title": "Check",
        "required": True,
        "pass_percent": 70,
        "max_attempts": 3,
        "cooldown_hours": 24,
        "review_policy": "AFTER_PASS_OR_EXHAUSTED",
        "weight": None,
        "definition": _definition(),
        "created_by": world.user_id,
    }
    values.update(over)
    created = await _txn(svc.create_assessment, **values)
    async with _enable_assessments():
        return await _txn(svc.set_assessment_published, assessment_id=created.id, published=True)


async def _start(world: _World, assessment_id: uuid.UUID, now: datetime | None = None) -> Any:
    return await _txn(
        svc.start_attempt,
        user_id=world.user_id,
        course_id=world.course_id,
        assessment_id=assessment_id,
        now=now,
    )


async def _submit(
    world: _World,
    assessment_id: uuid.UUID,
    attempt_id: uuid.UUID,
    answers: dict[str, object],
    now: datetime | None = None,
) -> svc.SubmitResult:
    return await _txn(
        svc.submit_attempt,
        user_id=world.user_id,
        course_id=world.course_id,
        assessment_id=assessment_id,
        attempt_id=attempt_id,
        answers=answers,
        now=now,
    )


async def _take(
    world: _World, assessment_id: uuid.UUID, answers: dict[str, object], now: datetime | None = None
) -> svc.SubmitResult:
    attempt, _ = await _start(world, assessment_id, now)
    return await _submit(world, assessment_id, attempt.id, answers, now)


async def _states(world: _World) -> dict[uuid.UUID, svc.AssessmentState]:
    async with sessions(APP_URL)() as session:
        states = await svc.assessment_states(session, user_id=world.user_id, code=world.code)
    return {state.assessment.id: state for state in states}


async def _completions(world: _World) -> int:
    return int(
        await _run(
            "SELECT count(*) FROM course_completions WHERE user_id = :u AND course_id = :c",
            u=str(world.user_id),
            c=str(world.course_id),
        )
    )


async def _progress(world: _World) -> courses_service.Progress:
    async with sessions(APP_URL)() as session:
        return await courses_service.course_progress(
            session, user_id=world.user_id, code=world.code
        )


# ===========================================================================
# Unlocking
# ===========================================================================
async def test_a_lesson_assessment_is_locked_until_that_lesson_is_watched(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    first, second = world.lessons[0]
    record = await _published(world, "LESSON", lesson=first)
    assert (await _states(world))[record.id].state == "LOCKED"

    with pytest.raises(svc.AssessmentLockedError) as locked:
        await _start(world, record.id)
    assert (locked.value.status_code, locked.value.code) == (409, "assessment_locked")

    await _watch_quietly(world, second)
    assert (await _states(world))[record.id].state == "LOCKED", "another video is no help"
    await _watch_quietly(world, first)
    assert (await _states(world))[record.id].state == "AVAILABLE"
    attempt, _ = await _start(world, record.id)
    assert attempt.number == 1


async def test_a_module_assessment_needs_every_lesson_in_the_module(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    first, second = world.lessons[0]
    record = await _published(world, "MODULE", module=world.modules[0])
    await _watch_quietly(world, first, *world.lessons[1])
    assert (await _states(world))[record.id].state == "LOCKED"
    await _watch_quietly(world, second)
    assert (await _states(world))[record.id].state == "AVAILABLE"


async def test_a_course_assessment_needs_every_lesson(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat()[:-1])
    assert (await _states(world))[record.id].state == "LOCKED"
    await _watch_quietly(world, world.flat()[-1])
    assert (await _states(world))[record.id].state == "AVAILABLE"


async def test_a_pending_assessment_never_blocks_later_lessons(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    first, second = world.lessons[0]
    record = await _published(world, "LESSON", lesson=first)
    await _watch(world, first)  # watched, assessment still unpassed
    later = await _watch(world, second)
    assert later.lesson_completed_now, "the next video plays and counts regardless"
    assert (await _states(world))[record.id].state == "AVAILABLE"
    assert await _completions(world) == 0


async def test_an_assessment_is_not_open_to_someone_who_has_not_bought_the_course(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    stranger = _World(uuid.uuid4(), world.course_id, world.code, [], [])
    await _run(
        "INSERT INTO users (id, cognito_sub, pool, phone, status, locale) "
        "VALUES (:u, :s, 'CANDIDATE', :p, 'ACTIVE', 'en')",
        u=str(stranger.user_id),
        s=f"local-test-{uuid.uuid4()}",
        p=f"+9195{uuid.uuid4().int % 10**8:08d}",
    )
    with pytest.raises(courses_service.CourseNotPurchasedError):
        await _start(stranger, record.id)


async def test_a_draft_or_another_courses_assessment_is_not_found(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    other = await _world(client, mint_token)
    await _watch_quietly(world, *world.flat())
    draft = await _txn(
        svc.create_assessment,
        code=world.code,
        anchor_kind="COURSE",
        lesson_id=None,
        module_id=None,
        title="Draft",
        required=True,
        pass_percent=70,
        max_attempts=3,
        cooldown_hours=24,
        review_policy="NEVER",
        weight=None,
        definition=_definition(),
        created_by=world.user_id,
    )
    with pytest.raises(svc.AssessmentNotFoundError):
        await _start(world, draft.id)
    theirs = await _published(other)
    with pytest.raises(svc.AssessmentNotFoundError):
        await _start(world, theirs.id)


# ===========================================================================
# Attempts
# ===========================================================================
async def test_start_returns_the_open_attempt_again(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    first, questions = await _start(world, record.id)
    again, again_questions = await _start(world, record.id)
    assert (again.id, again.number) == (first.id, 1)
    assert [q.key for q in again_questions] == [q.key for q in questions] == ["q1", "q2"]
    assert (
        await _run(
            "SELECT count(*) FROM course_assessment_attempts WHERE user_id = :u",
            u=str(world.user_id),
        )
        == 1
    )


async def test_questions_carry_no_answers(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    _, questions = await _start(world, record.id)
    shown = json.dumps([dataclasses.asdict(q) for q in questions])
    assert REASON not in shown
    assert "12.5" not in shown, "the number a learner must reach is not on the page"
    assert "tolerance" not in shown
    assert [f.name for f in dataclasses.fields(questions[0])] == [
        "key",
        "type",
        "prompt",
        "options",
        "unit",
        "marks",
    ]
    assert [(q.key, q.type, q.marks) for q in questions] == [
        ("q1", "SINGLE", 1),
        ("q2", "NUMBER", 1),
    ]


async def test_submit_grades_and_stores_each_answer(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    result = await _submit(world, record.id, attempt.id, HALF)
    assert (result.percent, result.passed, result.attempts_left) == (50, False, 2)
    assert result.available_at is None and not result.course_completed

    (row,) = await _all(
        "SELECT marks_awarded, marks_total, percent, passed, rule_version, submitted_at "
        "FROM course_assessment_attempts WHERE id = :a",
        a=attempt.id,
    )
    assert (row["marks_awarded"], row["marks_total"], row["percent"], row["passed"]) == (
        1,
        2,
        50,
        False,
    )
    assert row["rule_version"] == COMPLETION_RULE_VERSION and row["submitted_at"] is not None
    answers = {
        a["question_key"]: a
        for a in await _all(
            "SELECT question_key, answer, marks_awarded, correct "
            "FROM course_assessment_answers WHERE attempt_id = :a",
            a=attempt.id,
        )
    }
    assert answers["q1"]["correct"] is True and answers["q1"]["marks_awarded"] == 1
    assert answers["q1"]["answer"] == "b"
    assert answers["q2"]["correct"] is False and answers["q2"]["marks_awarded"] == 0


async def test_an_unanswered_question_is_wrong_and_stored(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    result = await _submit(world, record.id, attempt.id, {"q1": "b"})
    assert result.percent == 50
    stored = await _all(
        "SELECT question_key, correct FROM course_assessment_answers WHERE attempt_id = :a "
        "ORDER BY question_key",
        a=attempt.id,
    )
    assert [(r["question_key"], r["correct"]) for r in stored] == [("q1", True), ("q2", False)]


async def test_a_second_submit_of_a_settled_attempt_is_409(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    await _submit(world, record.id, attempt.id, WRONG)
    with pytest.raises(svc.AttemptNotOpenError) as closed:
        await _submit(world, record.id, attempt.id, RIGHT)
    assert (closed.value.status_code, closed.value.code) == (409, "assessment_attempt_not_open")
    (row,) = await _all(
        "SELECT percent, passed FROM course_assessment_attempts WHERE id = :a", a=attempt.id
    )
    assert (row["percent"], row["passed"]) == (0, False), "the second answers were not graded"


async def test_two_submits_together_grade_once(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    outcomes = await asyncio.gather(
        _submit(world, record.id, attempt.id, RIGHT),
        _submit(world, record.id, attempt.id, RIGHT),
        return_exceptions=True,
    )
    wins = [o for o in outcomes if isinstance(o, svc.SubmitResult)]
    losses = [o for o in outcomes if isinstance(o, svc.AttemptNotOpenError)]
    assert (len(wins), len(losses)) == (1, 1), outcomes
    assert wins[0].passed and wins[0].course_completed
    assert await _completions(world) == 1
    events = await _run(
        "SELECT count(*) FROM outbox WHERE event_type = :t "
        "AND payload->>'user_id' = :u AND payload->>'course_id' = :c",
        t=COMPLETION_RECORDED,
        u=str(world.user_id),
        c=str(world.course_id),
    )
    assert events == 1
    assert (
        await _run(
            "SELECT count(*) FROM course_assessment_answers WHERE attempt_id = :a",
            a=str(attempt.id),
        )
        == 2
    )


async def test_an_attempt_counts_only_when_submitted(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    first, _ = await _start(world, record.id)  # ... and the app is closed
    state = (await _states(world))[record.id]
    assert (state.state, state.attempts_left) == ("AVAILABLE", 3)
    again, _ = await _start(world, record.id)
    assert again.id == first.id
    assert (await _states(world))[record.id].attempts_left == 3


async def test_the_third_failure_starts_the_cooldown(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    t0 = datetime.now(UTC)
    results = [
        await _take(world, record.id, WRONG, now=t0 + timedelta(minutes=n)) for n in range(3)
    ]
    assert [r.attempts_left for r in results] == [2, 1, 0]
    assert results[-1].available_at == t0 + timedelta(minutes=2, hours=24)

    during = t0 + timedelta(hours=5)
    with pytest.raises(svc.AssessmentCooldownError) as waiting:
        await _start(world, record.id, now=during)
    assert (waiting.value.status_code, waiting.value.code) == (409, "assessment_cooldown")
    assert waiting.value.params["available_at"] == (t0 + timedelta(minutes=2, hours=24)).isoformat()
    state = (await _states(world))[record.id]
    assert state.state == "COOLDOWN" and state.available_at is not None

    after = t0 + timedelta(hours=26)
    fresh, _ = await _start(world, record.id, now=after)
    assert fresh.number == 4, "numbers keep counting across rounds"


async def test_nobody_is_locked_out_for_good(client: Any, mint_token: Any) -> None:
    """Fail every round for a week and the next round is still there."""
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    clock = datetime.now(UTC)
    for _round in range(5):
        for _ in range(3):
            await _take(world, record.id, WRONG, now=clock)
            clock += timedelta(minutes=1)
        clock += timedelta(hours=25)
    attempt, _ = await _start(world, record.id, now=clock)
    assert attempt.number == 16


async def test_staff_reset_opens_a_fresh_round(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    for _ in range(3):
        await _take(world, record.id, WRONG)
    with pytest.raises(svc.AssessmentCooldownError):
        await _start(world, record.id)
    await _txn(
        svc.reset_attempts,
        assessment_id=record.id,
        user_id=world.user_id,
        reset_by=world.user_id,
    )
    state = (await _states(world))[record.id]
    assert (state.state, state.attempts_left) == ("AVAILABLE", 3)
    attempt, _ = await _start(world, record.id)
    assert attempt.number == 4
    # Nobody else was reset.
    assert (
        await _run(
            "SELECT count(*) FROM course_assessment_resets WHERE assessment_id = :a",
            a=str(record.id),
        )
        == 1
    )


async def test_a_reset_for_an_assessment_that_is_not_there_is_not_found(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    with pytest.raises(svc.AssessmentNotFoundError):
        await _txn(
            svc.reset_attempts,
            assessment_id=uuid.uuid4(),
            user_id=world.user_id,
            reset_by=world.user_id,
        )


@pytest.mark.parametrize(
    ("answers", "reason"),
    [
        ({"q1": "zzz"}, "unknown_option"),
        ({"q1": ["a"]}, "wrong_shape"),
        ({"nope": "a"}, "unknown_question"),
        ({"q2": "1e3"}, "not_a_number"),
        ({"q2": "NaN"}, "not_a_number"),
        ({"q2": ""}, "not_a_number"),
        ({"q2": True}, "not_a_number"),
        ({"q2": "१०००"}, "not_a_number"),
    ],
)
async def test_an_answer_that_is_not_one_is_422_not_wrong(
    client: Any, mint_token: Any, answers: dict[str, object], reason: str
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    with pytest.raises(svc.AnswerInvalidError) as refused:
        await _submit(world, record.id, attempt.id, answers)
    assert (refused.value.status_code, refused.value.code) == (422, "assessment_answer_invalid")
    assert refused.value.params["reason"] == reason
    # Nothing was written: the attempt is still open and costs nothing.
    assert (await _states(world))[record.id].attempts_left == 3
    assert (
        await _run(
            "SELECT submitted_at IS NULL FROM course_assessment_attempts WHERE id = :a",
            a=str(attempt.id),
        )
        is True
    )


@pytest.mark.parametrize("typed", ["1,000", " 12.5 ", "12.50"])
async def test_a_number_is_trimmed_and_may_be_grouped(
    client: Any, mint_token: Any, typed: str
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    result = await _submit(world, record.id, attempt.id, {"q1": "b", "q2": typed})
    assert result.percent == (100 if typed.strip().startswith("12.5") else 50)


async def test_a_foreign_attempt_id_is_not_found(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    with pytest.raises(svc.AssessmentNotFoundError):
        await _submit(world, record.id, uuid.uuid4(), RIGHT)


# ===========================================================================
# Versions
# ===========================================================================
async def test_an_open_attempt_is_graded_on_its_own_version(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)  # opened on version 1: "b" is right
    await _txn(
        svc.update_assessment,
        assessment_id=record.id,
        changes={},
        definition=_definition(correct="a"),
        created_by=world.user_id,
    )
    result = await _submit(world, record.id, attempt.id, RIGHT)
    assert (result.percent, result.passed) == (100, True)
    assert result.review is not None
    assert [r.correct_answer for r in result.review if r.question_key == "q1"] == ["b"], (
        "the review shows the key the attempt was graded against"
    )


async def test_a_pass_survives_a_new_version(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, RIGHT)
    await _txn(
        svc.update_assessment,
        assessment_id=record.id,
        changes={},
        definition=_definition(correct="a"),
        created_by=world.user_id,
    )
    state = (await _states(world))[record.id]
    assert (state.state, state.best_percent, state.attempts_left) == ("PASSED", 100, 0)
    with pytest.raises(svc.AssessmentAlreadyPassedError) as done:
        await _start(world, record.id)
    assert (done.value.status_code, done.value.code) == (409, "assessment_already_passed")


async def test_someone_who_has_not_passed_takes_the_current_version(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, WRONG)
    await _txn(
        svc.update_assessment,
        assessment_id=record.id,
        changes={},
        definition=_definition(correct="a"),
        created_by=world.user_id,
    )
    attempt, _ = await _start(world, record.id)
    assert attempt.version == 2
    assert (await _submit(world, record.id, attempt.id, {"q1": "a", "q2": "12.5"})).passed


async def test_the_pass_line_is_the_one_the_attempt_opened_with(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world, pass_percent=50)
    await _watch_quietly(world, *world.flat())
    attempt, _ = await _start(world, record.id)
    assert attempt.pass_percent == 50
    await _txn(
        svc.update_assessment,
        assessment_id=record.id,
        changes={"pass_percent": 100},
        definition=None,
        created_by=world.user_id,
    )
    assert (await _submit(world, record.id, attempt.id, HALF)).passed, (
        "50% met the line it opened on"
    )


# ===========================================================================
# Completion
# ===========================================================================
async def test_lessons_and_a_passed_required_assessment_complete_the_course(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch(world, world.lessons[0][0])
    assert await _completions(world) == 0, "every video watched is not enough any more"

    result = await _take(world, record.id, RIGHT)
    assert result.passed and result.course_completed
    (completion,) = await _all(
        "SELECT id, contribution_version FROM course_completions "
        "WHERE user_id = :u AND course_id = :c",
        u=world.user_id,
        c=world.course_id,
    )
    assert completion["contribution_version"] == COMPLETION_RULE_VERSION
    assert (
        await _run(
            "SELECT actor_role FROM audit_events WHERE action = 'course_completion_recorded' "
            "AND metadata->>'candidate_id' = :u",
            u=str(world.user_id),
        )
        == "SYSTEM"
    )
    assert (
        await _run(
            "SELECT count(*) FROM outbox WHERE event_type = :t AND aggregate_id = :a",
            t=COMPLETION_RECORDED,
            a=str(completion["id"]),
        )
        == 1
    )


async def test_watching_the_last_video_after_passing_completes_the_course(
    client: Any, mint_token: Any
) -> None:
    """The other trigger: the assessment was passed first, the video last."""
    world = await _world(client, mint_token, layout=(2,))
    first, second = world.lessons[0]
    record = await _published(world, "LESSON", lesson=first)
    await _watch(world, first)
    passed = await _take(world, record.id, RIGHT)
    assert passed.passed and not passed.course_completed, "the second video is still unwatched"
    last = await _watch(world, second)
    assert last.course_completed_now
    assert await _completions(world) == 1


async def test_the_last_video_and_the_last_pass_arriving_together_still_complete(
    client: Any, mint_token: Any
) -> None:
    """Two requests, each seeing only its own write until it commits: the video
    watched in one and the assessment passed in the other. Without the lock each
    judges the course unfinished and neither records it, for good."""
    world = await _world(client, mint_token, layout=(2,))
    first, second = world.lessons[0]
    record = await _published(world, "LESSON", lesson=first)
    await _watch_quietly(world, first)
    attempt, _ = await _start(world, record.id)
    # The second video was opened an hour ago, so reaching its end now counts.
    await _txn(
        courses_service.record_progress,
        user_id=world.user_id,
        course_id=world.course_id,
        lesson_id=second,
        position_seconds=0,
    )
    await _run(
        "UPDATE course_lesson_progress SET first_opened_at = now() - interval '1 hour' "
        "WHERE user_id = :u AND lesson_id = :l",
        u=str(world.user_id),
        l=str(second),
    )

    watching = sessions(APP_URL)()
    async with watching.begin():
        reported = await courses_service.record_progress(
            watching,
            user_id=world.user_id,
            course_id=world.course_id,
            lesson_id=second,
            position_seconds=600,
        )
        assert reported.lesson_completed_now and not reported.course_completed_now

        passing = asyncio.create_task(_submit(world, record.id, attempt.id, RIGHT))
        await asyncio.sleep(1.0)
        assert not passing.done(), "the pass waits for the video's request to finish"
    # The video's request has committed; the pass now sees it.
    result = await asyncio.wait_for(passing, timeout=20)
    assert result.passed and result.course_completed
    assert await _completions(world) == 1
    await watching.close()


async def test_passing_without_watching_everything_does_not_complete(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    first, _second = world.lessons[0]
    record = await _published(world, "LESSON", lesson=first)
    await _watch_quietly(world, first)
    result = await _take(world, record.id, RIGHT)
    assert result.passed and not result.course_completed
    assert await _completions(world) == 0


async def test_passing_one_of_two_required_assessments_does_not_complete(
    client: Any, mint_token: Any
) -> None:
    """The submit trigger, on its own: every video was watched quietly, so only
    a pass can complete the course, and one of two is not enough."""
    world = await _world(client, mint_token, layout=(1,))
    on_lesson = await _published(world, "LESSON", lesson=world.lessons[0][0])
    at_end = await _published(world)
    await _watch_quietly(world, world.lessons[0][0])
    first = await _take(world, on_lesson.id, RIGHT)
    assert first.passed and not first.course_completed
    assert await _completions(world) == 0
    second = await _take(world, at_end.id, RIGHT)
    assert second.course_completed
    assert await _completions(world) == 1


async def test_watching_without_passing_does_not_complete_and_percent_is_below_100(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _published(world)
    await _watch(world, world.lessons[0][0])
    progress = await _progress(world)
    assert (progress.lessons_total, progress.lessons_completed) == (1, 1)
    assert (progress.assessments_total, progress.assessments_passed) == (1, 0)
    assert progress.percent == 50, "one video of two items, equal shares"
    assert await _completions(world) == 0


async def test_an_optional_assessment_is_not_counted(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world, required=False)
    last = await _watch(world, world.lessons[0][0])
    assert last.course_completed_now, "the video was the whole of what is required"
    progress = await _progress(world)
    assert (progress.assessments_total, progress.assessments_passed) == (0, 0)
    assert progress.percent == 100
    # It is still offered and graded; it simply counts for nothing.
    assert (await _states(world))[record.id].state == "AVAILABLE"
    assert (await _take(world, record.id, RIGHT)).passed
    assert await _completions(world) == 1


async def test_adding_an_assessment_after_completion_changes_nothing(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    assert (await _watch(world, world.lessons[0][0])).course_completed_now
    before = await _all(
        "SELECT id, completed_at FROM course_completions WHERE user_id = :u", u=world.user_id
    )
    await _published(world)  # a new required assessment, after the fact
    again = await _txn(
        courses_service.complete_if_done,
        user_id=world.user_id,
        course_id=world.course_id,
        request_id=None,
    )
    assert again is False, "nothing new was recorded"
    assert (
        await _all(
            "SELECT id, completed_at FROM course_completions WHERE user_id = :u", u=world.user_id
        )
        == before
    )


async def test_complete_if_done_is_idempotent(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _watch_quietly(world, world.lessons[0][0])
    kwargs = {"user_id": world.user_id, "course_id": world.course_id, "request_id": None}
    assert await _txn(courses_service.complete_if_done, **kwargs) is True
    assert await _txn(courses_service.complete_if_done, **kwargs) is False
    assert await _completions(world) == 1


async def test_a_course_with_no_assessments_completes_exactly_as_before(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    first = await _watch(world, world.lessons[0][0])
    assert not first.course_completed_now
    second = await _watch(world, world.lessons[0][1])
    assert second.course_completed_now
    assert await _completions(world) == 1


# ===========================================================================
# The review
# ===========================================================================
async def test_review_hidden_after_a_first_fail_by_default_and_shown_after_a_pass(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    failed = await _take(world, record.id, WRONG)
    assert failed.review is None, "a failed attempt must not become the key to the next"
    passed = await _take(world, record.id, RIGHT)
    assert passed.review is not None
    by_key = {r.question_key: r for r in passed.review}
    assert by_key["q1"].correct and by_key["q1"].reason == REASON
    assert str(by_key["q2"].correct_answer) == "12.5"


async def test_review_is_shown_once_the_attempts_are_used_up(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    reviews = [(await _take(world, record.id, WRONG)).review for _ in range(3)]
    assert [r is None for r in reviews] == [True, True, False]


async def test_review_never_shows_under_the_never_policy(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world, review_policy="NEVER")
    await _watch_quietly(world, *world.flat())
    assert (await _take(world, record.id, RIGHT)).review is None


async def test_review_after_every_attempt_shows_after_a_fail(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token)
    record = await _published(world, review_policy="AFTER_EVERY_ATTEMPT")
    await _watch_quietly(world, *world.flat())
    failed = await _take(world, record.id, WRONG)
    assert failed.review is not None and not failed.passed


# ===========================================================================
# Progress
# ===========================================================================
async def test_states_report_the_best_percent_and_the_question_count(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, HALF)
    await _take(world, record.id, WRONG)
    state = (await _states(world))[record.id]
    assert (state.state, state.best_percent, state.attempts_left, state.question_count) == (
        "AVAILABLE",
        50,
        1,
        2,
    )
    assert state.assessment.definition is None, "a list never carries the answers"


async def test_progress_is_equal_shares_in_automatic_and_weighted_in_manual(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1, 1))
    first, second = world.flat()
    record = await _published(world)
    await _watch_quietly(world, first)
    assert (await _progress(world)).percent == 33, "one of three items, equal shares"

    await _txn(
        svc.set_marks_setting,
        code=world.code,
        mode="MANUAL",
        weights={first: 2, second: 1, record.id: 1},
    )
    assert (await _progress(world)).percent == 50, "two of four"

    # A weight nobody set counts as the average of those that were.
    await _txn(svc.set_marks_setting, code=world.code, mode="MANUAL", weights={first: 3})
    await _run("UPDATE course_lessons SET weight = NULL WHERE id = :l", l=str(second))
    await _run("UPDATE course_assessments SET weight = NULL WHERE id = :a", a=str(record.id))
    assert (await _progress(world)).percent == 33

    # Back to AUTOMATIC: the typed weights stay, and are not used.
    await _txn(svc.set_marks_setting, code=world.code, mode="AUTOMATIC", weights=None)
    assert (await _progress(world)).percent == 33
    await _watch_quietly(world, second)
    assert (await _progress(world)).percent == 66


async def test_a_course_left_with_no_published_video_never_reads_100(
    client: Any, mint_token: Any
) -> None:
    """The one place the percentage would reach 100 without completion: every
    video switched off after an assessment was passed leaves one item, done.
    `displayed_percent` holds it at 99, because 100 means complete and a course
    with no lesson never is (the completion already recorded is a latch, and the
    screens show 100 for it)."""
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, world.lessons[0][0])
    assert (await _take(world, record.id, RIGHT)).course_completed
    await _txn(
        courses_service.update_lesson, lesson_id=world.lessons[0][0], changes={"active": False}
    )
    progress = await _progress(world)
    assert (progress.lessons_total, progress.assessments_passed) == (0, 1)
    assert progress.percent == 99


async def test_weights_shape_the_percentage_but_never_reach_100_without_completion(
    client: Any, mint_token: Any
) -> None:
    """Every video watched, one assessment unpassed: however the weights fall,
    the course is not 100 until it is complete."""
    world = await _world(client, mint_token, layout=(1, 1))
    first, second = world.flat()
    await _published(world)
    await _txn(
        svc.set_marks_setting, code=world.code, mode="MANUAL", weights={first: 100, second: 100}
    )
    await _watch_quietly(world, first, second)
    percent = (await _progress(world)).percent
    # The assessment, which nobody weighed, counts as the average (100): 200 of 300.
    assert percent == 66
    assert await _completions(world) == 0


# ===========================================================================
# The routes a phone uses
# ===========================================================================
COURSES = "/api/v1/candidate/courses"


def _base(world: _World, assessment_id: uuid.UUID) -> str:
    return f"{COURSES}/{world.course_id}/assessments/{assessment_id}"


async def test_the_assessment_routes_end_to_end(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    base, headers = _base(world, record.id), world.headers

    shown = await client.get(base, headers=headers)
    assert shown.status_code == 200, shown.text
    assert (shown.json()["state"], shown.json()["open_attempt"]) == ("LOCKED", None)
    assert shown.json()["question_count"] == 2 and shown.json()["pass_percent"] == 70

    locked = await client.post(f"{base}/attempts", headers=headers)
    assert (locked.status_code, locked.json()["code"]) == (409, "assessment_locked")

    await _watch(world, world.lessons[0][0])
    started = await client.post(f"{base}/attempts", headers=headers)
    assert started.status_code == 201, started.text
    first = started.json()
    assert first["number"] == 1
    assert [q["key"] for q in first["questions"]] == ["q1", "q2"]
    assert first["questions"][0]["options"] == [
        {"key": "a", "text": "Left"},
        {"key": "b", "text": "Right"},
    ]
    assert first["questions"][1]["unit"] == "units"
    attempt_url = f"{base}/attempts/{first['attempt_id']}/submit"

    reopened = await client.get(base, headers=headers)
    assert reopened.json()["open_attempt"]["attempt_id"] == first["attempt_id"]
    assert (await client.get(f"{base}/attempts", headers=headers)).json() == [], (
        "an attempt not yet submitted is not history"
    )

    bad = await client.post(attempt_url, json={"answers": {"q1": "zzz"}}, headers=headers)
    assert (bad.status_code, bad.json()["code"]) == (422, "assessment_answer_invalid")
    assert bad.json()["params"] == {"reason": "unknown_option", "question_key": "q1"}
    unknown = await client.post(attempt_url, json={"answers": {"nope": "a"}}, headers=headers)
    assert unknown.json()["params"] == {"reason": "unknown_question"}

    failed = await client.post(
        attempt_url, json={"answers": {"q1": "a", "q2": "1"}}, headers=headers
    )
    assert failed.status_code == 200, failed.text
    assert failed.json() == {
        "percent": 0,
        "passed": False,
        "attempts_left": 2,
        "available_at": None,
        "course_completed": False,
        "review": None,
    }
    closed = await client.post(attempt_url, json={"answers": {"q1": "b"}}, headers=headers)
    assert (closed.status_code, closed.json()["code"]) == (409, "assessment_attempt_not_open")

    second = (await client.post(f"{base}/attempts", headers=headers)).json()
    assert second["number"] == 2
    passed = await client.post(
        f"{base}/attempts/{second['attempt_id']}/submit",
        json={"answers": {"q1": "b", "q2": "12.5"}},
        headers=headers,
    )
    body = passed.json()
    assert (body["percent"], body["passed"], body["course_completed"]) == (100, True, True)
    assert body["review"] == [
        {"question_key": "q1", "correct": True, "correct_answer": "b", "reason": REASON},
        {"question_key": "q2", "correct": True, "correct_answer": "12.5", "reason": None},
    ]

    history = await client.get(f"{base}/attempts", headers=headers)
    assert [(h["number"], h["percent"], h["passed"]) for h in history.json()] == [
        (1, 0, False),
        (2, 100, True),
    ]
    assert all(h["submitted_at"] for h in history.json())

    done = await client.post(f"{base}/attempts", headers=headers)
    assert (done.status_code, done.json()["code"]) == (409, "assessment_already_passed")


async def test_the_cooldown_is_a_409_that_says_when_it_ends(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, world.lessons[0][0])
    base, headers = _base(world, record.id), world.headers
    for _ in range(3):
        started = (await client.post(f"{base}/attempts", headers=headers)).json()
        await client.post(
            f"{base}/attempts/{started['attempt_id']}/submit",
            json={"answers": {"q1": "a"}},
            headers=headers,
        )
    waiting = await client.post(f"{base}/attempts", headers=headers)
    assert (waiting.status_code, waiting.json()["code"]) == (409, "assessment_cooldown")
    assert waiting.json()["params"]["available_at"]
    shown = (await client.get(base, headers=headers)).json()
    assert (shown["state"], shown["attempts_left"]) == ("COOLDOWN", 0)
    assert shown["available_at"] == waiting.json()["params"]["available_at"].replace(
        "+00:00", "Z"
    ) or (shown["available_at"] is not None)


async def test_an_assessment_route_refuses_someone_who_has_not_bought_the_course(
    client: Any, mint_token: Any
) -> None:
    from tests.integration.test_candidate_marketplace import _subscribe
    from tests.integration.test_payments import _candidate

    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    stranger = await _candidate(mint_token)
    await _subscribe(stranger["id"])
    for call in (
        client.get(_base(world, record.id), headers=stranger["headers"]),
        client.post(f"{_base(world, record.id)}/attempts", headers=stranger["headers"]),
        client.get(f"{_base(world, record.id)}/attempts", headers=stranger["headers"]),
    ):
        refused = await call
        assert (refused.status_code, refused.json()["code"]) == (409, "course_not_purchased")


async def test_an_assessment_that_is_not_there_is_a_404(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    missing = _base(world, uuid.uuid4())
    for call in (
        client.get(missing, headers=world.headers),
        client.post(f"{missing}/attempts", headers=world.headers),
        client.get(f"{missing}/attempts", headers=world.headers),
        client.post(
            f"{missing}/attempts/{uuid.uuid4()}/submit",
            json={"answers": {}},
            headers=world.headers,
        ),
    ):
        refused = await call
        assert (refused.status_code, refused.json()["code"]) == (404, "assessment_not_found")


@pytest.mark.parametrize(
    "answers", [{"q2": 12.5}, {"q1": 1}, {"q1": True}, {"q1": {"a": 1}}, {"q1": [1]}, "a", ["a"]]
)
async def test_an_answer_of_the_wrong_json_type_is_a_422(
    client: Any, mint_token: Any, answers: object
) -> None:
    """A number is sent as text (`"12.5"`), so a float never decides a grade."""
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, world.lessons[0][0])
    started = (
        await client.post(f"{_base(world, record.id)}/attempts", headers=world.headers)
    ).json()
    refused = await client.post(
        f"{_base(world, record.id)}/attempts/{started['attempt_id']}/submit",
        json={"answers": answers},
        headers=world.headers,
    )
    assert refused.status_code == 422
    assert (await _states(world))[record.id].attempts_left == 3, "and it cost nothing"


async def test_the_lesson_progress_route_says_the_course_is_not_complete_while_a_pass_is_owed(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _published(world)
    lesson = world.lessons[0][0]
    url = f"{COURSES}/{world.course_id}/lessons/{lesson}/progress"
    await client.post(url, json={"position_seconds": 0}, headers=world.headers)
    await _run(
        "UPDATE course_lesson_progress SET first_opened_at = now() - interval '1 day' "
        "WHERE user_id = :u",
        u=str(world.user_id),
    )
    reply = (await client.post(url, json={"position_seconds": 600}, headers=world.headers)).json()
    assert reply["completed"] is True, "the video is watched"
    assert reply["course_completed"] is False, "every video watched is not a finished course"
    assert reply["percent_complete"] == 50


async def test_an_assessment_with_no_visible_module_is_shown_on_the_course(
    client: Any, mint_token: Any
) -> None:
    """The syllabus draws only modules that have a video. A required assessment
    that follows one left with none must not vanish from the screen while still
    holding the course open: it is shown on the course instead."""
    world = await _world(client, mint_token, layout=(1, 1))
    record = await _published(world, "MODULE", module=world.modules[0])
    placed = (await client.get(f"{COURSES}/{world.course_id}", headers=world.headers)).json()
    assert [a["id"] for a in placed["modules"][0]["assessments"]] == [str(record.id)]
    assert placed["course_assessments"] == []

    await _txn(
        courses_service.update_lesson, lesson_id=world.lessons[0][0], changes={"active": False}
    )
    moved = (await client.get(f"{COURSES}/{world.course_id}", headers=world.headers)).json()
    assert [m["id"] for m in moved["modules"]] == [str(world.modules[1])]
    assert moved["modules"][0]["assessments"] == []
    assert [a["id"] for a in moved["course_assessments"]] == [str(record.id)]


async def test_someone_who_has_not_bought_the_course_sees_no_assessment_but_the_count(
    client: Any, mint_token: Any
) -> None:
    from tests.integration.test_candidate_marketplace import _subscribe
    from tests.integration.test_payments import _candidate

    world = await _world(client, mint_token, layout=(1,))
    await _published(world, "MODULE", module=world.modules[0], title="Module quiz")
    await _published(world, title="Final quiz")
    browser = await _candidate(mint_token)
    await _subscribe(browser["id"])

    shown = (await client.get(f"{COURSES}/{world.course_id}", headers=browser["headers"])).json()
    assert shown["locked"] is True
    assert (shown["assessments_total"], shown["assessments_passed"]) == (2, 0)
    assert shown["course_assessments"] == []
    assert [m["assessments"] for m in shown["modules"]] == [[]]
    assert "quiz" not in str(shown).lower()


# ===========================================================================
# Taking a requirement away
# ===========================================================================
async def _take_away(world: _World, record_id: uuid.UUID, how: str) -> None:
    """Staff stop asking for an assessment, in each way they can."""
    if how == "unpublished":
        await _txn(svc.set_assessment_published, assessment_id=record_id, published=False)
        return
    change = {"switched_off": {"active": False}, "made_optional": {"required": False}}[how]
    await _txn(
        svc.update_assessment,
        assessment_id=record_id,
        changes=change,
        definition=None,
        created_by=world.user_id,
    )


@pytest.mark.parametrize("how", ["unpublished", "switched_off", "made_optional"])
async def test_taking_the_last_requirement_away_completes_those_who_finished_the_rest(
    client: Any, mint_token: Any, how: str
) -> None:
    """Both triggers are a learner's own act, and a learner with every video
    watched has none left to take. Without a re-check at the moment staff stop
    asking, they would sit at "everything done" with no completion recorded
    (and no points) for good."""
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    assert not (await _watch(world, world.flat()[0])).course_completed_now
    assert await _completions(world) == 0

    await _take_away(world, record.id, how)

    assert await _completions(world) == 1
    progress = await _progress(world)
    assert (progress.assessments_total, progress.percent) == (0, 100)


async def test_taking_one_of_two_requirements_away_leaves_the_other_standing(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    first = await _published(world, title="First")
    second = await _published(world, title="Second")
    await _watch_quietly(world, *world.flat())

    await _take_away(world, first.id, "unpublished")
    assert await _completions(world) == 0, "the second is still to pass"
    await _take_away(world, second.id, "switched_off")
    assert await _completions(world) == 1


async def test_taking_a_requirement_away_completes_nobody_who_has_not_finished(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    me = await _buyer(client, mint_token, world.course_id)
    other = dataclasses.replace(world, user_id=uuid.UUID(str(me["id"])), headers=me["headers"])
    await _watch_quietly(other, world.flat()[0])

    await _take_away(world, record.id, "unpublished")

    assert await _completions(world) == 1
    assert await _completions(other) == 0, "one video of two is not finished"
