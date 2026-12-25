"""Exercise the admin workflow, scheduler and provider boundary against PostgreSQL."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.modules.notifications import delivery, library, push, service
from app.settings import get_settings
from tests.conftest import _seed_url, sessions
from tests.integration.test_communications import _provider
from tests.integration.test_communications import setup as audience
from tests.integration.test_notifications import APP_URL, INBOX

pytestmark = pytest.mark.integration
URL = "/api/v1/admin/notification-automations"


async def test_library_lifecycle(client, mint_token, monkeypatch):
    student, author, reviewer, _ = await audience(client, mint_token)
    uid = student["id"]
    assert (await client.get(URL, headers=student["headers"])).status_code == 403
    response = await client.get(URL, headers=author)
    assert response.status_code == 200, response.text
    assert len(response.json()["items"]) >= 240

    async def read(code):
        r = await client.get(URL, headers=author, params={"code": code})
        assert r.status_code == 200, r.text
        return r.json()

    base = await read("discover-01")
    assert len(base["live"]["copies"]) == 9
    code = "custom-" + uuid4().hex

    async def post(action, version, who=author, expected=200, **body):
        route = (
            "review"
            if action in ("approve", "reject")
            else "release"
            if action in ("publish", "pause", "resume")
            else "edit"
        )
        result = await client.post(
            URL + "/" + route,
            headers=who,
            json={"action": action, "code": code, "version": version, **body},
        )
        assert result.status_code == expected, result.text
        return result.json()

    cfg = {**base["live"], "priority": 100, "windows": [0]}
    cfg["copies"]["hi"]["body"] = "अपने अगले अवसर की तलाश करें।"
    await post("save", 0, student["headers"], 403, config=cfg)
    await post("save", 0, expected=422, config={**cfg, "days": []})
    await post("save", 0, config=cfg)
    assert not (await read(code))["live"]
    await post("save", 0, expected=409, config=cfg)
    await post("publish", 1, expected=409)
    await post("approve", 1, expected=403)
    await post("save", 1, reviewer, 403, config=cfg)
    await post("approve", 1, reviewer)
    await post("save", 2, config=cfg)
    await post("publish", 3, expected=409)
    await post("approve", 3, reviewer)
    await post("publish", 4)
    await post("save", 5, config={**cfg, "priority": 95})
    assert (await read(code))["live"] == cfg
    await post("reject", 6, reviewer)
    await post("save", 7, config={**cfg, "priority": 96})
    await post("discard", 8)
    assert not (await read(code))["draft"]
    await post("pause", 9)
    assert (await read(code))["paused"]
    await post("resume", 10)
    assert (await read(code))["version"] == 11
    target = {"user_id": str(uid), "locale": "hi"}
    await post("test", 11, expected=403, target=target)
    monkeypatch.setattr(get_settings(), "notifications_test_user_ids", str(uid))
    await post("test", 11, target=target)
    await post("test", 11, expected=409, target=target)
    async with sessions(APP_URL)() as s:
        assert (
            await s.scalar(
                text(
                    "SELECT body FROM notifications WHERE user_id=:uid "
                    "AND policy->>'automation_test'=:code"
                ),
                {"uid": uid, "code": code},
            )
            == cfg["copies"]["hi"]["body"]
        )
    await post("save", 11, config={**cfg, "ttl": 21})
    await post("approve", 12, reviewer)
    await post("publish", 13)
    detail = await read(code)
    assert [v["revision"] for v in detail["versions"]] == [2, 1]
    assert detail["versions"][1]["config"] == cfg
    async with sessions(APP_URL)() as s:
        templates = await library.current(s)
        moment = datetime.now(UTC).replace(hour=11)
        selected = library.choose(templates, [], [], str(uid), moment, 0, True, False)
        assert selected
        published, signal = selected
        assert (published.code, published.revision) == (code, 2)
        assert published.render("hi", signal)[1] == cfg["copies"]["hi"]["body"]
        assert published.config["ttl"] == 21
    await post("pause", 14)
    async with sessions(APP_URL)() as s:
        assert code not in {t.code for t in await library.current(s)}
    await client.patch(
        INBOX + "/preferences", headers=student["headers"], json={"push_enabled": False}
    )


async def test_worker_respects_pause_and_replacement(client, mint_token, monkeypatch):
    student, _, _, _ = await audience(client, mint_token)
    uid = student["id"]
    res = await client.patch(
        INBOX + "/preferences",
        headers=student["headers"],
        json={"options": {"marketing": True, "consent_version": "jobs-v3", "timezone": "UTC"}},
    )
    assert res.status_code == 200, res.text
    now = datetime.now(UTC).replace(hour=17, minute=0) + timedelta(days=1)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now

    monkeypatch.setattr(push, "datetime", Clock)
    sent = _provider(monkeypatch)
    async with sessions(APP_URL)() as s:
        # A rollback-only session keeps all modifications to the global seed private.
        await delivery.marketing_page(s, now)
        row = (
            await s.execute(
                text("""
          SELECT id,policy,subject,body FROM notifications WHERE user_id=:uid
          AND policy ? 'automation' ORDER BY created_at DESC LIMIT 1
        """),
                {"uid": uid},
            )
        ).one()
        code = row.policy["automation"]
        assert row.policy["revision"] == 1
        await s.execute(
            text("UPDATE notifications SET push_after=now() WHERE user_id=:uid"), {"uid": uid}
        )
        await push.queue(s)
        await s.execute(
            text("UPDATE notification_automations SET paused=true WHERE code=:code"), {"code": code}
        )
        for _ in range(50):
            if await push.send_one(s) == "EMPTY":
                break
        await s.flush()
        assert (
            await s.scalar(
                text("""
          SELECT failure_code FROM push_deliveries WHERE notification_id IN
           (SELECT id FROM notifications WHERE user_id=:uid AND policy->>'automation'=:code)
        """),
                {"uid": uid, "code": code},
            )
            == "stale"
        )
        assert not any(p["data"]["notificationId"] == str(row.id) for p in sent)
        await s.execute(
            text(
                "UPDATE notification_automations SET paused=false,revision=revision+1 "
                "WHERE code=:code"
            ),
            {"code": code},
        )

        assert not await library.valid(s, row, now, now)
    await client.patch(
        INBOX + "/preferences", headers=student["headers"], json={"options": {"marketing": False}}
    )


async def test_a_streak_reminder_needs_the_yes_and_is_not_an_offer(client, mint_token):
    """The one yes covers it, but it keeps its own topic, so it is counted
    apart from the two offers a day."""
    student, _, _, _ = await audience(client, mint_token)
    uid = student["id"]
    now = (datetime.now(UTC) + timedelta(days=1)).replace(hour=14, minute=0)
    async with sessions(_seed_url())() as s, s.begin():
        await s.execute(
            text("""
          INSERT INTO user_streaks(user_id,current_streak,longest_streak,last_active_on)
          VALUES(:uid,3,3,:day) ON CONFLICT(user_id) DO UPDATE SET current_streak=3,
            longest_streak=3,last_active_on=:day
        """),
            {"uid": uid, "day": now.date() - timedelta(days=1)},
        )
    for enabled in (False, True):
        r = await client.patch(
            INBOX + "/preferences",
            headers=student["headers"],
            json={"options": {"marketing": enabled, "consent_version": "jobs-v2"}},
        )
        assert r.status_code == 200, r.text
        async with sessions(APP_URL)() as s:
            await service.daily_reminder_page(s, now=now, limit=10000)
            info = await s.scalar(
                text("""
               SELECT policy FROM notifications WHERE user_id=:uid AND policy->>'topic'='streak'
            """),
                {"uid": uid},
            )
            if enabled:
                assert info["automation"].startswith("streak-")
                assert info["destination"] == "STREAK"
            else:
                assert not info
    await client.patch(
        INBOX + "/preferences", headers=student["headers"], json={"options": {"marketing": False}}
    )
