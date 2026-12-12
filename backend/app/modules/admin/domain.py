"""admin - pure domain logic

Queues, drill-downs, disputes, suspensions.

No I/O. No database, no HTTP, no clock, no randomness that is not passed in.
mypy runs in strict mode here and import-linter forbids I/O imports, because
this is the layer the invariant property tests exercise directly.

**Who may do what in the console** is one table, `CONSOLE_ROLES`, so the
question "can a support agent suspend an employer?" has a single answer that
the router reads and a test pins. The staff roles exist only in the PLATFORM
tenant (`identity.domain.ROLE_TENANT_TYPE`), so a role guard here is also a
tenant guard.

**Disputes** are raised by all three external groups and closed by us. The
machine is small on purpose -- open, being looked at, closed one of two ways
-- and it lives twice from one source: `DISPUTE_TRANSITIONS` below, and
`guard_dispute_write` in the baseline, generated from it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Final, Literal

# ---------------------------------------------------------------------------
# The console's permission table
# ---------------------------------------------------------------------------
PLATFORM_ADMIN: Final = "PLATFORM_ADMIN"
KYB_REVIEWER: Final = "KYB_REVIEWER"
INTEGRITY_REVIEWER: Final = "INTEGRITY_REVIEWER"
SUPPORT_AGENT: Final = "SUPPORT_AGENT"

Capability = Literal[
    "insights_config",
    "external_jobs",
    "government_job_sources",
    "kyb",
    "kyb_policy",
    "integrity",
    "tenants",
    "suspend",
    "seats",
    "candidate_drilldown",
    "employer_drilldown",
    "college_drilldown",
    "disputes",
    "suppress_notifications",
    "audit_search",
    "accounts",
    "resend_invitation",
    "discounts",
    "discounts_read",
    "dashboard",
    "search_filters",
    "taxonomy",
    "courses",
    "candidate_resume",
    "candidate_contact",
    "candidate_recordings",
    "sales_leads",
    "support",
    "analytics",
]

#: `capability -> the staff roles that hold it`. PLATFORM_ADMIN holds all of
#: them. Stopping an organisation, changing what a college paid for and
#: reading the audit trail are the admin's alone: the first two change what
#: other people can do, and the third is where every other role's actions are
#: recorded.
CONSOLE_ROLES: Final[dict[Capability, frozenset[str]]] = {
    "insights_config": frozenset({PLATFORM_ADMIN}),
    "external_jobs": frozenset({PLATFORM_ADMIN}),
    "government_job_sources": frozenset({PLATFORM_ADMIN}),
    "kyb": frozenset({PLATFORM_ADMIN, KYB_REVIEWER}),
    # 2026-10-09. Whether employers are reviewed at all is the admin's alone:
    # switching to automatic approves every employer from then on, unread,
    # and a reviewer must not be able to switch their own queue off.
    "kyb_policy": frozenset({PLATFORM_ADMIN}),
    "integrity": frozenset({PLATFORM_ADMIN, INTEGRITY_REVIEWER}),
    "tenants": frozenset({PLATFORM_ADMIN, KYB_REVIEWER, SUPPORT_AGENT}),
    "suspend": frozenset({PLATFORM_ADMIN}),
    "seats": frozenset({PLATFORM_ADMIN}),
    # The integrity reviewer follows a signal to the person; the KYB reviewer
    # follows a submission to the organisation. Neither needs the other.
    "candidate_drilldown": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT, INTEGRITY_REVIEWER}),
    "employer_drilldown": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT, KYB_REVIEWER}),
    "college_drilldown": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    "disputes": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # A bounce, a complaint, or someone who asked support to stop messaging
    # them. Not their own opt-out, which is theirs to set.
    "suppress_notifications": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    "audit_search": frozenset({PLATFORM_ADMIN}),
    # 2026-09-18. Making an account or an organisation on someone's behalf,
    # and adding a member to one, is the admin's alone: it decides who gets
    # into an organisation that holds candidate data. Resending an invitation
    # is support's too -- it adds nobody, it only re-sends what was decided.
    "accounts": frozenset({PLATFORM_ADMIN}),
    "resend_invitation": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # A code is money off the product: made and switched off by the admin,
    # read by support, who answer "my code did not work".
    "discounts": frozenset({PLATFORM_ADMIN}),
    "discounts_read": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # 2026-09-23. The landing page, for every member of staff. It shows each
    # of them the queues their other capabilities already open, and platform
    # totals, which are counts and name nobody.
    "dashboard": frozenset({PLATFORM_ADMIN, KYB_REVIEWER, INTEGRITY_REVIEWER, SUPPORT_AGENT}),
    # 2026-09-24. The skills and cities employers filter by. Support edits
    # them too (client, 2026-09-24): an option is a suggestion that names
    # nobody and prices nothing, and every change is audited.
    "search_filters": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # 2026-11. The job and education catalogues candidates pick from, and the
    # "Other" answers waiting to be approved or merged into them. Resolving
    # one rewrites every profile that typed it, so the admin's alone, as the
    # routes have required since they were added.
    "taxonomy": frozenset({PLATFORM_ADMIN}),
    # 2026-09-29. What the course teaches, and when it goes on sale. A lesson
    # counts toward a score once watched, so building the course is the
    # admin's alone, as the price of anything is.
    "courses": frozenset({PLATFORM_ADMIN}),
    # 2026-09-29, the full candidate page the client asked for. The CV is
    # what anyone who can open a candidate is already looking into, the
    # integrity reviewer above all. A recording is a person's own voice, and
    # nothing about reviewing a CV needs it, so the integrity reviewer does
    # not hear them.
    "candidate_resume": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT, INTEGRITY_REVIEWER}),
    # The onboarding page carries the whole phone number and email: support
    # contacts people; reviewing a CV does not need to.
    "candidate_contact": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    "candidate_recordings": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # 2026-10-13. The sales follow-up list: candidates who signed up, or
    # downloaded a resume, and did not pay -- with their whole phone number
    # and email, because its purpose is a call. Held by exactly the roles that
    # already read a whole contact (`candidate_contact`); a test keeps the two
    # equal, so the list never becomes a wider door to the same numbers.
    "sales_leads": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # 2026-11-26. Candidates' conversations with support: reading their words,
    # answering, closing. The queue shows a whole email, so it is held by
    # exactly the roles that read a whole contact (`candidate_contact`), and
    # `notifications.domain.SUPPORT_ROLES` -- who hears of a new message --
    # is held equal to it by a test.
    "support": frozenset({PLATFORM_ADMIN, SUPPORT_AGENT}),
    # 2026-12-01. The Analytics page: revenue, growth, the marketplace and
    # the add-ons, platform-wide. Counts and money only -- it names nobody --
    # but revenue is the business's own number, so it is the admin's alone.
    # The small strips on the other pages are gated by those pages' own
    # capabilities, not by this one.
    "analytics": frozenset({PLATFORM_ADMIN}),
}


# ---------------------------------------------------------------------------
# The sales follow-up list (2026-10-13)
# ---------------------------------------------------------------------------
#: Where a candidate is between signing up and paying. **Computed on read,
#: never stored**, from rows that already exist, so it cannot disagree with
#: them. In precedence order: the first that holds is the stage.
#:
#: * PAID -- a candidate subscription exists. A row is written only once a
#:   verified payment bought its first period, so a lapsed one still counts:
#:   they paid, and win-back is a different list.
#: * COLLEGE_SEAT -- a live college seat gives them access without paying us.
#: * RESUME_DOWNLOADED -- took a built resume away (`resume_builder_drafts`).
#: * PROFILE_COMPLETE -- answered the onboarding questions.
#: * SIGNED_UP -- has an account, and nothing else yet.
LEAD_STAGES: Final = ("PAID", "COLLEGE_SEAT", "RESUME_DOWNLOADED", "PROFILE_COMPLETE", "SIGNED_UP")
LeadStage = Literal["PAID", "COLLEGE_SEAT", "RESUME_DOWNLOADED", "PROFILE_COMPLETE", "SIGNED_UP"]
#: What the list shows when not told otherwise: everyone not yet paying us.
UNPAID_STAGES: Final[tuple[LeadStage, ...]] = (
    "RESUME_DOWNLOADED",
    "PROFILE_COMPLETE",
    "SIGNED_UP",
)


def lead_stage(*, paid: bool, seated: bool, downloaded: bool, profile_completed: bool) -> str:
    """The rule `repository.leads` applies in SQL, once more in Python so it
    can be read and tested on its own. An integration test holds the two equal."""
    if paid:
        return "PAID"
    if seated:
        return "COLLEGE_SEAT"
    if downloaded:
        return "RESUME_DOWNLOADED"
    if profile_completed:
        return "PROFILE_COMPLETE"
    return "SIGNED_UP"


# ---------------------------------------------------------------------------
# Disputes
# ---------------------------------------------------------------------------
DISPUTE_KINDS: Final = ("HIRE", "PAYMENT", "ACCOUNT", "OTHER")
DISPUTE_PARTIES: Final = ("CANDIDATE", "EMPLOYER", "COLLEGE")
DISPUTE_STATES: Final = ("OPEN", "IN_REVIEW", "RESOLVED", "REJECTED")
CLOSED_DISPUTE_STATES: Final = frozenset({"RESOLVED", "REJECTED"})
#: How a dispute arrived. `HIRE_DISPUTE` is opened for the candidate when they
#: say a hire did not happen (`applications.hire_disputed`).
DISPUTE_SOURCES: Final = ("RAISED", "HIRE_DISPUTE")

DisputeKind = Literal["HIRE", "PAYMENT", "ACCOUNT", "OTHER"]
DisputeParty = Literal["CANDIDATE", "EMPLOYER", "COLLEGE"]
DisputeOutcome = Literal["RESOLVED", "REJECTED"]

DISPUTE_TRANSITIONS: Final[frozenset[tuple[str, str]]] = frozenset(
    {
        ("OPEN", "IN_REVIEW"),
        ("OPEN", "RESOLVED"),
        ("OPEN", "REJECTED"),
        ("IN_REVIEW", "RESOLVED"),
        ("IN_REVIEW", "REJECTED"),
    }
)

#: What each group may dispute. A college has no applications, so it cannot
#: dispute a hire; everyone can dispute a payment or their account.
KINDS_BY_PARTY: Final[dict[str, frozenset[str]]] = {
    "CANDIDATE": frozenset(DISPUTE_KINDS),
    "EMPLOYER": frozenset(DISPUTE_KINDS),
    "COLLEGE": frozenset({"PAYMENT", "ACCOUNT", "OTHER"}),
}

_PARTY_BY_ROLE: Final[dict[str, str]] = {
    "CANDIDATE": "CANDIDATE",
    "EMPLOYER_OWNER": "EMPLOYER",
    "EMPLOYER_RECRUITER": "EMPLOYER",
    "COLLEGE_ADMIN": "COLLEGE",
    "COLLEGE_STAFF": "COLLEGE",
}
#: The roles that may raise a dispute. A viewer reads; raising a dispute on
#: an organisation's behalf is acting for it.
DISPUTE_RAISER_ROLES: Final[frozenset[str]] = frozenset(_PARTY_BY_ROLE)

MAX_DISPUTE_DESCRIPTION: Final = 2000
MAX_RESOLUTION: Final = 2000


def party_for_role(role: str) -> str | None:
    return _PARTY_BY_ROLE.get(role)


def dispute_refusal(*, party: str, kind: str, has_application: bool) -> str | None:
    """Why a dispute cannot be raised as asked, or None.

    A HIRE dispute names the application; nothing else does, because an
    application id on a payment dispute is a cross-link nobody asked for and
    that the queue would then have to explain.
    """
    if kind not in KINDS_BY_PARTY.get(party, frozenset()):
        return "dispute_kind_not_allowed"
    if (kind == "HIRE") != has_application:
        return (
            "dispute_application_required" if kind == "HIRE" else "dispute_application_unexpected"
        )
    return None


def dispute_transition_refusal(current: str, target: str) -> str | None:
    if current in CLOSED_DISPUTE_STATES:
        return "dispute_closed"
    if (current, target) not in DISPUTE_TRANSITIONS:
        return "dispute_transition_invalid"
    return None


# ---------------------------------------------------------------------------
# What a drill-down shows of a person's contact details
# ---------------------------------------------------------------------------
_DIGITS: Final = re.compile(r"\d")


def mask_phone(phone: str | None) -> str | None:
    """`+919876543210` -> `+91******3210`.

    A support agent confirming "is this your number ending 3210?" needs the
    last four digits and nothing more. The full number would put every
    candidate's phone one console screen away from anyone with the role.
    """
    if not phone:
        return None
    digits = [i for i, ch in enumerate(phone) if _DIGITS.match(ch)]
    if len(digits) <= 4:
        return "*" * len(phone)
    keep_prefix = 2 if phone.startswith("+") else 0
    hidden = set(digits[keep_prefix:-4])
    return "".join("*" if i in hidden else ch for i, ch in enumerate(phone))


def mask_email(email: str | None) -> str | None:
    """`priya.sharma@example.com` -> `p***@example.com`. The domain stays: it
    is how support tells a work address from a personal one."""
    if not email or "@" not in email:
        return None
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain}"


# ---------------------------------------------------------------------------
# Searching for a person (2026-10-21)
# ---------------------------------------------------------------------------
def partial_contact_search(role: str) -> bool:
    """Whether `role` may find someone by **part** of an email or phone.

    Only the roles that already read a whole contact (`candidate_contact`).
    Anyone else matches the whole address or number: on a list that masks
    contacts, a partial match answers "does any address contain `a`, `ab`,
    `abc`...?" and spells out the hidden contact one character at a time.
    A name is shown on the row anyway, so part of a name is for everyone."""
    return role in CONSOLE_ROLES["candidate_contact"]


@dataclass(frozen=True)
class PersonSearch:
    """A list's one search box (`q`), matched against a person's name, email
    and phone at once: a row matches if any of the three does.

    The service hands over `name` (the text, trimmed), `email` (the text,
    normalised) and `phone` (its digits, only when the text looks like a
    phone number). Part of the name always matches; part of the email or
    phone only when `partial_contact` -- otherwise the whole address or
    number (`partial_contact_search`)."""

    name: str | None = None
    email: str | None = None
    phone: str | None = None
    partial_contact: bool = False

    @property
    def given(self) -> bool:
        return any(v is not None for v in (self.name, self.email, self.phone))

    def audit(self) -> dict[str, bool]:
        """What the audit row says about the search: that one was made, and
        whether contacts matched in part. Never the text searched for."""
        return {"searched": self.given, "partial_contact": self.partial_contact}


# ---------------------------------------------------------------------------
# The dashboard
# ---------------------------------------------------------------------------
#: The dashboard sections that are a queue, each shown only to a role holding
#: the capability that opens that queue. A KYB reviewer's landing page does
#: not count integrity signals they could not open.
DashboardSection = Literal["kyb", "integrity", "disputes", "tenants"]
DASHBOARD_SECTIONS: Final[tuple[DashboardSection, ...]] = (
    "kyb",
    "integrity",
    "disputes",
    "tenants",
)

#: India keeps one offset all year. A day on the chart is a reviewer's day.
IST: Final = timezone(timedelta(hours=5, minutes=30), "IST")
#: The same zone by its Postgres name. Not "+05:30", which Postgres reads
#: with the sign reversed.
IST_ZONE_NAME: Final = "Asia/Kolkata"
THROUGHPUT_DAYS: Final = 14
OLDEST_ITEMS: Final = 5


def dashboard_sections(role: str) -> frozenset[DashboardSection]:
    """The queue sections `role` sees, straight from `CONSOLE_ROLES`."""
    return frozenset(s for s in DASHBOARD_SECTIONS if role in CONSOLE_ROLES[s])


def throughput_start(now: datetime) -> datetime:
    """Midnight IST at the start of the chart's first day; today is the last."""
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    first = now.astimezone(IST).date() - timedelta(days=THROUGHPUT_DAYS - 1)
    return datetime.combine(first, time.min, IST)


def throughput_series(
    intake: dict[date, int], cleared: dict[date, int], *, now: datetime
) -> list[tuple[date, int, int]]:
    """`(IST date, intake, cleared)` for every day of the chart, oldest
    first, zeros included -- a quiet day is a bar of zero, not a gap."""
    first = throughput_start(now).date()
    days = [first + timedelta(days=i) for i in range(THROUGHPUT_DAYS)]
    return [(day, intake.get(day, 0), cleared.get(day, 0)) for day in days]


# ---------------------------------------------------------------------------
# Analytics (2026-12-01)
# ---------------------------------------------------------------------------
#: The default window, in IST days ending today.
ANALYTICS_DEFAULT_DAYS: Final = 30
#: The longest window one request may ask for. A year and a day, so a
#: leap year's whole year fits.
ANALYTICS_MAX_DAYS: Final = 366
#: Months of access each plan period buys, for monthly recurring revenue.
#: Held equal to `subscriptions.catalogue.PERIOD_MONTHS` by a test.
PERIOD_MONTHS: Final[dict[str, int]] = {
    "MONTHLY": 1,
    "QUARTERLY": 3,
    "SEMESTER": 6,
    "SEMI_ANNUAL": 6,
    "ANNUAL": 12,
}
#: A city is listed on its own only with at least this many candidates;
#: the rest are "Other". A city with three people in it says who they are.
ANALYTICS_MIN_CITY_COUNT: Final = 10


@dataclass(frozen=True)
class AnalyticsWindow:
    """An inclusive range of IST days, and the instants that bound it.

    `start_at` is midnight IST on `start`; `end_at` is midnight IST after
    `end`, so a query reads `>= start_at AND < end_at`. `previous` is the
    window of the same length just before, for "compared with"."""

    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    @property
    def start_at(self) -> datetime:
        return datetime.combine(self.start, time.min, IST)

    @property
    def end_at(self) -> datetime:
        return datetime.combine(self.end + timedelta(days=1), time.min, IST)

    @property
    def previous(self) -> AnalyticsWindow:
        return AnalyticsWindow(
            start=self.start - timedelta(days=self.days),
            end=self.start - timedelta(days=1),
        )

    def dates(self) -> list[date]:
        return [self.start + timedelta(days=i) for i in range(self.days)]


def analytics_window(start: date | None, end: date | None, *, now: datetime) -> AnalyticsWindow:
    """The window a request asked for, or the last 30 IST days.

    Refuses an end before the start, and a window longer than
    `ANALYTICS_MAX_DAYS`, with `ValueError`. An end after today is held to
    today: a future day has nothing in it, and would only flatten a chart."""
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    today = now.astimezone(IST).date()
    last = min(end or today, today)
    first = start or (last - timedelta(days=ANALYTICS_DEFAULT_DAYS - 1))
    if first > last:
        raise ValueError("start must be on or before end")
    if (last - first).days + 1 > ANALYTICS_MAX_DAYS:
        raise ValueError(f"a window is at most {ANALYTICS_MAX_DAYS} days")
    return AnalyticsWindow(start=first, end=last)


def change_ratio(current: float, previous: float) -> float | None:
    """`current` against `previous` as a fraction (0.25 is up a quarter).
    None when there is nothing to compare with: a rise from zero is not a
    percentage."""
    if previous == 0:
        return None
    return (current - previous) / previous


def rate(part: float, whole: float) -> float | None:
    """`part / whole`, or None when `whole` is zero -- "no data", never 0%."""
    if whole == 0:
        return None
    return part / whole


def monthly_value(price_minor: int, period: str) -> int:
    """What one subscription on a plan is worth a month, in minor units."""
    return price_minor // PERIOD_MONTHS[period]


# ---------------------------------------------------------------------------
# Analytics: People and Employers in depth (2026-12-01)
# ---------------------------------------------------------------------------
#: Free text (a skill, a course, a role, a city) is named only when at least
#: this many people or organisations share it; the rest fold into OTHER.
#: A median is shown only over at least this many values. Same floor as the
#: cities, for the same reason.
ANALYTICS_MIN_GROUP: Final = ANALYTICS_MIN_CITY_COUNT

#: Natural orders for banded dimensions. A key not listed sorts after them.
EXPERIENCE_BANDS: Final = ("FRESHER", "LT_1", "1_3", "3_5", "5_10", "10_PLUS", "NOT_GIVEN")
#: Expected or offered pay, INR a year, in lakh (1 lakh = 100,000 rupees).
PAY_BANDS: Final = (
    "LT_3L",
    "3_6L",
    "6_10L",
    "10_15L",
    "15_25L",
    "25L_PLUS",
    "OTHER_CURRENCY",
    "PERIOD_NOT_GIVEN",
    "NOT_GIVEN",
)
#: Upper edge (exclusive) of each pay band, in rupees a year.
PAY_BAND_EDGES: Final[tuple[tuple[str, int], ...]] = (
    ("LT_3L", 300_000),
    ("3_6L", 600_000),
    ("6_10L", 1_000_000),
    ("10_15L", 1_500_000),
    ("15_25L", 2_500_000),
)
NOTICE_PERIODS: Final = (
    "IMMEDIATE",
    "15_DAYS",
    "30_DAYS",
    "60_DAYS",
    "90_DAYS",
    "MORE_THAN_90_DAYS",
    "NOT_WORKING",
    "ANY",
    "NOT_GIVEN",
)
#: When the candidate finished (or will finish) their highest course,
#: against the current IST year. Recency of a course, never an age.
GRADUATION_RECENCY: Final = (
    "THIS_YEAR_OR_LATER",
    "LAST_2_YEARS",
    "3_5_YEARS_AGO",
    "OVER_5_YEARS_AGO",
    "NOT_GIVEN",
)
EDUCATION_ORDER: Final = (
    "NONE",
    "CLASS_10",
    "CLASS_12",
    "DIPLOMA",
    "GRADUATE",
    "POST_GRADUATE",
    "DOCTORATE",
    "OTHER",
    "NOT_GIVEN",
)
TEAM_SIZES: Final = ("1", "2_3", "4_10", "11_PLUS")
OPENINGS_BANDS: Final = ("1", "2_5", "6_20", "21_PLUS", "NOT_GIVEN")
JOB_EXPERIENCE_BANDS: Final = ("ANY", "LT_1", "1_3", "3_5", "5_10", "10_PLUS")


def experience_band(*, work_status: str, months: int) -> str:
    """A candidate's declared experience as a band. A fresher is FRESHER
    whatever else was typed; nothing declared is NOT_GIVEN, never 0."""
    if work_status == "FRESHER":
        return "FRESHER"
    if months <= 0:
        return "NOT_GIVEN"
    return months_band(months)


def months_band(months: int) -> str:
    years = months / 12
    if years < 1:
        return "LT_1"
    if years < 3:
        return "1_3"
    if years < 5:
        return "3_5"
    if years < 10:
        return "5_10"
    return "10_PLUS"


def pay_band(rupees_a_year: float | None) -> str:
    if rupees_a_year is None or rupees_a_year <= 0:
        return "NOT_GIVEN"
    for band, edge in PAY_BAND_EDGES:
        if rupees_a_year < edge:
            return band
    return "25L_PLUS"


def graduation_recency(year: int | None, *, this_year: int) -> str:
    if year is None:
        return "NOT_GIVEN"
    if year >= this_year:
        return "THIS_YEAR_OR_LATER"
    gap = this_year - year
    if gap <= 2:
        return "LAST_2_YEARS"
    if gap <= 5:
        return "3_5_YEARS_AGO"
    return "OVER_5_YEARS_AGO"


def team_size(members: int) -> str:
    if members <= 1:
        return "1"
    if members <= 3:
        return "2_3"
    if members <= 10:
        return "4_10"
    return "11_PLUS"


def openings_band(openings: int | None) -> str:
    if openings is None or openings <= 0:
        return "NOT_GIVEN"
    if openings == 1:
        return "1"
    if openings <= 5:
        return "2_5"
    if openings <= 20:
        return "6_20"
    return "21_PLUS"


def ordered(counts: dict[str, int], order: tuple[str, ...]) -> list[tuple[str, int]]:
    """Keys in their natural order, zeros dropped, unknown keys after."""
    known = [(k, counts[k]) for k in order if counts.get(k)]
    rest = sorted(((k, n) for k, n in counts.items() if k not in order and n), key=lambda x: x[0])
    return known + rest


def fold_small(
    rows: list[tuple[str, int]], *, limit: int, minimum: int = ANALYTICS_MIN_GROUP
) -> list[tuple[str, int]]:
    """The largest groups at or above `minimum`, at most `limit`, largest
    first; everything else is one OTHER row. Free text under the floor is
    never named: a skill three people list says who they are."""
    named: list[tuple[str, int]] = []
    other = 0
    for key, n in sorted(rows, key=lambda r: (-r[1], r[0])):
        if n >= minimum and len(named) < limit and key != "OTHER":
            named.append((key, n))
        else:
            other += n
    if other:
        named.append(("OTHER", other))
    return named


def median(values: list[float], *, minimum: int = ANALYTICS_MIN_GROUP) -> float | None:
    """The median, or None under `minimum` values: a median of four is one
    of the four people."""
    if len(values) < minimum:
        return None
    ordered_values = sorted(values)
    mid = len(ordered_values) // 2
    if len(ordered_values) % 2:
        return float(ordered_values[mid])
    return (ordered_values[mid - 1] + ordered_values[mid]) / 2


#: Pay periods a year, to put a posted range beside a yearly expectation.
#: Held equal to `jobs.domain._PERIODS_PER_YEAR` by a test: a blank period
#: is the composer's default, per month.
PERIODS_PER_YEAR: Final[dict[str, float]] = {
    "HOURLY": 2080.0,
    "DAILY": 260.0,
    "MONTHLY": 12.0,
    "ANNUAL": 1.0,
    "": 12.0,
}


def offered_pay_band(period: str, midpoint_rupees: float) -> str:
    """A posted range's midpoint, a year, as a pay band."""
    per_year = PERIODS_PER_YEAR.get(period)
    if per_year is None:
        return "PERIOD_NOT_GIVEN"
    return pay_band(midpoint_rupees * per_year)
