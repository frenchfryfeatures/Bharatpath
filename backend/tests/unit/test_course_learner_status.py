"""Where a learner stands in a course, and how long they have been away
(2026-12-22). One rule, in `courses.domain`; the console's SQL mirrors it and
an integration test holds the two equal."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.modules.courses.domain import (
    INACTIVE_AFTER_DAYS,
    STALLED_AFTER_DAYS,
    days_inactive,
    learner_status,
)

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def test_completed_wins_over_everything() -> None:
    long_ago = NOW - timedelta(days=400)
    assert learner_status(completed=True, last_activity_at=long_ago, now=NOW) == "COMPLETED"
    assert learner_status(completed=True, last_activity_at=None, now=NOW) == "COMPLETED"


def test_no_activity_is_not_started_however_old_the_purchase() -> None:
    assert learner_status(completed=False, last_activity_at=None, now=NOW) == "NOT_STARTED"


def test_recent_activity_is_in_progress() -> None:
    yesterday = NOW - timedelta(days=1)
    assert learner_status(completed=False, last_activity_at=yesterday, now=NOW) == "IN_PROGRESS"
    assert learner_status(completed=False, last_activity_at=NOW, now=NOW) == "IN_PROGRESS"


def test_the_boundaries_are_seven_and_thirty_days() -> None:
    second = timedelta(seconds=1)
    week, month = timedelta(days=STALLED_AFTER_DAYS), timedelta(days=INACTIVE_AFTER_DAYS)
    assert (STALLED_AFTER_DAYS, INACTIVE_AFTER_DAYS) == (7, 30)

    def at(age: timedelta) -> str:
        return learner_status(completed=False, last_activity_at=NOW - age, now=NOW)

    assert at(week - second) == "IN_PROGRESS"
    assert at(week) == "STALLED"
    assert at(month - second) == "STALLED"
    assert at(month) == "INACTIVE"


def test_days_inactive_counts_whole_24_hour_periods() -> None:
    def gone(hours: float) -> int:
        return days_inactive(
            last_activity_at=NOW - timedelta(hours=hours),
            purchased_at=NOW - timedelta(days=90),
            now=NOW,
        )

    assert gone(23.99) == 0
    assert gone(24) == 1
    assert gone(50) == 2


def test_days_inactive_without_activity_counts_from_purchase() -> None:
    assert (
        days_inactive(last_activity_at=None, purchased_at=NOW - timedelta(days=12), now=NOW) == 12
    )


def test_days_inactive_is_never_negative() -> None:
    assert days_inactive(last_activity_at=NOW + timedelta(hours=2), purchased_at=NOW, now=NOW) == 0


def test_the_threshold_is_a_parameter() -> None:
    four_days = NOW - timedelta(days=4)
    assert learner_status(completed=False, last_activity_at=four_days, now=NOW) == "IN_PROGRESS"
    assert (
        learner_status(completed=False, last_activity_at=four_days, now=NOW, stalled_after_days=3)
        == "STALLED"
    )
    assert (
        learner_status(
            completed=False,
            last_activity_at=four_days,
            now=NOW,
            stalled_after_days=1,
            inactive_after_days=4,
        )
        == "INACTIVE"
    )
