"""End-to-end admin actions with a local database. No external push transport."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.modules.notifications import campaigns, delivery, push
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_notifications import APP_URL, INBOX, _give_email
from tests.integration.test_pipeline import _applied

pytestmark = pytest.mark.integration
BASE = "/api/v1/admin/communications"


async def setup(client: Any, mint_token: Any):
    student = (await _applied(client, mint_token))["candidate"]
    await _give_email(student["id"])
    uid = str(student["id"])
    author = (await _staff(mint_token))["headers"]
    reviewer = (await _staff(mint_token))["headers"]
    phone = {"token": f"ExpoPushToken[{uuid4().hex}]", "platform": "android"}
    assert (
        await client.post(INBOX + "/devices", headers=student["headers"], json=phone)
    ).status_code == 204
    body = {
        "title": "Your session changed",
        "body": "Open the app to review your session.",
        "purpose": "SERVICE",
        "destination": "INBOX",
        "users": [uid],
        "audience": "SELECTED",
        "reason": "Session change",
        "request_key": str(uuid4()),
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    }
    return student, author, reviewer, body


async def make(client: Any, body: dict, author: dict, reviewer: dict):
    r = await client.post(BASE, headers=author, json=body)
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    assert (await client.post(BASE, headers=author, json=body)).json()["id"] == cid
    path = BASE + "/" + cid
    assert (await client.post(path + "/approve", headers=author)).status_code == 403
    assert (await client.post(path + "/publish", headers=author)).status_code == 409
    for action, who in (("approve", reviewer), ("publish", author)):
        res = await client.post(path + "/" + action, headers=who)
        assert res.status_code == 200, res.text
    return path


async def test_service_history_read_is_not_open(client: Any, mint_token: Any, monkeypatch: Any):
    student, author, reviewer, body = await setup(client, mint_token)
    headers = student["headers"]
    assert (await client.get(BASE, headers=headers)).status_code == 403
    preview = await client.post(BASE + "/preview", headers=author, json=body)
    assert preview.json()["eligible"] == 1, preview.text
    path = await make(client, body, author, reviewer)
    assert (await client.get(path + "/recipients", headers=headers)).status_code == 403
    assert not (await client.get(INBOX, headers=headers)).json()["items"]
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
    inbox = (await client.get(INBOX, headers=headers)).json()
    row = inbox["items"][0]
    assert row["body"] == body["body"]

    async def report(view):
        res = await client.get(path + "/recipients", headers=reviewer, params={"view": view})
        assert res.status_code == 200, res.text
        return res.json()

    assert (await report("NO_ACTIVITY"))["total"] == 1
    display = INBOX + "/" + row["id"] + "/engagement?action=DISPLAY"
    for _ in range(2):
        assert (await client.post(display, headers=headers)).status_code == 200
    assert (await report("DISPLAY_ONLY"))["total"] == 1
    assert (await report("NO_ACTIVITY"))["total"] == 0
    assert (await report("UNREAD"))["total"] == 1
    assert (await report("NO_OPEN"))["total"] == 1
    assert (await report("OPENED"))["total"] == 0
    assert (
        await client.post(
            INBOX + "/read-all", params={"through": row["created_at"]}, headers=headers
        )
    ).status_code == 204
    assert (await report("READ_ONLY"))["total"] == 1
    url = INBOX + "/" + row["id"] + "/engagement"
    assert (await client.post(url, params={"action": "OPEN"}, headers=author)).status_code == 404
    assert (
        await client.post(url, params={"action": "PUSH_OPEN"}, headers=headers)
    ).status_code == 404
    for _ in range(2):
        res = await client.post(url, params={"action": "OPEN"}, headers=headers)
        assert res.status_code == 200, res.text
    assert (await report("OPENED"))["total"] == 1
    history = (await client.get(BASE, headers=reviewer)).json()
    current = next(c for c in history if c["id"] == path.split("/")[-1])
    assert current["opened"] == 1 and current["taps"] == 0 and current["unconfirmed"] == 0
    async with sessions(_seed_url())() as s, s.begin():
        await s.execute(
            text("UPDATE push_deliveries SET state='SKIPPED' WHERE notification_id=:id"),
            {"id": row["id"]},
        )


async def test_marketing_consent_twice_daily_no_unread_and_cancel(
    client: Any, mint_token: Any, monkeypatch: Any
):
    student, author, reviewer, body = await setup(client, mint_token)
    uid = student["id"]
    headers = student["headers"]
    body.update(purpose="MARKETING", destination="JOBS")
    assert (await client.post(BASE + "/preview", headers=author, json=body)).json()["eligible"] == 0
    prefs = INBOX + "/preferences"
    assert (
        await client.patch(prefs, headers=headers, json={"options": {"marketing": True}})
    ).status_code == 422
    r = await client.patch(
        prefs, headers=headers, json={"options": {"marketing": True, "consent_version": "jobs-v2"}}
    )
    assert r.status_code == 200, r.text
    path = await make(client, body, author, reviewer)
    for action in ("pause", "resume", "cancel"):
        assert (await client.post(path + "/" + action, headers=author)).status_code == 200
    async with sessions(APP_URL)() as s, s.begin():
        for hour in (6, 6, 12, 12):
            await delivery.marketing_page(s, datetime(2031, 2, 8, hour, 0, tzinfo=UTC))
        assert (
            await s.scalar(
                text(
                    "SELECT count(*) FROM notifications WHERE user_id=:u AND "
                    "template_code='PUSH_JOB_SUGGESTION'"
                ),
                {"u": uid},
            )
            == 2
        )
    assert not (await client.get(INBOX, headers=headers)).json()["items"]
    assert (
        await client.patch(prefs, headers=headers, json={"options": {"marketing": False}})
    ).status_code == 200
    assert (await client.post(BASE + "/preview", headers=author, json=body)).json()["eligible"] == 0


def _provider(monkeypatch: Any):
    submitted = []

    class Provider:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, *, json):
            from httpx import Request, Response

            if url == push.PUSH_URL:
                submitted.append(json)
                data = {"status": "ok", "id": "test-receipt"}
            else:
                data = {"test-receipt": {"status": "ok"}}
            return Response(200, json={"data": data}, request=Request("POST", url))

    monkeypatch.setattr(push.httpx, "AsyncClient", Provider)
    monkeypatch.setattr("app.modules.notifications.policy.quiet", lambda *args: False)
    return submitted


async def test_push_tap_and_receipt_are_distinct(client: Any, mint_token: Any, monkeypatch: Any):
    student, author, reviewer, body = await setup(client, mint_token)
    path = await make(client, body, author, reviewer)
    submitted = _provider(monkeypatch)
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
        for _ in range(10):
            if await push.send_one(s) == "EMPTY":
                break
    notice = next(n for n in submitted if n["title"] == body["title"])
    nid = notice["data"]["notificationId"]

    async def report():
        res = await client.get(path + "/recipients", headers=reviewer)
        return res.json()["items"][0]

    assert (await report())["delivery"] == "ACCEPTED"
    async with sessions(_seed_url())() as s, s.begin():
        await s.execute(
            text(
                "UPDATE push_deliveries SET attempted_at=now()-interval '20 "
                "minutes' WHERE notification_id=:id"
            ),
            {"id": nid},
        )
    async with sessions(APP_URL)() as s, s.begin():
        await push.check_receipts(s)
    report_row = await report()
    assert report_row["receipt_at"] and report_row["opened_at"] is None
    assert (
        await client.post(f"{INBOX}/{nid}/engagement?action=PUSH_OPEN", headers=student["headers"])
    ).status_code == 200
    report_row = await report()
    assert report_row["opened_at"] and report_row["push_opened_at"]


async def test_withdraw_after_queue_blocks_accepted_campaign(
    client: Any, mint_token: Any, monkeypatch: Any
):
    monkeypatch.setattr(push.httpx, "AsyncClient", lambda **kw: pytest.fail("no outbound sends"))
    student, author, reviewer, body = await setup(client, mint_token)
    path = await make(client, body, author, reviewer)
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
    res = await client.patch(
        INBOX + "/preferences", headers=student["headers"], json={"push_enabled": False}
    )
    assert res.status_code == 200
    async with sessions(APP_URL)() as s, s.begin():
        assert await push.send_one(s) == "SKIPPED"
    r = await client.get(path + "/recipients?view=EXCLUDED", headers=reviewer)
    assert r.json()["items"][0]["reason"] == "opted_out"


@pytest.mark.parametrize("reason", ["device_changed", "dismissed", "cancelled"])
async def test_pending_campaign_is_closed_after_queue_changes(
    client: Any, mint_token: Any, reason: str
):
    student, author, reviewer, body = await setup(client, mint_token)
    path = await make(client, body, author, reviewer)
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
    if reason == "device_changed":
        async with sessions(APP_URL)() as s, s.begin():
            await s.execute(
                text("UPDATE push_devices SET active=false WHERE user_id=:uid"),
                {"uid": student["id"]},
            )
    elif reason == "cancelled":
        assert (await client.post(path + "/cancel", headers=author)).status_code == 200
    else:
        headers = student["headers"]
        item = (await client.get(INBOX, headers=headers)).json()["items"][0]
        url = f"{INBOX}/{item['id']}/engagement?action=DISMISS"
        assert (await client.post(url, headers=headers)).status_code == 200
        assert not (await client.get(INBOX, headers=headers)).json()["items"]
    async with sessions(APP_URL)() as s, s.begin():
        await push.queue(s)
        await campaigns.release(s)
    r = await client.get(path + "/recipients?view=EXCLUDED", headers=reviewer)
    assert r.json()["items"][0]["reason"] == reason, r.text
    row = next(
        c
        for c in (await client.get(BASE, headers=reviewer)).json()
        if c["id"] == path.split("/")[-1]
    )
    assert row["pending"] == row["opened"] == 0
    assert row["status"] == ("CANCELLED" if reason == "cancelled" else "COMPLETED")


async def test_bulk_push_requires_an_accepted_internal_test(client: Any, mint_token: Any):
    _, author, reviewer, body = await setup(client, mint_token)
    second, _, _, _ = await setup(client, mint_token)
    body["users"].append(str(second["id"]))
    draft = await client.post(BASE, headers=author, json=body)
    path = BASE + "/" + draft.json()["id"]
    assert (await client.post(path + "/approve", headers=reviewer)).status_code == 409
    assert (
        await client.post(path + "/test", headers=author, json={"user_id": body["users"][0]})
    ).status_code == 403
    assert (await client.post(path + "/cancel", headers=author)).status_code == 200


async def test_both_daily_slots_reach_transport_once_and_share_the_manual_limit(
    client: Any, mint_token: Any, monkeypatch: Any
):
    student, author, reviewer, body = await setup(client, mint_token)
    prefs = INBOX + "/preferences"
    headers = student["headers"]
    result = await client.patch(
        prefs,
        headers=headers,
        json={
            "options": {"marketing": True, "consent_version": "jobs-v2", "timezone": "Asia/Kolkata"}
        },
    )
    assert result.status_code == 200
    submitted = _provider(monkeypatch)
    tomorrow = datetime.now(UTC).replace(hour=6, minute=0, second=0, microsecond=0) + timedelta(
        days=1
    )

    class Clock:
        current = tomorrow

        @classmethod
        def now(cls, tz):
            return cls.current

    monkeypatch.setattr(push, "datetime", Clock)
    for hour in (6, 12):
        Clock.current = tomorrow.replace(hour=hour)
        async with sessions(APP_URL)() as s, s.begin():
            for _ in range(2):
                await delivery.marketing_page(s, Clock.current)
            # Postgres still runs on real time. Make just this fixture's intent due.
            await s.execute(
                text("""
                UPDATE notifications SET push_after=now()
                WHERE user_id=:uid AND template_code='PUSH_JOB_SUGGESTION'
            """),
                {"uid": student["id"]},
            )
            await push.queue(s)
            for _ in range(10):
                if await push.send_one(s) == "EMPTY":
                    break
    assert len(submitted) == 2
    assert len({x["data"]["notificationId"] for x in submitted}) == 2
    assert all(x["channelId"] == "optional" and "sound" not in x for x in submitted)
    body.update(
        purpose="MARKETING",
        destination="JOBS",
        expires_at=(tomorrow + timedelta(days=1)).isoformat(),
    )
    path = await make(client, body, author, reviewer)
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
        assert await push.send_one(s) == "SKIPPED"
    report = await client.get(path + "/recipients", headers=reviewer)
    assert report.json()["items"][0]["reason"] == "limit"
    assert len(submitted) == 2
    assert (
        await client.patch(prefs, headers=headers, json={"options": {"marketing": False}})
    ).status_code == 200


async def test_only_verified_recipient_gets_college_invitation(client: Any, mint_token: Any):
    from tests.integration.test_notifications import _dispatch, _event_id
    from tests.integration.test_roster_import import (
        STUDENT,
        _college,
        _committed_and_sent,
        _phone,
        _student,
    )

    college = await _college(client, mint_token)
    number = _phone()
    user = await _student(mint_token, number)
    stranger = await _student(mint_token, _phone())
    await _committed_and_sent(client, college, f"name,phone\nAsha,{number}\n")
    invites = (await client.get(f"{STUDENT}/invitations", headers=user["headers"])).json()
    eid = await _event_id("college.invitation_sent", invites[0]["id"])
    assert await _dispatch(eid) == []
    assert await _dispatch(eid) == []
    inbox = (await client.get(INBOX, headers=user["headers"])).json()
    assert inbox["unread"] == 1
    assert inbox["items"][0]["destination"]["kind"] == "COLLEGE_INVITATIONS"
    assert not (await client.get(INBOX, headers=stranger["headers"])).json()["items"]


async def test_same_service_case_does_not_push_twice(
    client: Any, mint_token: Any, monkeypatch: Any
):
    _, author, reviewer, body = await setup(client, mint_token)
    submitted = _provider(monkeypatch)
    for expected in ("SENT", "SKIPPED"):
        body["request_key"] = str(uuid4())
        path = await make(client, body, author, reviewer)
        async with sessions(APP_URL)() as s, s.begin():
            await campaigns.release(s)
            await push.queue(s)
            assert await push.send_one(s) == expected
    assert len(submitted) == 1
    report = await client.get(path + "/recipients", headers=reviewer)
    assert report.json()["items"][0]["reason"] == "case_limit"
