"""One course's analytics over HTTP: what each member of staff may see, and
what every look leaves behind (2026-12-22).

The figures are tested in `test_course_analytics_repository.py`. Here: the
permission, the masked contacts, the audit row that never holds a search, the
cursor, and that a learner's page carries results and never an answer.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from tests.conftest import config_row
from tests.integration.test_admin_console import _staff
from tests.integration.test_assessment_schema import _run
from tests.integration.test_course_analytics_repository import _age_progress, _another, _cohort
from tests.integration.test_course_assessments_learning import (
    HALF,
    RIGHT,
    WRONG,
    _published,
    _take,
    _watch_quietly,
    _World,
    _world,
)
from tests.integration.test_course_lessons import ADMIN

pytestmark = pytest.mark.integration

#: Sees courses; cannot change one, and reads nobody's contact.
VIEWER = "READ_ONLY_AUDITOR"
CONTACT_READER = "OPERATIONS_ADMIN"


def _keys(value: Any) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {k for v in value.values() for k in _keys(v)}
    if isinstance(value, list):
        return {k for v in value for k in _keys(v)}
    return set()


async def _get(client: Any, staff: dict[str, Any], path: str, **params: Any) -> Any:
    return await client.get(f"{ADMIN}/courses/{path}", params=params, headers=staff["headers"])


async def _identify(world: _World, *, name: str, email: str, phone: str) -> None:
    await _run(
        "UPDATE users SET email = :e, phone = :p WHERE id = :u",
        u=str(world.user_id),
        e=email,
        p=phone,
    )
    await _run(
        "INSERT INTO candidate_profiles (user_id, full_name) VALUES (:u, :n) "
        "ON CONFLICT (user_id) DO UPDATE SET full_name = :n",
        u=str(world.user_id),
        n=name,
    )


async def test_the_overview_counts_match_the_list(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(2,))
    await _cohort(world, client, mint_token)
    staff = await _staff(mint_token, VIEWER)
    overview = await _get(client, staff, f"{world.code}/analytics")
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert (body["code"], body["title"]) == (world.code, "Test course")
    assert (body["stalled_after_days"], body["inactive_after_days"]) == (7, 30)
    assert body["learners"] == {
        "enrolled": 5,
        "not_started": 1,
        "in_progress": 1,
        "stalled": 1,
        "inactive": 1,
        "completed": 1,
    }
    assert [(row["started"], row["completed"]) for row in body["lessons"]] == [(4, 4), (1, 1)]
    listed = (await _get(client, staff, f"{world.code}/learners")).json()["items"]
    assert sorted(row["status"] for row in listed) == sorted(
        ["NOT_STARTED", "IN_PROGRESS", "STALLED", "INACTIVE", "COMPLETED"]
    )


async def test_the_stalled_threshold_follows_the_config_row(client: Any, mint_token: Any) -> None:
    """The reminders' own number, so a learner called stalled is one being
    reminded, on the screen and in the sweep alike."""
    world = await _world(client, mint_token, layout=(2,))
    await _watch_quietly(world, world.flat()[0])
    await _age_progress(world.user_id, 8)
    staff = await _staff(mint_token, VIEWER)

    async def status() -> tuple[str, str, int]:
        overview = (await _get(client, staff, f"{world.code}/analytics")).json()
        [row] = (await _get(client, staff, f"{world.code}/learners")).json()["items"]
        path = f"{world.code}/learners/{world.user_id}"
        detail = (await _get(client, staff, path)).json()["learner"]
        assert overview["learners"][row["status"].lower()] == 1
        return row["status"], detail["status"], overview["stalled_after_days"]

    assert await status() == ("STALLED", "STALLED", 7)
    async with config_row("notifications.course_nudges", {"inactive_after_days": 10}):
        assert await status() == ("IN_PROGRESS", "IN_PROGRESS", 10)


async def test_a_course_nobody_bought_reads_zeros(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=())
    await _run("UPDATE users SET status = 'SUSPENDED' WHERE id = :u", u=str(world.user_id))
    staff = await _staff(mint_token, VIEWER)
    body = (await _get(client, staff, f"{world.code}/analytics")).json()
    assert set(body["learners"].values()) == {0}
    assert body["average_percent"] is None and body["average_days_to_complete"] is None
    assert body["lessons"] == [] and body["assessments"] == []
    page = (await _get(client, staff, f"{world.code}/learners")).json()
    assert page == {"items": [], "next_cursor": None}


@pytest.mark.parametrize("role", [VIEWER, CONTACT_READER])
async def test_contacts_are_masked_for_everyone(client: Any, mint_token: Any, role: str) -> None:
    """Whole contacts ask for a reason and an authenticator, which a list
    cannot; the candidate's own page does."""
    world = await _world(client, mint_token, layout=(1,))
    token = uuid.uuid4().hex[:10]
    phone = f"+9196{uuid.uuid4().int % 10**8:08d}"
    await _identify(world, name="Asha Rao", email=f"asha.{token}@example.test", phone=phone)
    staff = await _staff(mint_token, role)
    [row] = (await _get(client, staff, f"{world.code}/learners")).json()["items"]
    assert row["full_name"] == "Asha Rao"
    assert row["email_masked"] == "a***@example.test"
    assert row["phone_masked"].endswith(phone[-4:]) and "*" in row["phone_masked"]
    detail = await _get(client, staff, f"{world.code}/learners/{world.user_id}")
    for body in (json.dumps(row), detail.text):
        assert token not in body and phone not in body


async def test_part_of_an_email_finds_nobody_without_contact_access(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    token = uuid.uuid4().hex[:10]
    phone = f"+9196{uuid.uuid4().int % 10**8:08d}"
    await _identify(world, name="Asha Rao", email=f"asha.{token}@example.test", phone=phone)

    async def found(role: str, q: str) -> int:
        staff = await _staff(mint_token, role)
        return len((await _get(client, staff, f"{world.code}/learners", q=q)).json()["items"])

    assert await found(VIEWER, token) == 0
    assert await found(VIEWER, f"ASHA.{token}@example.test") == 1, "the whole address"
    assert await found(CONTACT_READER, token) == 1


async def test_every_look_is_audited_and_never_says_what_was_searched(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    staff = await _staff(mint_token, VIEWER)
    needle = f"zq{uuid.uuid4().hex[:8]}"
    await _get(client, staff, f"{world.code}/analytics")
    await _get(client, staff, f"{world.code}/learners", q=needle, status="STALLED")
    await _get(client, staff, f"{world.code}/learners/{world.user_id}")
    mine = "FROM audit_events WHERE actor_id = :u AND action = 'admin_bypass_session_opened'"
    who = str(staff["user_id"])
    assert await _run(f"SELECT count(*) {mine}", u=who) == 3
    assert (
        await _run(f"SELECT count(*) {mine} AND metadata::text ILIKE :t", u=who, t=f"%{needle}%")
        == 0
    )
    listed = f"{mine} AND metadata->>'view' = 'course_learners'"
    metadata = await _run(f"SELECT metadata::text {listed}", u=who)
    assert json.loads(metadata) | {"searched": True, "course": world.code} == json.loads(metadata)
    opened = await _run(f"SELECT target_id {mine} AND metadata->>'view' = 'course_learner'", u=who)
    assert opened == str(world.user_id)


async def test_the_status_filter_and_paging_walk_every_learner_once(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    people = await _cohort(world, client, mint_token)
    staff = await _staff(mint_token, VIEWER)
    expected = {str(p.user_id) for p in people.values()}
    for sort in ("purchased_at", "last_activity_at", "percent", "full_name"):
        seen: list[str] = []
        cursor = None
        while True:
            params = {"sort": sort, "limit": 2} | ({"cursor": cursor} if cursor else {})
            page = (await _get(client, staff, f"{world.code}/learners", **params)).json()
            seen += [row["user_id"] for row in page["items"]]
            cursor = page["next_cursor"]
            if cursor is None:
                break
        assert len(seen) == len(set(seen)) == 5 and set(seen) == expected, sort
    chosen = await _get(client, staff, f"{world.code}/learners", status=["STALLED", "INACTIVE"])
    assert {row["user_id"] for row in chosen.json()["items"]} == {
        str(people["STALLED"].user_id),
        str(people["INACTIVE"].user_id),
    }


async def test_a_cursor_from_another_sort_is_refused(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    await _another(world, client, mint_token)
    staff = await _staff(mint_token, VIEWER)
    first = await _get(client, staff, f"{world.code}/learners", limit=1)
    wrong = await _get(
        client,
        staff,
        f"{world.code}/learners",
        sort="percent",
        cursor=first.json()["next_cursor"],
    )
    assert (wrong.status_code, wrong.json()["code"]) == (422, "invalid_cursor")


async def test_a_learners_page_has_results_and_never_an_answer(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, HALF)
    await _take(world, record.id, RIGHT)
    staff = await _staff(mint_token, VIEWER)
    response = await _get(client, staff, f"{world.code}/learners/{world.user_id}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["learner"]["status"], body["learner"]["percent"]) == ("COMPLETED", 100)
    assert [lesson["lesson_id"] for lesson in body["lessons"]] == [str(i) for i in world.flat()]
    [assessment] = body["assessments"]
    assert (assessment["assessment_id"], assessment["state"]) == (str(record.id), "PASSED")
    assert [(a["number"], a["percent"], a["passed"]) for a in assessment["attempts"]] == [
        (1, 50, False),
        (2, 100, True),
    ]
    overview = (await _get(client, staff, f"{world.code}/analytics")).json()
    assert [q["position"] for q in overview["assessments"][0]["questions"]] == [1, 2]
    secret = {"answers", "answer", "correct", "reason", "prompt", "definition", "question_key"}
    for payload in (body, overview):
        assert not _keys(payload) & secret


async def test_a_learner_in_a_cooldown_shows_when_it_ends(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    for _ in range(3):
        await _take(world, record.id, WRONG)
    staff = await _staff(mint_token, VIEWER)
    body = (await _get(client, staff, f"{world.code}/learners/{world.user_id}")).json()
    [assessment] = body["assessments"]
    assert (assessment["state"], assessment["attempts_left"]) == ("COOLDOWN", 0)
    wait = datetime.fromisoformat(assessment["available_at"]) - datetime.now(UTC)
    assert timedelta(hours=23) < wait <= timedelta(hours=24, minutes=5)


async def test_attempts_on_an_assessment_taken_down_are_still_shown(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch_quietly(world, *world.flat())
    await _take(world, record.id, WRONG)
    await _run("UPDATE course_assessments SET status = 'DRAFT' WHERE id = :a", a=str(record.id))
    staff = await _staff(mint_token, VIEWER)
    body = (await _get(client, staff, f"{world.code}/learners/{world.user_id}")).json()
    [assessment] = body["assessments"]
    assert (assessment["state"], assessment["attempts_left"]) == ("TAKEN_DOWN", 0)
    assert len(assessment["attempts"]) == body["learner"]["attempts"] == 1


async def test_an_unknown_course_and_someone_who_did_not_buy_it_are_404(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    staff = await _staff(mint_token, VIEWER)
    for path in ("analytics", "learners", f"learners/{world.user_id}"):
        missing = await _get(client, staff, f"NO_SUCH_COURSE/{path}")
        assert (missing.status_code, missing.json()["code"]) == (404, "course_not_found"), path
    stranger = await _get(client, staff, f"{world.code}/learners/{uuid.uuid4()}")
    assert (stranger.status_code, stranger.json()["code"]) == (404, "learner_not_found")


async def test_staff_who_cannot_see_courses_see_none_of_it(client: Any, mint_token: Any) -> None:
    world = await _world(client, mint_token, layout=(1,))
    staff = await _staff(mint_token, "SUPPORT_AGENT")
    for path in ("analytics", "learners", f"learners/{world.user_id}"):
        assert (await _get(client, staff, f"{world.code}/{path}")).status_code == 403, path
