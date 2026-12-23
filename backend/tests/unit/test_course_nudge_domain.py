"""The rules of the weekly course reminders (2026-12-22): who is due, which one
a person gets when several are, and what a config row may and may not say.

Pure functions only. The sweep that uses them is `test_course_nudges.py`.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.courses.domain import STALLED_AFTER_DAYS
from app.modules.notifications.domain import (
    COURSE_NUDGE_PRIORITY,
    COURSE_NUDGES_PLACEHOLDER,
    DEFAULT_COURSE_NUDGE_RULES,
    CourseNudgeKind,
    CourseNudgeRules,
    CourseNudgeRulesError,
    DueCourse,
    choose_course_nudge,
    course_nudge_due,
    course_nudge_rules_from_config,
    same_ist_day,
    within_sending_hours,
)

ANCHOR = datetime(2026, 12, 1, 6, 30, tzinfo=UTC)
RULES = DEFAULT_COURSE_NUDGE_RULES


def _due(kind: CourseNudgeKind, *, anchor: datetime = ANCHOR, code: str = "COURSE_A") -> DueCourse:
    return DueCourse(
        user_id=uuid.UUID(int=1),
        course_code=code,
        kind=kind,
        anchor_at=anchor,
        course_id=uuid.UUID(int=2),
        title="Course",
    )


def test_defaults_equal_the_spec() -> None:
    assert asdict(RULES) == {
        "enabled": True,
        "inactive_after_days": 7,
        "checkout_after_days": 1,
        "viewed_after_days": 2,
        "interval_days": 7,
        "max_per_episode": 4,
        "send_from_hour": 9,
        "send_until_hour": 21,
    }


def test_the_placeholder_flag_is_set() -> None:
    """The numbers and the words are ours. Dropping the flag is a client
    decision, not a tidy-up."""
    assert COURSE_NUDGES_PLACEHOLDER is True


def test_the_continue_threshold_equals_the_analytics_stalled_threshold() -> None:
    """A learner the console calls stalled is one being reminded."""
    assert RULES.inactive_after_days == STALLED_AFTER_DAYS


def test_a_valid_row_round_trips() -> None:
    row = {**asdict(RULES), "inactive_after_days": 10, "max_per_episode": 6, "enabled": False}
    assert asdict(course_nudge_rules_from_config(row)) == row
    assert course_nudge_rules_from_config({}) == RULES, "a field left out keeps its default"


@pytest.mark.parametrize(
    "row",
    [
        None,
        [],
        "on",
        {"inactive_days": 7},
        {"enabled": "true"},
        {"enabled": 1},
        {"interval_days": "7"},
        {"interval_days": True},
        {"interval_days": 7.0},
        {"inactive_after_days": 2},
        {"checkout_after_days": 0},
        {"viewed_after_days": 0},
        {"interval_days": 2},
        {"max_per_episode": 0},
        {"max_per_episode": 7},
        {"send_from_hour": -1},
        {"send_until_hour": 25},
        {"send_from_hour": 21, "send_until_hour": 21},
    ],
)
def test_each_floor_is_refused(row: Any) -> None:
    with pytest.raises(CourseNudgeRulesError):
        course_nudge_rules_from_config(row)


@pytest.mark.parametrize(
    ("kind", "days"),
    [("COURSE_CONTINUE", 7), ("COURSE_FINISH_CHECKOUT", 1), ("COURSE_VIEWED", 2)],
)
def test_first_nudge_waits_for_its_kind_delay(kind: CourseNudgeKind, days: int) -> None:
    boundary = ANCHOR + timedelta(days=days)

    def due(now: datetime) -> bool:
        return course_nudge_due(
            kind=kind,
            anchor_at=ANCHOR,
            now=now,
            sent_in_episode=0,
            last_sent_at=None,
            rules=RULES,
        )

    assert not due(boundary - timedelta(seconds=1))
    assert due(boundary)


def test_a_new_episode_waits_both_its_own_delay_and_a_week_since_the_last_nudge() -> None:
    def due(last: datetime, now: datetime) -> bool:
        return course_nudge_due(
            kind="COURSE_VIEWED",
            anchor_at=ANCHOR,
            now=now,
            sent_in_episode=0,
            last_sent_at=last,
            rules=RULES,
        )

    yesterday = ANCHOR - timedelta(days=1)
    assert not due(yesterday, ANCHOR + timedelta(days=2))
    assert due(yesterday, ANCHOR + timedelta(days=6))
    long_ago = ANCHOR - timedelta(days=90)
    assert not due(long_ago, ANCHOR + timedelta(days=1)), "looked yesterday"
    assert due(long_ago, ANCHOR + timedelta(days=2))


def test_later_nudges_wait_the_interval_and_stop_at_the_cap() -> None:
    last = ANCHOR + timedelta(days=7)

    def due(sent: int, now: datetime, rules: CourseNudgeRules = RULES) -> bool:
        return course_nudge_due(
            kind="COURSE_CONTINUE",
            anchor_at=ANCHOR,
            now=now,
            sent_in_episode=sent,
            last_sent_at=last,
            rules=rules,
        )

    week_later = last + timedelta(days=7)
    for sent in (1, 2, 3):
        assert not due(sent, week_later - timedelta(seconds=1))
        assert due(sent, week_later)
    assert not due(4, week_later), "four, then silence"
    assert not due(4, week_later + timedelta(days=365))
    assert not due(1, week_later, CourseNudgeRules(enabled=False))


def test_choose_prefers_checkout_then_continue_then_viewed() -> None:
    """Whatever order they arrive in, and however old the others are."""
    old = ANCHOR - timedelta(days=90)
    waiting = [_due("COURSE_VIEWED", anchor=old), _due("COURSE_CONTINUE", anchor=old)]
    checkout = _due("COURSE_FINISH_CHECKOUT")
    assert choose_course_nudge([*waiting, checkout]) == checkout
    assert choose_course_nudge(waiting) == waiting[1]
    assert choose_course_nudge(waiting[:1]) == waiting[0]
    assert choose_course_nudge([]) is None
    assert COURSE_NUDGE_PRIORITY == ("COURSE_FINISH_CHECKOUT", "COURSE_CONTINUE", "COURSE_VIEWED")


def test_choose_breaks_ties_by_oldest_anchor_then_code() -> None:
    newer = _due("COURSE_CONTINUE", anchor=ANCHOR + timedelta(days=1), code="A")
    older_b = _due("COURSE_CONTINUE", code="B")
    older_a = _due("COURSE_CONTINUE", code="A")
    assert choose_course_nudge([newer, older_b, older_a]) == older_a
    assert choose_course_nudge([newer, older_b]) == older_b


def test_same_ist_day_uses_india_midnight() -> None:
    """18:30 UTC is midnight in India."""
    before = datetime(2026, 12, 1, 18, 29, tzinfo=UTC)
    after = datetime(2026, 12, 1, 18, 31, tzinfo=UTC)
    assert not same_ist_day(before, after)
    assert same_ist_day(after, datetime(2026, 12, 2, 18, 29, tzinfo=UTC))


def test_sending_hours_are_indian_and_close_at_nine() -> None:
    def at(hour: int, minute: int) -> datetime:
        return datetime(2026, 12, 1, hour, minute, tzinfo=UTC)

    assert not within_sending_hours(at(3, 29), RULES)
    assert within_sending_hours(at(3, 30), RULES), "09:00 IST"
    assert within_sending_hours(at(15, 29), RULES)
    assert not within_sending_hours(at(15, 30), RULES), "21:00 IST"
