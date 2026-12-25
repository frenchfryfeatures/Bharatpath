"""The weekly course reminders, end to end against the real database (2026-12-22).

Each test simulates its own days by passing `now`, and looks at one person: the
sweep's page starts just below them and holds one. The rules, in the order they
bite somebody holding a phone:

* three reasons to remind (stopped part way, did not finish paying, only
  looked), each after its own wait;
* one reminder a day at most, the one that matters most, and the others are not
  used up by waiting;
* a week between reminders, four in one quiet spell, and doing anything at all
  starts a new spell;
* buying, finishing, losing access, a closed account or an opt-out ends it.

The inbox is where everybody gets them. On a phone they are one of the optional
alerts, so _On a phone_ below holds them to the same yes, the same daily room
and the same last look before sending as a job suggestion.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select

from app.core.db import set_transaction_user
from app.core.entitlements import has_active_college_seat, has_active_subscription
from app.modules.notifications import delivery, marketing, push, service
from app.modules.notifications.domain import DEFAULT_COURSE_NUDGE_RULES, IST
from app.modules.notifications.models import Notification, PushDevice
from app.tasks.course_nudges import sweep
from tests.conftest import config_row, sessions
from tests.integration.test_assessment_schema import APP_URL, _Course, _run, _user
from tests.integration.test_college import _allocate, _code, _college, _lapse, _link
from tests.integration.test_communications import _provider
from tests.integration.test_course_assessments_authoring import _all
from tests.integration.test_course_lessons import COURSES
from tests.integration.test_payments import _candidate

pytestmark = pytest.mark.integration

#: Midday in India today, inside sending hours whatever time the suite runs.
NOON = datetime.now(IST).replace(hour=12, minute=0, second=0, microsecond=0).astimezone(UTC)
CONFIG = "notifications.course_nudges"


def _day(days: float) -> datetime:
    return NOON + timedelta(days=days)


# ---------------------------------------------------------------------------
# Seeding (the funnel tests reuse these)
# ---------------------------------------------------------------------------
class _Sale(_Course):
    """A course on sale with four playable videos."""

    def __init__(self, title: str = "Spoken English") -> None:
        super().__init__()
        self.title = title
        self.ids: list[uuid.UUID] = []

    async def on_sale(self, *, videos: bool = True, active: bool = True) -> _Sale:
        if videos:
            await self.build()
        await self.version(active=active)
        return self

    async def version(self, *, active: bool = True) -> uuid.UUID:
        course_id = uuid.uuid4()
        self.ids.append(course_id)
        await _run(
            "INSERT INTO courses (id, code, title, price_minor, contribution_points, active, "
            "version) VALUES (:i, :c, :t, 49900, 30, :a, :v)",
            i=str(course_id),
            c=self.code,
            t=self.title,
            a=active,
            v=len(self.ids),
        )
        return course_id

    @property
    def videos(self) -> list[uuid.UUID]:
        return [video for module in self.lessons for video in module]


async def _member(*, subscribed: bool = True) -> uuid.UUID:
    """A candidate paying for years either side of today, so a test may
    simulate any week it likes."""
    user_id = await _user()
    if subscribed:
        plan_id = str(uuid.uuid4())
        await _run(
            "INSERT INTO plans (id, audience, code, period, price_minor, entitlements, active, "
            "version) VALUES (:p, 'CANDIDATE', :c, 'MONTHLY', 49900, '{}'::jsonb, true, 1)",
            p=plan_id,
            c=f"TEST_{uuid.uuid4().hex[:16]}",
        )
        await _run(
            "INSERT INTO subscriptions (id, subscriber_type, subscriber_id, plan_id, state, "
            "current_period_start, current_period_end, renews_automatically) VALUES "
            "(gen_random_uuid(), 'USER', :u, :p, 'ACTIVE', :s, :e, false)",
            u=str(user_id),
            p=plan_id,
            s=_day(-900),
            e=_day(900),
        )
    return user_id


async def _checkout(
    user_id: uuid.UUID, course: _Sale, *, status: str, at: datetime, version: int = -1
) -> uuid.UUID:
    payment_id = uuid.uuid4()
    await _run(
        "INSERT INTO payments (id, user_id, provider, provider_ref, amount_minor, currency, "
        "status, purpose, item_code, item_id, created_at) VALUES (:i, :u, 'stub', :r, 49900, "
        "'INR', 'PENDING', 'COURSE', :c, :item, :at)",
        i=str(payment_id),
        u=str(user_id),
        r=f"test-{payment_id}",
        c=course.code,
        item=str(course.ids[version]),
        at=at,
    )
    if status != "PENDING":
        await _run(
            "UPDATE payments SET status = CAST(:s AS varchar), signature_verified_at = "
            "CASE WHEN :s = 'SUCCEEDED' THEN CAST(:at AS timestamptz) END WHERE id = :i",
            i=str(payment_id),
            s=status,
            at=at,
        )
    return payment_id


async def _buy(user_id: uuid.UUID, course: _Sale, *, at: datetime, version: int = -1) -> None:
    payment_id = await _checkout(user_id, course, status="SUCCEEDED", at=at, version=version)
    await _run(
        "INSERT INTO course_purchases (id, user_id, course_id, payment_id, purchased_at) "
        "VALUES (gen_random_uuid(), :u, :c, :p, :at)",
        u=str(user_id),
        c=str(course.ids[version]),
        p=str(payment_id),
        at=at,
    )


async def _watched(
    user_id: uuid.UUID, video: uuid.UUID, *, at: datetime, done: bool = False
) -> None:
    await _run(
        "INSERT INTO course_lesson_progress (user_id, lesson_id, position_seconds, "
        "furthest_seconds, completed_at, updated_at) VALUES (:u, :l, 60, 600, "
        "CASE WHEN :d THEN CAST(:at AS timestamptz) END, :at) ON CONFLICT (user_id, lesson_id) "
        "DO UPDATE SET updated_at = :at",
        u=str(user_id),
        l=str(video),
        d=done,
        at=at,
    )


async def _view(user_id: uuid.UUID, course: _Sale, *, at: datetime) -> None:
    await _run(
        "INSERT INTO course_views (user_id, course_code, first_viewed_at, last_viewed_at) "
        "VALUES (:u, :c, :at, :at) ON CONFLICT (user_id, course_code) "
        "DO UPDATE SET last_viewed_at = :at",
        u=str(user_id),
        c=course.code,
        at=at,
    )


async def _nudge(user_id: uuid.UUID, now: datetime) -> service.NudgePage:
    async with sessions(APP_URL)() as session, session.begin():
        return await service.course_nudge_page(
            session, now=now, after_id=uuid.UUID(int=user_id.int - 1), limit=1
        )


async def _claims(user_id: uuid.UUID) -> list[tuple[str, str, int]]:
    """`(course code, kind, sequence)` of every reminder, in the order sent."""
    rows = await _all(
        "SELECT course_code, kind, sequence FROM course_nudges WHERE user_id = :u "
        "ORDER BY created_at, sequence",
        u=str(user_id),
    )
    return [(row["course_code"], row["kind"], row["sequence"]) for row in rows]


async def _kinds(user_id: uuid.UUID) -> list[tuple[str, int]]:
    return [(kind, sequence) for _, kind, sequence in await _claims(user_id)]


async def _messages(user_id: uuid.UUID) -> list[dict[str, Any]]:
    return await _all(
        "SELECT template_code, channel, category, state, body, target_id FROM notifications "
        "WHERE user_id = :u ORDER BY created_at",
        u=str(user_id),
    )


async def _idle_buyer(*, days: float = 7) -> tuple[uuid.UUID, _Sale]:
    """Bought a month ago, watched one of four videos `days` ago, nothing since."""
    course = await _Sale().on_sale()
    user_id = await _member()
    await _buy(user_id, course, at=_day(-30))
    await _watched(user_id, course.videos[0], at=_day(-days), done=True)
    return user_id, course


# ===========================================================================
# The three reasons
# ===========================================================================
async def test_a_buyer_idle_seven_days_gets_continue() -> None:
    user_id, course = await _idle_buyer()
    await _nudge(user_id, NOON - timedelta(seconds=1))
    assert await _claims(user_id) == [], "a second early"
    page = await _nudge(user_id, NOON)
    assert (page.examined, page.nudged, page.outgoing) == (1, 1, [])
    assert await _claims(user_id) == [(course.code, "COURSE_CONTINUE", 1)]
    assert await _messages(user_id) == [
        {
            "template_code": "IN_APP_COURSE_CONTINUE",
            "channel": "IN_APP",
            "category": "NUDGE",
            "state": "DELIVERED",
            "body": "Pick up where you left off in Spoken English.",
            "target_id": course.ids[0],
        }
    ]


async def test_a_buyer_who_never_opened_gets_continue_from_purchase() -> None:
    course = await _Sale().on_sale()
    user_id = await _member()
    await _buy(user_id, course, at=_day(-7))
    await _nudge(user_id, NOON - timedelta(seconds=1))
    assert await _claims(user_id) == []
    await _nudge(user_id, NOON)
    assert await _kinds(user_id) == [("COURSE_CONTINUE", 1)]


async def test_an_assessment_attempt_is_activity() -> None:
    user_id, course = await _idle_buyer(days=20)
    for video in course.videos:
        await _watched(user_id, video, at=_day(-20), done=True)
    assessment_id = await course.assessment()
    await _run(
        "INSERT INTO course_assessment_attempts (id, user_id, assessment_id, version_id, number, "
        "pass_percent, started_at) SELECT gen_random_uuid(), :u, :a, id, 1, 70, :at "
        "FROM course_assessment_versions WHERE assessment_id = :a",
        u=str(user_id),
        a=str(assessment_id),
        at=_day(-3),
    )
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []
    await _nudge(user_id, _day(4))
    assert await _kinds(user_id) == [("COURSE_CONTINUE", 1)]


@pytest.mark.parametrize("status", ["PENDING", "FAILED"])
async def test_an_abandoned_checkout_gets_finish_checkout_after_a_day(status: str) -> None:
    course = await _Sale().on_sale()
    user_id = await _member()
    await _checkout(user_id, course, status=status, at=_day(-1))
    await _nudge(user_id, NOON - timedelta(seconds=1))
    assert await _claims(user_id) == []
    await _nudge(user_id, NOON)
    assert await _kinds(user_id) == [("COURSE_FINISH_CHECKOUT", 1)]


async def test_a_viewed_course_gets_viewed_after_two_days() -> None:
    course = await _Sale().on_sale()
    user_id = await _member()
    await _view(user_id, course, at=_day(-2))
    await _nudge(user_id, NOON - timedelta(seconds=1))
    assert await _claims(user_id) == []
    await _nudge(user_id, NOON)
    assert await _kinds(user_id) == [("COURSE_VIEWED", 1)]


async def test_a_started_checkout_replaces_viewed_for_the_same_course() -> None:
    """Even before it is a day old: they are no longer someone who only looked."""
    course = await _Sale().on_sale()
    user_id = await _member()
    await _view(user_id, course, at=_day(-10))
    await _checkout(user_id, course, status="PENDING", at=_day(-0.5))
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []
    await _nudge(user_id, _day(1))
    assert await _kinds(user_id) == [("COURSE_FINISH_CHECKOUT", 1)]


# ===========================================================================
# What ends it
# ===========================================================================
async def test_purchase_ends_viewed_and_checkout_nudges() -> None:
    course = await _Sale().on_sale()
    user_id = await _member()
    await _view(user_id, course, at=_day(-30))
    await _checkout(user_id, course, status="FAILED", at=_day(-20))
    await _buy(user_id, course, at=_day(-1))
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []
    await _nudge(user_id, _day(6))
    assert await _kinds(user_id) == [("COURSE_CONTINUE", 1)], "and then they are a learner"


async def test_a_succeeded_payment_ends_checkout_for_every_version() -> None:
    """The settlement may still be on its way to the purchase row."""
    course = await _Sale().on_sale()
    await course.version()
    user_id = await _member()
    await _view(user_id, course, at=_day(-30))
    await _checkout(user_id, course, status="FAILED", at=_day(-3), version=0)
    await _checkout(user_id, course, status="SUCCEEDED", at=_day(-2), version=1)
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []


async def test_completion_ends_continue() -> None:
    user_id, course = await _idle_buyer()
    await _run(
        "INSERT INTO course_completions (id, user_id, course_id, contribution_version, "
        "points_awarded) VALUES (gen_random_uuid(), :u, :c, 'test', 30)",
        u=str(user_id),
        c=str(course.ids[0]),
    )
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []


async def test_nobody_is_told_to_continue_a_course_with_nothing_left_in_it() -> None:
    """Everything watched and no completion on record (staff switched a video
    off), or no video to watch at all: there is nowhere to pick up from."""
    watched, course = await _idle_buyer()
    for video in course.videos:
        await _watched(watched, video, at=_day(-10), done=True)
        await _run(
            "UPDATE course_lesson_progress SET completed_at = :at WHERE lesson_id = :l",
            at=_day(-10),
            l=str(video),
        )
    empty = await _Sale().on_sale(videos=False)
    buyer = await _member()
    await _buy(buyer, empty, at=_day(-30))
    for user_id in (watched, buyer):
        await _nudge(user_id, NOON)
        assert await _claims(user_id) == []


async def test_a_lapsed_subscription_gets_nothing() -> None:
    course = await _Sale().on_sale()
    never, lapsed = await _member(subscribed=False), await _member()
    await _run(
        "UPDATE subscriptions SET current_period_end = :e WHERE subscriber_id = :u",
        u=str(lapsed),
        e=NOON,
    )
    for user_id in (never, lapsed):
        await _buy(user_id, course, at=_day(-30))
        await _nudge(user_id, NOON)
        assert await _claims(user_id) == []


async def test_a_college_seat_without_subscription_still_gets_nudged(
    client: Any, mint_token: Any
) -> None:
    college = await _college(client, mint_token)
    await _allocate(college["tenant_id"], 10)
    student = await _candidate(mint_token)
    code = await _code(client, college)
    assert (await _link(client, student, code["code"])).json()["seat_held"] is True
    course = await _Sale().on_sale()
    await _buy(student["id"], course, at=_day(-30))
    await _nudge(student["id"], NOON)
    assert await _kinds(student["id"]) == [("COURSE_CONTINUE", 1)]
    await _lapse(college["subscription_id"])
    await _nudge(student["id"], _day(7))
    assert await _kinds(student["id"]) == [("COURSE_CONTINUE", 1)], "the college stopped paying"


@pytest.mark.parametrize("status", ["SUSPENDED", "DELETED"])
async def test_a_suspended_or_erased_account_gets_nothing(status: str) -> None:
    user_id, _ = await _idle_buyer()
    await _run("UPDATE users SET status = :s WHERE id = :u", u=str(user_id), s=status)
    await _nudge(user_id, NOON)
    assert await _claims(user_id) == []


async def test_a_course_off_sale_is_only_for_those_who_bought_it() -> None:
    course = await _Sale().on_sale()
    looked, stopped, bought = await _member(), await _member(), await _member()
    await _view(looked, course, at=_day(-30))
    await _checkout(stopped, course, status="FAILED", at=_day(-30))
    await _buy(bought, course, at=_day(-30))
    await _run("UPDATE courses SET active = false WHERE code = :c", c=course.code)
    for user_id in (looked, stopped, bought):
        await _nudge(user_id, NOON)
    assert await _claims(looked) == [] and await _claims(stopped) == []
    [message] = await _messages(bought)
    assert message["target_id"] == course.ids[0]


# ===========================================================================
# How often
# ===========================================================================
async def test_weekly_not_sooner() -> None:
    user_id, _ = await _idle_buyer()
    await _nudge(user_id, NOON)
    for days in (1, 6, 7 - 1 / 86400):
        await _nudge(user_id, _day(days))
        assert len(await _claims(user_id)) == 1, days
    await _nudge(user_id, _day(7))
    assert await _kinds(user_id) == [("COURSE_CONTINUE", 1), ("COURSE_CONTINUE", 2)]


async def test_four_then_silence() -> None:
    user_id, _ = await _idle_buyer()
    for days in (0, 7, 14, 21, 28, 35, 400):
        await _nudge(user_id, _day(days))
    assert [sequence for _, sequence in await _kinds(user_id)] == [1, 2, 3, 4]
    assert len(await _messages(user_id)) == 4


async def test_activity_restarts_the_count() -> None:
    user_id, course = await _idle_buyer()
    for days in (0, 7):
        await _nudge(user_id, _day(days))
    await _watched(user_id, course.videos[1], at=_day(8))
    await _nudge(user_id, _day(14))
    assert len(await _claims(user_id)) == 2, "back six days ago is not gone quiet"
    await _nudge(user_id, _day(15))
    assert [sequence for _, sequence in await _kinds(user_id)] == [1, 2, 1]


async def test_looking_again_never_brings_the_next_reminder_sooner_than_a_week() -> None:
    """Tapping a reminder opens the course, which is a new look. A person who
    answers every one must not be sent one every two days for it."""
    course = await _Sale().on_sale()
    user_id = await _member()
    await _view(user_id, course, at=_day(-2))
    await _nudge(user_id, NOON)
    await _view(user_id, course, at=_day(0.01))
    for days in (3, 6.9):
        await _nudge(user_id, _day(days))
        assert len(await _claims(user_id)) == 1, days
    await _nudge(user_id, _day(7))
    assert await _kinds(user_id) == [("COURSE_VIEWED", 1), ("COURSE_VIEWED", 1)]


async def test_a_second_try_at_paying_never_brings_a_reminder_sooner_than_a_week() -> None:
    course = await _Sale().on_sale()
    user_id = await _member()
    await _checkout(user_id, course, status="FAILED", at=_day(-1))
    await _nudge(user_id, NOON)
    await _checkout(user_id, course, status="FAILED", at=_day(1))
    await _nudge(user_id, _day(3))
    assert len(await _claims(user_id)) == 1
    await _nudge(user_id, _day(7))
    assert len(await _claims(user_id)) == 2


async def test_one_course_nudge_per_person_per_ist_day_and_the_losers_are_not_claimed() -> None:
    """Due three things: the unfinished payment is said today, the rest wait
    their turn with nothing used up."""
    user_id, course = await _idle_buyer()
    unpaid, looked = await _Sale("Excel").on_sale(), await _Sale("Interviews").on_sale()
    await _checkout(user_id, unpaid, status="PENDING", at=_day(-2))
    await _view(user_id, looked, at=_day(-40))

    await _nudge(user_id, NOON)
    assert await _claims(user_id) == [(unpaid.code, "COURSE_FINISH_CHECKOUT", 1)]
    late_evening = NOON + timedelta(hours=8, minutes=59)
    await _nudge(user_id, late_evening)
    assert len(await _claims(user_id)) == 1, "one a day"
    await _nudge(user_id, _day(1))
    await _nudge(user_id, _day(2))
    assert await _claims(user_id) == [
        (unpaid.code, "COURSE_FINISH_CHECKOUT", 1),
        (course.code, "COURSE_CONTINUE", 1),
        (looked.code, "COURSE_VIEWED", 1),
    ]
    assert len(await _messages(user_id)) == 3


# ===========================================================================
# Two sweeps, and one that runs twice
# ===========================================================================
async def test_two_sweeps_at_once_write_one_message() -> None:
    user_id, _ = await _idle_buyer()
    pages = await asyncio.gather(*(_nudge(user_id, NOON) for _ in range(4)))
    assert sorted(page.nudged for page in pages) == [0, 0, 0, 1]
    assert len(await _claims(user_id)) == len(await _messages(user_id)) == 1


async def test_a_redelivered_sweep_writes_nothing_new() -> None:
    user_id, _ = await _idle_buyer()
    for minutes in (0, 0, 5):
        await _nudge(user_id, NOON + timedelta(minutes=minutes))
    assert len(await _claims(user_id)) == len(await _messages(user_id)) == 1


async def test_the_task_walks_every_page(monkeypatch: pytest.MonkeyPatch) -> None:
    """The real sweep, two people to a page: nobody is missed at a page's edge."""
    people = [(await _idle_buyer())[0] for _ in range(5)]
    monkeypatch.setattr(
        service.course_nudge_page,
        "__kwdefaults__",
        {**service.course_nudge_page.__kwdefaults__, "limit": 2},
    )
    result = await sweep(now=NOON)
    assert result["nudged"] >= 5 and result["examined"] >= 5
    for user_id in people:
        assert len(await _claims(user_id)) == 1
    again = await sweep(now=NOON)
    assert again["nudged"] == 0


# ===========================================================================
# The person's own choices, the clock and the config row
# ===========================================================================
async def _prefer(
    user_id: uuid.UUID, *, push_on: bool, nudges: bool, agreed: str | None = None
) -> None:
    """`agreed` is the promotions wording they said yes to, if they did."""
    await _run(
        "INSERT INTO notification_preferences (user_id, sms_enabled, email_enabled, "
        "push_enabled, nudges_enabled, options) VALUES (:u, true, true, :p, :n, "
        "CAST(:o AS jsonb)) ON CONFLICT (user_id) DO UPDATE SET push_enabled = :p, "
        "nudges_enabled = :n, options = CAST(:o AS jsonb)",
        u=str(user_id),
        p=push_on,
        n=nudges,
        o=json.dumps({"marketing": True, "consent_version": agreed} if agreed else {}),
    )


#: Everyone given a phone by the test now running.
_PHONES: list[str] = []


async def _with_phone(user_id: uuid.UUID) -> None:
    await _run(
        "INSERT INTO push_devices (id, user_id, token, platform, active) "
        "VALUES (gen_random_uuid(), :u, :t, 'android', true)",
        u=str(user_id),
        t=f"ExponentPushToken[{uuid.uuid4().hex}]",
    )
    _PHONES.append(str(user_id))


@pytest.fixture(autouse=True)
async def _phones_off_afterwards() -> AsyncIterator[None]:
    """A push left waiting here would go out first in the next file's tests,
    and the sweep in this one reaches everybody."""
    yield
    for user_id in _PHONES:
        await _run("UPDATE push_devices SET active = false WHERE user_id = :u", u=user_id)
    _PHONES.clear()


async def _pushes(user_id: uuid.UUID) -> list[tuple[str, str | None]]:
    # Each reminder is stamped with the simulated moment; the queue reads the
    # real clock, which may not have reached it yet.
    await _run(
        "UPDATE notifications SET push_after = now() WHERE user_id = :u AND push_after IS NOT NULL",
        u=str(user_id),
    )
    async with sessions(APP_URL)() as session, session.begin():
        await push.queue(session)
    rows = await _all(
        "SELECT p.state, p.failure_code FROM push_deliveries p JOIN notifications n "
        "ON n.id = p.notification_id WHERE n.user_id = :u",
        u=str(user_id),
    )
    return [(row["state"], row["failure_code"]) for row in rows]


async def test_outside_sending_hours_nothing_is_claimed_then_it_sends_when_open() -> None:
    user_id, _ = await _idle_buyer()
    three_am = NOON + timedelta(hours=15)
    page = await _nudge(user_id, three_am)
    assert (page.examined, page.nudged) == (0, 0)
    assert await _claims(user_id) == [], "a claim made at night would be a reminder lost"
    await _nudge(user_id, three_am + timedelta(hours=7))
    assert len(await _claims(user_id)) == 1


async def test_nudges_disabled_writes_nothing() -> None:
    user_id, _ = await _idle_buyer()
    await _prefer(user_id, push_on=True, nudges=False)
    page = await _nudge(user_id, NOON)
    assert (page.examined, page.nudged) == (1, 0)
    assert await _claims(user_id) == [] and await _messages(user_id) == []


# ===========================================================================
# On a phone: the same yes, room and last look as any other optional alert
# ===========================================================================
async def _never_send(user_id: uuid.UUID) -> None:
    # `push.send_one` takes the oldest delivery waiting, whoever's it is, and
    # `push.queue` makes a deleted one again.
    await _run(
        "UPDATE push_deliveries SET state = 'FAILED' WHERE state = 'PENDING' AND "
        "notification_id IN (SELECT id FROM notifications WHERE user_id = :u)",
        u=str(user_id),
    )


async def _reachable_buyer(*, agreed: str = "jobs-v3") -> tuple[uuid.UUID, _Sale]:
    """An idle buyer with a phone, who said yes to optional alerts."""
    user_id, course = await _idle_buyer()
    await _with_phone(user_id)
    await _prefer(user_id, push_on=True, nudges=True, agreed=agreed)
    return user_id, course


async def _last_look(user_id: uuid.UUID, now: datetime) -> str | None:
    """What the check just before sending says of their newest message. None
    sends it."""
    async with sessions(APP_URL)() as session, session.begin():
        message = await session.scalar(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc())
            .limit(1)
        )
        phone = await session.scalar(select(PushDevice).where(PushDevice.user_id == user_id))
        return await delivery.check_push(session, message, phone, now)


async def _promoted(user_id: uuid.UUID, *, at: datetime, sent: bool = True, **about: Any) -> None:
    """A promotion from the message library, accepted by the push provider."""
    message_id = str(uuid.uuid4())
    await _run(
        "INSERT INTO notifications (id, user_id, channel, category, template_code, locale, "
        "templates_version, body, state, sent_at, dedupe_key, policy, push_after, expires_at) "
        "VALUES (:i, :u, 'PUSH', 'NUDGE', 'PUSH_JOB_SUGGESTION', 'en', 'test', 'Test', "
        "'DELIVERED', :at, :key, CAST(:p AS jsonb), :at, CAST(:at AS timestamptz) "
        "+ interval '1 day')",
        i=message_id,
        key=f"test:{message_id}",
        u=str(user_id),
        at=at,
        p=json.dumps({"topic": "marketing", **about}),
    )
    if sent:
        await _run(
            "INSERT INTO push_deliveries (notification_id, device_id, state, attempts, "
            "ticket_id, attempted_at) SELECT CAST(:i AS uuid), id, 'SENT', 1, 'ticket', "
            "CAST(:at AS timestamptz) FROM push_devices WHERE user_id = :u",
            i=message_id,
            u=str(user_id),
            at=at,
        )


async def test_a_push_is_queued_for_an_opted_in_device() -> None:
    user_id, _ = await _reachable_buyer()
    await _nudge(user_id, NOON)
    try:
        assert await _pushes(user_id) == [("PENDING", None)]
    finally:
        await _never_send(user_id)


async def test_without_a_yes_to_promotions_the_reminder_stays_in_the_inbox() -> None:
    """Registering a phone is not a yes, and neither is leaving reminders on."""
    user_id, _ = await _idle_buyer()
    await _with_phone(user_id)
    await _prefer(user_id, push_on=True, nudges=True)
    await _nudge(user_id, NOON)
    assert len(await _messages(user_id)) == 1
    assert await _pushes(user_id) == []


async def test_push_disabled_writes_the_in_app_row_and_queues_no_push() -> None:
    user_id, _ = await _reachable_buyer()
    await _prefer(user_id, push_on=False, nudges=True, agreed="jobs-v3")
    await _nudge(user_id, NOON)
    assert len(await _messages(user_id)) == 1
    assert await _pushes(user_id) == [("SKIPPED", "opted_out")]


async def test_what_reaches_the_phone(monkeypatch: pytest.MonkeyPatch) -> None:
    """Which kind of reminder, never which course, silently, and a tap opens it."""

    class Clock(datetime):
        @classmethod
        def now(cls, tz: Any = None) -> datetime:
            return NOON + timedelta(minutes=5)

    submitted = _provider(monkeypatch)
    monkeypatch.setattr(push, "datetime", Clock)
    user_id, course = await _reachable_buyer()
    await _nudge(user_id, NOON)
    assert await _pushes(user_id) == [("PENDING", None)]
    async with sessions(APP_URL)() as session, session.begin():
        for _ in range(200):
            if await push.send_one(session) == "EMPTY":
                break
    opens = {"kind": "COURSE", "id": str(course.ids[0])}
    [sent] = [message for message in submitted if message["data"]["destination"] == opens]
    assert (sent["title"], sent["body"]) == ("Your course", "Pick up where you left off.")
    assert (sent["channelId"], sent["priority"], "sound" in sent) == ("optional", "normal", False)


async def test_a_reminder_already_answered_is_not_sent() -> None:
    """It may wait hours for a phone's quiet hours to end. By then they may have
    done what it asks."""
    learner, course = await _reachable_buyer()
    await _nudge(learner, NOON)
    assert await _last_look(learner, _day(0.05)) is None
    await _watched(learner, course.videos[1], at=_day(0.05))
    assert await _last_look(learner, _day(0.1)) == "completed"

    for before, after in (("checkout", "bought"), ("looked", "checkout")):
        course, user_id = await _Sale().on_sale(), await _member()
        await _with_phone(user_id)
        await _prefer(user_id, push_on=True, nudges=True, agreed="jobs-v3")
        if before == "checkout":
            await _checkout(user_id, course, status="FAILED", at=_day(-2))
        else:
            await _view(user_id, course, at=_day(-3))
        await _nudge(user_id, NOON)
        assert await _last_look(user_id, _day(0.05)) is None, before
        if after == "bought":
            await _buy(user_id, course, at=_day(0.05))
        else:
            await _checkout(user_id, course, status="PENDING", at=_day(0.05))
        assert await _last_look(user_id, _day(0.1)) == "completed", after


async def test_a_change_of_mind_stops_a_reminder_already_written() -> None:
    user_id, _ = await _reachable_buyer()
    await _nudge(user_id, NOON)
    for choice in ({"nudges": False, "agreed": "jobs-v3"}, {"nudges": True, "agreed": None}):
        await _prefer(user_id, push_on=True, **choice)  # type: ignore[arg-type]
        assert await _last_look(user_id, _day(0.05)) == "opted_out", choice


async def test_switching_them_off_stops_one_already_written() -> None:
    """And a row nobody can read drops this reminder, not the whole phone queue:
    an interview alert may be next in it."""
    user_id, _ = await _reachable_buyer()
    await _nudge(user_id, NOON)
    for row in ({"enabled": False}, {"interval_days": 1}):
        async with config_row(CONFIG, row):
            assert await _last_look(user_id, _day(0.05)) == "disabled", row
    assert await _last_look(user_id, _day(0.05)) is None


async def test_a_reminder_takes_its_turn_among_the_promotions() -> None:
    user_id, _ = await _reachable_buyer()
    await _nudge(user_id, NOON)
    await _promoted(user_id, at=NOON - timedelta(hours=1), destination="JOBS")
    reminder = NOON + timedelta(minutes=29)
    # Newest first, so the reminder must be the newest message again.
    await _run(
        "UPDATE notifications SET created_at = now() + interval '1 minute' "
        "WHERE user_id = :u AND template_code = 'IN_APP_COURSE_CONTINUE'",
        u=str(user_id),
    )
    assert await _last_look(user_id, reminder) == "frequency", "89 minutes after a job"
    assert await _last_look(user_id, reminder + timedelta(minutes=2)) is None

    twice, _ = await _reachable_buyer(agreed="jobs-v2")
    await _promoted(twice, at=NOON - timedelta(hours=1), destination="JOBS")
    await _promoted(twice, at=NOON - timedelta(minutes=59), destination="JOBS")
    await _nudge(twice, NOON)
    assert await _last_look(twice, _day(0.2)) == "limit", "they agreed to two a day"


async def test_a_promotion_takes_its_turn_after_a_reminder() -> None:
    user_id, _ = await _reachable_buyer()
    await _nudge(user_id, NOON)
    await _run(
        "INSERT INTO push_deliveries (notification_id, device_id, state, attempts, ticket_id, "
        "attempted_at) SELECT n.id, d.id, 'SENT', 1, 'ticket', CAST(:at AS timestamptz) "
        "FROM notifications n "
        "JOIN push_devices d ON d.user_id = n.user_id WHERE n.user_id = :u",
        u=str(user_id),
        at=NOON,
    )
    await _promoted(user_id, at=NOON, sent=False, destination="JOBS")
    assert await _last_look(user_id, NOON + timedelta(minutes=89)) == "frequency"
    assert await _last_look(user_id, NOON + timedelta(minutes=91)) is None


async def test_one_course_is_not_on_a_phone_twice_in_a_week() -> None:
    """The message library also says "pick up where you left off". Whichever
    spoke first, the other leaves that course alone for seven days."""

    async def suggested(user_id: uuid.UUID, now: datetime) -> bool:
        async with sessions(APP_URL)() as session, session.begin():
            await set_transaction_user(session, user_id)
            found = await marketing.opportunities(session, user_id, now, now.astimezone(IST))
        return any(item.kind == "continueCourse" for item in found)

    user_id, course = await _reachable_buyer()
    await _run(
        "UPDATE course_lesson_progress SET first_opened_at = :at WHERE user_id = :u",
        at=_day(-8),
        u=str(user_id),
    )
    assert await suggested(user_id, NOON)
    await _nudge(user_id, NOON)
    assert not await suggested(user_id, _day(6.9))
    assert await suggested(user_id, _day(7.1))

    other, course = await _reachable_buyer()
    about = {"destination": "COURSES", "variant": "continueCourse", "target_id": str(course.ids[0])}
    await _promoted(other, at=_day(-6), **about)
    await _nudge(other, NOON)
    assert len(await _messages(other)) == 2, "it is in the inbox all the same"
    assert await _last_look(other, _day(0.05)) == "frequency"
    assert await _last_look(other, _day(1)) in (None, "stale"), "seven days on"


async def test_the_config_row_changes_the_cadence() -> None:
    user_id, _ = await _idle_buyer(days=3)
    async with config_row(CONFIG, {"interval_days": 3, "inactive_after_days": 3}) as version:
        for days in (0, 2, 3):
            await _nudge(user_id, _day(days))
        assert [sequence for _, sequence in await _kinds(user_id)] == [1, 2]
        stored = await _run(
            "SELECT DISTINCT rules_version FROM course_nudges WHERE user_id = :u", u=str(user_id)
        )
        assert stored == version


async def test_switching_them_off_stops_them() -> None:
    user_id, _ = await _idle_buyer()
    async with config_row(CONFIG, {"enabled": False}):
        page = await _nudge(user_id, NOON)
    assert (page.examined, page.nudged) == (0, 0)
    assert await _claims(user_id) == []


async def test_a_bad_row_stops_the_sweep_rather_than_defaulting() -> None:
    user_id, _ = await _idle_buyer()
    async with config_row(CONFIG, {"interval_days": 1}):
        with pytest.raises(service.CourseNudgeRulesInvalidError):
            await _nudge(user_id, NOON)
    assert await _claims(user_id) == []


# ===========================================================================
# What it opens, and who it reaches
# ===========================================================================
async def test_the_reminder_opens_the_course_the_persons_own_list_shows(
    client: Any, mint_token: Any
) -> None:
    """A repriced course is a new version, and the list shows the newest to its
    buyers too. A reminder must open the one they can see."""
    bought, looked = await _Sale("Excel").on_sale(), await _Sale("Interviews").on_sale()
    buyer, looker = await _candidate(mint_token), await _candidate(mint_token)
    for me in (buyer, looker):
        await _run(
            "INSERT INTO subscriptions (id, subscriber_type, subscriber_id, plan_id, state, "
            "current_period_start, current_period_end, renews_automatically) SELECT "
            "gen_random_uuid(), 'USER', :u, plan_id, 'ACTIVE', :s, :e, false "
            "FROM subscriptions WHERE subscriber_id = :other",
            u=str(me["id"]),
            other=str(await _member()),
            s=_day(-60),
            e=_day(60),
        )
    await _buy(buyer["id"], bought, at=_day(-30))
    await _view(looker["id"], looked, at=_day(-30))
    await bought.version()
    await looked.version()
    for me, course in ((buyer, bought), (looker, looked)):
        await _nudge(me["id"], NOON)
        [message] = await _messages(me["id"])
        assert course.title in message["body"]
        listed = (await client.get(COURSES, headers=me["headers"])).json()
        [mine] = [c for c in listed if c["code"] == course.code]
        assert str(message["target_id"]) == mine["id"] == str(course.ids[1])
        inbox = await client.get("/api/v1/notifications", headers=me["headers"])
        [item] = inbox.json()["items"]
        assert item["destination"] == {"kind": "COURSE", "id": mine["id"]}
        opened = await client.get(f"{COURSES}/{mine['id']}", headers=me["headers"])
        assert opened.status_code == 200 and opened.json()["purchased"] is (me is buyer)


async def test_the_access_sql_equals_the_entitlement_helpers(client: Any, mint_token: Any) -> None:
    """The sweep decides who still has access in SQL; the paywall decides it in
    `core.entitlements`. A person told to come back must be let in."""
    from app.modules.courses import service as courses_service

    course = await _Sale().on_sale()
    college = await _college(client, mint_token)
    await _allocate(college["tenant_id"], 10)
    seated = await _candidate(mint_token)
    code = await _code(client, college)
    assert (await _link(client, seated, code["code"])).status_code == 201
    paying, never, grace, not_begun, over, cancelled = [
        await _member(subscribed=n != 1) for n in range(6)
    ]
    states = {
        grace: ("GRACE", _day(-10), _day(10)),
        not_begun: ("ACTIVE", _day(2), _day(30)),
        over: ("ACTIVE", _day(-60), _day(-2)),
        cancelled: ("CANCELLED", _day(-10), _day(10)),
    }
    for user_id, (state, start, end) in states.items():
        await _run(
            "UPDATE subscriptions SET state = CAST(:st AS varchar), current_period_start = :s, "
            "current_period_end = :e, grace_from = CASE WHEN :st = 'GRACE' THEN "
            "CAST(:s AS timestamptz) END WHERE subscriber_id = :u",
            u=str(user_id),
            st=state,
            s=start,
            e=end,
        )
    people = [paying, never, grace, not_begun, over, cancelled, seated["id"]]
    for user_id in people:
        await _buy(user_id, course, at=_day(-30))
    async with sessions(APP_URL)() as session:
        waiting = await courses_service.course_nudge_candidates(
            session, user_ids=people, now=datetime.now(UTC), rules=DEFAULT_COURSE_NUDGE_RULES
        )
        reached = {due.user_id for due in waiting}
        for user_id in people:
            allowed = await has_active_subscription(
                session, subscriber_type="USER", subscriber_id=user_id
            ) or await has_active_college_seat(session, user_id=user_id)
            assert (user_id in reached) is allowed
    assert reached == {paying, grace, seated["id"]}
