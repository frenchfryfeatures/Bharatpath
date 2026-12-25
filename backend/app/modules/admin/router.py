"""admin - HTTP layer

Queues, drill-downs, disputes, suspensions.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.

**Two surfaces.** `router` is the console (`/admin`), for our own staff, who
belong to the PLATFORM tenant. `raiser_router` is `/disputes`, where a
candidate, an employer or a college raises a dispute and reads the answer.

**Every console route names its permission** (2026-11-19, replacing the
`CONSOLE_ROLES` capability map): `app/core/staff_permissions.py` is the
catalogue, a member of staff's role assignments decide what they hold, and
`tests/invariants/test_admin_console.py` holds every route to
`ROUTE_PERMISSION`: no external role reaches any `/admin` route, and every
drill-down writes an audit row.

**No payment gate here.** The console is ours; a dispute about a payment must
not require one.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status

from app.core.deps import (
    CurrentUser,
    DbSession,
    get_request_id,
    rate_limit,
    require_permission,
    require_role,
)
from app.core.listing import SortOrder
from app.modules.admin import (
    analytics_depth_service,
    analytics_service,
    course_analytics_service,
    course_funnel_service,
    referral_analytics,
    service,
)
from app.modules.admin.analytics_schemas import (
    AddonsAnalytics,
    AnalyticsOverview,
    CandidatesStrip,
    CollegeAnalytics,
    CoursesStrip,
    DiscountsStrip,
    DisputeStrip,
    EmployersAnalytics,
    EmployerTable,
    GrowthAnalytics,
    IntegrityStrip,
    KybStrip,
    LeadsStrip,
    MarketplaceAnalytics,
    OrganisationsStrip,
    PeopleAnalytics,
    PulseStrip,
    RevenueAnalytics,
    SupportStrip,
)
from app.modules.admin.course_analytics_schemas import (
    CourseAnalytics,
    CourseLearnerDetail,
    CourseLearnersPage,
)
from app.modules.admin.course_funnel_schemas import (
    CourseFunnel,
    CourseFunnelPeoplePage,
    FunnelStage,
)
from app.modules.admin.domain import DISPUTE_RAISER_ROLES, LeadStage
from app.modules.admin.schemas import (
    AccountFormsResponse,
    AddOrganisationMemberRequest,
    AdminAssessmentView,
    AdminCourseView,
    AdminDashboard,
    AdminLessonView,
    AllocateSeatsRequest,
    AuditEventsPage,
    CandidateAiInterviewRow,
    CandidateApplications,
    CandidateDrilldown,
    CandidateOnboarding,
    CandidateResumeView,
    CandidatesPage,
    CollegeDrilldown,
    CourseStatusRow,
    CreateCourseAssessmentRequest,
    CreateCourseLessonRequest,
    CreateCourseModuleRequest,
    CreateCourseRequest,
    CreateDiscountCodeRequest,
    CreateSearchFilterOptionRequest,
    DiscountCodeResponse,
    DiscountCodesPage,
    DiscountRedemptionsPage,
    DisputeDetail,
    DisputesPage,
    EmployerDrilldown,
    ImportSearchFilterOptionsRequest,
    ImportSearchFilterOptionsResponse,
    IntegritySignalDetail,
    IntegritySignalsPage,
    InterviewRecordingRow,
    InterviewSessionRow,
    InvitationResentResponse,
    KybApprovalMode,
    KybDecisionRequest,
    KybSubmissionsPage,
    LeadsPage,
    LeadsSummary,
    LessonUploadResponse,
    MyDisputeResponse,
    PreviewAssessmentRequest,
    PreviewAssessmentResponse,
    ProvisionCandidateRequest,
    ProvisionCollegeRequest,
    ProvisionedAccountResponse,
    ProvisionEmployerRequest,
    PublishCourseAssessmentRequest,
    PublishCourseRequest,
    RaiseDisputeRequest,
    ReorderCourseItemsRequest,
    ResetAssessmentAttemptsRequest,
    ResolveDisputeRequest,
    ResolveSignalRequest,
    ScoreTimeline,
    SearchFilterOptionResponse,
    SearchFilterOptionsPage,
    SeatAllocationResponse,
    SetCourseMarksRequest,
    SuspendTenantRequest,
    SuspensionResponse,
    TenantsPage,
    UpdateCourseAssessmentRequest,
    UpdateCourseLessonRequest,
    UpdateCourseModuleRequest,
    UpdateSearchFilterOptionRequest,
)
from app.modules.ai_interviews.schemas import RecordingsResponse
from app.modules.billing.domain import DiscountStatus
from app.modules.candidate import referrals
from app.modules.courses.domain import LearnerStatus
from app.modules.kyb.schemas import KybSubmissionResponse
from app.modules.notifications import automations, campaigns, outcomes
from app.modules.notifications import service as notifications_service
from app.modules.notifications.schemas import SuppressRequest, SuppressResponse
from app.modules.support import service as support_service
from app.modules.support.domain import Priority, ThreadState, Topic
from app.modules.support.schemas import (
    StaffNoteRequest,
    StaffReplyRequest,
    StaffSupportThreadDetail,
    StaffSupportThreadsPage,
    StaffUpdateTicketRequest,
    SupportAgent,
    SupportCounts,
)

router = APIRouter()
raiser_router = APIRouter()


def can(
    permission: str, *, also: tuple[str, ...] = (), tenant_param: str | None = None
) -> list[Any]:
    """The route's permission (`app/core/staff_permissions.py`). `tenant_param`
    lets an organisation-scoped grant count on a route about one organisation."""
    return [Depends(require_permission(permission, also=also, tenant_param=tenant_param))]


Limit = Query(default=None, ge=1, le=100)

# --- searching and sorting the lists (2026-10-21) ------------------------------
# Every list takes `sort` (one of its own fields) and `order`; without
# `order`, each sort runs its natural way (dates newest first, names A-Z,
# queues oldest first). A cursor belongs to the filters, `sort` and `order` it
# was issued under: change any of them and start again without one (a cursor
# from another sort is 422 `invalid_cursor`). The `Literal`s below are the
# repositories' sort tables, held equal by `tests/unit/test_admin_list_sorts.py`.
CandidateSort = Literal["created_at", "full_name"]
LeadSort = Literal["created_at", "full_name", "last_downloaded_at"]
KybSort = Literal["created_at", "submitted_at", "organisation"]
SignalSort = Literal["created_at", "severity"]
TenantSort = Literal["name", "created_at"]
DisputeSort = Literal["created_at", "resolved_at"]
DiscountCodeSort = Literal["created_at", "code", "valid_until"]
RedemptionSort = Literal["redeemed_at", "amount_minor"]
FilterOptionSort = Literal["key", "label", "created_at"]
CourseLearnerSort = Literal["purchased_at", "last_activity_at", "percent", "full_name"]
CourseFunnelSort = Literal["at", "full_name"]
EmployerTableSort = Literal[
    "signed_up", "name", "live_jobs", "applications", "reveals", "hires", "last_active"
]

Order = Query(default=None, description="`asc` or `desc`; each sort has its own default")
#: Every list has one search box, `q` (2026-10-22). On a list of people it is
#: tried against the name, the email and the phone at once. Part of an email
#: or phone matches only for staff who read whole contacts
#: (`candidate_contact.view`); for any other, the whole address or
#: number. Text is read as a phone only when it looks like one.
PersonQuery = Query(
    default=None,
    max_length=320,
    description="One search box: part of the name, the email or the phone (a match on any). "
    "Roles that do not read whole contacts match only a whole email or number.",
)


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
@router.get(
    "/dashboard",
    response_model=AdminDashboard,
    dependencies=can("dashboard.view"),
    summary="The console's landing page: every queue the caller can open, counted (audited)",
)
async def dashboard(request: Request, user: CurrentUser, session: DbSession) -> AdminDashboard:
    """A queue section (`kyb`, `integrity`, `disputes`, `organisations`) is
    null for a role that cannot open that queue. `oldest_waiting` and
    `throughput` are drawn from the queues shown. Days are IST."""
    return await service.dashboard(session, ctx=user, request_id=get_request_id(request))


# ---------------------------------------------------------------------------
# Analytics (2026-12-01)
# ---------------------------------------------------------------------------
# The Analytics page is `analytics.view`. Each strip on another page takes
# that page's own permission, so someone sees figures about the
# work it already does and nothing more. Every load writes one audit row.
# `start` / `end` are IST days, both included; without them, the last 30
# days. A window is at most 366 days; an end after today is held to today.
AnalyticsStart = Query(default=None, description="First IST day (default: 29 days before end)")
AnalyticsEnd = Query(default=None, description="Last IST day (default: today)")


@router.get("/analytics/referrals", dependencies=can("analytics.view"))
async def analytics_referrals(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
    q: str = Query("", max_length=100, pattern=r"^[^\x00]*$"),
    offset: int = Query(0, ge=0, le=10000000),
) -> referral_analytics.Report:
    return await referral_analytics.report(
        session, user, start, end, q, offset, get_request_id(request)
    )


@router.put("/referrals/settings", dependencies=can("referrals.configure"))
async def configure_referrals(
    request: Request, user: CurrentUser, session: DbSession, payload: referrals.Settings
) -> referrals.Settings:
    return await referrals.configure(session, user, payload, get_request_id(request))


@router.get(
    "/analytics/overview",
    response_model=AnalyticsOverview,
    dependencies=can("analytics.view"),
    summary="Headline figures against the previous window, and platform health (audited)",
)
async def analytics_overview(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> AnalyticsOverview:
    return await analytics_service.overview(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/growth",
    response_model=GrowthAnalytics,
    dependencies=can("analytics.view"),
    summary="Sign-ups, activation, daily active candidates, bands and cities (audited)",
)
async def analytics_growth(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> GrowthAnalytics:
    return await analytics_service.growth(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/revenue",
    response_model=RevenueAnalytics,
    dependencies=can("analytics.view"),
    summary="Revenue, recurring revenue, checkouts, renewals and mandate debits (audited)",
)
async def analytics_revenue(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> RevenueAnalytics:
    return await analytics_service.revenue(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/marketplace",
    response_model=MarketplaceAnalytics,
    dependencies=can("analytics.view"),
    summary="Jobs, applications, the hiring funnel, liquidity and reveals (audited)",
)
async def analytics_marketplace(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> MarketplaceAnalytics:
    return await analytics_service.marketplace(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/addons",
    response_model=AddonsAnalytics,
    dependencies=can("analytics.view"),
    summary="Courses, interviews, the questionnaire, the builder and the resume pipeline (audited)",
)
async def analytics_addons(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> AddonsAnalytics:
    return await analytics_service.addons(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/colleges",
    response_model=CollegeAnalytics,
    dependencies=can("analytics.view"),
    summary="Paying colleges, seats, links, invitations and placements (audited)",
)
async def analytics_colleges(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> CollegeAnalytics:
    return await analytics_service.colleges(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


def _people_segment(
    work_status: str | None = Query(default=None, max_length=40),
    state: str | None = Query(default=None, max_length=10, description="A state code"),
    band: str | None = Query(default=None, max_length=40),
    college_linked: bool | None = Query(default=None),
) -> analytics_depth_service.PeopleFilter:
    """A segment of the People tab. Values are matched exactly, never
    searched: an unknown one is an empty segment, not an error."""
    return analytics_depth_service.PeopleFilter(
        work_status=work_status, state=state, band=band, college_linked=college_linked
    )


def _employer_segment(
    employer_type: str | None = Query(default=None, max_length=40),
    industry: str | None = Query(default=None, max_length=80),
    size: str | None = Query(default=None, max_length=40),
    state: str | None = Query(default=None, max_length=10, description="A state code"),
    kyb_status: str | None = Query(default=None, max_length=40),
) -> analytics_depth_service.EmployerFilter:
    return analytics_depth_service.EmployerFilter(
        employer_type=employer_type,
        industry=industry,
        size=size,
        state=state,
        kyb_status=kyb_status,
    )


@router.get(
    "/analytics/people",
    response_model=PeopleAnalytics,
    dependencies=can("analytics.view"),
    summary="Candidates in depth: journey, profile, field, wants, places and bands (audited)",
)
async def analytics_people(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
    segment: analytics_depth_service.PeopleFilter = Depends(_people_segment),
) -> PeopleAnalytics:
    return await analytics_depth_service.people(
        session,
        ctx=user,
        start=start,
        end=end,
        segment=segment,
        request_id=get_request_id(request),
    )


@router.get(
    "/analytics/employers",
    response_model=EmployersAnalytics,
    dependencies=can("analytics.view"),
    summary="Employers in depth: journey, who they are and the jobs they post (audited)",
)
async def analytics_employers(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
    segment: analytics_depth_service.EmployerFilter = Depends(_employer_segment),
) -> EmployersAnalytics:
    return await analytics_depth_service.employers(
        session,
        ctx=user,
        start=start,
        end=end,
        segment=segment,
        request_id=get_request_id(request),
    )


@router.get(
    "/analytics/employers/table",
    response_model=EmployerTable,
    dependencies=can("analytics.view"),
    summary="One row per employer organisation with its figures for the window (audited)",
)
async def analytics_employer_table(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
    sort: EmployerTableSort = "signed_up",
    order: SortOrder = "desc",
    q: str | None = Query(
        default=None, max_length=100, description="Part of the organisation's name"
    ),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0, le=100_000),
    segment: analytics_depth_service.EmployerFilter = Depends(_employer_segment),
) -> EmployerTable:
    return await analytics_depth_service.employer_table(
        session,
        ctx=user,
        start=start,
        end=end,
        sort=sort,
        order=order,
        q=q,
        limit=limit,
        offset=offset,
        segment=segment,
        request_id=get_request_id(request),
    )


@router.get(
    "/analytics/strips/pulse",
    response_model=PulseStrip,
    dependencies=can("dashboard.view"),
    summary="Home: this week against last, and today's payments for the admin (audited)",
)
async def analytics_pulse(request: Request, user: CurrentUser, session: DbSession) -> PulseStrip:
    return await analytics_service.pulse(session, ctx=user, request_id=get_request_id(request))


@router.get(
    "/analytics/strips/kyb",
    response_model=KybStrip,
    dependencies=can("kyb.view"),
    summary="Approvals: KYB decisions and time to decide (audited)",
)
async def analytics_kyb_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> KybStrip:
    return await analytics_service.kyb_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/integrity",
    response_model=IntegrityStrip,
    dependencies=can("integrity.view"),
    summary="Flags: signals raised and resolved, and the clear rate per rule (audited)",
)
async def analytics_integrity_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> IntegrityStrip:
    return await analytics_service.integrity_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/disputes",
    response_model=DisputeStrip,
    dependencies=can("disputes.view"),
    summary="Disputes: opened, closed, time to close, per 100 hires (audited)",
)
async def analytics_dispute_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> DisputeStrip:
    return await analytics_service.dispute_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/support",
    response_model=SupportStrip,
    dependencies=can("support.view"),
    summary="Help requests: volume, first reply and time to close (audited)",
)
async def analytics_support_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> SupportStrip:
    return await analytics_service.support_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/leads",
    response_model=LeadsStrip,
    dependencies=can("candidates.leads", also=("candidate_contact.view",)),
    summary="Sales follow-up: weekly sign-up cohorts by where they are now (audited)",
)
async def analytics_leads_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> LeadsStrip:
    return await analytics_service.leads_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/organisations",
    response_model=OrganisationsStrip,
    dependencies=can("organisations.view"),
    summary="Companies & colleges: paying, quiet, renewals due, seats (audited)",
)
async def analytics_organisations_strip(
    request: Request, user: CurrentUser, session: DbSession
) -> OrganisationsStrip:
    return await analytics_service.organisations_strip(
        session, ctx=user, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/candidates",
    response_model=CandidatesStrip,
    dependencies=can("candidates.view"),
    summary="People: active, scored, with access, held back (audited)",
)
async def analytics_candidates_strip(
    request: Request, user: CurrentUser, session: DbSession
) -> CandidatesStrip:
    return await analytics_service.candidates_strip(
        session, ctx=user, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/courses",
    response_model=CoursesStrip,
    dependencies=can("courses.view"),
    summary="Courses: purchases, starts, completions and drop-off by lesson (audited)",
)
async def analytics_courses_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> CoursesStrip:
    return await analytics_service.courses_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/analytics/strips/discounts",
    response_model=DiscountsStrip,
    dependencies=can("discounts.view"),
    summary="Discount codes: given away, net revenue, and whether code payers pay again (audited)",
)
async def analytics_discounts_strip(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> DiscountsStrip:
    return await analytics_service.discounts_strip(
        session, ctx=user, start=start, end=end, request_id=get_request_id(request)
    )


# ---------------------------------------------------------------------------
# KYB
# ---------------------------------------------------------------------------
@router.get(
    "/kyb/submissions",
    response_model=KybSubmissionsPage,
    dependencies=can("kyb.view"),
    summary="Every KYB submission, newest first",
)
async def list_kyb_submissions(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    state: str | None = None,
    q: str | None = Query(
        default=None, max_length=100, description="Part of the organisation's name"
    ),
    created_from: date | None = Query(default=None, description="On or after this IST day"),
    created_to: date | None = Query(default=None, description="On or before this IST day"),
    sort: KybSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> KybSubmissionsPage:
    """While `review_required` is false this is a record, not a queue: every
    submission was approved on arrival (R15). Newest first by default;
    `submitted_at` puts never-submitted drafts last either way."""
    return await service.kyb_submissions(
        session,
        ctx=user,
        state=state,
        cursor=cursor,
        limit=limit,
        query=q,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
        request_id=get_request_id(request),
    )


@router.get(
    "/settings/kyb-approval",
    response_model=KybApprovalMode,
    dependencies=can("kyb.view"),
    summary="Whether KYB submissions wait for a reviewer or are approved on arrival",
)
async def kyb_approval_mode(user: CurrentUser, session: DbSession) -> KybApprovalMode:
    return await service.kyb_approval_mode(session)


@router.put(
    "/settings/kyb-approval",
    response_model=KybApprovalMode,
    dependencies=can("kyb.configure"),
    summary="Switch KYB between manual review and approval on arrival (audited)",
)
async def set_kyb_approval_mode(
    payload: KybApprovalMode, request: Request, user: CurrentUser, session: DbSession
) -> KybApprovalMode:
    """`review_required: true` sends every new submission to the review
    queue; `false` approves a complete submission on arrival. It applies to
    the next submission: one already waiting still needs a decision, and an
    approved organisation stays approved. Setting the mode in force changes
    nothing."""
    return await service.set_kyb_approval_mode(
        session,
        ctx=user,
        review_required=payload.review_required,
        request_id=get_request_id(request),
    )


@router.get(
    "/kyb/submissions/{submission_id}",
    response_model=KybSubmissionResponse,
    dependencies=can("kyb.view"),
    summary="One submission with its answers and documents (audited)",
)
async def open_kyb_submission(
    submission_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> KybSubmissionResponse:
    return await service.open_kyb_submission(
        session, ctx=user, submission_id=submission_id, request_id=get_request_id(request)
    )


@router.post(
    "/kyb/submissions/{submission_id}/decision",
    response_model=KybSubmissionResponse,
    dependencies=can("employers.approve_kyb"),
    summary="Record a KYB decision",
)
async def decide_kyb(
    submission_id: uuid.UUID,
    payload: KybDecisionRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> KybSubmissionResponse:
    """`MORE_INFO_REQUIRED` sends it back to be corrected and submitted again;
    `REJECTED` is final, and the organisation's next submission starts filled
    in from this one. Both need a reason, which the organisation reads, and
    may flag fields and documents (`flags`). Only a submission awaiting
    review can be decided. 422 `kyb_flag_unknown_field`,
    `kyb_flag_duplicate` or `kyb_flags_not_allowed` (on an approval)."""
    return await service.decide_kyb(
        session,
        ctx=user,
        submission_id=submission_id,
        decision=payload.decision,
        reason=payload.reason,
        flags=payload.flags,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Integrity
# ---------------------------------------------------------------------------
@router.get(
    "/integrity/signals",
    response_model=IntegritySignalsPage,
    dependencies=can("integrity.view"),
    summary="The integrity review queue, oldest first",
)
async def integrity_queue(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    state: Literal["OPEN", "CLEARED", "CONFIRMED"] = "OPEN",
    severity: Literal["LOW", "MEDIUM", "HIGH"] | None = None,
    rule_id: str | None = Query(default=None, max_length=64),
    q: str | None = PersonQuery,
    created_from: date | None = Query(default=None, description="Raised on or after this IST day"),
    created_to: date | None = Query(default=None, description="Raised on or before this IST day"),
    sort: SignalSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> IntegritySignalsPage:
    """Oldest first by default. `sort=severity` is HIGH first (`desc`), each
    severity still oldest first. `q` is the candidate's name, email or
    phone; the search text is never written to the audit row."""
    return await service.integrity_queue(
        session,
        ctx=user,
        state=state,
        severity=severity,
        cursor=cursor,
        limit=limit,
        rule_id=rule_id,
        query=q,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
        request_id=get_request_id(request),
    )


@router.get(
    "/integrity/signals/{signal_id}",
    response_model=IntegritySignalDetail,
    dependencies=can("integrity.view"),
    summary="One signal with its evidence (audited)",
)
async def open_signal(
    signal_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> IntegritySignalDetail:
    return await service.open_signal(
        session, ctx=user, signal_id=signal_id, request_id=get_request_id(request)
    )


@router.post(
    "/integrity/signals/{signal_id}/resolve",
    response_model=IntegritySignalDetail,
    dependencies=can("integrity.resolve"),
    summary="Clear or confirm a signal",
)
async def resolve_signal(
    signal_id: uuid.UUID, payload: ResolveSignalRequest, user: CurrentUser, session: DbSession
) -> IntegritySignalDetail:
    """CLEARED returns a HIGH-flagged candidate to employer search; CONFIRMED
    keeps them out. Neither moves a score (SRS 1.4.5). A decision is final."""
    return await service.resolve_signal(
        session, ctx=user, signal_id=signal_id, outcome=payload.outcome, note=payload.note
    )


# ---------------------------------------------------------------------------
# Organisations, suspension, seats
# ---------------------------------------------------------------------------
@router.get(
    "/tenants",
    response_model=TenantsPage,
    dependencies=can("organisations.view"),
    summary="Employers and colleges by name",
)
async def list_tenants(
    user: CurrentUser,
    session: DbSession,
    tenant_type: Literal["EMPLOYER", "COLLEGE"] | None = Query(default=None, alias="type"),
    status_filter: Literal["ACTIVE", "SUSPENDED", "CLOSED"] | None = Query(
        default=None, alias="status"
    ),
    q: str | None = Query(
        default=None,
        max_length=320,
        description="Part of the organisation's name, or an active member's email or phone",
    ),
    created_from: date | None = Query(default=None, description="Created on or after this IST day"),
    created_to: date | None = Query(default=None, description="Created on or before this IST day"),
    sort: TenantSort = "name",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> TenantsPage:
    """By name by default. `q` matches the organisation's name, or the email
    or phone of an active member of it; a row still names only the
    organisation."""
    return await service.list_tenants(
        session,
        ctx=user,
        tenant_type=tenant_type,
        status=status_filter,
        query=q,
        cursor=cursor,
        limit=limit,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
    )


@router.post(
    "/tenants/{tenant_id}/suspend",
    response_model=SuspensionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("organisations.suspend", tenant_param="tenant_id"),
    summary="Stop an organisation operating, immediately",
)
async def suspend_tenant(
    tenant_id: uuid.UUID,
    payload: SuspendTenantRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> SuspensionResponse:
    """Every member is refused on their next request, the organisation's jobs
    leave the board, and nothing is deleted. 409 if already suspended."""
    return await service.suspend_tenant(
        session,
        ctx=user,
        tenant_id=tenant_id,
        reason=payload.reason,
        request_id=get_request_id(request),
    )


@router.post(
    "/tenants/{tenant_id}/reinstate",
    response_model=SuspensionResponse,
    dependencies=can("organisations.suspend", tenant_param="tenant_id"),
    summary="Lift an organisation's suspension",
)
async def reinstate_tenant(
    tenant_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> SuspensionResponse:
    return await service.reinstate_tenant(
        session, ctx=user, tenant_id=tenant_id, request_id=get_request_id(request)
    )


@router.get(
    "/tenants/{tenant_id}/suspensions",
    response_model=list[SuspensionResponse],
    dependencies=can("organisations.view", tenant_param="tenant_id"),
    summary="An organisation's suspension history, newest first",
)
async def suspension_history(tenant_id: uuid.UUID, session: DbSession) -> list[SuspensionResponse]:
    return await service.suspensions(session, tenant_id=tenant_id)


@router.put(
    "/colleges/{tenant_id}/seats",
    response_model=SeatAllocationResponse,
    dependencies=can("institutes.manage_seats", tenant_param="tenant_id"),
    summary="Set a college's seat allowance",
)
async def allocate_seats(
    tenant_id: uuid.UUID,
    payload: AllocateSeatsRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> SeatAllocationResponse:
    """Never below the seats in use, never above what the college's live plan
    pays for. Growing it seats linked students waiting for one."""
    return await service.allocate_seats(
        session,
        ctx=user,
        tenant_id=tenant_id,
        seats=payload.seats,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Drill-downs
# ---------------------------------------------------------------------------
@router.get(
    "/candidates",
    response_model=CandidatesPage,
    dependencies=can("candidates.view"),
    summary="Candidate accounts, newest first (audited)",
)
async def list_candidates(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    status_filter: Literal["ACTIVE", "SUSPENDED", "DELETED"] | None = Query(
        default=None, alias="status"
    ),
    q: str | None = PersonQuery,
    city: str | None = Query(default=None, max_length=100, description="Part of the city"),
    created_from: date | None = Query(
        default=None, description="Signed up on or after this IST day"
    ),
    created_to: date | None = Query(
        default=None, description="Signed up on or before this IST day"
    ),
    sort: CandidateSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> CandidatesPage:
    """Candidates are not tenants, so `GET /admin/tenants` never lists them;
    this does. Whoever may open a candidate may find one -- the same
    capability. Contacts are masked; open `/candidates/{user_id}` for the rest.

    `q` matches the name, the email or the phone; other filters narrow it
    (AND). The phone is the account's, else the one given at onboarding.
    Newest first by default; `full_name` puts unnamed accounts last either
    way. Every page is an audit row recording that a search was made --
    never the text searched for."""
    return await service.list_candidates(
        session,
        ctx=user,
        status=status_filter,
        query=q,
        cursor=cursor,
        limit=limit,
        city=city,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
        request_id=get_request_id(request),
    )


@router.get(
    "/leads",
    response_model=LeadsPage,
    dependencies=can("candidates.leads", also=("candidate_contact.view",)),
    summary="Candidates to follow up: signed up or downloaded a resume, not paid (audited)",
)
async def list_leads(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    stage: list[LeadStage] | None = Query(
        default=None,
        description="Repeat to ask for several. Default: every stage before paying.",
    ),
    q: str | None = PersonQuery,
    signed_up_from: date | None = Query(
        default=None, description="Signed up on or after this IST day"
    ),
    signed_up_to: date | None = Query(
        default=None, description="Signed up on or before this IST day"
    ),
    sort: LeadSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> LeadsPage:
    """Unmasked phone and email, because the list exists to make calls. Every
    page is an audit row naming the stages asked for, and how it was
    searched -- never the terms. `contact_suppressed` marks someone staff
    already stopped contacting. Newest sign-up first by default;
    `last_downloaded_at` puts those who never downloaded last either way."""
    return await service.list_leads(
        session,
        ctx=user,
        stages=list(stage) if stage else None,
        cursor=cursor,
        limit=limit,
        query=q,
        signed_up_from=signed_up_from,
        signed_up_to=signed_up_to,
        sort=sort,
        order=order,
        request_id=get_request_id(request),
    )


@router.get(
    "/leads/summary",
    response_model=LeadsSummary,
    dependencies=can("candidates.leads", also=("candidate_contact.view",)),
    summary="How many active candidates are at each follow-up stage",
)
async def lead_summary(request: Request, user: CurrentUser, session: DbSession) -> LeadsSummary:
    return await service.lead_summary(session, ctx=user, request_id=get_request_id(request))


@router.get(
    "/candidates/{user_id}",
    response_model=CandidateDrilldown,
    dependencies=can("candidates.view"),
    summary="One candidate across every module (audited)",
)
async def candidate_drilldown(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CandidateDrilldown:
    return await service.candidate_drilldown(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


# --- the full candidate page (2026-09-29) --------------------------------------
@router.get(
    "/candidates/{user_id}/onboarding",
    response_model=CandidateOnboarding,
    dependencies=can("candidate_contact.view"),
    summary="Everything the candidate gave at onboarding, contact unmasked (audited)",
)
async def candidate_onboarding(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CandidateOnboarding:
    return await service.candidate_onboarding(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/resume",
    response_model=CandidateResumeView,
    dependencies=can("resume.download"),
    summary="The candidate's CV: text and the uploaded file (audited)",
)
async def candidate_resume(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CandidateResumeView:
    """`latest` is the newest version; `confirmed` the newest confirmed one,
    what the score was built from, when that is a different version.
    `file_url` is a presigned GET that expires."""
    return await service.candidate_resume(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/score-timeline",
    response_model=ScoreTimeline,
    dependencies=can("candidates.view"),
    summary="Every change in the candidate's score, oldest first (audited)",
)
async def candidate_score_timeline(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> ScoreTimeline:
    """Display value and band per point -- the number the candidate saw --
    with the change from the previous point and its cause."""
    return await service.candidate_score_timeline(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/interviews",
    response_model=list[InterviewSessionRow],
    dependencies=can("candidates.view"),
    summary="The mock interviews the candidate sat (audited)",
)
async def candidate_interviews(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> list[InterviewSessionRow]:
    return await service.candidate_interviews(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/ai-interviews",
    response_model=list[CandidateAiInterviewRow],
    dependencies=can("candidates.view"),
    summary="The AI Interviews employers invited the candidate to (audited)",
)
async def candidate_ai_interviews(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> list[CandidateAiInterviewRow]:
    return await service.candidate_ai_interviews(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/ai-interviews/{interview_id}/recordings",
    response_model=RecordingsResponse,
    dependencies=can("ai_interviews.watch"),
    summary="Play what an employer's AI Interview recorded (audited)",
)
async def candidate_ai_interview_recordings(
    user_id: uuid.UUID,
    interview_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> RecordingsResponse:
    """The same links the employer gets, for ten minutes. 409
    `ai_interview_recordings_unavailable` once they are deleted."""
    return RecordingsResponse.of(
        await service.candidate_ai_interview_recordings(
            session,
            ctx=user,
            user_id=user_id,
            interview_id=interview_id,
            request_id=get_request_id(request),
        )
    )


@router.get(
    "/candidates/{user_id}/interviews/{session_id}/recordings",
    response_model=list[InterviewRecordingRow],
    dependencies=can("recordings.listen"),
    summary="Play back one interview's recorded answers (audited)",
)
async def candidate_interview_recordings(
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> list[InterviewRecordingRow]:
    """One presigned GET per stored answer, with the question and the
    transcript. The links expire; ask again rather than keeping them."""
    return await service.candidate_interview_recordings(
        session,
        ctx=user,
        user_id=user_id,
        session_id=session_id,
        request_id=get_request_id(request),
    )


@router.get(
    "/candidates/{user_id}/courses",
    response_model=list[CourseStatusRow],
    dependencies=can("candidates.view"),
    summary="The candidate's course purchases and progress (audited)",
)
async def candidate_courses(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> list[CourseStatusRow]:
    return await service.candidate_courses(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/candidates/{user_id}/applications",
    response_model=CandidateApplications,
    dependencies=can("candidates.view"),
    summary="Every job the candidate applied to, its stage, and stage analytics (audited)",
)
async def candidate_applications(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CandidateApplications:
    return await service.candidate_applications(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/employers/{tenant_id}",
    response_model=EmployerDrilldown,
    dependencies=can("employers.view", tenant_param="tenant_id"),
    summary="One employer across every module (audited)",
)
async def employer_drilldown(
    tenant_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> EmployerDrilldown:
    return await service.employer_drilldown(
        session, ctx=user, tenant_id=tenant_id, request_id=get_request_id(request)
    )


@router.get(
    "/colleges/{tenant_id}",
    response_model=CollegeDrilldown,
    dependencies=can("institutes.view", tenant_param="tenant_id"),
    summary="One college across every module (audited)",
)
async def college_drilldown(
    tenant_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CollegeDrilldown:
    return await service.college_drilldown(
        session, ctx=user, tenant_id=tenant_id, request_id=get_request_id(request)
    )


@router.post(
    "/users/{user_id}/notification-suppressions",
    response_model=SuppressResponse,
    dependencies=can("notifications.suppress"),
    summary="Stop messages to one account on a channel (audited)",
)
async def suppress_notifications(
    user_id: uuid.UUID,
    payload: SuppressRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> SuppressResponse:
    """Our stop, recorded apart from the person's own preferences. The in-app
    inbox is never suppressed."""
    return await notifications_service.suppress(
        session,
        ctx=user,
        user_id=user_id,
        channel=payload.channel,
        reason=payload.reason,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Disputes
# ---------------------------------------------------------------------------
@router.get(
    "/disputes",
    response_model=DisputesPage,
    dependencies=can("disputes.view"),
    summary="The dispute queue across candidates, employers and colleges",
)
async def dispute_queue(
    user: CurrentUser,
    session: DbSession,
    state: Literal["OPEN", "IN_REVIEW", "RESOLVED", "REJECTED"] | None = None,
    kind: Literal["HIRE", "PAYMENT", "ACCOUNT", "OTHER"] | None = None,
    party: Literal["CANDIDATE", "EMPLOYER", "COLLEGE"] | None = None,
    assigned_to: uuid.UUID | None = Query(default=None, description="The member of staff"),
    q: str | None = PersonQuery,
    created_from: date | None = Query(default=None, description="Raised on or after this IST day"),
    created_to: date | None = Query(default=None, description="Raised on or before this IST day"),
    sort: DisputeSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> DisputesPage:
    """Without `state`, what still needs someone: OPEN and IN_REVIEW. Oldest
    first by default. `q` is the raiser's name, email or phone."""
    return await service.dispute_queue(
        session,
        ctx=user,
        state=state,
        kind=kind,
        party=party,
        cursor=cursor,
        limit=limit,
        assigned_to=assigned_to,
        query=q,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
    )


@router.get(
    "/disputes/{dispute_id}",
    response_model=DisputeDetail,
    dependencies=can("disputes.view"),
    summary="One dispute, cross-linked to its people and records (audited)",
)
async def open_dispute(
    dispute_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> DisputeDetail:
    return await service.open_dispute(
        session, ctx=user, dispute_id=dispute_id, request_id=get_request_id(request)
    )


@router.post(
    "/disputes/{dispute_id}/assign",
    response_model=DisputeDetail,
    dependencies=can("disputes.resolve"),
    summary="Take a dispute",
)
async def assign_dispute(
    dispute_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> DisputeDetail:
    return await service.assign_dispute(
        session, ctx=user, dispute_id=dispute_id, request_id=get_request_id(request)
    )


@router.post(
    "/disputes/{dispute_id}/resolve",
    response_model=DisputeDetail,
    dependencies=can("disputes.resolve"),
    summary="Close a dispute with an answer for the raiser",
)
async def resolve_dispute(
    dispute_id: uuid.UUID,
    payload: ResolveDisputeRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> DisputeDetail:
    """Records the answer and nothing else: no application moves and no
    payment is refunded by closing a dispute."""
    return await service.resolve_dispute(
        session,
        ctx=user,
        dispute_id=dispute_id,
        outcome=payload.outcome,
        resolution=payload.resolution,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Support conversations (2026-11-26)
# ---------------------------------------------------------------------------
# A candidate writes from the app or the web; staff answer here. Manual: no
# message is answered by anything but a person. Every page of the queue and
# every open is audited (ids only, never the words).
@router.get(
    "/support/threads",
    response_model=StaffSupportThreadsPage,
    dependencies=can("support.view"),
    summary="Support conversations, newest activity first (audited)",
)
async def support_queue(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    state: ThreadState | None = None,
    topic: Topic | None = None,
    priority: Priority | None = None,
    assignee: str | None = Query(
        default=None,
        max_length=36,
        description="`me`, `none` (unassigned), or a staff member's user id",
    ),
    q: str | None = Query(default=None, max_length=200),
    cursor: str | None = None,
    limit: int | None = Limit,
) -> StaffSupportThreadsPage:
    """Without `state`, the conversations still in play: OPEN (the candidate
    wrote last) and ANSWERED. `q` matches the subject or the name anywhere,
    an email only whole, and a ticket number (`BP-000042`, `#42`, `42`)."""
    return await support_service.staff_queue(
        session,
        ctx=user,
        state=state,
        topic=topic,
        query=q,
        cursor=cursor,
        limit=limit,
        priority=priority,
        assignee=assignee,
        request_id=get_request_id(request),
    )


@router.get(
    "/support/counts",
    response_model=SupportCounts,
    dependencies=can("support.view"),
    summary="How many tickets wait on staff: open, unread, unassigned, mine, urgent",
)
async def support_counts(user: CurrentUser, session: DbSession) -> SupportCounts:
    return await support_service.staff_counts(session, ctx=user)


@router.get(
    "/support/agents",
    response_model=list[SupportAgent],
    dependencies=can("support.view"),
    summary="Staff a ticket can be assigned to",
)
async def support_agents(session: DbSession) -> list[SupportAgent]:
    return await support_service.support_agents(session)


@router.get(
    "/support/threads/{thread_id}",
    response_model=StaffSupportThreadDetail,
    dependencies=can("support.view"),
    summary="One conversation, every message (audited); marks it read",
)
async def support_thread(
    thread_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> StaffSupportThreadDetail:
    return await support_service.staff_open(
        session, ctx=user, thread_id=thread_id, request_id=get_request_id(request)
    )


@router.post(
    "/support/threads/{thread_id}/reply",
    response_model=StaffSupportThreadDetail,
    dependencies=can("support.reply"),
    summary="Answer the candidate (in-app and an email that there is a reply)",
)
async def support_reply(
    thread_id: uuid.UUID,
    payload: StaffReplyRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> StaffSupportThreadDetail:
    """The candidate sees the words as from "BharatPath support", never a
    name. `close: true` closes the conversation with this reply."""
    return await support_service.staff_reply(
        session,
        ctx=user,
        thread_id=thread_id,
        body=payload.body,
        close=payload.close,
        request_id=get_request_id(request),
    )


@router.post(
    "/support/threads/{thread_id}/close",
    response_model=StaffSupportThreadDetail,
    dependencies=can("support.reply"),
    summary="Close a conversation without writing",
)
async def support_close(
    thread_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> StaffSupportThreadDetail:
    """The candidate writing again reopens it."""
    return await support_service.staff_set_closed(
        session, ctx=user, thread_id=thread_id, closed=True, request_id=get_request_id(request)
    )


@router.post(
    "/support/threads/{thread_id}/reopen",
    response_model=StaffSupportThreadDetail,
    dependencies=can("support.reply"),
    summary="Reopen a closed conversation",
)
async def support_reopen(
    thread_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> StaffSupportThreadDetail:
    return await support_service.staff_set_closed(
        session, ctx=user, thread_id=thread_id, closed=False, request_id=get_request_id(request)
    )


@router.patch(
    "/support/threads/{thread_id}",
    response_model=StaffSupportThreadDetail,
    dependencies=can("support.reply"),
    summary="Triage a ticket: priority, assign or unassign (audited)",
)
async def support_update(
    thread_id: uuid.UUID,
    payload: StaffUpdateTicketRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> StaffSupportThreadDetail:
    """The candidate never sees priority or who owns their ticket."""
    return await support_service.staff_update(
        session,
        ctx=user,
        thread_id=thread_id,
        priority=payload.priority,
        assigned_to=payload.assigned_to,
        unassign=payload.unassign,
        request_id=get_request_id(request),
    )


@router.post(
    "/support/threads/{thread_id}/notes",
    response_model=StaffSupportThreadDetail,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("support.reply"),
    summary="Add an internal note the candidate never sees (audited)",
)
async def support_note(
    thread_id: uuid.UUID,
    payload: StaffNoteRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> StaffSupportThreadDetail:
    return await support_service.staff_add_note(
        session,
        ctx=user,
        thread_id=thread_id,
        note=payload.note,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Audit search
# ---------------------------------------------------------------------------
@router.get(
    "/audit-events",
    response_model=AuditEventsPage,
    dependencies=can("audit.view"),
    summary="Search the audit trail by actor, action, target and time",
)
async def search_audit(
    request: Request,
    user: CurrentUser,
    session: DbSession,
    actor_id: uuid.UUID | None = None,
    action: str | None = Query(default=None, max_length=64),
    target_type: str | None = Query(default=None, max_length=64),
    target_id: str | None = Query(default=None, max_length=64),
    tenant_id: uuid.UUID | None = None,
    occurred_from: datetime | None = Query(default=None, alias="from"),
    occurred_to: datetime | None = Query(default=None, alias="to"),
    order: SortOrder | None = Query(default=None, description="`desc` (default) or `asc`"),
    cursor: str | None = None,
    limit: int | None = Limit,
) -> AuditEventsPage:
    """Newest first unless `order=asc`. `from` is inclusive, `to` exclusive.
    The search is itself written to the trail, with its filters."""
    return await service.search_audit(
        session,
        ctx=user,
        actor_id=actor_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        tenant_id=tenant_id,
        occurred_from=occurred_from,
        occurred_to=occurred_to,
        cursor=cursor,
        limit=limit,
        order=order,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# Accounts made on someone's behalf (2026-09-18)
# ---------------------------------------------------------------------------
@router.get(
    "/accounts/forms",
    response_model=AccountFormsResponse,
    dependencies=can("accounts.create"),
    summary="The employer and college onboarding forms, as staff may fill them",
)
async def account_forms() -> AccountFormsResponse:
    """The field codes for `kyb_answers` and `onboarding_answers`, with their
    options. Undertakings and documents are not in it: only the person can
    accept or upload those (2026-10-03)."""
    return service.account_forms()


@router.post(
    "/accounts/candidates",
    response_model=ProvisionedAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("accounts.create"),
    summary="Create a candidate account; Cognito emails a temporary password",
)
async def provision_candidate(
    payload: ProvisionCandidateRequest, request: Request, user: CurrentUser, session: DbSession
) -> ProvisionedAccountResponse:
    """409 `identity_account_exists` if the address has any account. The
    candidate signs in with the emailed password, sets their own, and
    onboards as usual."""
    return await service.provision_candidate(
        session, ctx=user, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/accounts/employers",
    response_model=ProvisionedAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("accounts.create"),
    summary="Create an employer and its owner; Cognito emails a temporary password",
)
async def provision_employer(
    payload: ProvisionEmployerRequest, request: Request, user: CurrentUser, session: DbSession
) -> ProvisionedAccountResponse:
    """The owner completes KYB and pays as any employer does. 409
    `identity_already_in_organisation` if the address already runs one."""
    return await service.provision_employer(
        session, ctx=user, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/accounts/colleges",
    response_model=ProvisionedAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("accounts.create"),
    summary="Create a college and its admin; Cognito emails a temporary password",
)
async def provision_college(
    payload: ProvisionCollegeRequest, request: Request, user: CurrentUser, session: DbSession
) -> ProvisionedAccountResponse:
    return await service.provision_college(
        session, ctx=user, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/tenants/{tenant_id}/members",
    response_model=ProvisionedAccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("accounts.create", tenant_param="tenant_id"),
    summary="Add a member to an employer or college, inviting them if new",
)
async def add_organisation_member(
    tenant_id: uuid.UUID,
    payload: AddOrganisationMemberRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> ProvisionedAccountResponse:
    return await service.add_organisation_member(
        session,
        ctx=user,
        tenant_id=tenant_id,
        payload=payload,
        request_id=get_request_id(request),
    )


@router.post(
    "/accounts/{user_id}/resend-invitation",
    response_model=InvitationResentResponse,
    dependencies=can("accounts.resend_invitation"),
    summary="Email a provisioned account's temporary password again",
)
async def resend_invitation(
    user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> InvitationResentResponse:
    """Only for an account that has never signed in (409
    `identity_account_already_active` otherwise). The new password gets a
    fresh expiry."""
    return await service.resend_invitation(
        session, ctx=user, user_id=user_id, request_id=get_request_id(request)
    )


# ---------------------------------------------------------------------------
# Discount codes (2026-09-18)
# ---------------------------------------------------------------------------
@router.post(
    "/discount-codes",
    response_model=DiscountCodeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("discounts.manage"),
    summary="Create a discount code for candidates, employers or colleges",
)
async def create_discount_code(
    payload: CreateDiscountCodeRequest, request: Request, user: CurrentUser, session: DbSession
) -> DiscountCodeResponse:
    """A code's terms never change once made; switch it off and make
    another. 409 `discount_code_taken` for a chosen code that exists."""
    return await service.create_discount_code(
        session, ctx=user, payload=payload, request_id=get_request_id(request)
    )


@router.get(
    "/discount-codes",
    response_model=DiscountCodesPage,
    dependencies=can("discounts.view"),
    summary="Every discount code with its usage and status, newest first",
)
async def list_discount_codes(
    session: DbSession,
    audience: Literal["CANDIDATE", "EMPLOYER", "COLLEGE"] | None = None,
    status_filter: list[DiscountStatus] | None = Query(
        default=None, alias="status", description="Repeat for several; as worked out now"
    ),
    q: str | None = Query(default=None, max_length=100, description="Part of the code or label"),
    created_from: date | None = Query(default=None, description="Made on or after this IST day"),
    created_to: date | None = Query(default=None, description="Made on or before this IST day"),
    sort: DiscountCodeSort = "created_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> DiscountCodesPage:
    """Newest first by default. `valid_until` puts codes that never expire
    last either way."""
    return await service.list_discount_codes(
        session,
        audience=audience,
        cursor=cursor,
        limit=limit,
        statuses=list(status_filter) if status_filter else None,
        query=q,
        created_from=created_from,
        created_to=created_to,
        sort=sort,
        order=order,
    )


@router.get(
    "/discount-codes/{code_id}",
    response_model=DiscountCodeResponse,
    dependencies=can("discounts.view"),
    summary="One discount code",
)
async def get_discount_code(code_id: uuid.UUID, session: DbSession) -> DiscountCodeResponse:
    return await service.get_discount_code(session, code_id=code_id)


@router.post(
    "/discount-codes/{code_id}/disable",
    response_model=DiscountCodeResponse,
    dependencies=can("discounts.manage"),
    summary="Switch a discount code off, for good",
)
async def disable_discount_code(
    code_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> DiscountCodeResponse:
    """Idempotent. Payments already made with the code are untouched."""
    return await service.disable_discount_code(
        session, ctx=user, code_id=code_id, request_id=get_request_id(request)
    )


@router.get(
    "/discount-codes/{code_id}/redemptions",
    response_model=DiscountRedemptionsPage,
    dependencies=can("discounts.view"),
    summary="Who used a discount code, on which payment, and when",
)
async def discount_redemptions(
    code_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
    subscriber_type: Literal["USER", "TENANT"] | None = None,
    q: str | None = Query(
        default=None,
        max_length=320,
        description="The paying account's email or phone; part of it for roles that read "
        "whole contacts",
    ),
    redeemed_from: date | None = Query(default=None, description="On or after this IST day"),
    redeemed_to: date | None = Query(default=None, description="On or before this IST day"),
    sort: RedemptionSort = "redeemed_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> DiscountRedemptionsPage:
    """A use is recorded when its payment succeeds, not at checkout. Newest
    first by default. `q` is the paying account's email or phone."""
    return await service.discount_redemptions(
        session,
        ctx=user,
        code_id=code_id,
        cursor=cursor,
        limit=limit,
        subscriber_type=subscriber_type,
        query=q,
        redeemed_from=redeemed_from,
        redeemed_to=redeemed_to,
        sort=sort,
        order=order,
    )


# ---------------------------------------------------------------------------
# Search filter options (2026-09-24)
# ---------------------------------------------------------------------------
@router.get(
    "/search-filters",
    response_model=SearchFilterOptionsPage,
    dependencies=can("taxonomy.view"),
    summary="The skills and cities employers filter by",
)
async def list_search_filter_options(
    session: DbSession,
    kind: Literal["SKILL", "CITY"] | None = None,
    q: str | None = Query(default=None, max_length=100, description="In the key or an alias"),
    include_inactive: bool = False,
    featured: bool | None = None,
    sort: FilterOptionSort = "key",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> SearchFilterOptionsPage:
    """By kind, then key, by default. Switched-off options only with
    `include_inactive`."""
    return await service.list_search_filter_options(
        session,
        kind=kind,
        query=q,
        include_inactive=include_inactive,
        cursor=cursor,
        limit=limit,
        featured=featured,
        sort=sort,
        order=order,
    )


@router.post(
    "/search-filters",
    response_model=SearchFilterOptionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("taxonomy.create"),
    summary="Add a skill or a city to the search filters",
)
async def create_search_filter_option(
    payload: CreateSearchFilterOptionRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> SearchFilterOptionResponse:
    """422 `search_filter_option_invalid` with a reason; 409
    `search_filter_option_conflict` naming a spelling (label or alias) that
    another option already holds, switched off or not."""
    [created] = await service.create_search_filter_options(
        session, ctx=user, items=[payload], request_id=get_request_id(request)
    )
    return created


@router.post(
    "/search-filters/import",
    response_model=ImportSearchFilterOptionsResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("taxonomy.import"),
    summary="Import up to 500 skills or cities at once, all or none",
)
async def import_search_filter_options(
    payload: ImportSearchFilterOptionsRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> ImportSearchFilterOptionsResponse:
    """One bad item refuses the lot: 422 with `params.index`, or 409 with the
    clashing spellings."""
    items = await service.create_search_filter_options(
        session, ctx=user, items=payload.items, request_id=get_request_id(request)
    )
    return ImportSearchFilterOptionsResponse(items=items)


@router.get(
    "/search-filters/{option_id}",
    response_model=SearchFilterOptionResponse,
    dependencies=can("taxonomy.view"),
    summary="One search filter option",
)
async def get_search_filter_option(
    option_id: uuid.UUID, session: DbSession
) -> SearchFilterOptionResponse:
    return await service.get_search_filter_option(session, option_id=option_id)


@router.patch(
    "/search-filters/{option_id}",
    response_model=SearchFilterOptionResponse,
    dependencies=can("taxonomy.edit"),
    summary="Change, feature, reorder or switch off a search filter option",
)
async def update_search_filter_option(
    option_id: uuid.UUID,
    payload: UpdateSearchFilterOptionRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> SearchFilterOptionResponse:
    """Only the fields sent change; `aliases` replaces the list. Options are
    switched off (`active: false`), never deleted."""
    return await service.update_search_filter_option(
        session,
        ctx=user,
        option_id=option_id,
        payload=payload,
        request_id=get_request_id(request),
    )


# ---------------------------------------------------------------------------
# /disputes -- raised by candidates, employers and colleges
# ---------------------------------------------------------------------------
Raisers = [Depends(require_role(*sorted(DISPUTE_RAISER_ROLES)))]


@raiser_router.post(
    "",
    response_model=MyDisputeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=Raisers,
    summary="Raise a dispute",
)
async def raise_dispute(
    payload: RaiseDisputeRequest, user: CurrentUser, session: DbSession
) -> MyDisputeResponse:
    """HIRE needs the application it is about; PAYMENT, ACCOUNT and OTHER take
    none. A college cannot dispute a hire. Five a day per person."""
    return await service.raise_dispute(
        session,
        ctx=user,
        kind=payload.kind,
        application_id=payload.application_id,
        description=payload.description,
    )


@raiser_router.get(
    "",
    response_model=list[MyDisputeResponse],
    dependencies=Raisers,
    summary="Disputes raised by me, or by my organisation",
)
async def my_disputes(user: CurrentUser, session: DbSession) -> list[MyDisputeResponse]:
    return await service.my_disputes(session, ctx=user)


# ---------------------------------------------------------------------------
# Building the course (2026-09-29)
# ---------------------------------------------------------------------------
@router.get(
    "/courses",
    response_model=list[AdminCourseView],
    dependencies=can("courses.view"),
    summary="Every course with all its modules and lessons",
)
async def list_courses(session: DbSession) -> list[AdminCourseView]:
    return await service.list_courses(session)


@router.post(
    "/courses",
    response_model=AdminCourseView,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("courses.manage"),
    summary="Create a course",
)
async def create_course(
    payload: CreateCourseRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    """Off sale until it has a playable lesson and is published. Its title and
    price cannot be changed afterwards. 409 `course_title_taken`."""
    return await service.create_course(
        session, ctx=user, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/courses/{code}/modules/reorder",
    response_model=AdminCourseView,
    dependencies=can("courses.manage"),
    summary="Put a course's modules in a new order",
)
async def reorder_course_modules(
    code: str,
    payload: ReorderCourseItemsRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    """409 `course_order_stale` if `ids` is not exactly the course's modules."""
    return await service.reorder_course_modules(
        session, ctx=user, code=code, ids=payload.ids, request_id=get_request_id(request)
    )


@router.post(
    "/course-modules/{module_id}/lessons/reorder",
    response_model=AdminCourseView,
    dependencies=can("courses.manage"),
    summary="Put a module's lessons in a new order",
)
async def reorder_course_lessons(
    module_id: uuid.UUID,
    payload: ReorderCourseItemsRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    """409 `course_order_stale` if `ids` is not exactly the module's lessons."""
    return await service.reorder_course_lessons(
        session, ctx=user, module_id=module_id, ids=payload.ids, request_id=get_request_id(request)
    )


@router.post(
    "/courses/{code}/modules",
    response_model=AdminCourseView,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("courses.manage"),
    summary="Add a module to a course",
)
async def create_course_module(
    code: str,
    payload: CreateCourseModuleRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    return await service.create_course_module(
        session, ctx=user, code=code, payload=payload, request_id=get_request_id(request)
    )


@router.patch(
    "/course-modules/{module_id}",
    response_model=AdminCourseView,
    dependencies=can("courses.manage"),
    summary="Rename, reorder or switch off a module",
)
async def update_course_module(
    module_id: uuid.UUID,
    payload: UpdateCourseModuleRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    return await service.update_course_module(
        session, ctx=user, module_id=module_id, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/course-modules/{module_id}/lessons",
    response_model=AdminLessonView,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("courses.manage"),
    summary="Add a lesson: a YouTube link, or a video to upload",
)
async def create_course_lesson(
    module_id: uuid.UUID,
    payload: CreateCourseLessonRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminLessonView:
    """With `youtube_url` the lesson is playable at once (an unlisted video
    is watchable by anyone holding its link). Without it, upload the file:
    `POST .../upload`, PUT to the URL, then `POST .../upload/confirm`. 422
    `course_lesson_media_invalid` with `params.reason` for a link that is not
    YouTube's."""
    return await service.create_course_lesson(
        session, ctx=user, module_id=module_id, payload=payload, request_id=get_request_id(request)
    )


@router.patch(
    "/course-lessons/{lesson_id}",
    response_model=AdminLessonView,
    dependencies=can("courses.manage"),
    summary="Edit a lesson, replace its YouTube video, or switch it off",
)
async def update_course_lesson(
    lesson_id: uuid.UUID,
    payload: UpdateCourseLessonRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminLessonView:
    return await service.update_course_lesson(
        session, ctx=user, lesson_id=lesson_id, payload=payload, request_id=get_request_id(request)
    )


@router.post(
    "/course-lessons/{lesson_id}/upload",
    response_model=LessonUploadResponse,
    dependencies=[*can("courses.manage"), Depends(rate_limit("uploads.link"))],
    summary="A presigned URL to PUT a lesson's video (MP4 or WebM)",
)
async def issue_lesson_upload(lesson_id: uuid.UUID, session: DbSession) -> LessonUploadResponse:
    """Re-issuing replaces the video: the lesson leaves the course until the
    new file is confirmed."""
    return await service.issue_lesson_upload(session, lesson_id=lesson_id)


@router.post(
    "/course-lessons/{lesson_id}/upload/confirm",
    response_model=AdminLessonView,
    dependencies=can("courses.manage"),
    summary="Check the uploaded video and make the lesson playable",
)
async def confirm_lesson_upload(
    lesson_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> AdminLessonView:
    """Size from S3, format from the bytes. A file that is not MP4 or WebM is
    deleted: 422 `course_lesson_media_invalid` with `params.reason`."""
    return await service.confirm_lesson_upload(
        session, ctx=user, lesson_id=lesson_id, request_id=get_request_id(request)
    )


@router.put(
    "/courses/{code}/published",
    response_model=AdminCourseView,
    dependencies=can("courses.publish"),
    summary="Put a course on sale, or take it off",
)
async def publish_course(
    code: str,
    payload: PublishCourseRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    """409 `course_not_publishable` without at least one playable lesson.
    Taking a course off sale stops new purchases; buyers keep their lessons."""
    return await service.publish_course(
        session,
        ctx=user,
        code=code,
        published=payload.published,
        request_id=get_request_id(request),
    )


@router.get("/notification-automations", dependencies=can("communications.view"))
async def automation_library(
    session: DbSession,
    user: CurrentUser,
    code: str | None = Query(None, pattern=r"^[a-z][a-z0-9-]{2,63}$"),
) -> Any:
    return await automations.catalogue(session, user, code)


@router.post("/notification-automations/edit", dependencies=can("communications.compose"))
async def automation_edit(session: DbSession, user: CurrentUser, payload: automations.Edit) -> Any:
    return await automations.change(session, user, payload)


@router.post("/notification-automations/review", dependencies=can("communications.approve"))
async def automation_review(
    session: DbSession, user: CurrentUser, payload: automations.Review
) -> Any:
    return await automations.change(session, user, payload)


@router.post("/notification-automations/release", dependencies=can("communications.send"))
async def automation_release(
    session: DbSession, user: CurrentUser, payload: automations.Release
) -> Any:
    return await automations.change(session, user, payload)


@router.get("/communications", dependencies=can("communications.view"))
async def campaign_history(
    session: DbSession, user: CurrentUser, offset: int = Query(0, ge=0, le=100_000)
) -> Any:
    return await campaigns.history(session, user, offset)


@router.get("/communications/outcomes", dependencies=can("communications.view"))
async def notification_outcomes(
    session: DbSession, user: CurrentUser, days: int = Query(28, ge=1, le=90)
) -> Any:
    await campaigns.audit(session, user, "outcomes", days=days)
    return await outcomes.summary(session, days)


@router.get("/communications/people", dependencies=can("communications.compose"))
async def campaign_people(
    session: DbSession, user: CurrentUser, q: str = Query(min_length=3, max_length=256)
) -> Any:
    return await campaigns.people(session, user, q)


@router.post("/communications/preview", dependencies=can("communications.compose"))
async def campaign_preview(
    session: DbSession, user: CurrentUser, payload: campaigns.Compose
) -> Any:
    return await campaigns.compose(session, user, payload, True)


@router.post("/communications", dependencies=can("communications.compose"))
async def campaign_create(session: DbSession, user: CurrentUser, payload: campaigns.Compose) -> Any:
    return await campaigns.compose(session, user, payload)


@router.post("/communications/{cid}/test", dependencies=can("communications.compose"))
async def campaign_test(
    session: DbSession, user: CurrentUser, cid: uuid.UUID, payload: campaigns.TestTarget
) -> Any:
    return await campaigns.test_send(session, user, cid, payload.user_id, payload.locale)


@router.get(
    "/communications/{cid}/recipients",
    dependencies=can("communications.recipients", also=("candidate_contact.view",)),
)
async def campaign_recipients(
    session: DbSession,
    user: CurrentUser,
    cid: uuid.UUID,
    view: Literal[
        "ALL",
        "OPENED",
        "NO_OPEN",
        "TAPPED",
        "DELIVERED",
        "FAILED",
        "EXCLUDED",
        "READ_ONLY",
        "UNREAD",
        "ACCEPTED_NO_OPEN",
        "CONVERTED",
        "TAP_WITHOUT_ACTION",
        "NO_ACTIVITY",
        "DISPLAYED",
        "DISPLAY_ONLY",
    ] = "ALL",
    offset: int = Query(0, ge=0, le=100_000),
    q: str = Query("", max_length=256),
) -> Any:
    return await campaigns.recipients(session, user, cid, view, offset, q)


@router.post("/communications/{cid}/approve", dependencies=can("communications.approve"))
async def campaign_approve(session: DbSession, user: CurrentUser, cid: uuid.UUID) -> Any:
    return await campaigns.transition(session, user, cid, "approve")


@router.post("/communications/{cid}/publish", dependencies=can("communications.send"))
async def campaign_publish(session: DbSession, user: CurrentUser, cid: uuid.UUID) -> Any:
    return await campaigns.transition(session, user, cid, "publish")


@router.post("/communications/{cid}/pause", dependencies=can("communications.send"))
async def campaign_pause(session: DbSession, user: CurrentUser, cid: uuid.UUID) -> Any:
    return await campaigns.transition(session, user, cid, "pause")


@router.post("/communications/{cid}/resume", dependencies=can("communications.send"))
async def campaign_resume(session: DbSession, user: CurrentUser, cid: uuid.UUID) -> Any:
    return await campaigns.transition(session, user, cid, "resume")


@router.post("/communications/{cid}/cancel", dependencies=can("communications.send"))
async def campaign_cancel(session: DbSession, user: CurrentUser, cid: uuid.UUID) -> Any:
    return await campaigns.transition(session, user, cid, "cancel")


# ---------------------------------------------------------------------------
# Assessments (2026-12-21)
# ---------------------------------------------------------------------------
@router.get(
    "/courses/{code}/analytics",
    response_model=CourseAnalytics,
    dependencies=can("courses.view"),
    summary="One course: learners by status, lesson drop-off, assessment results (audited)",
)
async def course_analytics(
    code: str, request: Request, user: CurrentUser, session: DbSession
) -> CourseAnalytics:
    """Everyone enrolled is in exactly one status. The averages are null, not
    zero, while there is nobody to average. A question is its position and how
    often it was answered correctly, never its words."""
    return await course_analytics_service.course_analytics(
        session, ctx=user, code=code, request_id=get_request_id(request)
    )


@router.get(
    "/courses/{code}/learners",
    response_model=CourseLearnersPage,
    dependencies=can("courses.view"),
    summary="Who bought a course, how far they are, and how long since they were active (audited)",
)
async def list_course_learners(
    code: str,
    request: Request,
    user: CurrentUser,
    session: DbSession,
    status: list[LearnerStatus] | None = Query(
        default=None, description="Repeat to ask for several. Default: everyone."
    ),
    q: str | None = PersonQuery,
    sort: CourseLearnerSort = "purchased_at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> CourseLearnersPage:
    """Newest purchase first by default. `last_activity_at` runs from the
    person away longest, with those who never opened the course last. Phone and
    email are masked for every role; the candidate's page shows them whole."""
    return await course_analytics_service.list_course_learners(
        session,
        ctx=user,
        code=code,
        statuses=list(status) if status else None,
        query=q,
        sort=sort,
        order=order,
        cursor=cursor,
        limit=limit,
        request_id=get_request_id(request),
    )


@router.get(
    "/courses/{code}/learners/{user_id}",
    response_model=CourseLearnerDetail,
    dependencies=can("courses.view"),
    summary="One learner: every lesson, and every assessment attempt's result (audited)",
)
async def get_course_learner(
    code: str, user_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> CourseLearnerDetail:
    """404 `learner_not_found` for anyone who has not bought this course. Each
    assessment's state is the one the learner sees; what they answered is not
    here."""
    return await course_analytics_service.get_course_learner(
        session, ctx=user, code=code, user_id=user_id, request_id=get_request_id(request)
    )


@router.get(
    "/courses/{code}/funnel",
    response_model=CourseFunnel,
    dependencies=can("courses.view"),
    summary="One course: how many people looked, began to pay, stopped and bought (audited)",
)
async def course_funnel(
    code: str,
    request: Request,
    user: CurrentUser,
    session: DbSession,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
) -> CourseFunnel:
    """Each number is the people who reached that step in these dates, not one
    group followed through, and `note` says so. Views are counted from
    2026-12-22, when they began to be recorded."""
    return await course_funnel_service.course_funnel(
        session, ctx=user, code=code, start=start, end=end, request_id=get_request_id(request)
    )


@router.get(
    "/courses/{code}/funnel/people",
    response_model=CourseFunnelPeoplePage,
    dependencies=can("courses.view"),
    summary="The people behind one step, and when each was last reminded (audited)",
)
async def list_course_funnel_people(
    code: str,
    request: Request,
    user: CurrentUser,
    session: DbSession,
    stage: FunnelStage,
    start: date | None = AnalyticsStart,
    end: date | None = AnalyticsEnd,
    q: str | None = PersonQuery,
    sort: CourseFunnelSort = "at",
    order: SortOrder | None = Order,
    cursor: str | None = None,
    limit: int | None = Limit,
) -> CourseFunnelPeoplePage:
    """Latest first by default. As many people as the step's number says.
    `bought` is true for somebody who owns the course by now. Phone and email
    are masked for every role."""
    return await course_funnel_service.list_course_funnel_people(
        session,
        ctx=user,
        code=code,
        stage=stage,
        start=start,
        end=end,
        query=q,
        sort=sort,
        order=order,
        cursor=cursor,
        limit=limit,
        request_id=get_request_id(request),
    )


@router.put(
    "/courses/{code}/marks",
    response_model=AdminCourseView,
    dependencies=can("courses.manage"),
    summary="Choose how a course shares out progress, and set the weights",
)
async def set_course_marks(
    code: str,
    payload: SetCourseMarksRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminCourseView:
    """AUTOMATIC: every video and required assessment counts the same.
    MANUAL: by weight (1-100), the average of those set where one is not.
    **Weights shape the percentage only, never whether the course is complete.**
    422 `course_marks_invalid` (`params.reason`: `mode_unknown`,
    `weight_out_of_range`, `unknown_item`) and nothing is saved."""
    return await service.set_course_marks(
        session,
        ctx=user,
        code=code,
        mode=payload.mode,
        weights=payload.weights,
        request_id=get_request_id(request),
    )


@router.post(
    "/courses/{code}/assessments",
    response_model=AdminAssessmentView,
    status_code=status.HTTP_201_CREATED,
    dependencies=can("courses.manage"),
    summary="Add an assessment (a draft) after a video, a module or the whole course",
)
async def create_course_assessment(
    code: str,
    payload: CreateCourseAssessmentRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminAssessmentView:
    """A draft may be unfinished; only publishing asks for questions and
    answers. 422 `assessment_anchor_invalid` when what it follows does not match
    its kind; 404 for a video or module that is not this course's."""
    return await service.create_course_assessment(
        session, ctx=user, code=code, payload=payload, request_id=get_request_id(request)
    )


@router.get(
    "/course-assessments/{assessment_id}",
    response_model=AdminAssessmentView,
    dependencies=can("courses.manage"),
    summary="One assessment with its questions and answers",
)
async def get_course_assessment(
    assessment_id: uuid.UUID, session: DbSession
) -> AdminAssessmentView:
    """The answers and reasons are here, which is why this is `courses.manage`
    and not `courses.view`: the list in `GET /admin/courses` carries summaries."""
    return await service.get_course_assessment(session, assessment_id=assessment_id)


@router.patch(
    "/course-assessments/{assessment_id}",
    response_model=AdminAssessmentView,
    dependencies=can("courses.manage"),
    summary="Change an assessment's settings or add a version of its questions",
)
async def update_course_assessment(
    assessment_id: uuid.UUID,
    payload: UpdateCourseAssessmentRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminAssessmentView:
    """A field left out stays. `definition` adds the next version: an attempt
    already open finishes on the version it opened with, the next learner gets
    this one. A published assessment must stay publishable
    (409 `assessment_not_publishable`)."""
    return await service.update_course_assessment(
        session,
        ctx=user,
        assessment_id=assessment_id,
        payload=payload,
        request_id=get_request_id(request),
    )


@router.put(
    "/course-assessments/{assessment_id}/published",
    response_model=AdminAssessmentView,
    dependencies=can("courses.publish"),
    summary="Put an assessment in front of learners, or take it down",
)
async def publish_course_assessment(
    assessment_id: uuid.UUID,
    payload: PublishCourseAssessmentRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AdminAssessmentView:
    """409 `assessments_disabled` while the platform switch `courses.assessments`
    is off; 409 `assessment_not_publishable` (`params.issues`) for a document
    with no questions, a missing answer, MANUAL marks left blank, or a video or
    module that is switched off. Taking one down is always allowed."""
    return await service.publish_course_assessment(
        session,
        ctx=user,
        assessment_id=assessment_id,
        published=payload.published,
        request_id=get_request_id(request),
    )


@router.post(
    "/course-assessments/{assessment_id}/reset",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=can("courses.manage"),
    summary="Give one learner a fresh round of attempts",
)
async def reset_assessment_attempts(
    assessment_id: uuid.UUID,
    payload: ResetAssessmentAttemptsRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> Response:
    """Failures before now stop counting and any cooldown ends, for that
    learner only. A pass is not undone. 404 for an unknown learner."""
    await service.reset_assessment_attempts(
        session,
        ctx=user,
        assessment_id=assessment_id,
        user_id=payload.user_id,
        request_id=get_request_id(request),
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/course-assessments/{assessment_id}/preview",
    response_model=PreviewAssessmentResponse,
    dependencies=can("courses.manage"),
    summary="Try answers against an assessment without recording anything",
)
async def preview_course_assessment(
    assessment_id: uuid.UUID, payload: PreviewAssessmentRequest, session: DbSession
) -> PreviewAssessmentResponse:
    """Graded in memory against the newest version, a draft included. No
    attempt, no answer row, no audit entry. Always shows the review."""
    percent, passed, review = await service.preview_course_assessment(
        session, assessment_id=assessment_id, answers=payload.answers
    )
    return PreviewAssessmentResponse(percent=percent, passed=passed, review=review)
