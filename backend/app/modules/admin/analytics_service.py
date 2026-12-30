"""admin - analytics (2026-12-01)

The Analytics page and the metric strips on the other console pages.

**Every load is one cross-tenant read**, so it goes through `service._reveal`
like the dashboard: one audit row (`target_type = "admin_analytics"`, the
view's name in metadata, never a figure), then the read-only bypass session.

**Read live, never cached.** A strip on a queue page must move when the
reviewer clears an item, and the figures are cheap at the platform's size.
If they stop being cheap, the answer is a nightly table, not a cache.

**Money needs `analytics.view`,** which the page requires. The Home strip is
for every member of staff, so its payment figures are null for anyone without
it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, datetime, time
from typing import Any, Literal

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction
from app.core.errors import AppError
from app.core.tenant import TenantContext
from app.modules.admin import analytics_repository as repo
from app.modules.admin.analytics_schemas import (
    Activation,
    AddonsAnalytics,
    AnalyticsOverview,
    Breakdown,
    BuilderStats,
    CandidatesStrip,
    CheckoutStats,
    CollegeAnalytics,
    CollegeRow,
    CourseRow,
    CoursesStrip,
    CourseStripRow,
    DayValues,
    DiscountsStrip,
    DisputeStrip,
    EmployerInterviewKindCounts,
    GrowthAnalytics,
    IntegrityStrip,
    InterviewCounts,
    InterviewKindCounts,
    InterviewStats,
    Kpi,
    KybStrip,
    LeadCohort,
    LeadsStrip,
    LessonRow,
    Liquidity,
    MandateStats,
    MarketplaceAnalytics,
    OrganisationsStrip,
    PlanRow,
    PlatformHealth,
    PulseStrip,
    ResumePipeline,
    RevenueAnalytics,
    RuleRow,
    ShortlistStats,
    SubscriptionMoves,
    SupportStrip,
    Window,
)
from app.modules.admin.domain import (
    ANALYTICS_MIN_CITY_COUNT,
    IST,
    AnalyticsWindow,
    analytics_window,
    change_ratio,
    monthly_value,
    rate,
)
from app.modules.admin.service import _now, _reveal

#: Stages of the funnel, in order, as `analytics_repository.application_funnel` names them.
FUNNEL_STAGES = ("submitted", "viewed", "shortlisted", "interview", "decision", "hired")
OUTCOMES = ("rejected", "withdrawn", "expired")


class AnalyticsWindowError(AppError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "analytics_window_invalid"
    title = "The date range is not valid"


def _window(start: date | None, end: date | None, now: datetime) -> AnalyticsWindow:
    try:
        return analytics_window(start, end, now=now)
    except ValueError as exc:
        raise AnalyticsWindowError(params={"reason": str(exc)}) from exc


def _window_out(window: AnalyticsWindow, now: datetime) -> Window:
    previous = window.previous
    return Window(
        start=window.start,
        end=window.end,
        previous_start=previous.start,
        previous_end=previous.end,
        generated_at=now,
    )


def _series(
    window: AnalyticsWindow, rows: Iterable[Mapping[Any, Any]], keys: tuple[str, ...]
) -> list[DayValues]:
    """Every day of the window with every key, zeros included."""
    found: dict[tuple[date, str], int] = {}
    for row in rows:
        found[(row["day"], row["key"])] = found.get((row["day"], row["key"]), 0) + int(row["n"])
    return [
        DayValues(date=day, values={k: found.get((day, k), 0) for k in keys})
        for day in window.dates()
    ]


def _breakdowns(items: Iterable[Mapping[Any, Any]]) -> list[Breakdown]:
    return [
        Breakdown(
            key=str(item["key"]),
            count=int(item["count"]),
            amount_minor=None if item.get("amount_minor") is None else int(item["amount_minor"]),
        )
        for item in items
    ]


def _float(value: Any) -> float | None:
    return None if value is None else round(float(value), 4)


Unit = Literal["count", "money_minor", "ratio", "hours"]


def _kpi(key: str, value: float | None, previous: float | None, unit: Unit) -> Kpi:
    """A rate with nothing to divide by stays None on either side: no data,
    never 0%, and then no change either."""
    return Kpi(
        key=key,
        value=value,
        previous=previous,
        change=None if value is None or previous is None else change_ratio(value, previous),
        unit=unit,
    )


def _read(
    session: AsyncSession, ctx: TenantContext, view: str, request_id: str | None, **extra: Any
) -> Any:
    return _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="admin_analytics",
        target_id=None,
        request_id=request_id,
        metadata={"view": view, **extra},
    )


def _daily_keys(strip: str) -> tuple[str, ...]:
    return tuple(key for key, *_ in repo.STRIP_DAILY[strip])


def _range_meta(window: AnalyticsWindow) -> dict[str, str]:
    return {"start": window.start.isoformat(), "end": window.end.isoformat()}


# ---------------------------------------------------------------------------
# The Analytics page
# ---------------------------------------------------------------------------
async def overview(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> AnalyticsOverview:
    now = _now(now)
    window = _window(start, end, now)
    previous = window.previous
    async with _read(session, ctx, "overview", request_id, **_range_meta(window)) as reader:
        cur = await repo.headline(reader, s=window.start_at, e=window.end_at)
        prev = await repo.headline(reader, s=previous.start_at, e=previous.end_at)
        cur_liq = await repo.liquidity(reader, s=window.start_at, e=window.end_at)
        prev_liq = await repo.liquidity(reader, s=previous.start_at, e=previous.end_at)
        paying = await repo.paying_employers_now(reader)
        health = await repo.health(reader)

    def net(row: Mapping[Any, Any]) -> int:
        return int(row["gross_minor"]) - int(row["refunds_minor"])

    def conv(row: Mapping[Any, Any]) -> float | None:
        return _float(rate(int(row["candidates_converted"]), int(row["candidate_signups"])))

    def liq(row: Mapping[Any, Any]) -> float | None:
        return _float(rate(int(row["with_applicant_7"]), int(row["jobs_published"])))

    kpis = [
        _kpi("net_revenue", net(cur), net(prev), "money_minor"),
        _kpi("new_payers", cur["new_payers"], prev["new_payers"], "count"),
        _kpi("candidate_signups", cur["candidate_signups"], prev["candidate_signups"], "count"),
        _kpi("employer_signups", cur["employer_signups"], prev["employer_signups"], "count"),
        _kpi("active_candidates", cur["active_candidates"], prev["active_candidates"], "count"),
        _kpi("applications", cur["applications"], prev["applications"], "count"),
        _kpi("hires", cur["hires"], prev["hires"], "count"),
        _kpi("candidate_conversion", conv(cur), conv(prev), "ratio"),
        _kpi("job_applicant_rate", liq(cur_liq), liq(prev_liq), "ratio"),
        Kpi(key="paying_employers", value=paying, previous=None, change=None, unit="count"),
    ]
    return AnalyticsOverview(
        window=_window_out(window, now),
        kpis=kpis,
        health=PlatformHealth(**dict(health)),
    )


async def growth(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> GrowthAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "growth", request_id, **_range_meta(window)) as reader:
        signups = await repo.signups_daily(reader, s=window.start_at, e=window.end_at)
        active = await repo.daily_active(reader, start=window.start, end=window.end)
        active_total = await repo.active_in_window(reader, start=window.start, end=window.end)
        act = await repo.activation(reader, s=window.start_at, e=window.end_at)
        bands = await repo.band_counts(reader)
        cities = await repo.city_counts(reader)
        locales = await repo.locale_counts(reader)

    daily_active = _series(window, active, ("active",))
    average = sum(d.values["active"] for d in daily_active) / window.days
    return GrowthAnalytics(
        window=_window_out(window, now),
        signups=_series(window, signups, ("candidate", "employer", "college")),
        daily_active=daily_active,
        activation=Activation(**dict(act)),
        active_in_window=active_total,
        average_daily_active=round(average, 2),
        stickiness=_float(rate(average, active_total)),
        bands=[Breakdown(key=r["key"], count=int(r["n"])) for r in bands],
        cities=fold_cities(cities),
        locales=[Breakdown(key=r["key"], count=int(r["n"])) for r in locales],
    )


def fold_cities(rows: Iterable[Mapping[Any, Any]], *, limit: int = 10) -> list[Breakdown]:
    """The largest cities at or above the floor, the rest as OTHER. A city
    under the floor is never named: a handful of people in one place is
    who they are."""
    named: list[Breakdown] = []
    other = 0
    for row in rows:
        n = int(row["n"])
        if n >= ANALYTICS_MIN_CITY_COUNT and len(named) < limit:
            named.append(Breakdown(key=str(row["key"]), count=n))
        else:
            other += n
    if other:
        named.append(Breakdown(key="OTHER", count=other))
    return named


async def revenue(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> RevenueAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    previous = window.previous
    async with _read(session, ctx, "revenue", request_id, **_range_meta(window)) as reader:
        daily = await repo.revenue_daily(reader, s=window.start_at, e=window.end_at)
        totals = await repo.revenue_breakdowns(reader, s=window.start_at, e=window.end_at)
        previous_gross = await repo.gross_revenue(reader, s=previous.start_at, e=previous.end_at)
        plans = await repo.live_plans(reader)
        checkout = await repo.checkout_stats(reader, s=window.start_at, e=window.end_at)
        moves = await repo.subscription_moves(reader, s=window.start_at, e=window.end_at)
        mandates = await repo.mandate_stats(reader, s=window.start_at, e=window.end_at)

    plan_rows = [
        PlanRow(
            plan_code=p["plan_code"],
            audience=p["audience"],
            period=p["period"],
            active_subscribers=int(p["n"]),
            monthly_value_minor=monthly_value(int(p["price_minor"]), p["period"]) * int(p["n"]),
        )
        for p in plans
    ]
    mrr = sum(p.monthly_value_minor for p in plan_rows)
    subscribers: dict[str, int] = {"CANDIDATE": 0, "EMPLOYER": 0, "COLLEGE": 0}
    for p in plan_rows:
        subscribers[p.audience] = subscribers.get(p.audience, 0) + p.active_subscribers
    gross = int(totals["gross_minor"])
    payers = int(totals["payers"])
    return RevenueAnalytics(
        window=_window_out(window, now),
        daily=_series(window, daily, ("CANDIDATE", "EMPLOYER", "COLLEGE")),
        gross_minor=gross,
        previous_gross_minor=previous_gross,
        refunds_minor=int(totals["refunds_minor"]),
        discounts_minor=int(totals["discounts_minor"]),
        complimentary_grants=int(totals["complimentary"]),
        by_audience=_breakdowns(totals["by_audience"]),
        by_purpose=_breakdowns(totals["by_purpose"]),
        mrr_minor=mrr,
        arr_minor=mrr * 12,
        active_subscribers=subscribers,
        plans=plan_rows,
        checkout=CheckoutStats(
            started=checkout["started"],
            succeeded=checkout["succeeded"],
            failed=checkout["failed"],
            pending=checkout["pending"],
            success_rate=_float(
                rate(checkout["succeeded"], checkout["succeeded"] + checkout["failed"])
            ),
        ),
        moves=SubscriptionMoves(**dict(moves)),
        mandates=MandateStats(
            debits_requested=mandates["requested"],
            succeeded=mandates["succeeded"],
            failed=mandates["failed"],
            success_rate=_float(
                rate(mandates["succeeded"], mandates["succeeded"] + mandates["failed"])
            ),
        ),
        revenue_per_payer_minor=gross // payers if payers else None,
    )


async def marketplace(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> MarketplaceAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    s, e = window.start_at, window.end_at
    async with _read(session, ctx, "marketplace", request_id, **_range_meta(window)) as reader:
        daily = await repo.marketplace_daily(reader, s=s, e=e)
        funnel = await repo.application_funnel(reader, s=s, e=e)
        liq = await repo.liquidity(reader, s=s, e=e)
        first_action = await repo.first_employer_action(reader, s=s, e=e)
        shortlists = await repo.shortlist_stats(reader, s=s, e=e)
        counts = await repo.market_counts(reader, s=s, e=e)
        jobs = await repo.job_breakdowns(reader, s=s, e=e)
        paying = await repo.paying_employers_now(reader)

    hires = int(counts["hires"])
    disputes = int(counts["hire_disputes"])
    live_jobs = int(counts["live_jobs"])
    return MarketplaceAnalytics(
        window=_window_out(window, now),
        daily=_series(window, daily, ("jobs_published", "applications", "hires")),
        funnel=[Breakdown(key=k, count=int(funnel[k])) for k in FUNNEL_STAGES],
        outcomes=[Breakdown(key=k, count=int(funnel[k])) for k in OUTCOMES],
        liquidity=Liquidity(
            jobs_published=liq["jobs_published"],
            with_applicant_in_7_days=liq["with_applicant_7"],
            with_hire_in_60_days=liq["with_hire_60"],
            applicant_rate=_float(rate(liq["with_applicant_7"], liq["jobs_published"])),
            hire_rate=_float(rate(liq["with_hire_60"], liq["jobs_published"])),
        ),
        median_hours_to_first_application=_float(liq["median_hours_to_application"]),
        median_hours_to_first_employer_action=_float(first_action),
        shortlists=ShortlistStats(
            **dict(shortlists),
            acceptance_rate=_float(
                rate(
                    shortlists["accepted"],
                    shortlists["accepted"] + shortlists["declined"],
                )
            ),
        ),
        candidates_revealed=counts["candidates_revealed"],
        revealing_employers=counts["revealing_employers"],
        hires=hires,
        hire_disputes=disputes,
        disputes_per_100_hires=_float(None if hires == 0 else disputes * 100 / hires),
        paying_employers=paying,
        live_jobs=live_jobs,
        jobs_per_paying_employer=_float(rate(live_jobs, paying)),
        job_locations=_breakdowns(jobs["locations"]),
        work_modes=_breakdowns(jobs["work_modes"]),
    )


async def addons(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> AddonsAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    s, e = window.start_at, window.end_at
    async with _read(session, ctx, "addons", request_id, **_range_meta(window)) as reader:
        courses = await repo.course_rows(reader, s=s, e=e)
        practice = [
            InterviewKindCounts(**dict(row)) for row in await repo.interview_stats(reader, s=s, e=e)
        ]
        employers = await repo.employer_interview_stats(reader, s=s, e=e)
        counts = await repo.addon_counts(reader, s=s, e=e)

    return AddonsAnalytics(
        window=_window_out(window, now),
        courses=[
            CourseRow(
                code=c["code"],
                title=c["title"],
                purchases=c["purchases"],
                completions=c["completions"],
                completion_rate=_float(rate(c["completions"], c["purchases"])),
                revenue_minor=int(c["revenue_minor"]),
            )
            for c in courses
        ],
        interviews=InterviewStats(
            by_kind=practice,
            **{
                name: sum(getattr(row, name) for row in practice)
                for name in InterviewCounts.model_fields
            },
        ),
        employer_interviews=[EmployerInterviewKindCounts(**dict(row)) for row in employers],
        questionnaires_submitted=counts["questionnaires"],
        builder=BuilderStats(
            drafts_started=counts["drafts"],
            downloaded=counts["downloaded"],
            downloads=int(counts["downloads"]),
            pushed=counts["pushed"],
            templates=_breakdowns(counts["templates"]),
        ),
        resumes=ResumePipeline(
            uploads=counts["uploads"],
            parse_failed=counts["parse_failed"],
            too_long=counts["too_long"],
            versions_created=counts["versions_created"],
            versions_confirmed=counts["versions_confirmed"],
            scores_computed=counts["scores_computed"],
            confirm_rate=_float(rate(counts["versions_confirmed"], counts["versions_created"])),
        ),
    )


async def colleges(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> CollegeAnalytics:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "colleges", request_id, **_range_meta(window)) as reader:
        totals = await repo.college_totals(reader, s=window.start_at, e=window.end_at)
        rows = await repo.college_rows(reader)

    t = dict(totals)
    return CollegeAnalytics(
        window=_window_out(window, now),
        paying_colleges=t["paying_colleges"],
        seats_allocated=int(t["seats_allocated"]),
        seats_used=int(t["seats_used"]),
        seat_utilisation=_float(rate(int(t["seats_used"]), int(t["seats_allocated"]))),
        linked_by_code=t["linked_by_code"],
        linked_by_invitation=t["linked_by_invitation"],
        invitations_sent=t["invitations_sent"],
        invitations_accepted=t["invitations_accepted"],
        invitation_acceptance=_float(rate(t["invitations_accepted"], t["invitations_sent"])),
        students_linked_now=t["students_linked_now"],
        students_scored=t["students_scored"],
        hires_of_linked_students=t["hires_of_linked"],
        colleges=[CollegeRow(**dict(r)) for r in rows],
    )


# ---------------------------------------------------------------------------
# Strips
# ---------------------------------------------------------------------------
async def pulse(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    request_id: str | None = None,
    now: datetime | None = None,
) -> PulseStrip:
    now = _now(now)
    today_start = datetime.combine(now.astimezone(IST).date(), time.min, IST)
    money = ctx.can("analytics.view")
    async with _read(session, ctx, "pulse", request_id) as reader:
        row = await repo.pulse(reader, now=now, today_start=today_start, money=money)
        health = await repo.health(reader)
    return PulseStrip(
        signups_7_days=row["signups_7"],
        signups_previous_7_days=row["signups_prev_7"],
        applications_7_days=row["applications_7"],
        applications_previous_7_days=row["applications_prev_7"],
        hires_7_days=row["hires_7"],
        hires_previous_7_days=row["hires_prev_7"],
        payments_today=row["payments_today"] if money else None,
        lifetime_revenue_minor=row["lifetime_revenue_minor"] if money else None,
        revenue_today_minor=int(row["revenue_today"]) if money else None,
        failed_payments_today=row["failed_today"] if money else None,
        outbox_pending=health["outbox_pending"],
        outbox_oldest_minutes=health["outbox_oldest_minutes"],
    )


async def kyb_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> KybStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "kyb", request_id, **_range_meta(window)) as reader:
        row = await repo.kyb_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "kyb", s=window.start_at, e=window.end_at)
    return KybStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("kyb")),
        submitted=row["submitted"],
        decided=row["decided"],
        approved=row["approved"],
        sent_back=row["sent_back"],
        rejected=row["rejected"],
        auto_approved=row["auto_approved"],
        resubmitted=row["resubmitted"],
        median_hours_to_decision=_float(row["median_hours"]),
        approval_rate=_float(rate(row["approved"], row["approved"] + row["rejected"])),
    )


async def integrity_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> IntegrityStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "integrity", request_id, **_range_meta(window)) as reader:
        row = await repo.integrity_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "integrity", s=window.start_at, e=window.end_at)
    return IntegrityStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("integrity")),
        raised=row["raised"],
        by_severity={"HIGH": row["high"], "MEDIUM": row["medium"], "LOW": row["low"]},
        resolved=row["resolved"],
        median_hours_to_resolve=_float(row["median_hours"]),
        held_back_now=row["held_back"],
        rules=[
            RuleRow(
                rule_id=r["rule_id"],
                raised=r["raised"],
                cleared=r["cleared"],
                confirmed=r["confirmed"],
                clear_rate=_float(rate(r["cleared"], r["cleared"] + r["confirmed"])),
            )
            for r in row["rules"]
        ],
    )


async def dispute_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> DisputeStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "disputes", request_id, **_range_meta(window)) as reader:
        row = await repo.dispute_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "disputes", s=window.start_at, e=window.end_at)
    hires = int(row["hires"])
    return DisputeStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("disputes")),
        opened=row["opened"],
        closed=row["closed"],
        by_kind=_breakdowns(row["by_kind"]),
        median_hours_to_close=_float(row["median_hours"]),
        unassigned_over_48_hours=row["unassigned_48"],
        hires=hires,
        hire_disputes=row["hire_disputes"],
        disputes_per_100_hires=_float(None if hires == 0 else row["hire_disputes"] * 100 / hires),
    )


async def support_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> SupportStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "support", request_id, **_range_meta(window)) as reader:
        row = await repo.support_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "support", s=window.start_at, e=window.end_at)
        active = await repo.active_in_window(reader, start=window.start, end=window.end)
    opened = int(row["opened"])
    return SupportStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("support")),
        opened=opened,
        closed=row["closed"],
        reopened=row["reopened"],
        open_now=row["open_now"],
        median_minutes_to_first_reply=_float(row["median_first_reply_minutes"]),
        median_hours_to_close=_float(row["median_close_hours"]),
        per_1000_active=_float(None if active == 0 else opened * 1000 / active),
        by_topic=_breakdowns(row["by_topic"]),
    )


async def leads_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> LeadsStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "leads", request_id, **_range_meta(window)) as reader:
        rows = await repo.lead_cohorts(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "leads", s=window.start_at, e=window.end_at)
    cohorts = [LeadCohort(**dict(r)) for r in rows]
    signed = sum(c.signed_up for c in cohorts)
    converted = sum(c.paid + c.college_seat for c in cohorts)
    return LeadsStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("leads")),
        cohorts=cohorts,
        conversion=_float(rate(converted, signed)),
    )


async def organisations_strip(
    session: AsyncSession, *, ctx: TenantContext, request_id: str | None = None
) -> OrganisationsStrip:
    async with _read(session, ctx, "organisations", request_id) as reader:
        row = await repo.organisations_strip(reader)
    return OrganisationsStrip(
        paying_employers=row["paying_employers"],
        employers_with_live_job=row["with_live_job"],
        quiet_paying_employers=row["quiet"],
        renewals_due_30_days=row["renewals_due"],
        paying_colleges=row["paying_colleges"],
        seats_allocated=int(row["seats_allocated"]),
        seats_used=int(row["seats_used"]),
    )


async def candidates_strip(
    session: AsyncSession, *, ctx: TenantContext, request_id: str | None = None
) -> CandidatesStrip:
    async with _read(session, ctx, "candidates", request_id) as reader:
        row = await repo.candidates_strip(reader)
    return CandidatesStrip(
        active=row["active"],
        scored=row["scored"],
        with_access=row["with_access"],
        held_back=row["held_back"],
        signed_up_7_days=row["signed_up_7"],
    )


async def courses_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> CoursesStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "courses", request_id, **_range_meta(window)) as reader:
        rows = await repo.course_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "courses", s=window.start_at, e=window.end_at)
    return CoursesStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("courses")),
        courses=[
            CourseStripRow(
                code=r["code"],
                title=r["title"],
                purchases=r["purchases"],
                learners_started=r["learners_started"],
                completions=r["completions"],
                revenue_minor=int(r["revenue_minor"]),
                lessons=[LessonRow(**lesson) for lesson in r["lessons"]],
            )
            for r in rows
        ],
    )


async def discounts_strip(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    start: date | None = None,
    end: date | None = None,
    request_id: str | None = None,
    now: datetime | None = None,
) -> DiscountsStrip:
    now = _now(now)
    window = _window(start, end, now)
    async with _read(session, ctx, "discounts", request_id, **_range_meta(window)) as reader:
        row = await repo.discount_strip(reader, s=window.start_at, e=window.end_at)
        daily = await repo.strip_daily(reader, "discounts", s=window.start_at, e=window.end_at)
    return DiscountsStrip(
        window=_window_out(window, now),
        daily=_series(window, daily, _daily_keys("discounts")),
        redemptions=row["redemptions"],
        discount_minor=int(row["discount_minor"]),
        net_revenue_minor=int(row["net_minor"]),
        list_revenue_minor=int(row["list_minor"]),
        repeat_rate_with_code=_float(rate(row["with_code_repeated"], row["with_code"])),
        repeat_rate_without_code=_float(rate(row["without_code_repeated"], row["without_code"])),
        top_codes=_breakdowns(row["top_codes"]),
    )
