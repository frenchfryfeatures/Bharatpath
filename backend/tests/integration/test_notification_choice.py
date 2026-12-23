"""What reaches a phone now that there is no settings page (client, 2026-12-23).

Against PostgreSQL, through the routes and the workers' own functions. The
student here has never opened a setting: every default has to be the right one.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.notifications import delivery, repository
from tests.conftest import _seed_url, sessions
from tests.integration.test_communications import setup as with_phone
from tests.integration.test_notifications import APP_URL, INBOX, _dispatch, _event_id, _rows
from tests.integration.test_payments import (
    _catalogue,  # noqa: F401 - autouse: the plans these tests subscribe to
    _requested_debit,
    _settle,
    _with_active_mandate,
)
from tests.integration.test_pipeline import MEET, PIPELINE, _applied, _walk

pytestmark = pytest.mark.integration
PREFS = f"{INBOX}/preferences"
IST = timedelta(hours=5, minutes=30)


@pytest.fixture(autouse=True)
async def _phones_put_away() -> AsyncIterator[None]:
    """`push.queue` takes what waits for any phone, whoever's it is, so a phone
    left on here would be counted by the next file's test."""
    async with sessions(_seed_url())() as session:
        before = list(await session.scalars(text("SELECT id FROM push_devices WHERE active")))
    yield
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE push_devices SET active = false "
                "WHERE active AND id <> ALL(CAST(:before AS uuid[]))"
            ),
            {"before": before},
        )


def _india(day: datetime, hour: int, minute: int = 0) -> datetime:
    """That hour in India on `day`, as the instant it is."""
    return day.replace(hour=hour, minute=minute, second=0, microsecond=0) - IST


async def _booked(client: Any, mint_token: Any, at: datetime) -> tuple[dict[str, Any], str]:
    """A student with a phone, whose interview is booked for `at`."""
    a = await _applied(client, mint_token)
    phone = {"token": f"ExpoPushToken[{a['id'].replace('-', '')}]", "platform": "android"}
    registered = await client.post(
        f"{INBOX}/devices", headers=a["candidate"]["headers"], json=phone
    )
    assert registered.status_code == 204, registered.text
    await _walk(client, a, "SHORTLISTED", "INTERVIEW")
    booked = await client.put(
        f"{PIPELINE}/{a['id']}/interview",
        json={"interview_at": at.isoformat(), "meeting_url": MEET},
        headers=a["employer"]["headers"],
    )
    assert booked.status_code == 200, booked.text
    event_id = await _event_id("applications.interview_scheduled", a["id"])
    await _dispatch(event_id)
    return a, str(event_id)


async def _would_send(row: dict[str, Any], now: datetime) -> str | None:
    """What the last check before a phone says at `now`: None is send."""
    async with sessions(APP_URL)() as session, session.begin():
        notice = await repository.get_notification(session, notification_id=row["id"])
        device = (
            await session.execute(
                text("SELECT id, foreground_at FROM push_devices WHERE user_id = :u AND active"),
                {"u": row["user_id"]},
            )
        ).one()
        return await delivery.check_push(session, notice, device, now)


# --- interviews ---------------------------------------------------------------------------
async def test_a_booked_interview_rings_an_hour_before_without_being_asked_for(
    client: Any, mint_token: Any
) -> None:
    at = _india(datetime.now(UTC) + timedelta(days=3), 15)
    _, event_id = await _booked(client, mint_token, at)
    [alarm] = await _rows(source_event_id=event_id, template_code="PUSH_INTERVIEW_ALARM")
    assert alarm["push_after"] == at - timedelta(hours=1)
    assert await _would_send(alarm, at - timedelta(minutes=59)) is None


async def test_an_early_interview_is_told_at_night_and_a_later_one_in_the_morning(
    client: Any, mint_token: Any
) -> None:
    """Booked in the evening. Waiting for 9 am would tell a student about an
    8 am interview after it began."""
    tomorrow = datetime.now(UTC) + timedelta(days=1)
    for hour, said in ((8, None), (15, "defer")):
        _, event_id = await _booked(client, mint_token, _india(tomorrow, hour))
        [notice] = await _rows(source_event_id=event_id, template_code="IN_APP_INTERVIEW_BOOKED")
        assert await _would_send(notice, _india(tomorrow, 1)) == said, hour


# --- the one yes --------------------------------------------------------------------------
async def test_the_switch_does_what_it_says_both_ways(client: Any, mint_token: Any) -> None:
    """A yes undoes an older "no reminders", and the "alerts off" an older app
    saved for the whole account: a switch that shows on has to deliver. Off
    stops the reminders in the Notifications list too, and nothing else."""
    student, *_ = await with_phone(client, mint_token)
    headers = student["headers"]
    off = {"nudges_enabled": False, "push_enabled": False}
    before = await client.patch(PREFS, headers=headers, json=off)
    assert {name: before.json()[name] for name in off} == off
    # The clock's name as Chrome gives it in India.
    said = {"marketing": True, "consent_version": "jobs-v2", "timezone": "Asia/Calcutta"}
    yes = await client.patch(PREFS, headers=headers, json={"options": said})
    assert yes.status_code == 200, yes.text
    assert yes.json()["options"] == said
    assert (yes.json()["nudges_enabled"], yes.json()["push_enabled"]) == (True, True)

    no = await client.patch(PREFS, headers=headers, json={"options": {"marketing": False}})
    assert no.json()["options"]["marketing"] is False
    assert no.json()["nudges_enabled"] is False, "the switch says reminders"
    assert no.json()["push_enabled"] is True, "taking back offers must not silence interviews"
    async with sessions(_seed_url())() as session:
        history = await session.scalar(
            text("SELECT consent_history FROM notification_preferences WHERE user_id = :u"),
            {"u": student["id"]},
        )
    assert [(h["allowed"], h["version"]) for h in history] == [
        (True, "jobs-v2"),
        (False, "jobs-v2"),
    ]


# --- a renewal that failed ----------------------------------------------------------------
async def _failed_debit(client: Any, me: dict[str, Any], code: str) -> dict[str, Any]:
    payment_id, debit_at = await _requested_debit(me, me["end"] - timedelta(hours=48))
    outcome = await _settle(
        client, payment_id, event="payment.failed", failure_code=code, now=debit_at
    )
    assert outcome == "APPLIED"
    async with sessions(_seed_url())() as session:
        payload = await session.scalar(
            text(
                "SELECT payload FROM outbox WHERE event_type = 'billing.payment_failed' "
                "AND aggregate_id = :p"
            ),
            {"p": payment_id},
        )
    return dict(payload)


async def test_a_failed_renewal_says_when_access_ends(client: Any, mint_token: Any) -> None:
    """Without it the phone rule had nothing to compare, so a renewal that
    failed the day before access ended rang nobody."""
    me = await _with_active_mandate(client, mint_token)
    payload = await _failed_debit(client, me, "INSUFFICIENT_FUNDS")
    assert datetime.fromisoformat(payload["access_until"]) == me["end"]


async def test_a_lost_mandate_is_told_once(client: Any, mint_token: Any) -> None:
    """`fell_back_to_manual` already rings with the date. Two rings for one
    failure would be the same news twice."""
    me = await _with_active_mandate(client, mint_token)
    payload = await _failed_debit(client, me, "MANDATE_REVOKED")
    assert payload.get("access_until") is None
    async with sessions(_seed_url())() as session:
        told = await session.scalar(
            text(
                "SELECT payload->>'access_until' FROM outbox WHERE "
                "event_type = 'subscriptions.fell_back_to_manual' AND aggregate_id = :s"
            ),
            {"s": str(me["subscription_id"])},
        )
    assert datetime.fromisoformat(told) == me["end"]
