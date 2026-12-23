"""Who bought a course, where each learner stands, and how long they have been
away (2026-12-22).

These read through the console's read-only bypass session, as the routes do.
Learners are made the real way (a stub-gateway purchase, `record_progress`,
`start_attempt` / `submit_attempt`) because *what counts as activity* is the
point: a person who watched or submitted yesterday must not read as stalled.

The rules under test, in the order they bite a person looking at the screen:

* the status is exclusive and its boundaries are 7 and 30 days -- one rule in
  `courses.domain.learner_status`, mirrored in SQL and held equal here;
* a purchase is not activity: bought but never opened is NOT_STARTED, still
  listed, counted from the purchase;
* one row per person per course code however many versions they bought;
* the list and the totals count the same people (active candidate accounts);
* a completion is a latch, so a later required assessment never un-completes.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_admin_session_factory
from app.core.listing import ordering as resolve_ordering
from app.modules.admin import course_analytics_repository as repo
from app.modules.admin.domain import PersonSearch
from app.modules.courses import assessment_service as svc
from app.modules.courses import service as courses_service
from app.modules.courses.domain import days_inactive, learner_status
from tests.integration.test_assessment_schema import _run
from tests.integration.test_candidate_marketplace import _subscribe
from tests.integration.test_course_assessments_learning import (
    HALF,
    RIGHT,
    WRONG,
    _definition,
    _published,
    _start,
    _submit,
    _take,
    _txn,
    _watch,
    _watch_quietly,
    _World,
    _world,
)
from tests.integration.test_course_lessons import COURSES, _buyer
from tests.integration.test_payments import _candidate, _settle

pytestmark = pytest.mark.integration


@asynccontextmanager
async def _reader() -> AsyncIterator[AsyncSession]:
    async with get_admin_session_factory()() as session, session.begin():
        await session.execute(text("SET TRANSACTION READ ONLY"))
        yield session


def _order(sort: str = "purchased_at", order: str | None = None, cursor: str | None = None) -> Any:
    return resolve_ordering(repo.COURSE_LEARNER_SORTS, sort=sort, order=order, cursor=cursor)  # type: ignore[arg-type]


async def _learners(
    code: str,
    *,
    statuses: list[str] | None = None,
    now: datetime | None = None,
    stalled: int = 7,
    person: PersonSearch | None = None,
    sort: str = "purchased_at",
    order: str | None = None,
    limit: int = 200,
) -> list[RowMapping]:
    async with _reader() as reader:
        return await repo.learners(
            reader,
            code=code,
            now=now or datetime.now(UTC),
            stalled_after_days=stalled,
            statuses=statuses,
            person=person or PersonSearch(),
            ordering=_order(sort, order),
            limit=limit,
        )


async def _totals(code: str, now: datetime | None = None) -> dict[str, Any]:
    async with _reader() as reader:
        return await repo.status_totals(
            reader, code=code, now=now or datetime.now(UTC), stalled_after_days=7
        )


async def _row(rows: list[RowMapping], user_id: uuid.UUID) -> RowMapping:
    [row] = [r for r in rows if r["user_id"] == user_id]
    return row


async def _age_progress(user_id: uuid.UUID, days: float) -> None:
    """Dated from this process's clock, which is the one the reads are asked
    with: the database's may run slightly ahead, and a boundary would move."""
    await _run(
        "UPDATE course_lesson_progress SET updated_at = :t WHERE user_id = :u",
        u=str(user_id),
        t=datetime.now(UTC) - timedelta(days=days),
    )


async def _another(world: _World, client: Any, mint_token: Any) -> _World:
    me = await _buyer(client, mint_token, world.course_id)
    return _World(
        uuid.UUID(str(me["id"])),
        world.course_id,
        world.code,
        world.modules,
        world.lessons,
        me["headers"],
    )


# ===========================================================================
# The status each person has
# ===========================================================================
async def test_a_learner_who_never_opened_is_not_started_and_listed(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    later = datetime.now(UTC) + timedelta(days=12)
    row = await _row(await _learners(world.code, now=later), world.user_id)
    assert row["status"] == "NOT_STARTED"
    assert row["last_activity_at"] is None
    assert row["days_inactive"] == 12, "counted from the purchase, never STALLED"
    assert (row["lessons_total"], row["lessons_completed"], row["percent"]) == (1, 0, 0)
    assert row["completed_at"] is None


@pytest.mark.parametrize(
    ("days", "status"),
    [(1, "IN_PROGRESS"), (8, "STALLED"), (40, "INACTIVE")],
)
async def test_how_long_a_learner_has_been_away_decides_the_status(
    client: Any, mint_token: Any, days: int, status: str
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    await _watch_quietly(world, world.flat()[0])
    await _age_progress(world.user_id, days)
    row = await _row(await _learners(world.code), world.user_id)
    assert row["status"] == status
    assert row["days_inactive"] == days
    assert (row["lessons_completed"], row["lessons_total"]) == (1, 2)
    assert row["percent"] == 50


async def test_a_completed_learner_is_100_after_an_assessment_is_added(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    assert (await _watch(world, world.flat()[0])).course_completed_now
    await _published(world)  # a required assessment, added afterwards
    row = await _row(await _learners(world.code), world.user_id)
    assert (row["status"], row["percent"]) == ("COMPLETED", 100)
    assert row["completed_at"] is not None
    assert row["assessments_total"] == 1 and row["assessments_passed"] == 0


async def test_one_row_per_learner_across_two_course_versions(client: Any, mint_token: Any) -> None:
    """A repriced course is a new `courses` row under the same code. Buyers of
    either version are one list, and someone who paid for both (two checkouts
    open at once) is one person in it, dated from the first."""
    world = await _world(client, mint_token, layout=(1,))
    second = uuid.uuid4()
    await _run(
        "INSERT INTO courses (id, code, title, price_minor, contribution_points, active, "
        "version) VALUES (:i, :c, 'Test course', 59900, 30, true, 2)",
        i=str(second),
        c=world.code,
    )
    both = await _candidate(mint_token)
    await _subscribe(both["id"])
    payments = []
    for course_id in (world.course_id, second):
        checkout = await client.post(f"{COURSES}/{course_id}/checkout", headers=both["headers"])
        assert checkout.status_code == 201, checkout.text
        payments.append(checkout.json()["payment_id"])
    for payment_id in payments:
        assert await _settle(client, payment_id) == "APPLIED"
    who = uuid.UUID(str(both["id"]))
    bought = "FROM course_purchases WHERE user_id = :u"
    assert await _run(f"SELECT count(*) {bought}", u=str(who)) == 2

    rows = await _learners(world.code)
    assert {r["user_id"] for r in rows} == {world.user_id, who}
    assert len(rows) == 2 == (await _totals(world.code))["enrolled"]
    first = await _run(f"SELECT min(purchased_at) {bought}", u=str(who))
    assert (await _row(rows, who))["purchased_at"] == first


async def test_erased_and_suspended_accounts_are_in_neither_list_nor_totals(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    suspended = await _another(world, client, mint_token)
    erased = await _another(world, client, mint_token)
    await _run("UPDATE users SET status = 'SUSPENDED' WHERE id = :u", u=str(suspended.user_id))
    await _run("UPDATE users SET status = 'DELETED' WHERE id = :u", u=str(erased.user_id))
    rows = await _learners(world.code)
    assert [r["user_id"] for r in rows] == [world.user_id]
    assert (await _totals(world.code))["enrolled"] == 1


async def _cohort(world: _World, client: Any, mint_token: Any) -> dict[str, _World]:
    """One learner in each status, on a two-video course."""
    first, _ = world.flat()
    people = {"NOT_STARTED": world}
    for status in ("IN_PROGRESS", "STALLED", "INACTIVE", "COMPLETED"):
        people[status] = await _another(world, client, mint_token)
    await _watch_quietly(people["IN_PROGRESS"], first)
    await _age_progress(people["IN_PROGRESS"].user_id, 1)
    await _watch_quietly(people["STALLED"], first)
    await _age_progress(people["STALLED"].user_id, 9)
    await _watch_quietly(people["INACTIVE"], first)
    await _age_progress(people["INACTIVE"].user_id, 45)
    for lesson in people["COMPLETED"].flat():
        await _watch(people["COMPLETED"], lesson)
    return people


async def test_the_list_length_equals_the_sum_of_the_status_totals(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    people = await _cohort(world, client, mint_token)
    rows = await _learners(world.code)
    totals = await _totals(world.code)
    for status, who in people.items():
        assert (await _row(rows, who.user_id))["status"] == status
    counted = ("not_started", "in_progress", "stalled", "inactive", "completed")
    assert [totals[k] for k in counted] == [1, 1, 1, 1, 1]
    assert totals["enrolled"] == len(rows) == sum(totals[k] for k in counted) == 5
    assert totals["average_days_to_complete"] is not None
    stalled_only = await _learners(world.code, statuses=["STALLED", "INACTIVE"])
    assert {r["user_id"] for r in stalled_only} == {
        people["STALLED"].user_id,
        people["INACTIVE"].user_id,
    }


async def test_totals_of_a_course_nobody_bought_are_zeros_not_nulls(
    client: Any, mint_token: Any
) -> None:
    totals = await _totals(f"TEST_COURSE_NOBODY_{uuid.uuid4().hex[:8].upper()}")
    assert totals["enrolled"] == 0
    assert totals["average_percent"] is None and totals["average_days_to_complete"] is None
    assert [
        totals[k] for k in ("not_started", "in_progress", "stalled", "inactive", "completed")
    ] == [
        0,
        0,
        0,
        0,
        0,
    ]


async def test_the_sql_status_equals_the_domain_status(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(2,))
    await _watch_quietly(world, world.flat()[0])
    then = datetime(2026, 1, 1, 9, 30, tzinfo=UTC)
    await _run(
        "UPDATE course_lesson_progress SET updated_at = :t WHERE user_id = :u",
        u=str(world.user_id),
        t=then,
    )
    purchased = await _run(
        "SELECT min(purchased_at) FROM course_purchases WHERE user_id = :u", u=str(world.user_id)
    )
    second = timedelta(seconds=1)
    gaps = [
        timedelta(0),
        timedelta(hours=23, minutes=59),
        timedelta(days=1),
        timedelta(days=7) - second,
        timedelta(days=7),
        timedelta(days=30) - second,
        timedelta(days=30),
        timedelta(days=400),
    ]
    for stalled in (7, 3):
        for gap in gaps:
            now = then + gap
            row = await _row(await _learners(world.code, now=now, stalled=stalled), world.user_id)
            assert row["status"] == learner_status(
                completed=False,
                last_activity_at=then,
                now=now,
                stalled_after_days=stalled,
            ), (stalled, gap)
            assert row["days_inactive"] == days_inactive(
                last_activity_at=then, purchased_at=purchased, now=now
            ), gap


# ===========================================================================
# What counts as activity
# ===========================================================================
async def _idle(world: _World) -> tuple[str, int]:
    row = await _row(await _learners(world.code), world.user_id)
    return row["status"], row["days_inactive"]


async def test_a_new_position_on_an_opened_lesson_is_activity(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(2,))
    report = {
        "user_id": world.user_id,
        "course_id": world.course_id,
        "lesson_id": world.flat()[0],
    }
    await _txn(courses_service.record_progress, position_seconds=0, **report)
    await _age_progress(world.user_id, 10)
    assert await _idle(world) == ("STALLED", 10)
    await _txn(courses_service.record_progress, position_seconds=200, **report)
    assert await _idle(world) == ("IN_PROGRESS", 0)


async def test_starting_an_attempt_is_activity_and_so_is_submitting_it(
    client: Any, mint_token: Any
) -> None:
    starter = await _world(client, mint_token, layout=(1,))
    submitter = await _another(starter, client, mint_token)
    record = await _published(starter)
    for who in (starter, submitter):
        await _watch_quietly(who, *who.flat())
        await _age_progress(who.user_id, 10)
        assert await _idle(who) == ("STALLED", 10)

    await _start(starter, record.id)
    assert await _idle(starter) == ("IN_PROGRESS", 0)

    # Opened before the last video report, so only the submit can move it.
    long_ago = datetime.now(UTC) - timedelta(days=20)
    attempt, _ = await _start(submitter, record.id, long_ago)
    assert await _idle(submitter) == ("STALLED", 10)
    await _submit(submitter, record.id, attempt.id, WRONG)
    assert await _idle(submitter) == ("IN_PROGRESS", 0)


async def test_sorting_by_last_activity_puts_never_started_last_either_way(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    recent = await _another(world, client, mint_token)
    old = await _another(world, client, mint_token)
    await _watch_quietly(recent, world.flat()[0])
    await _age_progress(recent.user_id, 1)
    await _watch_quietly(old, world.flat()[0])
    await _age_progress(old.user_id, 10)
    expected = {
        "asc": [old.user_id, recent.user_id, world.user_id],
        "desc": [recent.user_id, old.user_id, world.user_id],
    }
    for direction, ids in expected.items():
        rows = await _learners(world.code, sort="last_activity_at", order=direction)
        assert [r["user_id"] for r in rows] == ids, direction


# ===========================================================================
# Lessons and assessments
# ===========================================================================
async def test_the_lesson_funnel_counts_who_started_and_who_finished_each(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    first, second = world.flat()
    other = await _another(world, client, mint_token)
    await _watch_quietly(world, first)
    await _watch_quietly(other, first, second)
    await _txn(  # opened the second one and left
        courses_service.record_progress,
        user_id=world.user_id,
        course_id=world.course_id,
        lesson_id=second,
        position_seconds=0,
    )
    async with _reader() as reader:
        funnel = await repo.lesson_funnel(reader, code=world.code)
    assert [(r["lesson_id"], r["started"], r["completed"]) for r in funnel] == [
        (first, 2, 2),
        (second, 2, 1),
    ]
    assert funnel[0]["module_title"] == "Module 1"


async def test_assessment_stats_count_learners_not_attempts_for_pass_rate(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    other = await _another(world, client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _watch_quietly(other, *world.flat())
    for answers in (WRONG, HALF, RIGHT):  # three attempts, the third passes
        await _take(world, record.id, answers)
    await _take(other, record.id, HALF)  # one attempt, 50%

    async with _reader() as reader:
        [stat] = await repo.assessment_stats(reader, code=world.code)
    assert stat["assessment_id"] == record.id
    assert (stat["learners_attempted"], stat["learners_passed"], stat["attempts"]) == (2, 1, 4)
    assert stat["average_best_percent"] == 75
    assert float(stat["average_attempts_to_pass"]) == 3.0


async def test_an_assessment_nobody_took_reads_zeros_and_nulls(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _published(world)
    async with _reader() as reader:
        [stat] = await repo.assessment_stats(reader, code=world.code)
    assert (stat["learners_attempted"], stat["learners_passed"], stat["attempts"]) == (0, 0, 0)
    assert stat["average_best_percent"] is None and stat["average_attempts_to_pass"] is None


async def test_question_stats_use_the_latest_version_only(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    other = await _another(world, client, mint_token)
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _watch_quietly(other, *world.flat())
    await _take(world, record.id, WRONG)  # on version 1
    await _txn(
        svc.update_assessment,
        assessment_id=record.id,
        changes={},
        definition=_definition("a"),
        created_by=world.user_id,
    )
    await _take(other, record.id, {"q1": "a", "q2": "12.5"})  # version 2, both right
    async with _reader() as reader:
        stats = await repo.question_stats(reader, code=world.code)
    assert [(s["position"], s["attempts"], s["correct_rate"]) for s in stats] == [
        (1, 1, 100),
        (2, 1, 100),
    ]


async def test_correct_rate_is_null_with_no_attempts(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _published(world)
    async with _reader() as reader:
        stats = await repo.question_stats(reader, code=world.code)
    assert [(s["position"], s["attempts"], s["correct_rate"]) for s in stats] == [
        (1, 0, None),
        (2, 0, None),
    ]


# ===========================================================================
# One learner
# ===========================================================================
async def test_one_learners_lessons_attempts_and_row(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(2,))
    first, _ = world.flat()
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, HALF)
    await _take(world, record.id, RIGHT)
    async with _reader() as reader:
        lessons = await repo.learner_lessons(reader, code=world.code, user_id=world.user_id)
        attempts = await repo.learner_attempts(reader, code=world.code, user_id=world.user_id)
        row = await repo.learner_row(
            reader,
            code=world.code,
            user_id=world.user_id,
            now=datetime.now(UTC),
            stalled_after_days=7,
        )
        nobody = await repo.learner_row(
            reader,
            code=world.code,
            user_id=uuid.uuid4(),
            now=datetime.now(UTC),
            stalled_after_days=7,
        )
    assert [r["lesson_id"] for r in lessons] == world.flat()
    assert lessons[0]["completed_at"] is not None and lessons[0]["furthest_seconds"] == 600
    assert [(a["assessment_id"], a["number"], a["percent"], a["passed"]) for a in attempts] == [
        (record.id, 1, 50, False),
        (record.id, 2, 100, True),
    ]
    assert row is not None
    assert (row["attempts"], row["assessments_passed"], row["assessments_failing"]) == (2, 1, 0)
    assert row["status"] == "COMPLETED" and row["percent"] == 100
    assert nobody is None
    assert first in [r["lesson_id"] for r in lessons]


async def test_a_failing_assessment_is_counted_until_it_is_passed(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, WRONG)
    row = await _row(await _learners(world.code), world.user_id)
    assert (row["assessments_failing"], row["assessments_passed"], row["attempts"]) == (1, 0, 1)
    assert (row["status"], row["percent"]) == ("IN_PROGRESS", 50)


async def test_searching_a_learner_by_part_of_a_name(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    other = await _another(world, client, mint_token)
    needle = f"Zq{uuid.uuid4().hex[:8]}"
    await _run(
        "INSERT INTO candidate_profiles (user_id, full_name) VALUES (:u, :n) "
        "ON CONFLICT (user_id) DO UPDATE SET full_name = :n",
        u=str(other.user_id),
        n=f"Asha {needle} Rao",
    )
    rows = await _learners(world.code, person=PersonSearch(name=needle))
    assert [r["user_id"] for r in rows] == [other.user_id]
