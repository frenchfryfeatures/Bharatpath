"""Building assessments: the service, the kill-switch, the anchor guard (2026-12-21).

These call the service as the app role against the real database. The routes
that staff reach it through come later (`test_course_assessments_admin.py`).

**The kill-switch is a config row, read only when publishing** and read
strictly: `courses.assessments` is exactly `{"enabled": bool}`, and a malformed
row is an error rather than a guess, because guessing either way changes who
can complete a course.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.courses import assessment_service as svc
from app.modules.courses import service as courses_service
from app.modules.courses.assessment_domain import AssessmentDefinition
from tests.conftest import _seed_url, config_row, sessions
from tests.integration.test_assessment_schema import APP_URL, _Course, _run, _user

pytestmark = pytest.mark.integration


# ---------------------------------------------------------------------------
# Helpers (the learning tests reuse these)
# ---------------------------------------------------------------------------
def _switch(value: object) -> Any:
    """A `courses.assessments` row for the length of a test."""
    return config_row("courses.assessments", value)


def _enable_assessments() -> Any:
    return _switch({"enabled": True})


async def _all(sql: str, **params: Any) -> list[dict[str, Any]]:
    async with sessions(_seed_url())() as session:
        return [dict(row) for row in (await session.execute(text(sql), params)).mappings()]


def _definition(*, valid: bool = True, marks_mode: str = "AUTOMATIC") -> AssessmentDefinition:
    options = [{"key": "a", "text": "Yes"}, {"key": "b", "text": "No"}]
    question: dict[str, Any] = {
        "key": "q1",
        "type": "SINGLE",
        "prompt": "Is the sky blue?",
        "options": options if valid else options[:1],
        "correct": "a" if valid else "z",
        "reason": "On a clear day.",
    }
    if marks_mode == "MANUAL":
        question["marks"] = 5
    return AssessmentDefinition.model_validate({"marks_mode": marks_mode, "questions": [question]})


@dataclass
class _World:
    course: _Course
    staff: uuid.UUID

    @property
    def code(self) -> str:
        return self.course.code


async def _world() -> _World:
    """A course row with two modules of two ready videos, and a user to author as."""
    course = await _Course().build()
    await _run(
        "INSERT INTO courses (id, code, title, price_minor, contribution_points, active, version) "
        "VALUES (:i, :c, 'Test course', 49900, 30, false, 1)",
        i=str(uuid.uuid4()),
        c=course.code,
    )
    return _World(course=course, staff=await _user())


async def _create(world: _World, **over: Any) -> svc.AssessmentRecord:
    values: dict[str, Any] = {
        "code": world.code,
        "anchor_kind": "COURSE",
        "lesson_id": None,
        "module_id": None,
        "title": "Final check",
        "required": True,
        "pass_percent": 70,
        "max_attempts": 3,
        "cooldown_hours": 24,
        "review_policy": "AFTER_PASS_OR_EXHAUSTED",
        "weight": None,
        "definition": _definition(),
        "created_by": world.staff,
    }
    values.update(over)
    async with sessions(APP_URL)() as session, session.begin():
        return await svc.create_assessment(session, **values)


async def _publish(assessment_id: uuid.UUID, published: bool = True) -> svc.AssessmentRecord:
    async with sessions(APP_URL)() as session, session.begin():
        return await svc.set_assessment_published(
            session, assessment_id=assessment_id, published=published
        )


async def _published(world: _World, **over: Any) -> svc.AssessmentRecord:
    created = await _create(world, **over)
    async with _enable_assessments():
        return await _publish(created.id)


# ---------------------------------------------------------------------------
# Creating
# ---------------------------------------------------------------------------
async def test_a_new_assessment_is_a_draft_with_its_first_version() -> None:
    world = await _world()
    record = await _create(world, definition=_definition(valid=False))  # a draft may be unfinished
    assert (record.status, record.version, record.active) == ("DRAFT", 1, True)
    assert record.course_code == world.code
    versions = await _all(
        "SELECT version FROM course_assessment_versions WHERE assessment_id = :a", a=record.id
    )
    assert [v["version"] for v in versions] == [1]


async def test_an_anchor_must_belong_to_the_course_it_is_made_in() -> None:
    world, other = await _world(), await _world()
    with pytest.raises(courses_service.CourseLessonNotFoundError):
        await _create(world, anchor_kind="LESSON", lesson_id=other.course.lessons[0][0])
    with pytest.raises(courses_service.CourseModuleNotFoundError):
        await _create(world, anchor_kind="MODULE", module_id=other.course.modules[0])


@pytest.mark.parametrize(
    ("kind", "lesson", "module"),
    [
        ("LESSON", False, False),
        ("LESSON", True, True),
        ("MODULE", False, False),
        ("MODULE", True, True),
        ("COURSE", True, False),
        ("COURSE", False, True),
        ("CHAPTER", False, False),
    ],
)
async def test_an_anchor_names_exactly_what_its_kind_needs(
    kind: str, lesson: bool, module: bool
) -> None:
    world = await _world()
    with pytest.raises(svc.AssessmentAnchorInvalidError):
        await _create(
            world,
            anchor_kind=kind,
            lesson_id=world.course.lessons[0][0] if lesson else None,
            module_id=world.course.modules[0] if module else None,
        )


async def test_an_assessment_in_a_course_that_does_not_exist_is_refused() -> None:
    world = await _world()
    with pytest.raises(courses_service.CourseNotFoundError):
        await _create(world, code=f"TEST_COURSE_{uuid.uuid4().hex[:12].upper()}")


BAD_SETTINGS = [
    ("pass_percent", 0),
    ("pass_percent", 101),
    ("max_attempts", 0),
    ("max_attempts", 101),
    ("cooldown_hours", -1),
    ("cooldown_hours", 8761),
    ("weight", 0),
    ("weight", 101),
    ("review_policy", "SOMETIMES"),
    ("title", "   "),
]


@pytest.mark.parametrize(("field", "value"), BAD_SETTINGS)
async def test_a_setting_out_of_range_is_a_422_on_create_not_a_crash(
    field: str, value: object
) -> None:
    with pytest.raises(svc.AssessmentSettingInvalidError) as refused:
        await _create(await _world(), **{field: value})
    assert (refused.value.status_code, refused.value.params["field"]) == (422, field)


@pytest.mark.parametrize(("field", "value"), BAD_SETTINGS)
async def test_a_setting_out_of_range_is_a_422_on_edit_and_changes_nothing(
    field: str, value: object
) -> None:
    record = await _create(await _world())
    with pytest.raises(svc.AssessmentSettingInvalidError) as refused:
        async with sessions(APP_URL)() as session, session.begin():
            await svc.update_assessment(
                session,
                assessment_id=record.id,
                changes={field: value},
                definition=None,
                created_by=record.created_by,
            )
    assert refused.value.params["field"] == field
    assert (
        await _run("SELECT title FROM course_assessments WHERE id = :a", a=str(record.id))
        == "Final check"
    )


# ---------------------------------------------------------------------------
# The kill-switch
# ---------------------------------------------------------------------------
async def test_publishing_is_refused_while_the_switch_is_off() -> None:
    record = await _create(await _world())
    async with _switch({"enabled": False}):
        with pytest.raises(svc.AssessmentsDisabledError) as refused:
            await _publish(record.id)
    assert (refused.value.status_code, refused.value.code) == (409, "assessments_disabled")
    assert await _run("SELECT status FROM course_assessments WHERE id = :a", a=str(record.id)) == (
        "DRAFT"
    )


@pytest.mark.parametrize("bad", [{}, {"enabled": "yes"}, {"enabled": True, "extra": 1}, [True]])
async def test_a_malformed_switch_is_an_error_not_a_default(bad: object) -> None:
    record = await _create(await _world())
    async with _switch(bad):
        with pytest.raises(ValueError, match=r"courses\.assessments"):
            await _publish(record.id)


async def test_taking_an_assessment_down_works_with_the_switch_off() -> None:
    record = await _published(await _world())
    async with _switch({"enabled": False}):
        assert (await _publish(record.id, published=False)).status == "DRAFT"


# ---------------------------------------------------------------------------
# Publishing
# ---------------------------------------------------------------------------
async def test_publish_refuses_an_invalid_definition_with_its_issue_codes() -> None:
    record = await _create(await _world(), definition=_definition(valid=False))
    async with _enable_assessments():
        with pytest.raises(svc.AssessmentNotPublishableError) as refused:
            await _publish(record.id)
    assert refused.value.code == "assessment_not_publishable"
    issues = refused.value.params["issues"]
    assert "question_needs_two_options" in issues
    assert "correct_not_an_option" in issues
    assert len(issues) == len(set(issues))


async def test_publish_refuses_an_assessment_with_no_questions() -> None:
    record = await _create(
        await _world(),
        definition=AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": []}
        ),
    )
    async with _enable_assessments():
        with pytest.raises(svc.AssessmentNotPublishableError) as refused:
            await _publish(record.id)
    assert refused.value.params["issues"] == ["no_questions"]


@pytest.mark.parametrize("what", ["lesson_off", "module_off", "video_not_ready"])
async def test_publish_refuses_an_inactive_anchor(what: str) -> None:
    world = await _world()
    module = world.course.modules[0]
    lesson = world.course.lessons[0][0]
    if what == "lesson_off":
        await _run("UPDATE course_lessons SET active = false WHERE id = :l", l=str(lesson))
    elif what == "module_off":
        await _run("UPDATE course_modules SET active = false WHERE id = :m", m=str(module))
    else:
        lesson = await world.course._lesson(module, 9, ready=False)
    record = await _create(
        world,
        anchor_kind="LESSON" if what != "module_off" else "MODULE",
        lesson_id=lesson if what != "module_off" else None,
        module_id=module if what == "module_off" else None,
    )
    async with _enable_assessments():
        with pytest.raises(svc.AssessmentNotPublishableError) as refused:
            await _publish(record.id)
    assert "anchor_inactive" in refused.value.params["issues"]


async def test_publish_and_unpublish_with_the_switch_on() -> None:
    record = await _create(await _world())
    async with _enable_assessments():
        assert (await _publish(record.id)).status == "PUBLISHED"
        assert await _run(
            "SELECT status FROM course_assessments WHERE id = :a", a=str(record.id)
        ) == ("PUBLISHED")
        assert (await _publish(record.id, published=False)).status == "DRAFT"
        # And again: publishing is a state, not an event.
        assert (await _publish(record.id)).status == "PUBLISHED"
        assert (await _publish(record.id)).status == "PUBLISHED"


async def test_an_assessment_that_is_not_there_is_not_found() -> None:
    async with _enable_assessments():
        with pytest.raises(svc.AssessmentNotFoundError) as missing:
            await _publish(uuid.uuid4())
    assert (missing.value.status_code, missing.value.code) == (404, "assessment_not_found")


# ---------------------------------------------------------------------------
# Editing
# ---------------------------------------------------------------------------
async def test_editing_questions_adds_a_version_and_keeps_the_old_one() -> None:
    record = await _create(await _world())
    second = _definition()
    second.questions[0].prompt = "Is grass green?"
    async with sessions(APP_URL)() as session, session.begin():
        edited, moved = await svc.update_assessment(
            session,
            assessment_id=record.id,
            changes={},
            definition=second,
            created_by=record.created_by,
        )
    assert edited.version == 2
    assert moved == ["definition"]
    rows = await _all(
        "SELECT version, definition FROM course_assessment_versions "
        "WHERE assessment_id = :a ORDER BY version",
        a=record.id,
    )
    assert [r["version"] for r in rows] == [1, 2]
    assert rows[0]["definition"]["questions"][0]["prompt"] == "Is the sky blue?"
    assert rows[1]["definition"]["questions"][0]["prompt"] == "Is grass green?"


async def test_changing_settings_adds_no_version() -> None:
    record = await _create(await _world())
    async with sessions(APP_URL)() as session, session.begin():
        edited, moved = await svc.update_assessment(
            session,
            assessment_id=record.id,
            changes={"title": "Renamed", "pass_percent": 80, "weight": None, "required": True},
            definition=None,
            created_by=record.created_by,
        )
    assert (edited.title, edited.pass_percent, edited.version) == ("Renamed", 80, 1)
    assert sorted(moved) == ["pass_percent", "title"]


async def test_an_edit_may_only_name_what_can_be_edited() -> None:
    record = await _create(await _world())
    async with sessions(APP_URL)() as session, session.begin():
        for forbidden in ("status", "anchor_kind", "course_code", "lesson_id", "id"):
            with pytest.raises(ValueError, match=forbidden):
                await svc.update_assessment(
                    session,
                    assessment_id=record.id,
                    changes={forbidden: "x"},
                    definition=None,
                    created_by=record.created_by,
                )


async def test_a_published_assessment_cannot_be_edited_into_an_unpublishable_one() -> None:
    record = await _published(await _world())
    with pytest.raises(svc.AssessmentNotPublishableError) as refused:
        async with sessions(APP_URL)() as session, session.begin():
            await svc.update_assessment(
                session,
                assessment_id=record.id,
                changes={},
                definition=_definition(valid=False),
                created_by=record.created_by,
            )
    assert "correct_not_an_option" in refused.value.params["issues"]
    versions = await _all(
        "SELECT version FROM course_assessment_versions WHERE assessment_id = :a", a=record.id
    )
    assert len(versions) == 1


# ---------------------------------------------------------------------------
# A video or module that carries a live assessment cannot be switched off
# ---------------------------------------------------------------------------
async def _switch_off(kind: str, target: uuid.UUID) -> None:
    async with sessions(APP_URL)() as session, session.begin():
        if kind == "lesson":
            await courses_service.update_lesson(
                session, lesson_id=target, changes={"active": False}
            )
        else:
            await courses_service.update_module(
                session, module_id=target, title=None, sort_order=None, active=False
            )


async def test_a_lesson_with_a_published_assessment_cannot_be_switched_off() -> None:
    world = await _world()
    lesson = world.course.lessons[0][0]
    record = await _published(world, anchor_kind="LESSON", lesson_id=lesson)
    with pytest.raises(courses_service.AssessmentAnchorActiveError) as refused:
        await _switch_off("lesson", lesson)
    assert (refused.value.status_code, refused.value.code) == (409, "assessment_anchor_active")
    assert await _run("SELECT active FROM course_lessons WHERE id = :l", l=str(lesson)) is True
    # Taking the assessment down first lets the video go.
    await _publish(record.id, published=False)
    await _switch_off("lesson", lesson)
    assert await _run("SELECT active FROM course_lessons WHERE id = :l", l=str(lesson)) is False


async def test_a_module_with_a_published_assessment_cannot_be_switched_off() -> None:
    world = await _world()
    module = world.course.modules[0]
    await _published(world, anchor_kind="MODULE", module_id=module)
    with pytest.raises(courses_service.AssessmentAnchorActiveError):
        await _switch_off("module", module)
    assert await _run("SELECT active FROM course_modules WHERE id = :m", m=str(module)) is True


async def test_a_module_holding_a_lesson_with_a_published_assessment_stays_on() -> None:
    world = await _world()
    await _published(world, anchor_kind="LESSON", lesson_id=world.course.lessons[0][1])
    with pytest.raises(courses_service.AssessmentAnchorActiveError):
        await _switch_off("module", world.course.modules[0])


async def test_a_draft_or_switched_off_assessment_does_not_hold_its_anchor() -> None:
    world = await _world()
    draft = await _create(world, anchor_kind="LESSON", lesson_id=world.course.lessons[0][0])
    off = await _published(world, anchor_kind="LESSON", lesson_id=world.course.lessons[0][1])
    async with sessions(APP_URL)() as session, session.begin():
        await svc.update_assessment(
            session,
            assessment_id=off.id,
            changes={"active": False},
            definition=None,
            created_by=off.created_by,
        )
    await _switch_off("lesson", world.course.lessons[0][0])
    await _switch_off("lesson", world.course.lessons[0][1])
    assert draft.status == "DRAFT"


async def test_a_course_assessment_does_not_stop_a_video_being_switched_off() -> None:
    """It covers whatever is published; fewer videos just means fewer to watch."""
    world = await _world()
    await _published(world)
    await _switch_off("lesson", world.course.lessons[1][1])


async def test_switching_a_lesson_back_on_is_never_refused() -> None:
    world = await _world()
    lesson = world.course.lessons[0][0]
    await _published(world, anchor_kind="LESSON", lesson_id=lesson)
    async with sessions(APP_URL)() as session, session.begin():
        await courses_service.update_lesson(session, lesson_id=lesson, changes={"active": True})


# ---------------------------------------------------------------------------
# Marks
# ---------------------------------------------------------------------------
async def _set_marks(world: _World, mode: str, weights: dict[uuid.UUID, int] | None) -> None:
    async with sessions(APP_URL)() as session, session.begin():
        await svc.set_marks_setting(session, code=world.code, mode=mode, weights=weights)  # type: ignore[arg-type]


async def test_manual_weights_are_stored_and_automatic_keeps_them() -> None:
    world = await _world()
    lesson = world.course.lessons[0][0]
    record = await _create(world)
    await _set_marks(world, "MANUAL", {lesson: 3, record.id: 5})
    assert await _run(
        "SELECT marks_mode FROM course_settings WHERE course_code = :c", c=world.code
    ) == ("MANUAL")
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(lesson)) == 3
    assert await _run("SELECT weight FROM course_assessments WHERE id = :a", a=str(record.id)) == 5

    # Back to AUTOMATIC: every item counts the same, and what was typed stays.
    await _set_marks(world, "AUTOMATIC", None)
    assert await _run(
        "SELECT marks_mode FROM course_settings WHERE course_code = :c", c=world.code
    ) == ("AUTOMATIC")
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(lesson)) == 3
    assert await _run("SELECT weight FROM course_assessments WHERE id = :a", a=str(record.id)) == 5


async def test_weights_given_later_replace_only_the_items_named() -> None:
    world = await _world()
    first, second = world.course.lessons[0]
    await _set_marks(world, "MANUAL", {first: 2, second: 4})
    await _set_marks(world, "MANUAL", {first: 9})
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(first)) == 9
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(second)) == 4


async def test_a_course_with_no_setting_reads_as_automatic() -> None:
    world = await _world()
    async with sessions(APP_URL)() as session:
        assert await svc.marks_mode_of(session, code=world.code) == "AUTOMATIC"


async def test_weights_naming_another_courses_item_are_refused() -> None:
    world, other = await _world(), await _world()
    mine = world.course.lessons[0][0]
    theirs = other.course.lessons[0][0]
    their_assessment = await _create(other)
    for stranger in (theirs, their_assessment.id, uuid.uuid4()):
        with pytest.raises(svc.CourseMarksInvalidError) as refused:
            await _set_marks(world, "MANUAL", {mine: 2, stranger: 3})
        assert refused.value.params["reason"] == "unknown_item"
    # Nothing was written, including the part that was fine.
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(mine)) is None
    assert await _run("SELECT weight FROM course_lessons WHERE id = :l", l=str(theirs)) is None
    assert (
        await _run("SELECT count(*) FROM course_settings WHERE course_code = :c", c=world.code) == 0
    )


@pytest.mark.parametrize("weight", [0, -1, 101, 10_000])
async def test_a_weight_is_between_1_and_100(weight: int) -> None:
    world = await _world()
    with pytest.raises(svc.CourseMarksInvalidError) as refused:
        await _set_marks(world, "MANUAL", {world.course.lessons[0][0]: weight})
    assert refused.value.params["reason"] == "weight_out_of_range"


async def test_marks_for_a_course_that_does_not_exist_are_refused() -> None:
    world = await _world()
    world.course.code = f"TEST_COURSE_{uuid.uuid4().hex[:12].upper()}"
    with pytest.raises(courses_service.CourseNotFoundError):
        await _set_marks(world, "AUTOMATIC", None)


# ---------------------------------------------------------------------------
# The staff list
# ---------------------------------------------------------------------------
async def test_the_staff_list_carries_definitions_only_when_asked() -> None:
    world = await _world()
    first = await _create(world, title="Module check")
    second = await _create(world, title="Final check")
    async with sessions(APP_URL)() as session:
        plain = await svc.admin_assessments(session, code=world.code, with_definitions=False)
        full = await svc.admin_assessments(session, code=world.code, with_definitions=True)
    assert [a.id for a in plain] == [first.id, second.id], "in the order they were made"
    assert all(a.definition is None for a in plain)
    assert all(a.definition is not None for a in full)
    assert full[0].definition.questions[0].key == "q1"  # type: ignore[union-attr]


async def test_the_staff_list_shows_the_latest_version() -> None:
    world = await _world()
    record = await _create(world)
    async with sessions(APP_URL)() as session, session.begin():
        await svc.update_assessment(
            session,
            assessment_id=record.id,
            changes={},
            definition=_definition(),
            created_by=record.created_by,
        )
    async with sessions(APP_URL)() as session:
        (listed,) = await svc.admin_assessments(session, code=world.code, with_definitions=False)
    assert listed.version == 2
