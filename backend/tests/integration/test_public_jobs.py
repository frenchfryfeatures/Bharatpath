"""The anonymous website feed cannot reveal private postings or internal fields."""

from typing import Any

import pytest
from sqlalchemy import text

from app.core.pagination import encode_cursor
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import API, _employer, _job, _move

pytestmark = pytest.mark.integration


async def public_items(client: Any) -> list[dict[str, Any]]:
    items = []
    cursor = None
    while True:
        response = await client.get(
            f"{API}/public/jobs", params={"limit": 100, **({"cursor": cursor} if cursor else {})}
        )
        assert response.status_code == 200, response.text
        page = response.json()
        items.extend(page["items"])
        cursor = page["next_cursor"]
        if not cursor:
            return items


async def test_anonymous_feed_only_lists_public_published_jobs(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    live = await _job(client, employer)
    draft = await _job(client, employer, publish=False)
    private = await _job(client, employer, details={"settings": {"visibility": "PRIVATE"}})
    invite = await _job(client, employer, details={"settings": {"visibility": "INVITE_ONLY"}})
    paused = await _job(client, employer)
    await _move(client, employer, paused, "pause")
    closed = await _job(client, employer)
    await _move(client, employer, closed, "close")
    rows = {row["id"]: row for row in await public_items(client)}
    assert live["id"] in rows
    assert not {draft["id"], private["id"], invite["id"], paused["id"], closed["id"]} & rows.keys()
    assert rows[live["id"]]["employer_name"] == employer["name"]
    assert (
        not {"tenant_id", "min_score", "description", "details", "eligibility", "application_id"}
        & rows[live["id"]].keys()
    )
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO tenant_suspensions "
                "(id, tenant_id, reason, suspended_by, suspended_at) "
                "SELECT gen_random_uuid(), tenant_id, 'public feed test', user_id, now() "
                "FROM memberships WHERE tenant_id=:id LIMIT 1"
            ),
            {"id": employer["tenant_id"]},
        )
    assert live["id"] not in {row["id"] for row in await public_items(client)}


async def test_undisclosed_salaries_are_absent_from_the_public_payload(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    hidden = await _job(client, employer, details={"compensation": {"disclosed": False}})
    row = next(row for row in await public_items(client) if row["id"] == hidden["id"])
    assert row["salary_min_minor"] is None
    assert row["salary_max_minor"] is None


async def test_public_cursor_pages_and_rejects_invalid_cursors(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    await _job(client, employer)
    await _job(client, employer)
    first = await client.get(f"{API}/public/jobs", params={"limit": 1})
    assert first.status_code == 200
    page = first.json()
    assert len(page["items"]) == 1 and page["next_cursor"]
    second = await client.get(
        f"{API}/public/jobs", params={"limit": 1, "cursor": page["next_cursor"]}
    )
    assert second.status_code == 200
    assert second.json()["items"][0]["id"] != page["items"][0]["id"]
    bad = await client.get(f"{API}/public/jobs", params={"cursor": "invalid"})
    assert bad.status_code == 422

    malformed = encode_cursor(
        {"surface": "public_jobs", "published_at": "2026-11-24T00:00:00+00:00", "id": 123}
    )
    bad_id = await client.get(f"{API}/public/jobs", params={"cursor": malformed})
    assert bad_id.status_code == 422
