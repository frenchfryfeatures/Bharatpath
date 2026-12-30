"""The Analytics page and the console strips (2026-12-01).

Figures cover the whole shared test database, so every test reads a figure,
makes one thing happen, and asserts the change -- never an absolute count.
"""

from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import text

from app.modules.subscriptions import service as subscriptions_service
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _audit_rows, _scalar, _staff
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_payments import (
    _candidate as payments_candidate,
)
from tests.integration.test_payments import (
    _checkout,
    _payment_row,
    _settle,
)

pytestmark = pytest.mark.integration

ADMIN = "/api/v1/admin"

PAGE = (
    "overview",
    "growth",
    "revenue",
    "marketplace",
    "addons",
    "colleges",
    "people",
    "employers",
    "employers/table",
)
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
    assert mine["lifetime_revenue_minor"] >= mine["revenue_today_minor"]
    assert mine["revenue_today_minor"] is not None
    assert theirs["lifetime_revenue_minor"] is None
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


async def test_a_new_candidate_moves_the_people_journey(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)

    async def read() -> tuple[int, float]:
        body = (await client.get(f"{ADMIN}/analytics/people", headers=admin["headers"])).json()
        kpis = {k["key"]: k["value"] for k in body["kpis"]}
        return body["journey"][0]["count"], kpis["candidate_accounts"]

    before = await read()
    await _candidate(mint_token, scored=False, subscribed=False)
    after = await read()
    assert (after[0] - before[0], after[1] - before[1]) == (1, 1)


async def test_people_free_text_is_folded_under_the_floor(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    body = (await client.get(f"{ADMIN}/analytics/people", headers=admin["headers"])).json()
    for section in ("profile", "work", "places"):
        for key, rows in body[section].items():
            if key in {"courses", "specializations", "skills", "cities", "job_roles"}:
                assert all(r["count"] >= 10 or r["key"] == "OTHER" for r in rows), key


async def test_the_employer_table_sorts_and_audits_no_search_text(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    url = f"{ADMIN}/analytics/employers/table"
    body = (
        await client.get(
            url, params={"sort": "applications", "order": "desc"}, headers=admin["headers"]
        )
    ).json()
    counts = [r["applications"] for r in body["rows"]]
    assert counts == sorted(counts, reverse=True)
    bad = await client.get(url, params={"sort": "score"}, headers=admin["headers"])
    assert bad.status_code == 422
    secret = "zzqxnotanorganisation"
    found = await client.get(url, params={"q": secret}, headers=admin["headers"])
    assert found.json()["rows"] == []
    sql = "SELECT count(*) FROM audit_events WHERE actor_id = :u AND metadata::text LIKE :t"
    assert await _scalar(sql, u=admin["user_id"], t="%employer_table%") >= 1
    assert await _scalar(sql, u=admin["user_id"], t=f"%{secret}%") == 0


async def test_a_segment_narrows_and_is_audited_without_its_values(
    client: Any, mint_token: Any
) -> None:
    """A segment no one is in empties the tab rather than erroring, and the
    audit row says a segment was used, never which."""
    admin = await _staff(mint_token)
    marker = "zzqxnoindustry"
    whole = (await client.get(f"{ADMIN}/analytics/employers", headers=admin["headers"])).json()
    none = await client.get(
        f"{ADMIN}/analytics/employers", params={"industry": marker}, headers=admin["headers"]
    )
    assert none.status_code == 200
    kpis = {k["key"]: k["value"] for k in none.json()["kpis"]}
    assert kpis["organisations"] == 0
    assert {k["key"]: k["value"] for k in whole["kpis"]}["organisations"] >= kpis["organisations"]
    people = await client.get(
        f"{ADMIN}/analytics/people",
        params={"work_status": marker, "college_linked": "true"},
        headers=admin["headers"],
    )
    assert people.status_code == 200
    assert {k["key"]: k["value"] for k in people.json()["kpis"]}["candidate_accounts"] == 0
    sql = "SELECT count(*) FROM audit_events WHERE actor_id = :u AND metadata::text LIKE :t"
    assert await _scalar(sql, u=admin["user_id"], t='%"segmented": true%') >= 2
    assert await _scalar(sql, u=admin["user_id"], t=f"%{marker}%") == 0


async def test_the_strips_carry_every_day_of_their_window(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    params = {"start": "2026-11-01", "end": "2026-11-07"}
    for strip in ("kyb", "integrity", "disputes", "support", "leads", "courses", "discounts"):
        body = (
            await client.get(
                f"{ADMIN}/analytics/strips/{strip}", params=params, headers=admin["headers"]
            )
        ).json()
        assert [d["date"] for d in body["daily"]] == [f"2026-11-0{i}" for i in range(1, 8)]


async def test_a_confirmed_high_signal_still_counts_as_hidden(client: Any, mint_token: Any) -> None:
    """Discovery hides a candidate whose HIGH signal is OPEN *or* CONFIRMED,
    so "hidden from employers" on both strips must count a confirmed one."""
    admin = await _staff(mint_token)

    async def read() -> tuple[int, int]:
        people = (
            await client.get(f"{ADMIN}/analytics/strips/candidates", headers=admin["headers"])
        ).json()
        signals = (
            await client.get(f"{ADMIN}/analytics/strips/integrity", headers=admin["headers"])
        ).json()
        return people["held_back"], signals["held_back_now"]

    before = await read()
    who = await payments_candidate(mint_token)
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO integrity_signals (id, candidate_id, rule_id, rule_version, "
                "thresholds_version, severity, evidence, state) VALUES (gen_random_uuid(), :u, "
                "'HIDDEN_TEXT', 'test', 'test', 'HIGH', '{}'::jsonb, 'CONFIRMED')"
            ),
            {"u": str(who["id"])},
        )
    after = await read()
    assert (after[0] - before[0], after[1] - before[1]) == (1, 1)


async def test_a_refund_leaves_gross_alone_and_is_taken_off_net_once(
    client: Any, mint_token: Any
) -> None:
    """A refund moves a payment from SUCCEEDED to REFUNDED. Gross is what
    settled, refunded or not; net is gross less refunds, so the money comes
    off net exactly once."""
    admin = await _staff(mint_token)

    async def read() -> tuple[int, int, float]:
        revenue = (await client.get(f"{ADMIN}/analytics/revenue", headers=admin["headers"])).json()
        overview = (
            await client.get(f"{ADMIN}/analytics/overview", headers=admin["headers"])
        ).json()
        net = {k["key"]: k["value"] for k in overview["kpis"]}["net_revenue"]
        return revenue["gross_minor"], revenue["refunds_minor"], net

    async with sessions(_seed_url())() as session, session.begin():
        await subscriptions_service.sync_plans(session)
    who = await payments_candidate(mint_token)
    checkout = await _checkout(client, who, "CANDIDATE_MONTHLY")
    payment_id = checkout.json()["payment_id"]
    assert await _settle(client, payment_id) == "APPLIED"
    amount = (await _payment_row(payment_id))["amount_minor"]
    assert amount > 0

    gross, refunds, net = await read()
    async with sessions(_seed_url())() as session, session.begin():
        # No refund flow is built (billing.domain); the migrator stands in
        # for it, past the guard, for this one row.
        await session.execute(text("ALTER TABLE payments DISABLE TRIGGER trg_guard_payment_write"))
        await session.execute(
            text("UPDATE payments SET status = 'REFUNDED', updated_at = now() WHERE id = :p"),
            {"p": payment_id},
        )
        await session.execute(text("ALTER TABLE payments ENABLE TRIGGER trg_guard_payment_write"))
    gross_after, refunds_after, net_after = await read()
    assert gross_after == gross
    assert refunds_after - refunds == amount
    assert net - net_after == amount
