"""From a public click through verified login and signed gateway callbacks."""

import asyncio
from uuid import uuid4

import pytest

from app.modules.subscriptions import service as subscriptions
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_discount_codes import _checkout as discounted_checkout
from tests.integration.test_discount_codes import _make
from tests.integration.test_payments import (
    _active_course,
    _buy_course,
    _candidate,
    _checkout,
    _settle,
)

pytestmark = pytest.mark.integration

TRACK = "/api/v1/auth/referrals"
ME = "/api/v1/candidate/referrals"
ADMIN = "/api/v1/admin/analytics/referrals"
CONFIG = "/api/v1/admin/referrals/settings"


async def test_paid_referral(client, mint_token):
    async with sessions(_seed_url())() as session, session.begin():
        await subscriptions.sync_plans(session)
    owner = await _candidate(mint_token)
    admin = (await _staff(mint_token))["headers"]

    async def summary():
        response = await client.get(ME, headers=owner["headers"])
        assert response.status_code == 200, response.text
        return response.json()

    initial = await summary()
    code = initial["code"]
    assert f"ref={code}" in initial["link"]
    tags = {f"utm_{k}": k for k in ("source", "medium", "campaign", "content", "term")}
    click = await client.post(TRACK, json={"code": code.lower(), "event": "click", **tags})
    assert click.status_code == 200, click.text
    start = await client.post(TRACK, json={"code": code, "event": "start", **click.json()})
    assert start.json() == click.json()
    headers, _ = mint_token(email=f"{uuid4()}@example.test")
    for _ in range(2):
        login = await client.post(TRACK + "/complete", json=start.json(), headers=headers)
        assert login.status_code == 200, login.text
    pending = await summary()
    assert pending["registrations"] == pending["pending"] == 1
    assert pending["points"] == pending["paid"] == pending["eligible"] == 0

    async def report():
        response = await client.get(ADMIN, headers=admin, params={"q": code})
        assert response.status_code == 200, response.text
        return response.json()

    checkout = await _checkout(client, {"headers": headers}, "CANDIDATE_MONTHLY")
    assert checkout.status_code == 201, checkout.text
    payment = checkout.json()["payment_id"]
    assert await _settle(client, payment, amount_minor=1) == "AMOUNT_MISMATCH"
    assert (
        await _settle(client, payment, event="payment.failed", failure_code="TIMEOUT") == "APPLIED"
    )
    assert (await summary())["points"] == 0
    assert (await report())["history"][0]["status"] == "FAILED"

    try:
        update = await client.put(CONFIG, headers=admin, json={"points": 42})
        assert update.status_code == 200, update.text
        assert await _settle(client, payment) == "APPLIED"
        assert await _settle(client, payment) == "DUPLICATE"
        await _buy_course(client, {"headers": headers}, await _active_course())
        result = await summary()
        assert result["points"] == 42
        assert result["paid"] == result["eligible"] == 1
        assert result["pending"] == 0
        data = await report()
        assert data["totals"]["paid"] >= 1
        assert data["subscriptions"] >= 1 and data["purchases"] >= 1
        assert data["funnel"]["paid"] >= 1
        assert 0 < data["conversion_rate"] <= 1
        assert sum(d["values"]["paid"] for d in data["daily"]) == data["totals"]["paid"]
        for group in ("source", "medium", "campaign"):
            assert any(g["label"] == group and g["paid"] for g in data["groups"][group])
        assert len(data["history"]) == 1
        record = data["history"][0]
        assert record["points"] == 42 and record["status"] == "SUCCEEDED"
        assert record["purpose"] == "SUBSCRIPTION"
        assert all(record[k] == v for k, v in tags.items())
    finally:
        await client.put(CONFIG, headers=admin, json={"points": initial["points_per_payment"]})


async def test_invalid_self_existing_and_replay(client, mint_token):
    owner = (await _candidate(mint_token))["headers"]
    code = (await client.get(ME, headers=owner)).json()["code"]
    assert (await client.post(TRACK, json={"event": "start", "code": "invalid"})).status_code == 422
    assert (await client.get(ADMIN, headers=owner)).status_code == 403
    assert (await client.put(CONFIG, headers=owner, json={"points": 1})).status_code == 403
    ticket = (await client.post(TRACK, json={"event": "start", "code": code})).json()
    existing = (await _candidate(mint_token))["headers"]
    for headers in (owner, existing):
        await client.post(TRACK + "/complete", headers=headers, json=ticket)
    assert (await client.get(ME, headers=owner)).json()["registrations"] == 0
    for _ in range(2):
        headers, _ = mint_token(email=f"{uuid4()}@example.test")
        await client.post(TRACK + "/complete", headers=headers, json=ticket)
    assert (await client.get(ME, headers=owner)).json()["registrations"] == 1


@pytest.mark.parametrize("rate", [0, 17])
async def test_free_plan_then_paid_course(client, mint_token, rate):
    async with sessions(_seed_url())() as session, session.begin():
        await subscriptions.sync_plans(session)
    admin = await _staff(mint_token)
    owner = (await _candidate(mint_token))["headers"]
    initial = (await client.get(ME, headers=owner)).json()
    ticket = (await client.post(TRACK, json={"event": "start", "code": initial["code"]})).json()
    headers, _ = mint_token(email=f"{uuid4()}@example.test")
    login = await client.post(TRACK + "/complete", headers=headers, json=ticket)
    assert login.status_code == 200, login.text
    discount = await _make(client, admin, percent_off=100)
    me = {"headers": headers}
    free = await discounted_checkout(client, me, discount["code"])
    assert free.status_code == 201, free.text
    before = (await client.get(ME, headers=owner)).json()
    assert before["points"] == before["paid"] == 0
    try:
        changed = await client.put(CONFIG, headers=admin["headers"], json={"points": rate})
        assert changed.status_code == 200, changed.text
        # Different gateway orders may settle at the same time.
        courses = [await _active_course(), await _active_course()]
        await asyncio.gather(*(_buy_course(client, me, course) for course in courses))
    finally:
        await client.put(
            CONFIG, headers=admin["headers"], json={"points": initial["points_per_payment"]}
        )
    await _buy_course(client, me, await _active_course())
    after = (await client.get(ME, headers=owner)).json()
    assert after["paid"] == 1
    assert after["eligible"] == int(rate > 0)
    assert after["points"] == rate


async def test_a_friends_code_typed_after_sign_up(client, mint_token):
    """The box moved from Create your account to the plans page (2026-12-29)."""
    async with sessions(_seed_url())() as session, session.begin():
        await subscriptions.sync_plans(session)
    owner = (await _candidate(mint_token))["headers"]
    other = (await _candidate(mint_token))["headers"]
    code = (await client.get(ME, headers=owner)).json()["code"]
    theirs = (await client.get(ME, headers=other)).json()["code"]
    friend = (await _candidate(mint_token))["headers"]

    async def claim(headers, value):
        return await client.post(ME + "/claim", headers=headers, json={"code": value})

    async def registrations():
        return (await client.get(ME, headers=owner)).json()["registrations"]

    assert (await claim(friend, "BP-NOPE")).json()["code"] == "invalid_personal_referral"
    assert (await claim(owner, code)).json()["code"] == "invalid_personal_referral"
    assert await registrations() == 0
    for _ in range(2):  # a lost answer can be asked again
        assert (await claim(friend, f" {code.lower()} ")).status_code == 204
    assert await registrations() == 1
    # Somebody who joined later did not bring them in, so two cannot swap codes.
    friends = (await client.get(ME, headers=friend)).json()["code"]
    swapped = await claim(owner, friends)
    assert (swapped.status_code, swapped.json()["code"]) == (422, "invalid_personal_referral")
    assert (await client.get(ME, headers=friend)).json()["registrations"] == 0
    second = await claim(friend, theirs)
    assert (second.status_code, second.json()["code"]) == (409, "referral_closed")

    paid = (await _candidate(mint_token))["headers"]
    checkout = await _checkout(client, {"headers": paid}, "CANDIDATE_MONTHLY")
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    late = await claim(paid, code)
    assert (late.status_code, late.json()["code"]) == (409, "referral_closed")
    assert await registrations() == 1

    checkout = await _checkout(client, {"headers": friend}, "CANDIDATE_MONTHLY")
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    assert (await client.get(ME, headers=owner)).json()["paid"] == 1
