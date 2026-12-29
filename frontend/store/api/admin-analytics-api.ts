/**
 * The admin Analytics page and the metric strips on the other console
 * pages (2026-12-01). Backend: `backend/app/modules/admin/analytics_*.py`,
 * `backend-guide/13` §16.
 *
 * Every figure is a count, a rate or money in minor units; nothing names a
 * person. A rate is `null` when there was nothing to divide by ("no data",
 * never 0%). Days are IST.
 */

import { baseApi } from "./base-api";

export type AnalyticsRange = { start?: string; end?: string };

export type AnalyticsWindow = {
  start: string;
  end: string;
  previous_start: string;
  previous_end: string;
  generated_at: string;
};

export type Kpi = {
  key: string;
  value: number | null;
  previous: number | null;
  change: number | null;
  unit: "count" | "money_minor" | "ratio" | "hours";
};

export type DayValues = { date: string; values: Record<string, number> };
export type Breakdown = {
  key: string;
  count: number;
  amount_minor?: number | null;
};

export type AnalyticsOverview = {
  window: AnalyticsWindow;
  kpis: Kpi[];
  health: {
    outbox_pending: number;
    outbox_oldest_minutes: number | null;
    scores_pending: number;
    privacy_requests_open: number;
    privacy_requests_overdue: number;
  };
};

export type GrowthAnalytics = {
  window: AnalyticsWindow;
  signups: DayValues[];
  daily_active: DayValues[];
  activation: {
    candidates_signed_up: number;
    candidates_scored: number;
    candidates_paid: number;
    employers_signed_up: number;
    employers_verified: number;
    employers_with_job: number;
    employers_paid: number;
    colleges_signed_up: number;
    colleges_with_students: number;
    colleges_paid: number;
  };
  active_in_window: number;
  average_daily_active: number;
  stickiness: number | null;
  bands: Breakdown[];
  cities: Breakdown[];
  locales: Breakdown[];
};

export type RevenueAnalytics = {
  window: AnalyticsWindow;
  daily: DayValues[];
  gross_minor: number;
  previous_gross_minor: number;
  refunds_minor: number;
  discounts_minor: number;
  complimentary_grants: number;
  by_audience: Breakdown[];
  by_purpose: Breakdown[];
  mrr_minor: number;
  arr_minor: number;
  active_subscribers: Record<string, number>;
  plans: {
    plan_code: string;
    audience: string;
    period: string;
    active_subscribers: number;
    monthly_value_minor: number;
  }[];
  checkout: {
    started: number;
    succeeded: number;
    failed: number;
    pending: number;
    success_rate: number | null;
  };
  moves: {
    started: number;
    renewed: number;
    entered_grace: number;
    recovered_from_grace: number;
    lapsed: number;
    cancelled: number;
  };
  mandates: {
    debits_requested: number;
    succeeded: number;
    failed: number;
    success_rate: number | null;
  };
  revenue_per_payer_minor: number | null;
};

export type MarketplaceAnalytics = {
  window: AnalyticsWindow;
  daily: DayValues[];
  funnel: Breakdown[];
  outcomes: Breakdown[];
  liquidity: {
    jobs_published: number;
    with_applicant_in_7_days: number;
    with_hire_in_60_days: number;
    applicant_rate: number | null;
    hire_rate: number | null;
  };
  median_hours_to_first_application: number | null;
  median_hours_to_first_employer_action: number | null;
  shortlists: {
    saved: number;
    invited: number;
    accepted: number;
    declined: number;
    acceptance_rate: number | null;
  };
  candidates_revealed: number;
  revealing_employers: number;
  hires: number;
  hire_disputes: number;
  disputes_per_100_hires: number | null;
  paying_employers: number;
  live_jobs: number;
  jobs_per_paying_employer: number | null;
  job_locations: Breakdown[];
  work_modes: Breakdown[];
};

type InterviewCounts = {
  purchased: number;
  started: number;
  completed: number;
  evaluated: number;
  evaluation_failed: number;
  revenue_minor: number;
};

export type AddonsAnalytics = {
  window: AnalyticsWindow;
  courses: {
    code: string;
    title: string;
    purchases: number;
    completions: number;
    completion_rate: number | null;
    revenue_minor: number;
  }[];
  /** Practice interviews: both kinds together, then each. */
  interviews: InterviewCounts & {
    by_kind?: (InterviewCounts & { kind: "AUDIO" | "VIDEO" })[];
  };
  /** AI Interviews employers bought, by the kind of package. */
  employer_interviews?: {
    kind: "AUDIO" | "VIDEO";
    packages: number;
    seats: number;
    invited: number;
    started: number;
    submitted: number;
    revenue_minor: number;
  }[];
  questionnaires_submitted: number;
  builder: {
    drafts_started: number;
    downloaded: number;
    downloads: number;
    pushed: number;
    templates: Breakdown[];
  };
  resumes: {
    uploads: number;
    parse_failed: number;
    too_long: number;
    versions_created: number;
    versions_confirmed: number;
    scores_computed: number;
    confirm_rate: number | null;
  };
};

export type CollegeAnalytics = {
  window: AnalyticsWindow;
  paying_colleges: number;
  seats_allocated: number;
  seats_used: number;
  seat_utilisation: number | null;
  linked_by_code: number;
  linked_by_invitation: number;
  invitations_sent: number;
  invitations_accepted: number;
  invitation_acceptance: number | null;
  students_linked_now: number;
  students_scored: number;
  hires_of_linked_students: number;
  colleges: {
    tenant_id: string;
    name: string;
    seats_allocated: number;
    seats_used: number;
    students_linked: number;
  }[];
};

export type PulseStrip = {
  signups_7_days: number;
  signups_previous_7_days: number;
  applications_7_days: number;
  applications_previous_7_days: number;
  hires_7_days: number;
  hires_previous_7_days: number;
  payments_today: number | null;
  lifetime_revenue_minor: number | null;
  revenue_today_minor: number | null;
  failed_payments_today: number | null;
  outbox_pending: number;
  outbox_oldest_minutes: number | null;
};

export type KybStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  submitted: number;
  decided: number;
  approved: number;
  sent_back: number;
  rejected: number;
  auto_approved: number;
  resubmitted: number;
  median_hours_to_decision: number | null;
  approval_rate: number | null;
};

export type IntegrityStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  raised: number;
  by_severity: Record<string, number>;
  resolved: number;
  median_hours_to_resolve: number | null;
  held_back_now: number;
  rules: {
    rule_id: string;
    raised: number;
    cleared: number;
    confirmed: number;
    clear_rate: number | null;
  }[];
};

export type DisputeStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  opened: number;
  closed: number;
  by_kind: Breakdown[];
  median_hours_to_close: number | null;
  unassigned_over_48_hours: number;
  hires: number;
  hire_disputes: number;
  disputes_per_100_hires: number | null;
};

export type SupportStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  opened: number;
  closed: number;
  reopened: number;
  open_now: number;
  median_minutes_to_first_reply: number | null;
  median_hours_to_close: number | null;
  per_1000_active: number | null;
  by_topic: Breakdown[];
};

export type LeadsStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  cohorts: {
    week_start: string;
    signed_up: number;
    profile_complete: number;
    resume_downloaded: number;
    college_seat: number;
    paid: number;
  }[];
  conversion: number | null;
};

export type OrganisationsStrip = {
  paying_employers: number;
  employers_with_live_job: number;
  quiet_paying_employers: number;
  renewals_due_30_days: number;
  paying_colleges: number;
  seats_allocated: number;
  seats_used: number;
};

export type CandidatesStrip = {
  active: number;
  scored: number;
  with_access: number;
  held_back: number;
  signed_up_7_days: number;
};

export type CoursesStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  courses: {
    code: string;
    title: string;
    purchases: number;
    learners_started: number;
    completions: number;
    revenue_minor: number;
    lessons: {
      lesson_id: string;
      title: string;
      module_title: string;
      started: number;
      completed: number;
    }[];
  }[];
};

export type DiscountsStrip = {
  window: AnalyticsWindow;
  /** Day by day, for the drill-down page. */
  daily: DayValues[];
  redemptions: number;
  discount_minor: number;
  net_revenue_minor: number;
  list_revenue_minor: number;
  repeat_rate_with_code: number | null;
  repeat_rate_without_code: number | null;
  top_codes: Breakdown[];
};

/* People and Employers in depth (2026-12-01). Free text under the floor of
   10 is one OTHER row; a median over fewer than 10 values is null. */
export type FunnelStep = { key: string; count: number };
export type MedianRow = {
  key: string;
  count: number;
  median_minor: number | null;
};
export type BandSplit = { key: string; total: number; bands: Breakdown[] };

export type PeopleAnalytics = {
  window: AnalyticsWindow;
  kpis: Kpi[];
  journey: FunnelStep[];
  median_days_to_score: number | null;
  median_days_to_first_application: number | null;
  profile: {
    work_status: Breakdown[];
    currently_employed: Breakdown[];
    experience: Breakdown[];
    education: Breakdown[];
    course_type: Breakdown[];
    graduation_recency: Breakdown[];
    courses: Breakdown[];
    specializations: Breakdown[];
  };
  work: {
    industries: Breakdown[];
    departments: Breakdown[];
    role_categories: Breakdown[];
    job_roles: Breakdown[];
    skills: Breakdown[];
  };
  wants: {
    expected_pay: Breakdown[];
    pay_by_experience: MedianRow[];
    notice_period: Breakdown[];
    work_modes: Breakdown[];
    job_types: Breakdown[];
    preferred_roles: Breakdown[];
    preferred_industries: Breakdown[];
    open_to_relocation: Breakdown[];
  };
  places: {
    states: Breakdown[];
    cities: Breakdown[];
    preferred_locations: Breakdown[];
    locales: Breakdown[];
  };
  bands: {
    overall: Breakdown[];
    by_experience: BandSplit[];
    by_education: BandSplit[];
  };
  visibility: {
    rows: {
      key: string;
      total: number;
      reached: number;
      median_per_person: number | null;
    }[];
    viewed_rate: number | null;
  };
  quality: {
    cv_sources: Breakdown[];
    parses: Breakdown[];
    parse_failures: Breakdown[];
    signals: Breakdown[];
    held_back: number;
    privacy_requests: Breakdown[];
    privacy_per_1000: number | null;
    support_topics: Breakdown[];
    support_per_1000: number | null;
  };
  retention: RetentionCohort[];
  supply_demand: { cities: SupplyDemandRow[]; skills: SupplyDemandRow[] };
};

export type RetentionCohort = {
  week_start: string;
  size: number;
  returned: Record<string, number | null>;
};
export type SupplyDemandRow = {
  key: string;
  candidates: number | null;
  live_jobs: number;
};
export type HoursRow = {
  key: string;
  count: number;
  median_hours: number | null;
};

export type EmployersAnalytics = {
  window: AnalyticsWindow;
  kpis: Kpi[];
  journey: FunnelStep[];
  median_days_to_verify: number | null;
  median_days_to_first_job: number | null;
  profile: {
    employer_types: Breakdown[];
    industries: Breakdown[];
    sizes: Breakdown[];
    states: Breakdown[];
    cities: Breakdown[];
    kyb_status: Breakdown[];
    status: Breakdown[];
    team_sizes: Breakdown[];
    team_roles: Breakdown[];
  };
  jobs: {
    published: number;
    job_types: Breakdown[];
    employment_types: Breakdown[];
    work_modes: Breakdown[];
    education_minimum: Breakdown[];
    experience: Breakdown[];
    offered_pay: Breakdown[];
    salary_disclosed_rate: number | null;
    openings: Breakdown[];
    application_method: Breakdown[];
    screening: Breakdown[];
    priority: Breakdown[];
    timeline: Breakdown[];
    visibility: Breakdown[];
    with_minimum_score_rate: number | null;
    locations: Breakdown[];
    industries: Breakdown[];
  };
  outcomes: {
    published: number;
    week_old: number;
    none_in_first_week: number;
    with_hire: number;
    closed_without_hire: number;
    median_applicants_per_job: number | null;
    median_hours_to_first_applicant: number | null;
    applicant_bands: Breakdown[];
  };
  responsiveness: {
    median_hours_to_first_action: number | null;
    steps: HoursRow[];
    endings: Breakdown[];
    expired_rate: number | null;
    messages: Breakdown[];
  };
  discovery: {
    reveals: number;
    revealing: number;
    paying: number;
    reveals_per_paying: number | null;
    anomaly_flags: number;
    saved: number;
    invited: number;
    accepted: number;
    declined: number;
    acceptance_rate: number | null;
  };
  subscriptions: {
    paying: number;
    by_plan: Breakdown[];
    auto_renew_rate: number | null;
    started: number;
    renewed: number;
    lapsed: number;
    cancelled: number;
    quiet: number;
  };
  trust: {
    disputes: Breakdown[];
    hires: number;
    disputes_per_100_hires: number | null;
    suspended: number;
    decisions: Breakdown[];
    send_back_rate: number | null;
    rejection_rate: number | null;
    median_hours_to_review: number | null;
  };
};

/** A segment of the People tab; every value matched exactly. */
export type PeopleSegment = {
  work_status?: string;
  state?: string;
  band?: string;
  college_linked?: boolean;
};

/** A segment of the Employers tab. */
export type EmployerSegment = {
  employer_type?: string;
  industry?: string;
  size?: string;
  state?: string;
  kyb_status?: string;
};

export type EmployerTableSort =
  | "signed_up"
  | "name"
  | "live_jobs"
  | "applications"
  | "reveals"
  | "hires"
  | "last_active";

export type EmployerTableRow = {
  tenant_id: string;
  name: string;
  employer_type: string | null;
  industry: string | null;
  size: string | null;
  state: string | null;
  city: string | null;
  kyb_status: string;
  status: string;
  signed_up_at: string;
  live_jobs: number;
  jobs_published: number;
  applications: number;
  reveals: number;
  hires: number;
  disputes: number;
  plan_code: string | null;
  last_active_at: string | null;
};

export type EmployerTable = {
  window: AnalyticsWindow;
  rows: EmployerTableRow[];
  has_more: boolean;
};

export type EmployerTableArgs = AnalyticsRange &
  EmployerSegment & {
    sort: EmployerTableSort;
    order: "asc" | "desc";
    q?: string;
    limit: number;
    offset: number;
  };

const TAG = { type: "Admin", id: "ANALYTICS" } as const;

function ranged(path: string) {
  return {
    query: (range: AnalyticsRange | void) => ({
      url: `/admin/analytics/${path}`,
      params: range ?? {},
    }),
    providesTags: [TAG],
  };
}

export const adminAnalyticsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAnalyticsOverview: builder.query<
      AnalyticsOverview,
      AnalyticsRange | void
    >(ranged("overview")),
    getAnalyticsGrowth: builder.query<GrowthAnalytics, AnalyticsRange | void>(
      ranged("growth"),
    ),
    getAnalyticsRevenue: builder.query<RevenueAnalytics, AnalyticsRange | void>(
      ranged("revenue"),
    ),
    getAnalyticsMarketplace: builder.query<
      MarketplaceAnalytics,
      AnalyticsRange | void
    >(ranged("marketplace")),
    getAnalyticsAddons: builder.query<AddonsAnalytics, AnalyticsRange | void>(
      ranged("addons"),
    ),
    getAnalyticsColleges: builder.query<
      CollegeAnalytics,
      AnalyticsRange | void
    >(ranged("colleges")),
    getAnalyticsPeople: builder.query<
      PeopleAnalytics,
      (AnalyticsRange & PeopleSegment) | void
    >(ranged("people")),
    getAnalyticsEmployers: builder.query<
      EmployersAnalytics,
      (AnalyticsRange & EmployerSegment) | void
    >(ranged("employers")),
    getAnalyticsEmployerTable: builder.query<EmployerTable, EmployerTableArgs>({
      query: (args) => ({
        url: "/admin/analytics/employers/table",
        params: args,
      }),
      providesTags: [TAG],
    }),
    getPulseStrip: builder.query<PulseStrip, void>({
      query: () => "/admin/analytics/strips/pulse",
      providesTags: [TAG],
    }),
    getKybStrip: builder.query<KybStrip, AnalyticsRange | void>(
      ranged("strips/kyb"),
    ),
    getIntegrityStrip: builder.query<IntegrityStrip, AnalyticsRange | void>(
      ranged("strips/integrity"),
    ),
    getDisputeStrip: builder.query<DisputeStrip, AnalyticsRange | void>(
      ranged("strips/disputes"),
    ),
    getSupportStrip: builder.query<SupportStrip, AnalyticsRange | void>(
      ranged("strips/support"),
    ),
    getLeadsStrip: builder.query<LeadsStrip, AnalyticsRange | void>(
      ranged("strips/leads"),
    ),
    getOrganisationsStrip: builder.query<OrganisationsStrip, void>({
      query: () => "/admin/analytics/strips/organisations",
      providesTags: [TAG],
    }),
    getCandidatesStrip: builder.query<CandidatesStrip, void>({
      query: () => "/admin/analytics/strips/candidates",
      providesTags: [TAG],
    }),
    getCoursesStrip: builder.query<CoursesStrip, AnalyticsRange | void>(
      ranged("strips/courses"),
    ),
    getDiscountsStrip: builder.query<DiscountsStrip, AnalyticsRange | void>(
      ranged("strips/discounts"),
    ),
  }),
});

export const {
  useGetAnalyticsOverviewQuery,
  useGetAnalyticsGrowthQuery,
  useGetAnalyticsRevenueQuery,
  useGetAnalyticsMarketplaceQuery,
  useGetAnalyticsAddonsQuery,
  useGetAnalyticsCollegesQuery,
  useGetAnalyticsPeopleQuery,
  useGetAnalyticsEmployersQuery,
  useGetAnalyticsEmployerTableQuery,
  useGetPulseStripQuery,
  useGetKybStripQuery,
  useGetIntegrityStripQuery,
  useGetDisputeStripQuery,
  useGetSupportStripQuery,
  useGetLeadsStripQuery,
  useGetOrganisationsStripQuery,
  useGetCandidatesStripQuery,
  useGetCoursesStripQuery,
  useGetDiscountsStripQuery,
} = adminAnalyticsApi;
