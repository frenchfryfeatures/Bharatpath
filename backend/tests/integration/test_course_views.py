"""Opening a course somebody has not bought is remembered, as two dates (2026-12-22).

It is what the "you looked at this" reminder and the staff funnel are built on.
Recorded by the course page every client already calls, so a phone installed
last month counts too; nothing new is asked of it.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest

from tests.integration.test_assessment_schema import _run
from tests.integration.test_candidate_marketplace import _subscribe
from tests.integration.test_course_assessments_authoring import _all
from tests.integration.test_course_lessons import COURSES, _buyer, _course
from tests.integration.test_payments import _candidate

pytestmark = pytest.mark.integration


async def _views(user_id: Any) -> list[dict[str, Any]]:
    return await _all(
        "SELECT course_code, first_viewed_at, last_viewed_at FROM course_views "
        "WHERE user_id = :u ORDER BY course_code",
        u=str(user_id),
    )


async def _subscriber(mint_token: Any) -> dict[str, Any]:
    me = await _candidate(mint_token)
    await _subscribe(me["id"])
    return me


async def _open(client: Any, me: dict[str, Any], course_id: uuid.UUID, status: int = 200) -> None:
    opened = await client.get(f"{COURSES}/{course_id}", headers=me["headers"])
    assert opened.status_code == status, opened.text


async def _age(user_id: Any, interval: str) -> None:
    await _run(
        "UPDATE course_views SET first_viewed_at = first_viewed_at - CAST(:i AS text)::interval, "
        "last_viewed_at = last_viewed_at - CAST(:i AS text)::interval WHERE user_id = :u",
        u=str(user_id),
        i=interval,
    )


async def test_opening_an_unbought_course_records_a_view(client: Any, mint_token: Any) -> None:
    course_id, code = await _course(active=True)
    me = await _subscriber(mint_token)
    await _open(client, me, course_id)
    [view] = await _views(me["id"])
    assert view["course_code"] == code
    assert view["first_viewed_at"] == view["last_viewed_at"]
    assert abs((datetime.now(UTC) - view["last_viewed_at"]).total_seconds()) < 60


async def test_opening_it_again_within_an_hour_writes_nothing(client: Any, mint_token: Any) -> None:
    course_id, _ = await _course(active=True)
    me = await _subscriber(mint_token)
    await _open(client, me, course_id)
    await _age(me["id"], "50 minutes")
    before = await _views(me["id"])
    assert len(before) == 1
    await _open(client, me, course_id)
    assert await _views(me["id"]) == before


async def test_opening_it_after_an_hour_moves_last_viewed_only(
    client: Any, mint_token: Any
) -> None:
    course_id, _ = await _course(active=True)
    me = await _subscriber(mint_token)
    await _open(client, me, course_id)
    await _age(me["id"], "61 minutes")
    [before] = await _views(me["id"])
    await _open(client, me, course_id)
    [after] = await _views(me["id"])
    assert after["first_viewed_at"] == before["first_viewed_at"]
    assert (after["last_viewed_at"] - before["last_viewed_at"]).total_seconds() > 3600


async def test_a_bought_course_records_no_view(client: Any, mint_token: Any) -> None:
    course_id, _ = await _course(active=True)
    me = await _buyer(client, mint_token, course_id)
    await _open(client, me, course_id)
    assert await _views(me["id"]) == []


async def test_the_list_screen_records_nothing(client: Any, mint_token: Any) -> None:
    await _course(active=True)
    me = await _subscriber(mint_token)
    listed = await client.get(COURSES, headers=me["headers"])
    assert listed.status_code == 200, listed.text
    assert await _views(me["id"]) == []


async def test_a_402_records_nothing(client: Any, mint_token: Any) -> None:
    course_id, _ = await _course(active=True)
    me = await _candidate(mint_token)
    await _open(client, me, course_id, 402)
    assert await _views(me["id"]) == []


async def test_a_course_off_sale_records_nothing(client: Any, mint_token: Any) -> None:
    course_id, _ = await _course(active=False)
    me = await _subscriber(mint_token)
    await _open(client, me, course_id, 404)
    assert await _views(me["id"]) == []


async def test_views_of_two_versions_of_one_course_share_one_row(
    client: Any, mint_token: Any
) -> None:
    course_id, code = await _course(active=True)
    second = uuid.uuid4()
    await _run(
        "INSERT INTO courses (id, code, title, price_minor, contribution_points, active, "
        "version) VALUES (:i, :c, 'Test course', 59900, 30, true, 2)",
        i=str(second),
        c=code,
    )
    me = await _subscriber(mint_token)
    await _open(client, me, course_id)
    await _open(client, me, second)
    assert [view["course_code"] for view in await _views(me["id"])] == [code]
