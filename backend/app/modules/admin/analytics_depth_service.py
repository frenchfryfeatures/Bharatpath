"""admin - the People and Employers analytics tabs (2026-12-01)

The two in-depth tabs of the Analytics page, permission
`analytics.view`. Each load is one `_reveal`: one audit row naming the view,
then the read-only bypass session, exactly as the other tabs.

**Banded here, floored here.** `analytics_depth_repository` returns counts
keyed on stored values; this module turns them into the bands in
`admin.domain` and folds free text under `ANALYTICS_MIN_GROUP` into OTHER
before anything leaves the server. A closed vocabulary (work status, notice
period, a band) is a count over the whole population and is not folded,
exactly as the Growth tab's bands and locales are not. A median is null
under the floor.

**Never gender, never age, never a score.** Gender is not read (a client
decision, see the approach doc); a passing year is read only as how long ago
a course ended; scores only as bands.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Any, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.reference import INDIAN_STATES
from app.core.tenant import TenantContext
from app.modules.admin import analytics_depth_repository as repo
from app.modules.admin.analytics_schemas import (
    BandSplit,
    Breakdown,
    DiscoveryUse,
    EmployerProfile,
    EmployersAnalytics,
    EmployerTable,
    EmployerTableRow,
    FunnelStep,
    HoursRow,
    JobMix,
    JobOutcomes,
    MedianRow,
    PeopleAnalytics,
    PeopleBands,
    PeopleField,
    PeoplePlaces,
    PeopleProfile,
    PeopleQuality,
    PeopleVisibility,
    PeopleWants,
    Responsiveness,
    RetentionCohort,
    SubscriptionHealth,
    SupplyDemand,
    SupplyDemandRow,
    Trust,
    VisibilityRow,
)
from app.modules.admin.analytics_service import (
    _float,
    _kpi,
    _range_meta,
    _read,
    _window,
    _window_out,
)
from app.modules.admin.domain import (
    ANALYTICS_MIN_GROUP,
    EDUCATION_ORDER,
    EXPERIENCE_BANDS,
    GRADUATION_RECENCY,
    IST,
    JOB_EXPERIENCE_BANDS,
    NOTICE_PERIODS,
    OPENINGS_BANDS,
    PAY_BANDS,
    TEAM_SIZES,
    experience_band,
    fold_small,
    graduation_recency,
    median,
    months_band,
    offered_pay_band,
    openings_band,
    ordered,
    pay_band,
    rate,
    team_size,
)
from app.modules.admin.service import _now
from app.modules.candidate.career import education_level_of
from app.modules.jobs.domain import EDUCATION_LEVELS

_STATE_NAMES = {r.code: r.name for r in INDIAN_STATES}

#: The segments, re-exported so the router need not import the repository.
PeopleFilter = repo.PeopleFilter
EmployerFilter = repo.EmployerFilter
#: The band names, best first, as `scoring.domain.BANDS` ranks them.
NOT_GIVEN = "NOT_GIVEN"


Dims = dict[str, dict[str | None, int]]


def _dims(rows: Iterable[Mapping[Any, Any]]) -> Dims:
    out: Dims = defaultdict(dict)
    for row in rows:
        dim = str(row["dim"])
        out[dim][row["key"]] = out[dim].get(row["key"], 0) + int(row["n"])
    return out


def _bd(pairs: Iterable[tuple[str, int]]) -> list[Breakdown]:
    return [Breakdown(key=k, count=n) for k, n in pairs]


def _given(counts: Mapping[str | None, int]) -> dict[str, int]:
    """A closed vocabulary's counts, nothing-given as NOT_GIVEN."""
    out: dict[str, int] = defaultdict(int)
    for key, n in counts.items():
        out[key or NOT_GIVEN] += n
    return dict(out)


def _by_count(counts: Mapping[str | None, int]) -> list[Breakdown]:
    """A closed vocabulary, largest first, NOT_GIVEN last."""
    given = _given(counts)
    rows = sorted(((k, n) for k, n in given.items() if k != NOT_GIVEN), key=lambda r: (-r[1], r[0]))
    if given.get(NOT_GIVEN):
        rows.append((NOT_GIVEN, given[NOT_GIVEN]))
    return _bd(rows)


def _free_text(counts: Mapping[str | None, int], *, limit: int = 15) -> list[Breakdown]:
    """Free text: the named groups at or above the floor, the rest OTHER.
    Nothing given is left out -- it is not a value of the field."""
    return _bd(fold_small([(k, n) for k, n in counts.items() if k], limit=limit))


def _banded(counts: Mapping[str, int], order: tuple[str, ...]) -> list[Breakdown]:
    return _bd(ordered(dict(counts), order))


def _education_level(qualification: str | None) -> str:
    if not qualification:
        return NOT_GIVEN
    rank = education_level_of(qualification)
    return "OTHER" if rank is None else EDUCATION_LEVELS[rank]


def _experience_of(key: str | None) -> str:
    """The `experience` dimension's key is `work_status:months`."""
    status, _, months = (key or "-:0").partition(":")
    return experience_band(work_status="" if status == "-" else status, months=int(months or 0))


def _days(values: Iterable[Any]) -> float | None:
    found = median([float(v) for v in values if v is not None])
    return None if found is None else round(found, 1)


def _steps(row: Mapping[Any, Any], keys: tuple[str, ...]) -> list[FunnelStep]:
    return [FunnelStep(key=k, count=int(row[k])) for k in keys]


def _band_splits(
    rows: Iterable[tuple[str, str, int, int]], order: tuple[str, ...]
) -> list[BandSplit]:
    """`(segment, band, band_rank, n)` rows as one split per segment, in the
    segment's natural order, a segment under the floor left out."""
    by_segment: dict[str, dict[tuple[int, str], int]] = defaultdict(lambda: defaultdict(int))
    for segment, band, rank, n in rows:
        by_segment[segment][(rank, band)] += n
    splits: list[BandSplit] = []
    for segment, _total in ordered({k: sum(v.values()) for k, v in by_segment.items()}, order):
        bands = by_segment[segment]
        total = sum(bands.values())
        if total < ANALYTICS_MIN_GROUP:
            continue
        splits.append(
            BandSplit(
                key=segment,
                total=total,
                bands=[Breakdown(key=band, count=n) for (_rank, band), n in sorted(bands.items())],
            )
        )
    return splits


# ---------------------------------------------------------------------------
# People
# ---------------------------------------------------------------------------
PEOPLE_JOURNEY = (
    "signed_up",
    "resume_in",
    "approved",
    "paid",
    "profile_complete",
    "scored",
    "applied",
    "hired",
)


async def people(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    segment: repo.PeopleFilter | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> PeopleAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    previous = window.previous
    flt = segment or repo.PeopleFilter()
    s, e = window.start_at, window.end_at
    meta = {**_range_meta(window), "segmented": flt.active}
    async with _read(session, ctx, "people", request_id, **meta) as reader:
        dims = _dims(await repo.people_dimensions(reader, flt))
        pay_rows = await repo.people_pay_by_experience(reader, flt)
        band_rows = await repo.people_bands(reader, flt)
        snap = await repo.people_snapshot(reader, flt)
        cur = await repo.people_window(reader, flt, s=s, e=e)
        prev = await repo.people_window(reader, flt, s=previous.start_at, e=previous.end_at)
        journey = await repo.people_journey(reader, flt, s=s, e=e)
        seen = await repo.people_visibility(reader, flt, s=s, e=e)
        quality = await repo.people_quality(reader, flt, s=s, e=e)
        cohorts = await repo.people_retention(
            reader,
            flt,
            end_day=window.end,
            weeks=RETENTION_COHORTS,
            today=now.astimezone(IST).date(),
        )
        supply = await repo.supply_demand(reader, flt)

    active = int(snap["active"])

    def share(key: str) -> float | None:
        return _float(rate(int(snap[key]), active))

    kpis = [
        _kpi("candidate_signups", cur["signups"], prev["signups"], "count"),
        _kpi("active_candidates", cur["active"], prev["active"], "count"),
        _kpi("applicants", cur["applicants"], prev["applicants"], "count"),
        _kpi("candidates_hired", cur["hired"], prev["hired"], "count"),
        _kpi("candidate_accounts", active, None, "count"),
        _kpi("profile_complete_rate", share("profile_complete"), None, "ratio"),
        _kpi("scored_rate", share("scored"), None, "ratio"),
        _kpi("with_access_rate", share("with_access"), None, "ratio"),
        _kpi("ever_applied_rate", share("ever_applied"), None, "ratio"),
    ]

    this_year = now.astimezone(IST).year
    experience: dict[str, int] = defaultdict(int)
    for key, n in dims["experience"].items():
        experience[_experience_of(key)] += n
    education: dict[str, int] = defaultdict(int)
    for key, n in dims["qualification"].items():
        education[_education_level(key)] += n
    recency: dict[str, int] = defaultdict(int)
    for key, n in dims["passing_year"].items():
        year = int(key) if key and key.isdigit() else None
        recency[graduation_recency(year, this_year=this_year)] += n
    expected: dict[str, int] = defaultdict(int)
    for key, n in dims["expected_pay"].items():
        if key == "USD":
            expected["OTHER_CURRENCY"] += n
        else:
            expected[pay_band(float(key) if key else None)] += n

    pay_values: dict[str, list[float]] = defaultdict(list)
    for row in pay_rows:
        band = experience_band(work_status=row["work_status"], months=int(row["months"]))
        pay_values[band].extend([float(row["pay"])] * int(row["n"]))
    pay_by_experience = []
    for band in EXPERIENCE_BANDS:
        values = pay_values.get(band)
        if not values:
            continue
        found = median(values)
        pay_by_experience.append(
            MedianRow(
                key=band,
                count=len(values),
                median_minor=None if found is None else round(found * 100),
            )
        )

    overall: dict[tuple[int, str], int] = defaultdict(int)
    by_exp: list[tuple[str, str, int, int]] = []
    by_edu: list[tuple[str, str, int, int]] = []
    for row in band_rows:
        n = int(row["n"])
        band, rank = str(row["band"]), int(row["band_rank"])
        overall[(rank, band)] += n
        by_exp.append(
            (
                experience_band(work_status=row["work_status"], months=int(row["months"])),
                band,
                rank,
                n,
            )
        )
        by_edu.append((_education_level(row["qualification"]), band, rank, n))

    states: dict[str, int] = defaultdict(int)
    for code, n in dims["state"].items():
        states[_STATE_NAMES.get(code or "", NOT_GIVEN)] += n
    given_states = [(k, n) for k, n in states.items() if k != NOT_GIVEN]

    return PeopleAnalytics(
        window=_window_out(window, now),
        kpis=kpis,
        journey=_steps(journey, PEOPLE_JOURNEY),
        median_days_to_score=_days(journey["days_to_score"]),
        median_days_to_first_application=_days(journey["days_to_apply"]),
        profile=PeopleProfile(
            work_status=_by_count(dims["work_status"]),
            currently_employed=_by_count(dims["currently_employed"]),
            experience=_banded(experience, EXPERIENCE_BANDS),
            education=_banded(education, EDUCATION_ORDER),
            course_type=_by_count(dims["course_type"]),
            graduation_recency=_banded(recency, GRADUATION_RECENCY),
            courses=_free_text(dims["course"]),
            specializations=_free_text(dims["specialization"]),
        ),
        work=PeopleField(
            industries=_free_text(dims["industry"]),
            departments=_free_text(dims["department"]),
            role_categories=_free_text(dims["role_category"]),
            job_roles=_free_text(dims["job_role"]),
            skills=_free_text(dims["skill"], limit=25),
        ),
        wants=PeopleWants(
            expected_pay=_banded(expected, PAY_BANDS),
            pay_by_experience=pay_by_experience,
            notice_period=_banded(_given(dims["notice_period"]), NOTICE_PERIODS),
            work_modes=_by_count(dims["work_mode"]),
            job_types=_by_count(dims["job_type"]),
            preferred_roles=_free_text(dims["preferred_role"]),
            preferred_industries=_free_text(dims["preferred_industry"]),
            open_to_relocation=_by_count(dims["relocation"]),
        ),
        places=PeoplePlaces(
            states=_bd(fold_small(given_states, limit=15)),
            cities=_free_text(dims["city"]),
            preferred_locations=_free_text(dims["preferred_location"]),
            locales=_by_count(dims["locale"]),
        ),
        bands=PeopleBands(
            overall=[Breakdown(key=b, count=n) for (_r, b), n in sorted(overall.items())],
            by_experience=_band_splits(by_exp, EXPERIENCE_BANDS),
            by_education=_band_splits(by_edu, EDUCATION_ORDER),
        ),
        visibility=_visibility(seen, active),
        quality=_quality(quality),
        retention=[_cohort(row) for row in cohorts],
        supply_demand=_supply_demand(supply),
    )


# ---------------------------------------------------------------------------
# Employers
# ---------------------------------------------------------------------------
EMPLOYER_JOURNEY = (
    "signed_up",
    "kyb_submitted",
    "verified",
    "first_job",
    "paid",
    "first_reveal",
    "first_hire",
)


async def employers(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    segment: repo.EmployerFilter | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> EmployersAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    previous = window.previous
    flt = segment or repo.EmployerFilter()
    s, e = window.start_at, window.end_at
    meta = {**_range_meta(window), "segmented": flt.active}
    async with _read(session, ctx, "employers", request_id, **meta) as reader:
        dims = _dims(await repo.employer_dimensions(reader, flt))
        jobs = _dims(await repo.job_dimensions(reader, flt, s=s, e=e))
        snap = await repo.employers_snapshot(reader, flt)
        cur = await repo.employers_window(reader, flt, s=s, e=e)
        prev = await repo.employers_window(reader, flt, s=previous.start_at, e=previous.end_at)
        journey = await repo.employers_journey(reader, flt, s=s, e=e)
        outcomes = await repo.employer_outcomes(reader, flt, s=s, e=e)
        bands = await repo.applicant_bands(reader, flt, s=s, e=e)
        pace = await repo.employer_responsiveness(reader, flt, s=s, e=e)
        discovery = await repo.employer_discovery(reader, flt, s=s, e=e)
        subs = await repo.employer_subscriptions(reader, flt, s=s, e=e)
        trust = await repo.employer_trust(reader, flt, s=s, e=e)

    kpis = [
        _kpi("employer_signups", cur["signups"], prev["signups"], "count"),
        _kpi("jobs_published", cur["jobs_published"], prev["jobs_published"], "count"),
        _kpi("employers_hiring", cur["hiring"], prev["hiring"], "count"),
        _kpi("employers_revealing", cur["revealing"], prev["revealing"], "count"),
        _kpi("organisations", snap["organisations"], None, "count"),
        _kpi("verified", snap["verified"], None, "count"),
        _kpi("paying", snap["paying"], None, "count"),
        _kpi("with_live_job", snap["with_live_job"], None, "count"),
    ]

    states: dict[str, int] = defaultdict(int)
    for code, n in dims["state"].items():
        states[_STATE_NAMES.get(code or "", NOT_GIVEN)] += n
    teams: dict[str, int] = defaultdict(int)
    for key, n in dims["team_size"].items():
        teams[team_size(int(key or 0))] += n

    published = sum(jobs["work_mode"].values())
    experience: dict[str, int] = defaultdict(int)
    for key, n in jobs["experience_months"].items():
        months = int(key) if key else 0
        experience["ANY" if months <= 0 else months_band(months)] += n
    openings: dict[str, int] = defaultdict(int)
    for key, n in jobs["openings"].items():
        openings[openings_band(int(key) if key and key.isdigit() else None)] += n
    offered: dict[str, int] = defaultdict(int)
    for key, n in jobs["offered_pay"].items():
        period, _, mid = (key or ":").partition(":")
        offered[offered_pay_band(period, float(mid or 0))] += n
    disclosed = sum(n for k, n in jobs["salary_disclosed"].items() if k == "true")
    with_score = jobs["min_score"].get("YES", 0)

    return EmployersAnalytics(
        window=_window_out(window, now),
        kpis=kpis,
        journey=_steps(journey, EMPLOYER_JOURNEY),
        median_days_to_verify=_days(journey["days_to_verify"]),
        median_days_to_first_job=_days(journey["days_to_first_job"]),
        profile=EmployerProfile(
            employer_types=_by_count(dims["employer_type"]),
            industries=_by_count(dims["industry"]),
            sizes=_by_count(dims["size"]),
            states=_bd(fold_small([(k, n) for k, n in states.items() if k != NOT_GIVEN], limit=15))
            + (
                [Breakdown(key=NOT_GIVEN, count=states[NOT_GIVEN])] if states.get(NOT_GIVEN) else []
            ),
            cities=_free_text(dims["city"]),
            kyb_status=_by_count(dims["kyb_status"]),
            status=_by_count(dims["status"]),
            team_sizes=_banded(teams, TEAM_SIZES),
            team_roles=_by_count(dims["team_role"]),
        ),
        jobs=JobMix(
            published=published,
            job_types=_by_count(jobs["job_type"]),
            employment_types=_by_count(jobs["employment_type"]),
            work_modes=_by_count(jobs["work_mode"]),
            education_minimum=_banded(_given(jobs["education_minimum"]), EDUCATION_ORDER),
            experience=_banded(experience, JOB_EXPERIENCE_BANDS),
            offered_pay=_banded(offered, PAY_BANDS),
            salary_disclosed_rate=_float(rate(disclosed, published)),
            openings=_banded(openings, OPENINGS_BANDS),
            application_method=_by_count(jobs["application_method"]),
            screening=_by_count(jobs["screening"]),
            priority=_by_count(jobs["priority"]),
            timeline=_by_count(jobs["timeline"]),
            visibility=_by_count(jobs["visibility"]),
            with_minimum_score_rate=_float(rate(with_score, published)),
            locations=_free_text(jobs["location"]),
            industries=_free_text(jobs["job_industry"]),
        ),
        outcomes=_outcomes(outcomes, bands),
        responsiveness=_responsiveness(pace),
        discovery=_discovery(discovery),
        subscriptions=_subscriptions(subs),
        trust=_trust(trust),
    )


async def employer_table(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    sort: str = "signed_up",
    order: Literal["asc", "desc"] = "desc",
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
    segment: repo.EmployerFilter | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> EmployerTable:
    now = _now(now)
    window = _window(start, end, now)
    search = (q or "").strip() or None
    flt = segment or repo.EmployerFilter()
    meta: dict[str, Any] = {
        **_range_meta(window),
        "sort": sort,
        "searched": search is not None,
        "segmented": flt.active,
    }
    async with _read(session, ctx, "employer_table", request_id, **meta) as reader:
        rows = await repo.employer_table(
            reader,
            flt,
            s=window.start_at,
            e=window.end_at,
            sort=sort,
            descending=order == "desc",
            q=search,
            limit=limit,
            offset=offset,
        )
    page = rows[:limit]
    return EmployerTable(
        window=_window_out(window, now),
        has_more=len(rows) > limit,
        rows=[
            EmployerTableRow(
                tenant_id=str(r["id"]),
                name=r["name"] or "",
                employer_type=r["employer_type"],
                industry=r["industry"],
                size=r["employee_count_band"],
                state=_STATE_NAMES.get(r["state"] or "", r["state"]),
                city=r["city"],
                kyb_status=r["kyb_status"],
                status=r["status"],
                signed_up_at=r["created_at"],
                live_jobs=int(r["live_jobs"]),
                jobs_published=int(r["jobs_published"]),
                applications=int(r["applications"]),
                reveals=int(r["reveals"]),
                hires=int(r["hires"]),
                disputes=int(r["disputes"]),
                plan_code=r["plan_code"],
                last_active_at=r["last_active_at"],
            )
            for r in page
        ],
    )


# ---------------------------------------------------------------------------
# Phase 2 and 3: visibility, quality, retention, supply against demand, and
# what employers do once they are in (2026-12-02)
# ---------------------------------------------------------------------------
#: Weekly signup cohorts on the retention grid, newest last.
RETENTION_COHORTS = 12
#: Rows of each supply-against-demand list.
SUPPLY_ROWS = 15


def _hours(values: Iterable[Any]) -> float | None:
    found = median([float(v) for v in values if v is not None])
    return None if found is None else round(found, 1)


def _pairs(items: Iterable[Mapping[Any, Any]] | None) -> list[Breakdown]:
    """`[{key, count}]` from a jsonb list, a missing key as NOT_GIVEN."""
    return [
        Breakdown(key=str(item["key"] or NOT_GIVEN), count=int(item["count"]))
        for item in items or []
    ]


def _per_1000(count: int, base: int) -> float | None:
    return None if base == 0 else round(count * 1000 / base, 1)


def _visibility(rows: Iterable[Mapping[Any, Any]], active: int) -> PeopleVisibility:
    by_metric = {row["metric"]: row for row in rows}
    out = []
    for metric in repo.VISIBILITY_METRICS:
        row = by_metric.get(metric)
        if row is None:
            out.append(VisibilityRow(key=metric, total=0, reached=0, median_per_person=None))
            continue
        out.append(
            VisibilityRow(
                key=metric,
                total=int(row["total"]),
                reached=int(row["candidates"]),
                median_per_person=_hours(row["per_candidate"]),
            )
        )
    viewed = by_metric.get("PROFILE_VIEW")
    return PeopleVisibility(
        rows=out,
        viewed_rate=_float(rate(int(viewed["candidates"]) if viewed else 0, active)),
    )


def _quality(row: Mapping[Any, Any]) -> PeopleQuality:
    active = int(row["active"])
    privacy = _pairs(row["privacy_requests"])
    support = _pairs(row["support_topics"])
    severity = {b.key: b.count for b in _pairs(row["signals"])}
    return PeopleQuality(
        cv_sources=_pairs(row["cv_sources"]),
        parses=_pairs(row["parses"]),
        parse_failures=_pairs(row["parse_failures"]),
        signals=[
            Breakdown(key=k, count=severity[k]) for k in ("HIGH", "MEDIUM", "LOW") if k in severity
        ],
        held_back=int(row["held_back"]),
        privacy_requests=privacy,
        privacy_per_1000=_per_1000(sum(b.count for b in privacy), active),
        support_topics=support,
        support_per_1000=_per_1000(sum(b.count for b in support), active),
    )


def _cohort(row: Mapping[Any, Any]) -> RetentionCohort:
    size = int(row["size"])
    returned: dict[str, float | None] = {}
    for week in repo.RETENTION_WEEKS:
        eligible = int(row[f"eligible_{week}"])
        if size < ANALYTICS_MIN_GROUP or eligible < ANALYTICS_MIN_GROUP:
            returned[str(week)] = None
        else:
            returned[str(week)] = _float(rate(int(row[f"retained_{week}"]), eligible))
    return RetentionCohort(week_start=row["week_start"], size=size, returned=returned)


def _supply_demand(rows: Iterable[Mapping[Any, Any]]) -> SupplyDemand:
    """A row stays when jobs ask for it or enough candidates offer it; the
    candidate side under the floor is null, never a small number."""
    lists: dict[str, list[SupplyDemandRow]] = defaultdict(list)
    for row in rows:
        candidates, jobs = int(row["candidates"]), int(row["jobs"])
        if not row["key"] or (jobs == 0 and candidates < ANALYTICS_MIN_GROUP):
            continue
        lists[row["dim"]].append(
            SupplyDemandRow(
                key=row["key"],
                candidates=candidates if candidates >= ANALYTICS_MIN_GROUP else None,
                live_jobs=jobs,
            )
        )

    def top(dim: str) -> list[SupplyDemandRow]:
        found = sorted(lists[dim], key=lambda r: (-r.live_jobs, -(r.candidates or 0), r.key))
        return found[:SUPPLY_ROWS]

    return SupplyDemand(cities=top("city"), skills=top("skill"))


def _outcomes(row: Mapping[Any, Any], bands: Iterable[Mapping[Any, Any]]) -> JobOutcomes:
    return JobOutcomes(
        published=int(row["published"]),
        week_old=int(row["week_old"]),
        none_in_first_week=int(row["none_in_7_days"]),
        with_hire=int(row["with_hire"]),
        closed_without_hire=int(row["closed_without_hire"]),
        median_applicants_per_job=_hours(row["applicants_per_job"]),
        median_hours_to_first_applicant=_hours(row["hours_to_first"]),
        applicant_bands=[
            Breakdown(key=str(b["band"]), count=int(b["n"]))
            for b in sorted(bands, key=lambda b: int(b["band_rank"]))
        ],
    )


def _responsiveness(row: Mapping[Any, Any]) -> Responsiveness:
    step_hours: Mapping[str, list[float]] = row["step_hours"] or {}
    endings = _pairs(row["endings"])
    ended = sum(b.count for b in endings)
    expired = sum(b.count for b in endings if b.key == "EXPIRED")
    return Responsiveness(
        median_hours_to_first_action=_hours(row["first_action_hours"]),
        steps=[
            HoursRow(key=step, count=len(step_hours[step]), median_hours=_hours(step_hours[step]))
            for step in repo.STEPS
            if step in step_hours
        ],
        endings=endings,
        expired_rate=_float(rate(expired, ended)),
        messages=_pairs(row["messages"]),
    )


def _discovery(row: Mapping[Any, Any]) -> DiscoveryUse:
    paying, reveals = int(row["paying"]), int(row["reveals"])
    accepted, declined = int(row["accepted"]), int(row["declined"])
    return DiscoveryUse(
        reveals=reveals,
        revealing=int(row["revealing"]),
        paying=paying,
        reveals_per_paying=None if paying == 0 else round(reveals / paying, 1),
        anomaly_flags=int(row["anomaly_flags"]),
        saved=int(row["saved"]),
        invited=int(row["invited"]),
        accepted=accepted,
        declined=declined,
        acceptance_rate=_float(rate(accepted, accepted + declined)),
    )


def _subscriptions(row: Mapping[Any, Any]) -> SubscriptionHealth:
    paying = int(row["paying"])
    return SubscriptionHealth(
        paying=paying,
        by_plan=_pairs(row["by_plan"]),
        auto_renew_rate=_float(rate(int(row["auto_renew"]), paying)),
        started=int(row["started"]),
        renewed=int(row["renewed"]),
        lapsed=int(row["lapsed"]),
        cancelled=int(row["cancelled"]),
        quiet=int(row["quiet"]),
    )


def _trust(row: Mapping[Any, Any]) -> Trust:
    hires = int(row["hires"])
    decisions = _pairs(row["decisions"])
    decided = sum(b.count for b in decisions)
    by = {b.key: b.count for b in decisions}
    return Trust(
        disputes=_pairs(row["disputes"]),
        hires=hires,
        disputes_per_100_hires=(
            None if hires == 0 else round(int(row["hire_disputes"]) * 100 / hires, 1)
        ),
        suspended=int(row["suspended"]),
        decisions=decisions,
        send_back_rate=_float(rate(by.get("MORE_INFO_REQUIRED", 0), decided)),
        rejection_rate=_float(rate(by.get("REJECTED", 0), decided)),
        median_hours_to_review=_hours(row["review_hours"]),
    )
