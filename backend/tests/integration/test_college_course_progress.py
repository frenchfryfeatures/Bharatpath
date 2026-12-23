"""What a college sees of a student's course progress (2026-12-21).

A college with a student's individual consent sees which courses they bought and
how far they are. Since assessments joined the course, "every lesson watched" is
no longer "done", so the college's percentage follows the same rule the student's
own screen does -- **one SQL statement of it, `course_progress_for`**, that these
tests hold equal to `courses.service.course_progress`, the Python statement.

What the college does not get is the assessment itself: no marks, attempts or
questions. `StudentCourseResponse` keeps its seven fields.
"""

from __future__ import annotations

import dataclasses
import uuid
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.college.schemas import StudentCourseResponse
from app.modules.courses import assessment_service as svc
from app.modules.courses import service as courses_service
from tests.conftest import _seed_url, sessions
from tests.integration.test_assessment_schema import APP_URL, _run
from tests.integration.test_college import _code, _college, _link
from tests.integration.test_college_consent import (
    STUDENTS,
    _grant_individual,
    _revoke,
)
from tests.integration.test_course_assessments_learning import (
    RIGHT,
    WRONG,
    _definition,
    _progress,
    _published,
    _take,
    _txn,
    _watch,
    _watch_quietly,
    _World,
    _world,
)
from tests.integration.test_course_lessons import _buyer

pytestmark = pytest.mark.integration

SEVEN_FIELDS = {
    "code",
    "title",
    "purchased_at",
    "lessons_total",
    "lessons_completed",
    "percent_complete",
    "completed_at",
}


async def _student_of(client: Any, mint_token: Any, world: _World) -> dict[str, Any]:
    """The learner of `world`, linked to a fresh college and visible by name."""
    college = await _college(client, mint_token)
    student = {"id": world.user_id, "headers": world.headers}
    linked = await _link(client, student, (await _code(client, college))["code"])
    assert linked.status_code == 201, linked.text
    granted = await _grant_individual(client, student, college["tenant_id"])
    assert granted.status_code in (200, 201), granted.text
    return {"college": college, "student": student}


async def _college_sees(client: Any, seen: dict[str, Any], world: _World) -> dict[str, Any]:
    """The one course row the college is shown for `world`'s course."""
    reply = await client.get(
        f"{STUDENTS}/{world.user_id}/details", headers=seen["college"]["headers"]
    )
    assert reply.status_code == 200, reply.text
    rows = [c for c in reply.json()["courses"] if c["code"] == world.code]
    assert len(rows) == 1, reply.json()["courses"]
    return dict(rows[0])


async def _sql_progress(world: _World) -> tuple[int, int, int, int, int]:
    async with sessions(_seed_url())() as session:
        row = (
            await session.execute(
                text(
                    "SELECT lessons_total, lessons_completed, assessments_total, "
                    "assessments_passed, progress_percent FROM course_progress_for(:u, :c)"
                ),
                {"u": str(world.user_id), "c": world.code},
            )
        ).one()
    return (
        int(row.lessons_total),
        int(row.lessons_completed),
        int(row.assessments_total),
        int(row.assessments_passed),
        int(row.progress_percent),
    )


async def _python_progress(world: _World) -> tuple[int, int, int, int, int]:
    p = await _progress(world)
    return (
        p.lessons_total,
        p.lessons_completed,
        p.assessments_total,
        p.assessments_passed,
        p.percent,
    )


async def _same(world: _World, why: str) -> tuple[int, int, int, int, int]:
    sql, python = await _sql_progress(world), await _python_progress(world)
    assert sql == python, f"{why}: SQL says {sql}, the service says {python}"
    return sql


# ===========================================================================
# What the college is shown
# ===========================================================================
async def test_every_lesson_watched_with_an_assessment_pending_is_not_100(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    await _published(world)
    await _watch_quietly(world, *world.flat())
    seen = await _student_of(client, mint_token, world)

    row = await _college_sees(client, seen, world)
    assert (row["lessons_total"], row["lessons_completed"]) == (2, 2)
    assert row["percent_complete"] == 66, "two videos of three items"
    assert row["completed_at"] is None


async def test_passing_the_assessment_completes_it_for_the_college_too(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    seen = await _student_of(client, mint_token, world)
    await _watch_quietly(world, *world.flat())
    assert (await _college_sees(client, seen, world))["percent_complete"] == 50

    assert (await _take(world, record.id, RIGHT)).course_completed
    row = await _college_sees(client, seen, world)
    assert row["percent_complete"] == 100 and row["completed_at"] is not None


async def test_a_completed_course_is_100_for_the_college_after_an_assessment_is_added(
    client: Any, mint_token: Any
) -> None:
    """Completion is a latch the student already holds, so a requirement added
    afterwards moves nothing -- not on their screen and not on the college's."""
    world = await _world(client, mint_token, layout=(1,))
    assert (await _watch(world, world.flat()[0])).course_completed_now
    seen = await _student_of(client, mint_token, world)
    await _published(world)

    assert (await _sql_progress(world))[4] < 100, "the rule alone would no longer say done"
    row = await _college_sees(client, seen, world)
    assert row["percent_complete"] == 100 and row["completed_at"] is not None


def test_the_college_response_gains_no_assessment_field() -> None:
    assert set(StudentCourseResponse.model_fields) == SEVEN_FIELDS


async def test_a_student_without_individual_consent_is_still_invisible(
    client: Any, mint_token: Any
) -> None:
    """The consent join is the function's, so the new column cannot be a way
    round it: bound to a college that holds only the roster link, nothing comes
    back, and revoking the individual grant ends it at once."""
    world = await _world(client, mint_token, layout=(1,))
    college = await _college(client, mint_token)
    student = {"id": world.user_id, "headers": world.headers}
    linked = await _link(client, student, (await _code(client, college))["code"])
    assert linked.status_code == 201, linked.text

    async def rows() -> list[Any]:
        async with sessions(APP_URL)() as session, session.begin():
            await session.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": college["tenant_id"]}
            )
            result = await session.execute(
                text("SELECT course_code, progress_percent FROM college_student_courses(:c)"),
                {"c": str(world.user_id)},
            )
            return list(result)

    assert await rows() == [], "linked, but not visible by name"
    granted = await _grant_individual(client, student, college["tenant_id"])
    assert granted.status_code in (200, 201), granted.text
    seen = await rows()
    assert [(r.course_code, r.progress_percent) for r in seen] == [(world.code, 0)]

    revoked = await _revoke(client, student, college["tenant_id"], "INDIVIDUAL")
    assert revoked.status_code in (200, 204), revoked.text
    assert await rows() == []


# ===========================================================================
# One rule, said twice
# ===========================================================================
async def test_the_sql_percent_equals_the_domain_percent(client: Any, mint_token: Any) -> None:
    """The same learner and course, taken through every state the rule has a
    branch for, asking both statements at each step."""
    world = await _world(client, mint_token, layout=(1, 1, 1))
    first, second, third = world.flat()

    assert await _same(world, "nothing yet") == (3, 0, 0, 0, 0)

    required = await _published(world)
    assert await _same(world, "a required assessment, nothing watched") == (3, 0, 1, 0, 0)

    await _watch_quietly(world, first)
    assert (await _same(world, "one of four, equal shares"))[4] == 25

    await _run(
        "INSERT INTO course_lesson_progress (user_id, lesson_id, position_seconds, "
        "furthest_seconds) VALUES (:u, :l, 100, 100)",
        u=str(world.user_id),
        l=str(second),
    )
    assert (await _same(world, "a video begun is not a video watched"))[1] == 1

    optional = await _published(world, required=False)
    assert await _same(world, "an optional assessment is not counted") == (3, 1, 1, 0, 25)

    draft = await _txn(
        svc.create_assessment,
        code=world.code,
        anchor_kind="COURSE",
        lesson_id=None,
        module_id=None,
        title="Not live",
        required=True,
        pass_percent=70,
        max_attempts=3,
        cooldown_hours=24,
        review_policy="AFTER_PASS_OR_EXHAUSTED",
        weight=None,
        definition=_definition(),
        created_by=world.user_id,
    )
    assert draft.status == "DRAFT"
    assert await _same(world, "a draft is not counted") == (3, 1, 1, 0, 25)

    await _txn(
        svc.set_marks_setting,
        code=world.code,
        mode="MANUAL",
        weights={first: 5, second: 1, third: 2, required.id: 4},
    )
    assert (await _same(world, "MANUAL, every weight typed"))[4] == 41, "5 of 12"

    # Three and two are set: the unset ones take 2.5, and half rounds up to 3.
    await _run(
        "UPDATE course_lessons SET weight = CASE id WHEN :a THEN 3 WHEN :b THEN 2 END "
        "WHERE id IN (:a, :b, :c)",
        a=str(first),
        b=str(second),
        c=str(third),
    )
    await _run("UPDATE course_assessments SET weight = NULL WHERE id = :a", a=str(required.id))
    assert (await _same(world, "an average of 2.5 is 3"))[4] == 27, "3 of 3+2+3+3"

    await _txn(svc.set_marks_setting, code=world.code, mode="MANUAL", weights={first: 3})
    await _run(
        "UPDATE course_lessons SET weight = NULL WHERE id IN (:a, :b)", a=str(second), b=str(third)
    )
    await _run("UPDATE course_assessments SET weight = NULL WHERE id = :a", a=str(required.id))
    assert (await _same(world, "MANUAL, unset weights take the average"))[4] == 25

    await _txn(svc.set_marks_setting, code=world.code, mode="AUTOMATIC", weights=None)
    await _run("UPDATE course_lessons SET active = false WHERE id = :l", l=str(third))
    assert await _same(world, "a switched-off video") == (2, 1, 1, 0, 33)

    await _run("UPDATE course_modules SET active = false WHERE id = :m", m=str(world.modules[1]))
    assert await _same(world, "a video in a switched-off module") == (1, 1, 1, 0, 50)
    await _run("UPDATE course_modules SET active = true WHERE id = :m", m=str(world.modules[1]))

    await _run(
        "UPDATE course_lessons SET media_kind = 'UPLOAD', youtube_video_id = NULL, "
        "s3_key = 'x/not-yet.mp4', media_ready_at = NULL WHERE id = :l",
        l=str(second),
    )
    assert await _same(world, "an upload not yet confirmed") == (1, 1, 1, 0, 50)
    await _run("UPDATE course_lessons SET media_ready_at = now() WHERE id = :l", l=str(second))

    await _run("UPDATE course_assessments SET active = false WHERE id = :a", a=str(required.id))
    assert await _same(world, "a switched-off assessment") == (2, 1, 0, 0, 50)
    await _run("UPDATE course_assessments SET active = true WHERE id = :a", a=str(required.id))

    await _watch_quietly(world, second)
    assert await _same(world, "both videos, assessment unpassed") == (2, 2, 1, 0, 66)

    await _take(world, required.id, WRONG)
    assert await _same(world, "an attempt failed is not a pass") == (2, 2, 1, 0, 66)

    assert (await _take(world, required.id, RIGHT)).course_completed
    assert await _same(world, "complete") == (2, 2, 1, 1, 100)
    assert optional.required is False


async def test_a_course_left_with_one_passed_assessment_and_no_video_reads_99_in_both(
    client: Any, mint_token: Any
) -> None:
    """The one place the item weights reach 100 without the rule saying done."""
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, world.flat()[0])
    assert (await _take(world, record.id, RIGHT)).course_completed
    await _txn(courses_service.update_lesson, lesson_id=world.flat()[0], changes={"active": False})
    assert await _same(world, "no video, one passed") == (0, 0, 1, 1, 99)


async def test_one_learners_progress_never_moves_another_learners(
    client: Any, mint_token: Any
) -> None:
    """Watched and passed are per person: a second buyer of the same course
    finishing it changes nothing for the first."""
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    before = await _same(world, "before")

    me = await _buyer(client, mint_token, world.course_id)
    other = dataclasses.replace(world, user_id=uuid.UUID(str(me["id"])), headers=me["headers"])
    await _watch_quietly(other, *other.flat())
    assert (await _take(other, record.id, RIGHT)).course_completed

    assert await _same(world, "someone else finished") == before == (1, 0, 1, 0, 0)
    assert await _same(other, "and they did") == (1, 1, 1, 1, 100)
