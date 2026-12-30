"""The one number on "Your resume" about everybody's applications (A10,
2026-12-28): real, a day old, and absent when it would look small."""

from datetime import datetime, timedelta
from typing import Any

import pytest

from app.core.cache import get_redis
from app.core.db import get_session_factory
from app.core.pagination import IST
from app.modules.applications import repository, service
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_pipeline import _applied

pytestmark = pytest.mark.integration

ONBOARDING = "/api/v1/candidate/onboarding"


@pytest.fixture
async def fresh() -> Any:
    """Nothing kept from another test, and nothing left for one."""
    key = service.yesterday_key(datetime.now(IST).date() - timedelta(days=1))
    await get_redis().delete(key)
    yield key
    await get_redis().delete(key)


async def _on(day: Any) -> int:
    # Nobody is bound: a plain SELECT here would see no application at all.
    async with get_session_factory()() as session:
        return await repository.applications_sent_on(session, day=day)


async def test_the_day_is_the_indian_day(client: Any, mint_token: Any) -> None:
    today = datetime.now(IST).date()
    before = [await _on(today + timedelta(days=d)) for d in (-1, 0, 1)]
    await _applied(client, mint_token)
    after = [await _on(today + timedelta(days=d)) for d in (-1, 0, 1)]
    assert [b - a for a, b in zip(before, after, strict=True)] == [0, 1, 0]


@pytest.mark.parametrize(("count", "shown"), [(0, None), (99, None), (100, 100), (2_340, 2_340)])
async def test_a_small_number_is_not_shown_and_one_count_serves_the_day(
    client: Any, mint_token: Any, monkeypatch: Any, fresh: str, count: int, shown: int | None
) -> None:
    asked = []

    async def counted(_: Any, *, day: Any) -> int:
        asked.append(day)
        return count

    monkeypatch.setattr(repository, "applications_sent_on", counted)
    me = await _candidate(mint_token, scored=False, subscribed=False)
    for _ in range(2):
        body = (await client.get(ONBOARDING, headers=me["headers"])).json()
        assert body["applications_yesterday"] == shown
    assert asked == [datetime.now(IST).date() - timedelta(days=1)]


async def test_no_cache_means_no_number_and_the_page_still_opens(
    client: Any, mint_token: Any, monkeypatch: Any
) -> None:
    def down() -> Any:
        raise ConnectionError("redis is away")

    me = await _candidate(mint_token, scored=False, subscribed=False)
    monkeypatch.setattr(service, "get_redis", down)
    response = await client.get(ONBOARDING, headers=me["headers"])
    assert response.status_code == 200, response.text
    assert response.json()["applications_yesterday"] is None
