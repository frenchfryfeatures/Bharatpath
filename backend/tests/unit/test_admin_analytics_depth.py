"""The People and Employers tabs' bands, floors and schemas (2026-12-01)."""

from __future__ import annotations

import typing
from datetime import date
from typing import Any

import pytest
from pydantic import BaseModel

from app.modules.admin import analytics_depth_repository as depth_repo
from app.modules.admin import analytics_depth_service as depth
from app.modules.admin import analytics_repository as strip_repo
from app.modules.admin import analytics_schemas as schemas
from app.modules.admin import domain
from app.modules.admin.domain import (
    ANALYTICS_MIN_GROUP,
    PAY_BAND_EDGES,
    PAY_BANDS,
    PERIODS_PER_YEAR,
    experience_band,
    fold_small,
    graduation_recency,
    median,
    offered_pay_band,
    openings_band,
    ordered,
    pay_band,
    team_size,
)
from app.modules.jobs import domain as jobs_domain


@pytest.mark.parametrize(
    ("status", "months", "band"),
    [
        ("FRESHER", 0, "FRESHER"),
        ("FRESHER", 40, "FRESHER"),
        ("", 0, "NOT_GIVEN"),
        ("EXPERIENCED", 0, "NOT_GIVEN"),
        ("EXPERIENCED", 6, "LT_1"),
        ("EXPERIENCED", 12, "1_3"),
        ("EXPERIENCED", 35, "1_3"),
        ("EXPERIENCED", 36, "3_5"),
        ("EXPERIENCED", 60, "5_10"),
        ("EXPERIENCED", 120, "10_PLUS"),
    ],
)
def test_experience_bands(status: str, months: int, band: str) -> None:
    assert experience_band(work_status=status, months=months) == band
    assert band in domain.EXPERIENCE_BANDS


@pytest.mark.parametrize(
    ("rupees", "band"),
    [
        (None, "NOT_GIVEN"),
        (0, "NOT_GIVEN"),
        (299_999, "LT_3L"),
        (300_000, "3_6L"),
        (1_200_000, "10_15L"),
        (2_500_000, "25L_PLUS"),
    ],
)
def test_pay_bands(rupees: float | None, band: str) -> None:
    assert pay_band(rupees) == band


def test_every_pay_band_edge_names_a_listed_band() -> None:
    assert {b for b, _ in PAY_BAND_EDGES} <= set(PAY_BANDS)


def test_a_posted_range_is_annualised_as_the_board_reads_it() -> None:
    assert PERIODS_PER_YEAR == jobs_domain._PERIODS_PER_YEAR
    # A blank period is per month, the composer's default.
    assert offered_pay_band("", 30_000) == "3_6L"
    assert offered_pay_band("ANNUAL", 30_000) == "LT_3L"
    assert offered_pay_band("WEEKLY", 30_000) == "PERIOD_NOT_GIVEN"


def test_graduation_is_recency_never_an_age() -> None:
    assert graduation_recency(None, this_year=2026) == "NOT_GIVEN"
    assert graduation_recency(2027, this_year=2026) == "THIS_YEAR_OR_LATER"
    assert graduation_recency(2024, this_year=2026) == "LAST_2_YEARS"
    assert graduation_recency(2021, this_year=2026) == "3_5_YEARS_AGO"
    assert graduation_recency(2010, this_year=2026) == "OVER_5_YEARS_AGO"


def test_team_and_openings_bands() -> None:
    assert [team_size(n) for n in (0, 1, 2, 4, 11)] == ["1", "1", "2_3", "4_10", "11_PLUS"]
    assert [openings_band(n) for n in (None, 1, 3, 10, 50)] == [
        "NOT_GIVEN",
        "1",
        "2_5",
        "6_20",
        "21_PLUS",
    ]


def test_free_text_under_the_floor_is_never_named() -> None:
    rows = [("Python", 40), ("Sql", ANALYTICS_MIN_GROUP), ("Cobol", ANALYTICS_MIN_GROUP - 1)]
    assert fold_small(rows, limit=10) == [
        ("Python", 40),
        ("Sql", ANALYTICS_MIN_GROUP),
        ("OTHER", ANALYTICS_MIN_GROUP - 1),
    ]


def test_past_the_limit_folds_too() -> None:
    rows = [(f"k{i}", 20 + i) for i in range(5)]
    folded = fold_small(rows, limit=2)
    assert folded[:2] == [("k4", 24), ("k3", 23)]
    assert folded[-1] == ("OTHER", 20 + 21 + 22)


def test_a_median_of_a_handful_is_withheld() -> None:
    assert median([1.0] * (ANALYTICS_MIN_GROUP - 1)) is None
    assert median([float(i) for i in range(ANALYTICS_MIN_GROUP)]) == (ANALYTICS_MIN_GROUP - 1) / 2


def test_ordered_keeps_the_natural_order_and_drops_zeros() -> None:
    assert ordered({"b": 1, "a": 0, "z": 3}, ("a", "b")) == [("b", 1), ("z", 3)]


#: Nothing about a person may be a field anywhere in either tab.
FORBIDDEN = {
    "gender",
    "age",
    "score",
    "raw_value",
    "email",
    "phone",
    "full_name",
    "user_id",
    "candidate_id",
}


def _fields(model: type[BaseModel], seen: set[type] | None = None) -> set[str]:
    seen = seen or set()
    if model in seen:
        return set()
    seen.add(model)
    names = set(model.model_fields)
    for field in model.model_fields.values():
        for arg in (field.annotation, *typing.get_args(field.annotation)):
            for inner in (arg, *typing.get_args(arg)):
                if isinstance(inner, type) and issubclass(inner, BaseModel):
                    names |= _fields(inner, seen)
    return names


@pytest.mark.parametrize(
    "model", [schemas.PeopleAnalytics, schemas.EmployersAnalytics, schemas.EmployerTable]
)
def test_no_field_names_a_person(model: type[BaseModel]) -> None:
    assert not (_fields(model) & FORBIDDEN)


# ---------------------------------------------------------------------------
# Phase 2 and 3 (2026-12-02)
# ---------------------------------------------------------------------------


def test_a_segment_binds_its_values_and_never_splices_them() -> None:
    marker = "x'; DROP TABLE users; --"
    people_sql, people_params = depth_repo.PeopleFilter(
        work_status=marker, state=marker, band=marker, college_linked=False
    ).where()
    employer_sql, employer_params = depth_repo.EmployerFilter(
        employer_type=marker, industry=marker, size=marker, state=marker, kyb_status=marker
    ).where()
    for sql, params in ((people_sql, people_params), (employer_sql, employer_params)):
        assert marker not in sql
        assert set(params.values()) == {marker}
    assert "NOT EXISTS" in people_sql
    assert depth_repo.PeopleFilter().where() == ("", {})
    assert not depth_repo.EmployerFilter().active


def test_supply_against_demand_never_prints_a_handful_of_candidates() -> None:
    rows = [
        {"dim": "city", "key": "Pune", "candidates": 40, "jobs": 3},
        {"dim": "city", "key": "Nagpur", "candidates": ANALYTICS_MIN_GROUP - 1, "jobs": 2},
        # A rare city nobody hires in is not named at all.
        {"dim": "city", "key": "Tinytown", "candidates": 2, "jobs": 0},
        {"dim": "skill", "key": "Sql", "candidates": 12, "jobs": 0},
    ]
    found = depth._supply_demand(rows)
    assert [(r.key, r.candidates, r.live_jobs) for r in found.cities] == [
        ("Pune", 40, 3),
        ("Nagpur", None, 2),
    ]
    assert [(r.key, r.candidates) for r in found.skills] == [("Sql", 12)]


def test_a_cohort_share_waits_for_enough_people_and_a_finished_week() -> None:
    row: dict[str, Any] = {"week_start": date(2026, 11, 2), "size": 30}
    for week in depth_repo.RETENTION_WEEKS:
        row[f"eligible_{week}"] = 20 if week == 1 else ANALYTICS_MIN_GROUP - 1
        row[f"retained_{week}"] = 5
    cohort = depth._cohort(row)
    assert cohort.returned["1"] == 0.25
    assert all(cohort.returned[str(w)] is None for w in depth_repo.RETENTION_WEEKS[1:])
    small = depth._cohort({**row, "size": ANALYTICS_MIN_GROUP - 1})
    assert set(small.returned.values()) == {None}


def test_trust_and_the_shortlist_are_rates_with_nothing_to_divide_as_none() -> None:
    trust = depth._trust(
        {
            "disputes": [{"key": "HIRE", "count": 2}],
            "hire_disputes": 2,
            "hires": 0,
            "suspended": 1,
            "decisions": [
                {"key": "APPROVED", "count": 6},
                {"key": "MORE_INFO_REQUIRED", "count": 3},
                {"key": "REJECTED", "count": 1},
            ],
            "review_hours": [1.0] * ANALYTICS_MIN_GROUP,
        }
    )
    assert trust.disputes_per_100_hires is None
    assert (trust.send_back_rate, trust.rejection_rate) == (0.3, 0.1)
    assert trust.median_hours_to_review == 1.0
    shortlist = depth._discovery(
        {
            "reveals": 0,
            "revealing": 0,
            "paying": 0,
            "anomaly_flags": 0,
            "saved": 0,
            "invited": 0,
            "accepted": 0,
            "declined": 0,
        }
    )
    assert shortlist.reveals_per_paying is None
    assert shortlist.acceptance_rate is None


def test_the_employer_search_keyword_is_never_a_visibility_metric() -> None:
    assert "SEARCH_KEYWORD" not in depth_repo.VISIBILITY_METRICS


def test_every_strip_series_is_a_key_of_its_own() -> None:
    for strip, series in strip_repo.STRIP_DAILY.items():
        keys = [key for key, *_ in series]
        assert keys, strip
        assert len(keys) == len(set(keys)), strip
