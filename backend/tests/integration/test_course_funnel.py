"""Who looked at a course, who began to pay, who stopped and who bought
(2026-12-22): the counts, the people behind them, and what staff may see.

Seeded rather than clicked through, because the dates are the subject.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from tests.integration.test_admin_console import _staff
from tests.integration.test_assessment_schema import _run
from tests.integration.test_course_analytics_routes import CONTACT_READER, VIEWER, _get
from tests.integration.test_course_nudges import _buy, _checkout, _member, _Sale, _view

pytestmark = pytest.mark.integration

STAGES = {
    "VIEWED": "viewed",
    "CHECKOUT_STARTED": "checkout_started",
    "CHECKOUT_ABANDONED": "checkout_abandoned",
}


def _ago(**delta: float) -> datetime:
    return datetime.now(UTC) - timedelta(**delta)


async def _counts(client: Any, staff: dict[str, Any], course: _Sale, **window: Any) -> list[int]:
    """`[viewed, started, abandoned, bought]`."""
    response = await _get(client, staff, f"{course.code}/funnel", **window)
    assert response.status_code == 200, response.text
    body = response.json()
    return [body[key] for key in (*STAGES.values(), "bought")]


async def _people(
    client: Any, staff: dict[str, Any], course: _Sale, stage: str, **params: Any
) -> list[dict[str, Any]]:
    response = await _get(client, staff, f"{course.code}/funnel/people", stage=stage, **params)
    assert response.status_code == 200, response.text
    return list(response.json()["items"])


async def test_the_counts_match_the_people_lists_for_each_stage(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    looked, started, stopped, bought = [await _member() for _ in range(4)]
    for person in (looked, started, stopped, bought):
        await _view(person, course, at=_ago(days=6))
    await _checkout(started, course, status="PENDING", at=_ago(minutes=5))
    await _checkout(stopped, course, status="FAILED", at=_ago(days=2))
    await _buy(bought, course, at=_ago(days=1))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [4, 3, 1, 1]
    expected = {
        "VIEWED": {looked, started, stopped, bought},
        "CHECKOUT_STARTED": {started, stopped, bought},
        "CHECKOUT_ABANDONED": {stopped},
    }
    for stage, people in expected.items():
        rows = await _people(client, staff, course, stage)
        assert {row["user_id"] for row in rows} == {str(person) for person in people}, stage
        assert {row["user_id"] for row in rows if row["bought"]} == {str(bought)} & {
            str(person) for person in people
        }


async def test_a_payment_still_pending_inside_the_reuse_window_is_started_not_abandoned(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    paying, gone = await _member(), await _member()
    await _checkout(paying, course, status="PENDING", at=_ago(minutes=29))
    await _checkout(gone, course, status="PENDING", at=_ago(minutes=31))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 2, 1, 0]
    [row] = await _people(client, staff, course, "CHECKOUT_ABANDONED")
    assert row["user_id"] == str(gone)


async def test_a_failed_payment_is_abandoned_until_they_buy(client: Any, mint_token: Any) -> None:
    course = await _Sale().on_sale()
    person = await _member()
    await _checkout(person, course, status="FAILED", at=_ago(days=2))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 1, 1, 0]
    await _buy(person, course, at=_ago(hours=1))
    assert await _counts(client, staff, course) == [0, 1, 0, 1]
    assert await _people(client, staff, course, "CHECKOUT_ABANDONED") == []
    [row] = await _people(client, staff, course, "CHECKOUT_STARTED")
    assert row["bought"] is True


async def test_two_course_versions_count_one_person_once(client: Any, mint_token: Any) -> None:
    course = await _Sale().on_sale()
    await course.version()
    person = await _member()
    for version in (0, 1):
        await _checkout(person, course, status="FAILED", at=_ago(days=3 - version), version=version)
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 1, 1, 0]
    [row] = await _people(client, staff, course, "CHECKOUT_ABANDONED")
    assert _ago(days=2, minutes=5) < datetime.fromisoformat(row["at"]) < _ago(days=1, hours=23)
    # Bought the first version: no longer abandoned on the second.
    await _buy(person, course, at=_ago(hours=1), version=0)
    assert await _counts(client, staff, course) == [0, 1, 0, 1]


async def test_another_course_is_not_counted(client: Any, mint_token: Any) -> None:
    course, other = await _Sale().on_sale(), await _Sale().on_sale()
    person = await _member()
    await _view(person, other, at=_ago(days=1))
    await _checkout(person, other, status="FAILED", at=_ago(days=1))
    await _buy(await _member(), other, at=_ago(days=1))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 0, 0, 0]


async def test_a_view_outside_the_window_is_not_counted(client: Any, mint_token: Any) -> None:
    """Each number is what happened in these dates, not a group of people
    followed through; the response says so."""
    course = await _Sale().on_sale()
    person = await _member()
    await _view(person, course, at=_ago(days=40))
    await _buy(person, course, at=_ago(days=1))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 1, 0, 1]
    wide = {"start": _ago(days=45).date().isoformat()}
    assert await _counts(client, staff, course, **wide) == [1, 1, 0, 1]
    assert len(await _people(client, staff, course, "VIEWED")) == 0
    assert len(await _people(client, staff, course, "VIEWED", **wide)) == 1
    body = (await _get(client, staff, f"{course.code}/funnel", **wide)).json()
    assert body["window"]["start"] == wide["start"] and "same people" in body["note"]
    backwards = {"start": "2026-12-02", "end": "2026-12-01"}
    for path in ("funnel", "funnel/people"):
        refused = await _get(client, staff, f"{course.code}/{path}", stage="VIEWED", **backwards)
        assert (refused.status_code, refused.json()["code"]) == (422, "analytics_window_invalid")


async def test_opening_it_again_does_not_move_the_first_view(client: Any, mint_token: Any) -> None:
    course = await _Sale().on_sale()
    person = await _member()
    await _view(person, course, at=_ago(days=40))
    await _view(person, course, at=_ago(days=1))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 0, 0, 0]


async def test_erased_and_suspended_accounts_are_in_neither_count_nor_list(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    for status in ("SUSPENDED", "DELETED"):
        person, buyer = await _member(), await _member()
        await _view(person, course, at=_ago(days=1))
        await _checkout(person, course, status="FAILED", at=_ago(days=1))
        await _buy(buyer, course, at=_ago(days=1))
        for user_id in (person, buyer):
            await _run("UPDATE users SET status = :s WHERE id = :u", s=status, u=str(user_id))
    staff = await _staff(mint_token, VIEWER)
    assert await _counts(client, staff, course) == [0, 0, 0, 0]
    for stage in STAGES:
        assert await _people(client, staff, course, stage) == []


async def _reminded(user_id: uuid.UUID, course: _Sale, *, at: datetime) -> None:
    await _run(
        "INSERT INTO course_nudges (id, user_id, course_code, kind, anchor_at, sequence, "
        "rules_version, created_at) VALUES (gen_random_uuid(), :u, :c, 'COURSE_VIEWED', :at, 1, "
        "0, :at)",
        u=str(user_id),
        c=course.code,
        at=at,
    )


async def test_last_nudge_at_is_the_latest_nudge_for_that_course(
    client: Any, mint_token: Any
) -> None:
    course, other = await _Sale().on_sale(), await _Sale().on_sale()
    reminded, never = await _member(), await _member()
    latest = _ago(days=1)
    for person in (reminded, never):
        await _view(person, course, at=_ago(days=20))
    await _reminded(reminded, course, at=_ago(days=8))
    await _reminded(reminded, course, at=latest)
    await _reminded(never, other, at=_ago(hours=1))
    staff = await _staff(mint_token, VIEWER)
    rows = await _people(client, staff, course, "VIEWED")
    found = {row["user_id"]: row["last_nudge_at"] for row in rows}
    assert datetime.fromisoformat(found[str(reminded)]) == latest
    assert found[str(never)] is None


async def test_a_learner_shows_when_they_were_last_reminded(client: Any, mint_token: Any) -> None:
    course = await _Sale().on_sale()
    person, quiet = await _member(), await _member()
    for user_id in (person, quiet):
        await _buy(user_id, course, at=_ago(days=20))
    latest = _ago(days=2)
    await _reminded(person, course, at=latest)
    staff = await _staff(mint_token, VIEWER)
    rows = (await _get(client, staff, f"{course.code}/learners")).json()["items"]
    found = {row["user_id"]: row["last_nudge_at"] for row in rows}
    assert datetime.fromisoformat(found[str(person)]) == latest and found[str(quiet)] is None
    detail = (await _get(client, staff, f"{course.code}/learners/{person}")).json()
    assert datetime.fromisoformat(detail["learner"]["last_nudge_at"]) == latest


# ---------------------------------------------------------------------------
# The console's rules, as on the learners list
# ---------------------------------------------------------------------------
async def _named(course: _Sale, name: str) -> tuple[uuid.UUID, str, str]:
    """Someone who looked, `(id, the unique part of their email, phone)`."""
    person = await _member()
    token, phone = uuid.uuid4().hex[:10], f"+9196{uuid.uuid4().int % 10**8:08d}"
    await _run(
        "UPDATE users SET email = :e, phone = :p WHERE id = :u",
        e=f"asha.{token}@example.test",
        p=phone,
        u=str(person),
    )
    await _run(
        "INSERT INTO candidate_profiles (user_id, full_name) VALUES (:u, :n)",
        u=str(person),
        n=name,
    )
    await _view(person, course, at=_ago(days=1))
    return person, token, phone


@pytest.mark.parametrize("role", [VIEWER, CONTACT_READER])
async def test_contacts_are_masked_for_every_role(client: Any, mint_token: Any, role: str) -> None:
    course = await _Sale().on_sale()
    _, token, phone = await _named(course, "Asha Rao")
    staff = await _staff(mint_token, role)
    [row] = await _people(client, staff, course, "VIEWED")
    assert (row["full_name"], row["email_masked"]) == ("Asha Rao", "a***@example.test")
    assert row["phone_masked"].endswith(phone[-4:])
    assert token not in json.dumps(row) and phone not in json.dumps(row)
    found = await _people(client, staff, course, "VIEWED", q=token)
    assert len(found) == (1 if role == CONTACT_READER else 0), "part of an email"


async def test_every_look_is_audited_and_never_says_what_was_searched(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    staff = await _staff(mint_token, VIEWER)
    needle = f"zq{uuid.uuid4().hex[:8]}"
    await _counts(client, staff, course)
    await _people(client, staff, course, "VIEWED", q=needle)
    mine = "FROM audit_events WHERE actor_id = :u AND action = 'admin_bypass_session_opened'"
    who = str(staff["user_id"])
    assert await _run(f"SELECT count(*) {mine}", u=who) == 2
    listed = await _run(
        f"SELECT metadata::text {mine} AND metadata->>'view' = 'course_funnel_people'", u=who
    )
    metadata = json.loads(listed)
    assert needle not in listed
    assert (metadata["stage"], metadata["course"], metadata["searched"]) == (
        "VIEWED",
        course.code,
        True,
    )


async def test_paging_walks_everybody_once_and_a_cursor_keeps_to_its_sort(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    people = {str((await _named(course, f"Asha {n}"))[0]) for n in "ABC"}
    nameless = await _member()
    await _view(nameless, course, at=_ago(days=2))
    people.add(str(nameless))
    staff = await _staff(mint_token, VIEWER)
    path = f"{course.code}/funnel/people"
    for sort in ("at", "full_name"):
        seen: list[str] = []
        cursor: str | None = None
        while True:
            params = {"stage": "VIEWED", "sort": sort, "limit": 1}
            params |= {"cursor": cursor} if cursor else {}
            page = (await _get(client, staff, path, **params)).json()
            seen += [row["user_id"] for row in page["items"]]
            cursor = page["next_cursor"]
            if cursor is None:
                break
        assert len(seen) == 4 and set(seen) == people, sort
        assert seen[-1] == str(nameless), "oldest, and with no name to sort by"
    first = (await _get(client, staff, path, stage="VIEWED", limit=1)).json()["next_cursor"]
    wrong = await _get(client, staff, path, stage="VIEWED", sort="full_name", cursor=first)
    assert (wrong.status_code, wrong.json()["code"]) == (422, "invalid_cursor")


async def test_an_unknown_course_is_404_and_other_staff_are_refused(
    client: Any, mint_token: Any
) -> None:
    course = await _Sale().on_sale()
    viewer, support = await _staff(mint_token, VIEWER), await _staff(mint_token, "SUPPORT_AGENT")
    for path in ("funnel", "funnel/people"):
        missing = await _get(client, viewer, f"NO_SUCH_COURSE/{path}", stage="VIEWED")
        assert (missing.status_code, missing.json()["code"]) == (404, "course_not_found")
        refused = await _get(client, support, f"{course.code}/{path}", stage="VIEWED")
        assert refused.status_code == 403
