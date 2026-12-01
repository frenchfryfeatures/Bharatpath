"""admin - the analytics responses (2026-12-01)

The Analytics page (`/admin/analytics/*`, capability `analytics`) and the
small metric strips on the other console pages, each gated by that page's
own capability.

**Nothing here names a person.** Counts, rates, money and organisation names
only -- an organisation is named on every console list already. Score
appears only as a band count (R11: a score is never explained, and a
histogram of raw values beside a filter is one). No age, no gender, ever
(invariant 5). Money is integer minor units.

A rate is `null` when there is nothing to divide by: "no data", never 0%.
"""

from __future__ import annotations

from datetime import date as date_
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Window(_Base):
    """The IST days the figures cover, both ends included, and the window of
    the same length just before it, which every "previous" figure reads."""

    start: date_
    end: date_
    previous_start: date_
    previous_end: date_
    generated_at: datetime


class Kpi(_Base):
    """One headline number with the same number for the previous window."""

    key: str
    value: float | None
    previous: float | None
    #: `(value - previous) / previous`; null when previous is 0 or missing.
    change: float | None
    unit: Literal["count", "money_minor", "ratio", "hours"]


class DayValues(_Base):
    """One IST day of a chart: a value per series, zeros included."""

    date: date_
    values: dict[str, int]


class Breakdown(_Base):
    """One slice of a total. `amount_minor` only where money is counted."""

    key: str
    count: int
    amount_minor: int | None = None


# ---------------------------------------------------------------------------
# The Analytics page
# ---------------------------------------------------------------------------
class PlatformHealth(_Base):
    #: Outbox events not yet published by the relay, and the oldest one's
    #: age. A large number means nothing is settling, notifying or scoring.
    outbox_pending: int
    outbox_oldest_minutes: int | None
    #: Confirmed resume versions with no score yet.
    scores_pending: int
    #: Export and deletion requests not yet completed, and those past due.
    privacy_requests_open: int
    privacy_requests_overdue: int


class AnalyticsOverview(_Base):
    window: Window
    kpis: list[Kpi]
    health: PlatformHealth


class Activation(_Base):
    """Of the accounts and organisations that signed up in the window, how
    many reached their first useful step."""

    candidates_signed_up: int
    candidates_scored: int
    candidates_paid: int
    employers_signed_up: int
    employers_verified: int
    employers_with_job: int
    employers_paid: int
    colleges_signed_up: int
    colleges_with_students: int
    colleges_paid: int


class GrowthAnalytics(_Base):
    window: Window
    #: `candidate`, `employer`, `college` per day.
    signups: list[DayValues]
    #: `active`: candidates who opened the app that day (streak days).
    daily_active: list[DayValues]
    activation: Activation
    #: Candidates active on any day of the window.
    active_in_window: int
    average_daily_active: float
    #: Average daily active over active in the window. Null with nobody active.
    stickiness: float | None
    #: Live candidates by score band (count only, never a score).
    bands: list[Breakdown]
    #: Candidates by declared city; a city under the floor is folded into OTHER.
    cities: list[Breakdown]
    locales: list[Breakdown]


class CheckoutStats(_Base):
    started: int
    succeeded: int
    failed: int
    pending: int
    success_rate: float | None


class SubscriptionMoves(_Base):
    """Subscription state changes in the window."""

    started: int
    renewed: int
    entered_grace: int
    recovered_from_grace: int
    lapsed: int
    cancelled: int


class MandateStats(_Base):
    debits_requested: int
    succeeded: int
    failed: int
    success_rate: float | None


class PlanRow(_Base):
    plan_code: str
    audience: str
    period: str
    active_subscribers: int
    monthly_value_minor: int


class RevenueAnalytics(_Base):
    window: Window
    #: Settled money per day, by `CANDIDATE`, `EMPLOYER`, `COLLEGE`.
    daily: list[DayValues]
    gross_minor: int
    previous_gross_minor: int
    refunds_minor: int
    #: Taken off list price by discount codes, complimentary grants included.
    discounts_minor: int
    complimentary_grants: int
    by_audience: list[Breakdown]
    by_purpose: list[Breakdown]
    #: Live subscriptions at list price, as a monthly figure. Today, not the window.
    mrr_minor: int
    arr_minor: int
    active_subscribers: dict[str, int]
    plans: list[PlanRow]
    checkout: CheckoutStats
    moves: SubscriptionMoves
    mandates: MandateStats
    #: Gross revenue over paying payers in the window.
    revenue_per_payer_minor: int | None


class Liquidity(_Base):
    """Jobs first published in the window, and how many met a candidate."""

    jobs_published: int
    with_applicant_in_7_days: int
    with_hire_in_60_days: int
    applicant_rate: float | None
    hire_rate: float | None


class ShortlistStats(_Base):
    saved: int
    invited: int
    accepted: int
    declined: int
    acceptance_rate: float | None


class MarketplaceAnalytics(_Base):
    window: Window
    #: `jobs_published`, `applications`, `hires` per day.
    daily: list[DayValues]
    #: Applications made in the window, by the furthest stage each reached.
    funnel: list[Breakdown]
    outcomes: list[Breakdown]
    liquidity: Liquidity
    median_hours_to_first_application: float | None
    median_hours_to_first_employer_action: float | None
    shortlists: ShortlistStats
    #: Distinct candidates opened, and the organisations that opened any.
    candidates_revealed: int
    revealing_employers: int
    hires: int
    hire_disputes: int
    disputes_per_100_hires: float | None
    paying_employers: int
    live_jobs: int
    jobs_per_paying_employer: float | None
    job_locations: list[Breakdown]
    work_modes: list[Breakdown]


class CourseRow(_Base):
    code: str
    title: str
    purchases: int
    completions: int
    completion_rate: float | None
    revenue_minor: int


class InterviewStats(_Base):
    purchased: int
    started: int
    completed: int
    evaluated: int
    evaluation_failed: int
    revenue_minor: int


class BuilderStats(_Base):
    drafts_started: int
    downloaded: int
    downloads: int
    pushed: int
    templates: list[Breakdown]


class ResumePipeline(_Base):
    uploads: int
    parse_failed: int
    too_long: int
    versions_created: int
    versions_confirmed: int
    scores_computed: int
    confirm_rate: float | None


class AddonsAnalytics(_Base):
    window: Window
    courses: list[CourseRow]
    interviews: InterviewStats
    questionnaires_submitted: int
    builder: BuilderStats
    resumes: ResumePipeline


class CollegeRow(_Base):
    tenant_id: str
    name: str
    seats_allocated: int
    seats_used: int
    students_linked: int


class CollegeAnalytics(_Base):
    window: Window
    paying_colleges: int
    seats_allocated: int
    seats_used: int
    seat_utilisation: float | None
    #: In the window: students who linked by code, and by invitation.
    linked_by_code: int
    linked_by_invitation: int
    invitations_sent: int
    invitations_accepted: int
    invitation_acceptance: float | None
    #: Live linked students, and how many of them hold a score.
    students_linked_now: int
    students_scored: int
    hires_of_linked_students: int
    colleges: list[CollegeRow]


# ---------------------------------------------------------------------------
# Strips on the other pages
# ---------------------------------------------------------------------------
class PulseStrip(_Base):
    """Home: is the business moving this week. Money is null for every role
    but PLATFORM_ADMIN, which alone holds `analytics`."""

    signups_7_days: int
    signups_previous_7_days: int
    applications_7_days: int
    applications_previous_7_days: int
    hires_7_days: int
    hires_previous_7_days: int
    payments_today: int | None
    revenue_today_minor: int | None
    failed_payments_today: int | None
    outbox_pending: int
    outbox_oldest_minutes: int | None


class KybStrip(_Base):
    window: Window
    submitted: int
    decided: int
    approved: int
    sent_back: int
    rejected: int
    auto_approved: int
    resubmitted: int
    median_hours_to_decision: float | None
    approval_rate: float | None


class RuleRow(_Base):
    rule_id: str
    raised: int
    cleared: int
    confirmed: int
    #: Cleared over resolved. A high figure on a HIGH rule is a rule hiding
    #: honest candidates.
    clear_rate: float | None


class IntegrityStrip(_Base):
    window: Window
    raised: int
    by_severity: dict[str, int]
    resolved: int
    median_hours_to_resolve: float | None
    held_back_now: int
    rules: list[RuleRow]


class DisputeStrip(_Base):
    window: Window
    opened: int
    closed: int
    by_kind: list[Breakdown]
    median_hours_to_close: float | None
    unassigned_over_48_hours: int
    hires: int
    hire_disputes: int
    disputes_per_100_hires: float | None


class SupportStrip(_Base):
    window: Window
    opened: int
    closed: int
    reopened: int
    open_now: int
    median_minutes_to_first_reply: float | None
    median_hours_to_close: float | None
    #: Threads opened per 1,000 active candidates in the window.
    per_1000_active: float | None
    by_topic: list[Breakdown]


class LeadCohort(_Base):
    """Candidates who signed up in one IST week, by where they are now."""

    week_start: date_
    signed_up: int
    profile_complete: int
    resume_downloaded: int
    college_seat: int
    paid: int


class LeadsStrip(_Base):
    window: Window
    cohorts: list[LeadCohort]
    #: Of everyone who signed up in the window, the share now paid or seated.
    conversion: float | None


class OrganisationsStrip(_Base):
    paying_employers: int
    employers_with_live_job: int
    #: Paying, and no job posted and no applicant moved in 14 days.
    quiet_paying_employers: int
    renewals_due_30_days: int
    paying_colleges: int
    seats_allocated: int
    seats_used: int


class CandidatesStrip(_Base):
    active: int
    scored: int
    #: A live subscription, or a seat a college pays for.
    with_access: int
    held_back: int
    signed_up_7_days: int


class LessonRow(_Base):
    lesson_id: str
    title: str
    module_title: str
    started: int
    completed: int


class CourseStripRow(_Base):
    code: str
    title: str
    purchases: int
    learners_started: int
    completions: int
    revenue_minor: int
    lessons: list[LessonRow]


class CoursesStrip(_Base):
    window: Window
    courses: list[CourseStripRow]


class DiscountsStrip(_Base):
    window: Window
    redemptions: int
    discount_minor: int
    net_revenue_minor: int
    list_revenue_minor: int
    #: Of payers whose first subscription used a code, the share who paid again.
    repeat_rate_with_code: float | None
    repeat_rate_without_code: float | None
    top_codes: list[Breakdown] = Field(default_factory=list)
