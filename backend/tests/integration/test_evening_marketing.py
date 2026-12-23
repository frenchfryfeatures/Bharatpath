"""Real PostgreSQL, synthetic students and an offline Expo transport."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.core.db import set_transaction_user
from app.modules.notifications import delivery, marketing, policy, push, service
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_communications import _provider
from tests.integration.test_communications import setup as create_student
from tests.integration.test_course_lessons import COURSES, _buyer, _course, _youtube_lesson
from tests.integration.test_notifications import APP_URL, INBOX
from tests.integration.test_saved_jobs import _employer, _job, _saved_url

pytestmark = pytest.mark.integration


async def test_expanded_evening_delivery_and_recheck(client, mint_token, monkeypatch):
    student, author, reviewer, draft = await create_student(client, mint_token)
    uid = student["id"]
    headers = student["headers"]
    prefs = INBOX + "/preferences"

    async def update(**values):
        res = await client.patch(prefs, headers=headers, json={"options": values})
        assert res.status_code == 200, res.text

    await update(marketing=True, consent_version="jobs-v2")
    await update(marketing=True, consent_version="jobs-v3", timezone="UTC", quiet_start=24)
    async with sessions(_seed_url())() as s:
        token = await s.scalar(text("SELECT token FROM push_devices WHERE user_id=:u"), {"u": uid})
        history = await s.scalar(
            text("SELECT consent_history FROM notification_preferences WHERE user_id=:u"),
            {"u": uid},
        )
    assert [h["version"] for h in history] == ["jobs-v2", "jobs-v3"]

    class Clock(datetime):
        current = datetime.now(UTC) + timedelta(days=1)

        @classmethod
        def now(cls, tz=None):
            return cls.current

    monkeypatch.setattr(push, "datetime", Clock)
    monkeypatch.setattr(service, "datetime", Clock)
    original_quiet = policy.quiet
    sent = _provider(monkeypatch)
    monkeypatch.setattr(policy, "quiet", original_quiet)

    async def sweep(hour, minute=0):
        Clock.current = Clock.current.replace(hour=hour, minute=minute, second=0, microsecond=0)
        async with sessions(APP_URL)() as s, s.begin():
            await delivery.marketing_page(s, Clock.current)
            await delivery.marketing_page(s, Clock.current)
            await s.execute(
                text(
                    "UPDATE notifications SET push_after=now() WHERE user_id=:u AND channel='PUSH'"
                ),
                {"u": uid},
            )
            await push.queue(s)

    async def drain():
        async with sessions(APP_URL)() as s, s.begin():
            for _ in range(15):
                if await push.send_one(s) == "EMPTY":
                    break

    async def foreground():
        response = await client.post(
            INBOX + "/devices/foreground", headers=headers, json={"token": token}
        )
        assert response.status_code == 204, response.text

    try:
        for hour in [11, 17, 19]:
            await sweep(hour)
            await drain()
        assert len(sent) == 3
        await sweep(21)
        await drain()
        assert len(sent) == 3
        await foreground()
        await sweep(21, 5)
        Clock.current += timedelta(minutes=16)
        await drain()
        assert len(sent) == 3, "no send if the phone was active only at scheduling"
        await update(quiet_start=22)
        await sweep(23)
        await foreground()
        await drain()
        assert len(sent) == 3
        await update(quiet_start=24)
        Clock.current = Clock.current.replace(minute=45)
        await foreground()
        await sweep(23, 45)
        await drain()
        assert len(sent) == 4
        assert len({p["data"]["notificationId"] for p in sent}) == 4
        assert all("sound" not in p for p in sent)
        assert datetime.fromtimestamp(sent[-1]["expiration"], UTC).hour == 0

        # Staff can send after the second acceptance too, with the same spacing.
        from app.modules.notifications import campaigns
        from tests.integration.test_communications import make

        Clock.current += timedelta(days=1)
        for hour in [11, 17]:
            await sweep(hour)
            await drain()
        accepted = len(sent)
        assert accepted == 6
        library = await client.get("/api/v1/admin/notification-automations", headers=reviewer)
        assert library.status_code == 200, library.text
        by_code = {item["code"]: item for item in library.json()["items"]}
        async with sessions(APP_URL)() as s:
            codes = (
                (
                    await s.execute(
                        text("""
                SELECT n.policy->>'automation' FROM notifications n
                WHERE n.user_id=:uid AND n.policy->>'topic'='marketing'
                AND EXISTS(SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id
                  AND d.ticket_id IS NOT NULL)
            """),
                        {"uid": uid},
                    )
                )
                .scalars()
                .all()
            )
        assert len(set(codes)) == 6
        assert all(by_code[code]["accepted"] >= 1 for code in codes)
        draft.update(
            purpose="MARKETING",
            destination="JOBS",
            expires_at=(Clock.current + timedelta(days=1)).isoformat(),
        )
        path = await make(client, draft, author, reviewer)
        Clock.current = Clock.current.replace(hour=20)
        async with sessions(APP_URL)() as s, s.begin():
            await campaigns.release(s)
            await push.queue(s)
        await drain()
        assert len(sent) == accepted + 1
        assert sent[-1]["title"] == draft["title"]
        report = await client.get(path + "/recipients", headers=reviewer)
        assert report.json()["items"][0]["delivery"] == "ACCEPTED"
    finally:
        await update(marketing=False)


async def test_course_reminder_disappears_when_done(client, mint_token):
    staff = await _staff(mint_token)
    cid, code = await _course(active=True)
    lesson = await _youtube_lesson(client, staff, code, duration=600)
    student = await _buyer(client, mint_token, cid)
    uid = student["id"]
    path = f"{COURSES}/{cid}/lessons/{lesson['id']}/progress"
    res = await client.post(path, headers=student["headers"], json={"position_seconds": 100})
    assert res.status_code == 200, res.text
    async with sessions(_seed_url())() as s, s.begin():
        await s.execute(
            text(
                "UPDATE course_lesson_progress SET first_opened_at=now()-interval '3 hours' "
                "WHERE user_id=:u"
            ),
            {"u": uid},
        )

    async def choices():
        now = datetime.now(UTC)
        async with sessions(APP_URL)() as s, s.begin():
            await set_transaction_user(s, uid)
            return await marketing.opportunities(s, uid, now, now)

    course = next(c for c in await choices() if c.kind == "lastLesson")
    assert str(course.target) == str(cid)
    done = await client.post(path, headers=student["headers"], json={"position_seconds": 600})
    assert done.json()["course_completed"]
    assert not any(c.target == course.target for c in await choices())


async def test_saved_job_selected_and_revalidated(client, mint_token):
    student, _, _, _ = await create_student(client, mint_token)
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, title=f"Marketing role {uuid4().hex[:6]}")
    uid = student["id"]
    url = _saved_url(job)
    assert (await client.put(url, headers=student["headers"])).status_code == 200
    now = datetime.now(UTC)
    async with sessions(APP_URL)() as s, s.begin():
        await set_transaction_user(s, uid)
        match = next(
            x
            for x in await marketing.opportunities(s, uid, now, now)
            if str(x.target) == str(job["id"])
        )
        assert match.kind == "saved" and match.title and match.company
        info = {"variant": match.kind, "job": str(match.target)}
        assert await marketing.valid(s, uid, info, now, now, "en", *match.render("en"))
    await client.delete(url, headers=student["headers"])
    async with sessions(APP_URL)() as s, s.begin():
        await set_transaction_user(s, uid)
        assert not await marketing.valid(s, uid, info, now, now, "en", *match.render("en"))


async def test_mock_reminder_only_for_resumable_session(client, mint_token, monkeypatch):
    from app.core import storage
    from app.modules.interview import service as interview
    from tests.integration import test_interview as flow

    async with sessions(_seed_url())() as s, s.begin():
        await interview.sync_catalogue(s)
    fake = flow.FakeS3()
    for name in ("head_object", "read_head_bytes", "delete_object", "presign_put"):
        monkeypatch.setattr(storage, name, getattr(fake, name))
    me = await flow._paying(client, mint_token)
    await flow._checked(client, me, fake)
    await flow._buy(client, me)
    session_id = (await client.post(f"{flow.BASE}/sessions", headers=me["headers"])).json()["id"]

    async def matching():
        now = datetime.now(UTC) + timedelta(hours=3)
        async with sessions(APP_URL)() as s, s.begin():
            await set_transaction_user(s, me["id"])
            choices = await marketing.opportunities(s, me["id"], now, now)
            return [x for x in choices if x.kind == "resumeMock"]

    assert not await matching()
    await flow._record_all(client, fake, me, session_id)
    (reminder,) = await matching()
    assert str(reminder.target) == session_id
    done = await client.post(f"{flow.BASE}/sessions/{session_id}/complete", headers=me["headers"])
    assert done.status_code == 200, done.text
    assert not await matching()


async def test_preferred_role_and_real_missed_deadline(client, mint_token):
    from tests.integration.test_candidate_marketplace import _candidate
    from tests.integration.test_job_preferences import PREFS, _draft, _mark_complete

    student = await _candidate(mint_token)
    await _draft(client, student, key_skills=["SQL"])
    await _mark_complete(student)
    title = "Analyst " + uuid4().hex[:6]
    saved = await client.put(PREFS, json={"preferred_roles": [title]}, headers=student["headers"])
    assert saved.status_code == 200, saved.text
    employer = await _employer(client, mint_token)
    closes = datetime.now(UTC).date() + timedelta(days=1)
    expiring = await _job(
        client,
        employer,
        title="Senior analyst",
        details={"application": {"deadline": closes.isoformat()}},
    )
    assert (await client.put(_saved_url(expiring), headers=student["headers"])).status_code == 200
    match = await _job(client, employer, title=title)
    uid = student["id"]

    async def at(now):
        async with sessions(APP_URL)() as s, s.begin():
            await set_transaction_user(s, uid)
            return {str(r.target): r.kind for r in await marketing.opportunities(s, uid, now, now)}

    now = datetime.now(UTC)
    before = await at(now)
    assert before[str(expiring["id"])] == "closing"
    assert before[str(match["id"])] == "fresh"
    later = await at(now + timedelta(days=2))
    assert str(expiring["id"]) not in later
    assert later[str(match["id"])] == "alternative"
    assert str(match["id"]) not in await at(now + timedelta(days=4))
