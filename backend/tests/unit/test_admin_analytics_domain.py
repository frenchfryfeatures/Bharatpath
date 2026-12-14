"""The analytics window, rates and the city floor (2026-12-01)."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from app.core.staff_permissions import roles_granting
from app.modules.admin import domain
from app.modules.admin.analytics_service import fold_cities
from app.modules.admin.domain import (
    ANALYTICS_DEFAULT_DAYS,
    ANALYTICS_MAX_DAYS,
    ANALYTICS_MIN_CITY_COUNT,
    analytics_window,
    change_ratio,
    monthly_value,
    rate,
)
from app.modules.subscriptions.catalogue import PERIOD_MONTHS

#: 20:00 UTC on 30 November is 01:30 IST on 1 December.
NOW = datetime(2026, 11, 30, 20, 0, tzinfo=UTC)


def test_the_default_window_is_the_last_thirty_ist_days() -> None:
    window = analytics_window(None, None, now=NOW)
    assert window.end == date(2026, 12, 1)
    assert window.days == ANALYTICS_DEFAULT_DAYS
    assert window.start == date(2026, 11, 2)


def test_a_window_is_bounded_by_ist_midnights() -> None:
    window = analytics_window(date(2026, 11, 1), date(2026, 11, 1), now=NOW)
    assert window.start_at == datetime(2026, 10, 31, 18, 30, tzinfo=UTC)
    assert window.end_at == datetime(2026, 11, 1, 18, 30, tzinfo=UTC)
    assert window.dates() == [date(2026, 11, 1)]


def test_the_previous_window_is_the_same_length_just_before() -> None:
    window = analytics_window(date(2026, 11, 10), date(2026, 11, 16), now=NOW)
    previous = window.previous
    assert (previous.start, previous.end) == (date(2026, 11, 3), date(2026, 11, 9))
    assert previous.days == window.days


def test_an_end_after_today_is_held_to_today() -> None:
    window = analytics_window(date(2026, 11, 20), date(2027, 1, 1), now=NOW)
    assert window.end == date(2026, 12, 1)


@pytest.mark.parametrize(
    ("start", "end"),
    [
        (date(2026, 11, 20), date(2026, 11, 19)),
        (date(2025, 1, 1), date(2026, 11, 30)),
    ],
)
def test_a_backwards_or_overlong_window_is_refused(start: date, end: date) -> None:
    with pytest.raises(ValueError, match=r"start|at most"):
        analytics_window(start, end, now=NOW)


def test_a_whole_year_fits() -> None:
    window = analytics_window(date(2025, 12, 1), date(2026, 12, 1), now=NOW)
    assert window.days == ANALYTICS_MAX_DAYS


def test_a_naive_clock_is_refused() -> None:
    with pytest.raises(ValueError, match="timezone"):
        analytics_window(None, None, now=datetime(2026, 11, 30))


def test_nothing_to_divide_by_is_no_data_not_zero() -> None:
    assert rate(3, 0) is None
    assert rate(1, 4) == 0.25
    assert change_ratio(5, 0) is None
    assert change_ratio(15, 10) == 0.5


def test_monthly_value_uses_the_catalogues_months() -> None:
    assert dict(PERIOD_MONTHS) == domain.PERIOD_MONTHS
    assert monthly_value(119_900, "ANNUAL") == 119_900 // 12
    assert monthly_value(14_900, "MONTHLY") == 14_900


def test_the_analytics_page_is_the_admins_alone() -> None:
    assert roles_granting("analytics.view") == {"SUPER_ADMIN", "OPERATIONS_ADMIN"}


def test_a_small_city_is_never_named() -> None:
    rows = [
        {"key": "Pune", "n": ANALYTICS_MIN_CITY_COUNT + 5},
        {"key": "Bengaluru", "n": ANALYTICS_MIN_CITY_COUNT},
        {"key": "Ooty", "n": ANALYTICS_MIN_CITY_COUNT - 1},
        {"key": "Shillong", "n": 2},
    ]
    folded = fold_cities(rows)
    assert [b.key for b in folded] == ["Pune", "Bengaluru", "OTHER"]
    assert folded[-1].count == ANALYTICS_MIN_CITY_COUNT - 1 + 2


def test_only_the_largest_cities_are_named() -> None:
    rows = [{"key": f"City{i}", "n": 100 - i} for i in range(15)]
    folded = fold_cities(rows, limit=10)
    assert len(folded) == 11
    assert folded[-1].key == "OTHER"


def test_a_rate_with_no_data_stays_null_in_a_kpi() -> None:
    """A range with nothing to divide by is "no data", never 0%, and has no change."""
    from app.modules.admin.analytics_service import _kpi

    empty_before = _kpi("candidate_conversion", 0.25, None, "ratio")
    assert empty_before.previous is None
    assert empty_before.change is None
    assert _kpi("hires", 6, 4, "count").change == 0.5
