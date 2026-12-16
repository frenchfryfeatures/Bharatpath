"""The candidate's applications board, asked the way the phone app asks it."""

from typing import Any

import pytest

from tests.integration.test_candidate_marketplace import APPLICATIONS
from tests.integration.test_pipeline import _applied

pytestmark = pytest.mark.integration


async def test_the_board_ignores_the_cache_buster_a_phone_adds(
    client: Any, mint_token: Any
) -> None:
    """React Native's fetch adds `_=<time>` to every GET sent with
    `cache: 'no-store'`. Refusing it made the Applications tab fail on phones
    while a browser, which adds nothing, worked (2026-12-16)."""
    application = await _applied(client, mint_token)

    response = await client.get(
        f"{APPLICATIONS}/board",
        params={"tab": "ACTIVE", "sort": "updated", "_": "1797416443877"},
        headers=application["candidate"]["headers"],
    )

    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [application["id"]]
