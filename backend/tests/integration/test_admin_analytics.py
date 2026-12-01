"""The Analytics page and the console strips (2026-12-01).

Figures cover the whole shared test database, so every test reads a figure,
makes one thing happen, and asserts the change -- never an absolute count.
"""

from __future__ import annotations

from typing import Any

import pytest

from tests.integration.test_admin_console import _audit_rows, _staff
from tests.integration.test_candidate_marketplace import _candidate

pytestmark = pytest.mark.integration

ADMIN = "/api/v1/admin"

PAGE = ("overview", "growth", "revenue", "marketplace", "addons", "colleges")
STRIPS = (
    "pulse",
    "kyb",
    "integrity",
    "disputes",
    "support",
    "leads",
    "organisations",
    "candidates",
    "courses",
    "discounts",
)

#: Keys that would name or reach a person. No analytics response may carry one.
PERSONAL = {
    "email",
    "phone",
    "full_name",
    "candidate_id",
    "user_id",
    "cognito_sub",
    "candidate_name",
    "raw_value",
    "score",
    "age",
    "gender",
}


def _keys(value: Any) -> set[str]:
    if isinstance(value, dict):
        found = set(value)
        for item in value.values():
            found |= _keys(item)
        return found
    if isinstance(value, list):
        found = set()
        for item in value:
            found |= _keys(item)
        return found
    return set()


@pytest.mark.parametrize("view", PAGE)
async def test_every_analytics_view_answers_and_names_nobody(
    client: Any, mint_token: Any, view: str
) -> None:
    admin = await _staff(mint_token)
    response = await client.get(f"{ADMIN}/analytics/{view}", headers=admin["headers"])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["window"]["end"] >= body["window"]["start"]
    assert not (_keys(body) & PERSONAL)


@pytest.mark.parametrize("strip", STRIPS)
async def test_every_strip_answers_and_names_nobody(
    client: Any, mint_token: Any, strip: str
) -> None:
    admin = await _staff(mint_token)
    response = await client.get(f"{ADMIN}/analytics/strips/{strip}", headers=admin["headers"])
    assert response.status_code == 200, response.text
    assert not (_keys(response.json()) & PERSONAL)


async def test_each_load_is_one_audit_row(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    before = await _audit_rows("admin_bypass_session_opened", admin["user_id"])
    await client.get(f"{ADMIN}/analytics/revenue", headers=admin["headers"])
    await client.get(f"{ADMIN}/analytics/strips/kyb", headers=admin["headers"])
    after = await _audit_rows("admin_bypass_session_opened", admin["user_id"])
    assert after - before == 2


async def test_a_bad_window_is_refused_by_code(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    backwards = await client.get(
        f"{ADMIN}/analytics/overview",
        params={"start": "2026-11-20", "end": "2026-11-10"},
        headers=admin["headers"],
    )
    assert backwards.status_code == 422
    assert backwards.json()["code"] == "analytics_window_invalid"
    too_long = await client.get(
        f"{ADMIN}/analytics/growth",
        params={"start": "2024-01-01", "end": "2026-11-10"},
        headers=admin["headers"],
    )
    assert too_long.status_code == 422


async def test_a_window_carries_every_day_with_zeros(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    response = await client.get(
        f"{ADMIN}/analytics/revenue",
        params={"start": "2026-01-01", "end": "2026-01-07"},
        headers=admin["headers"],
    )
    body = response.json()
    assert [d["date"] for d in body["daily"]] == [f"2026-01-0{i}" for i in range(1, 8)]
    assert body["window"]["previous_end"] == "2025-12-31"
    assert all(set(d["values"]) == {"CANDIDATE", "EMPLOYER", "COLLEGE"} for d in body["daily"])


async def test_payments_on_home_are_the_admins_alone(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    agent = await _staff(mint_token, role="SUPPORT_AGENT")
    mine = (await client.get(f"{ADMIN}/analytics/strips/pulse", headers=admin["headers"])).json()
    theirs = (await client.get(f"{ADMIN}/analytics/strips/pulse", headers=agent["headers"])).json()
    assert mine["revenue_today_minor"] is not None
    assert theirs["revenue_today_minor"] is None
    assert theirs["payments_today"] is None
    assert theirs["failed_payments_today"] is None


async def test_a_reviewer_cannot_open_the_analytics_page(client: Any, mint_token: Any) -> None:
    for role in ("SUPPORT_AGENT", "KYB_REVIEWER", "INTEGRITY_REVIEWER"):
        staff = await _staff(mint_token, role=role)
        response = await client.get(f"{ADMIN}/analytics/revenue", headers=staff["headers"])
        assert response.status_code == 403, role


async def test_a_new_candidate_moves_signups_and_the_people_strip(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)

    async def read() -> tuple[int, int, int]:
        growth = (await client.get(f"{ADMIN}/analytics/growth", headers=admin["headers"])).json()
        people = (
            await client.get(f"{ADMIN}/analytics/strips/candidates", headers=admin["headers"])
        ).json()
        today = growth["signups"][-1]["values"]["candidate"]
        return today, people["active"], growth["activation"]["candidates_signed_up"]

    before = await read()
    await _candidate(mint_token, scored=False, subscribed=False)
    after = await read()
    assert [a - b for a, b in zip(after, before, strict=True)] == [1, 1, 1]


async def test_a_paying_candidate_moves_recurring_revenue(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)

    async def read() -> tuple[int, int]:
        body = (await client.get(f"{ADMIN}/analytics/revenue", headers=admin["headers"])).json()
        return body["active_subscribers"]["CANDIDATE"], body["mrr_minor"]

    subscribers, mrr = await read()
    await _candidate(mint_token, scored=False, subscribed=True)
    subscribers_after, mrr_after = await read()
    assert subscribers_after == subscribers + 1
    assert mrr_after > mrr
