"""Offline feedback, localized campaigns and attribution against real PostgreSQL."""

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from pydantic import SecretStr
from sqlalchemy import text

from app.modules.notifications import campaigns, delivery, feedback, outcomes, push, service
from app.modules.notifications.providers import StubEmailProvider
from app.settings import get_settings
from tests.conftest import _seed_url, sessions
from tests.integration.test_communications import BASE, _provider, make
from tests.integration.test_communications import setup as create_audience
from tests.integration.test_notifications import (
    APP_URL,
    INBOX,
    _dispatch,
    _give_email,
    _proposal,
    _rows,
    _send,
)
from tests.integration.test_pipeline import _applied
from tests.integration.test_saved_jobs import _employer, _job, _saved_url

pytestmark = pytest.mark.integration


async def consent(client, headers, enabled):
    r = await client.patch(
        INBOX + "/preferences",
        headers=headers,
        json={"locale": "hi", "options": {"marketing": enabled, "consent_version": "jobs-v2"}},
    )
    assert r.status_code == 200, r.text


async def test_translated_marketing_and_confirmed_conversion(client, mint_token, monkeypatch):
    student, author, reviewer, body = await create_audience(client, mint_token)
    headers = student["headers"]
    await consent(client, headers, True)
    body.update(purpose="MARKETING", destination="JOBS")
    preview = BASE + "/preview"
    assert (await client.post(preview, headers=author, json=body)).json()["fallback"] == 1
    hi = {"title": "नई नौकरियाँ", "body": "अपनी पसंद की नौकरियाँ देखें।"}
    for bad in ({"hi": dict(hi, body="https://example.test")}, {"en": hi}, {"xx": hi}):
        assert (
            await client.post(preview, headers=author, json=dict(body, translations=bad))
        ).status_code == 422
    body.update(translations={"hi": hi})
    assert (await client.post(preview, headers=author, json=body)).json()["fallback"] == 0
    path = await make(client, body, author, reviewer)
    employer = await _employer(client, mint_token)
    role = await _job(client, employer, title=f"Marketing {uuid4().hex[:8]}")
    submitted = _provider(monkeypatch)
    monkeypatch.setattr(delivery.policy, "local_time", lambda now, opts: now.replace(hour=11))
    uid = student["id"]
    async with sessions(APP_URL)() as s, s.begin():
        await campaigns.release(s)
        await push.queue(s)
        for _ in range(10):
            if await push.send_one(s) == "EMPTY":
                break
        await outcomes.record(s, uid, "save", job=uuid4())
    notice = next(n for n in submitted if n["title"] == hi["title"])
    assert notice["body"] == hi["body"]
    nid = notice["data"]["notificationId"]
    assert (
        await client.post(f"{INBOX}/{nid}/engagement?action=PUSH_OPEN", headers=headers)
    ).status_code == 200

    async def report(view):
        r = await client.get(path + "/recipients", headers=reviewer, params={"view": view})
        assert r.status_code == 200, r.text
        return r.json()

    assert (await report("TAP_WITHOUT_ACTION"))["total"] == 1
    saved = await client.put(_saved_url(role), headers=headers)
    assert saved.status_code == 200, saved.text
    at = datetime.fromisoformat(saved.json()["saved_at"])
    assert (await report("CONVERTED"))["total"] == 1
    async with sessions(APP_URL)() as s, s.begin():
        await outcomes.record(s, uid, "lesson")
        await outcomes.record(s, uid, "apply", job=uuid4(), at=at + timedelta(hours=49))
        await outcomes.record(s, uid, "save", job=uuid4(), at=at + timedelta(seconds=1))
    converted = (await report("CONVERTED"))["items"][0]["conversions"]
    assert list(converted) == ["save"] and datetime.fromisoformat(converted["save"]) == at
    assert (await report("TAP_WITHOUT_ACTION"))["total"] == 0
    url = BASE + "/outcomes"
    assert (await client.get(url, headers=headers)).status_code == 403
    result = await client.get(url, headers=reviewer)
    assert result.status_code == 200, result.text
    route = next(
        r
        for r in result.json()["routes"]
        if r["source"] == "Admin" and r["destination"] == "JOBS" and r["language"] == "hi"
    )
    assert route["taps"] >= route["converted"] >= route["people"] >= 1 and route["saves"] >= 1
    history = (await client.get(BASE, headers=reviewer)).json()
    campaign = next(c for c in history if c["id"] == path.split("/")[-1])
    assert campaign["converted"] == campaign["saves"] == 1 and campaign["translations"]["hi"] == hi
    assert campaign["languages"][0]["copy_locale"] == "hi"
    assert campaign["languages"][0]["converted"] == 1
    await consent(client, headers, False)
    after = (await client.get(url, headers=reviewer)).json()
    assert any(r["language"] == "hi" and r["withdrawals"] for r in after["routes"])


async def test_holdout_no_push_organic_outcome(client, mint_token, monkeypatch):
    student, author, _, body = await create_audience(client, mint_token)
    await consent(client, student["headers"], True)
    monkeypatch.setattr(get_settings(), "notifications_holdout_percent", 10)
    assert outcomes.held_out(UUID(int=9)) and not outcomes.held_out(UUID(int=10))
    monkeypatch.setattr(outcomes, "held_out", lambda uid: True)
    body.update(purpose="MARKETING", destination="JOBS")
    assert (await client.post(BASE + "/preview", headers=author, json=body)).json()["eligible"] == 0
    then = (datetime.now(UTC) - timedelta(days=4)).replace(hour=6, minute=0)
    async with sessions(APP_URL)() as s, s.begin():
        await delivery.marketing_page(s, then)
        await delivery.marketing_page(s, then)
        await outcomes.record(s, student["id"], "lesson", at=then + timedelta(hours=1))
        counts = await outcomes.summary(s, 28)
    (row,) = await _rows(user_id=student["id"], template_code="PUSH_JOB_SUGGESTION")
    assert row["failure_code"] == "holdout" and row["state"] == "SKIPPED" and not row["push_after"]
    assert row["experiment_action_at"]
    assert any(c["arm"] == "holdout" and c["acted"] for c in counts["cohorts"])
    await consent(client, student["headers"], False)


@pytest.mark.parametrize("block", ["Permanent", "Complaint"])
async def test_ses_bounces_idempotent_and_address_scoped(client, mint_token, monkeypatch, block):
    a = await _applied(client, mint_token)
    uid = a["candidate"]["id"]
    email = await _give_email(uid)
    provider = StubEmailProvider(name="ses")
    monkeypatch.setattr(service, "get_email_provider", lambda: provider)
    cfg = SimpleNamespace(
        notifications_feedback_secret=SecretStr("k" * 32),
        notifications_feedback_topic_arn="test-topic",
        notifications_ses_configuration_set="bp",
    )
    monkeypatch.setattr(feedback, "get_settings", lambda: cfg)
    assert await _send(await _dispatch(await _proposal(a))) == ["SENT"]

    def event(kind, address=email, topic="test-topic"):
        mail = {
            "messageId": "stub-email-1",
            "destination": [address],
            "tags": {"ses:configuration-set": ["bp"]},
        }
        if kind == "Complaint":
            detail = {
                "eventType": kind,
                "complaint": {"complainedRecipients": [{"emailAddress": address}]},
            }
        elif kind == "Delivery":
            detail = {"eventType": kind, "delivery": {"recipients": [address]}}
        else:
            detail = {
                "eventType": "Bounce",
                "bounce": {"bounceType": kind, "bouncedRecipients": [{"emailAddress": address}]},
            }
        return json.dumps(
            {
                "Type": "Notification",
                "TopicArn": topic,
                "Message": json.dumps(dict(detail, mail=mail)),
            }
        )

    key = feedback.address_key(email.upper())
    assert key and key != email and key == feedback.address_key(email)
    async with sessions(APP_URL)() as s, s.begin():
        for invalid in (event(block, topic="wrong"), event(block, address="other@example.test")):
            with pytest.raises(ValueError):
                await feedback.apply_feedback(s, invalid)
        assert await feedback.apply_feedback(s, event("Delivery")) == "DELIVERY"
        assert await feedback.apply_feedback(s, event("Transient")) == "TRANSIENT"
        assert not await feedback.blocked(s, key)

    class Queue:
        def __init__(self):
            self.acked = []

        def receive_message(self, **kw):
            if self.acked:
                return {}
            return {
                "Messages": [
                    {"Body": body, "ReceiptHandle": str(i)}
                    for i, body in enumerate(
                        [event(block), event(block), event("Delivery"), "invalid"]
                    )
                ]
            }

        def delete_message(self, **kw):
            self.acked.append(kw["ReceiptHandle"])

    q = Queue()
    monkeypatch.setattr(feedback, "get_session_factory", lambda: sessions(APP_URL))
    assert await feedback.drain(q, "local") == {block.upper(): 1, "duplicate": 2, "retry": 1}
    assert q.acked == ["0", "1", "2"]
    assert await _send(await _dispatch(await _proposal(a))) == ["SKIPPED"]
    assert len(provider.sent) == 1
    await _give_email(uid)
    assert await _send(await _dispatch(await _proposal(a))) == ["SENT"]
    assert len(provider.sent) == 2


async def test_job_scoping_latest_touch_and_analytics_rollback(client, mint_token, monkeypatch):
    student, _, _, _ = await create_audience(client, mint_token)
    uid = student["id"]
    job, other = uuid4(), uuid4()
    now = datetime.now(UTC)
    async with sessions(_seed_url())() as s, s.begin():
        for i, role in enumerate([job, job, other]):
            await s.execute(
                text("""
                INSERT INTO notifications (id,user_id,channel,category,template_code,locale,
                    templates_version,body,state,dedupe_key,sent_at,push_opened_at,policy)
                VALUES (gen_random_uuid(),:uid,'PUSH','NUDGE','PUSH_JOB_SUGGESTION',
                    'en','test','Job','DELIVERED',
                    :unique,:at,:at,CAST(:policy AS jsonb))
            """),
                {
                    "uid": uid,
                    "at": now - timedelta(hours=3 - i),
                    "unique": str(uuid4()),
                    "policy": json.dumps(
                        {"topic": "marketing", "destination": "JOB", "job": str(role)}
                    ),
                },
            )
    async with sessions(APP_URL)() as s, s.begin():
        await outcomes.record(s, uid, "apply", job=job, at=now)

        async def faulty(session, params):
            await session.execute(text("SELECT 1 / 0"))

        monkeypatch.setattr(outcomes, "_attribute", faulty)
        await outcomes.record(s, uid, "save", job=job)
        assert await s.scalar(text("SELECT 1")) == 1
    touches = sorted(
        await _rows(user_id=uid, template_code="PUSH_JOB_SUGGESTION"),
        key=lambda r: r["push_opened_at"],
    )
    assert [list(t["conversions"]) for t in touches] == [[], ["apply"], []]
