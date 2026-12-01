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
export type Breakdown = { key: string; count: number; amount_minor?: number | null };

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
  checkout: { started: number; succeeded: number; failed: number; pending: number; success_rate: number | null };
  moves: {
    started: number;
    renewed: number;
    entered_grace: number;
    recovered_from_grace: number;
    lapsed: number;
    cancelled: number;
  };
  mandates: { debits_requested: number; succeeded: number; failed: number; success_rate: number | null };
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
  shortlists: { saved: number; invited: number; accepted: number; declined: number; acceptance_rate: number | null };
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
  interviews: {
    purchased: number;
    started: number;
    completed: number;
    evaluated: number;
    evaluation_failed: number;
    revenue_minor: number;
  };
  questionnaires_submitted: number;
  builder: { drafts_started: number; downloaded: number; downloads: number; pushed: number; templates: Breakdown[] };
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
  colleges: { tenant_id: string; name: string; seats_allocated: number; seats_used: number; students_linked: number }[];
};

export type PulseStrip = {
  signups_7_days: number;
  signups_previous_7_days: number;
  applications_7_days: number;
  applications_previous_7_days: number;
  hires_7_days: number;
  hires_previous_7_days: number;
  payments_today: number | null;
  revenue_today_minor: number | null;
  failed_payments_today: number | null;
  outbox_pending: number;
  outbox_oldest_minutes: number | null;
};

export type KybStrip = {
  window: AnalyticsWindow;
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
  raised: number;
  by_severity: Record<string, number>;
  resolved: number;
  median_hours_to_resolve: number | null;
  held_back_now: number;
  rules: { rule_id: string; raised: number; cleared: number; confirmed: number; clear_rate: number | null }[];
};

export type DisputeStrip = {
  window: AnalyticsWindow;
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
  courses: {
    code: string;
    title: string;
    purchases: number;
    learners_started: number;
    completions: number;
    revenue_minor: number;
    lessons: { lesson_id: string; title: string; module_title: string; started: number; completed: number }[];
  }[];
};

export type DiscountsStrip = {
  window: AnalyticsWindow;
  redemptions: number;
  discount_minor: number;
  net_revenue_minor: number;
  list_revenue_minor: number;
  repeat_rate_with_code: number | null;
  repeat_rate_without_code: number | null;
  top_codes: Breakdown[];
};

const TAG = { type: "Admin", id: "ANALYTICS" } as const;

function ranged(path: string) {
  return {
    query: (range: AnalyticsRange | void) => ({ url: `/admin/analytics/${path}`, params: range ?? {} }),
    providesTags: [TAG],
  };
}

export const adminAnalyticsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAnalyticsOverview: builder.query<AnalyticsOverview, AnalyticsRange | void>(ranged("overview")),
    getAnalyticsGrowth: builder.query<GrowthAnalytics, AnalyticsRange | void>(ranged("growth")),
    getAnalyticsRevenue: builder.query<RevenueAnalytics, AnalyticsRange | void>(ranged("revenue")),
    getAnalyticsMarketplace: builder.query<MarketplaceAnalytics, AnalyticsRange | void>(ranged("marketplace")),
    getAnalyticsAddons: builder.query<AddonsAnalytics, AnalyticsRange | void>(ranged("addons")),
    getAnalyticsColleges: builder.query<CollegeAnalytics, AnalyticsRange | void>(ranged("colleges")),
    getPulseStrip: builder.query<PulseStrip, void>({
      query: () => "/admin/analytics/strips/pulse",
      providesTags: [TAG],
    }),
    getKybStrip: builder.query<KybStrip, AnalyticsRange | void>(ranged("strips/kyb")),
    getIntegrityStrip: builder.query<IntegrityStrip, AnalyticsRange | void>(ranged("strips/integrity")),
    getDisputeStrip: builder.query<DisputeStrip, AnalyticsRange | void>(ranged("strips/disputes")),
    getSupportStrip: builder.query<SupportStrip, AnalyticsRange | void>(ranged("strips/support")),
    getLeadsStrip: builder.query<LeadsStrip, AnalyticsRange | void>(ranged("strips/leads")),
    getOrganisationsStrip: builder.query<OrganisationsStrip, void>({
      query: () => "/admin/analytics/strips/organisations",
      providesTags: [TAG],
    }),
    getCandidatesStrip: builder.query<CandidatesStrip, void>({
      query: () => "/admin/analytics/strips/candidates",
      providesTags: [TAG],
    }),
    getCoursesStrip: builder.query<CoursesStrip, AnalyticsRange | void>(ranged("strips/courses")),
    getDiscountsStrip: builder.query<DiscountsStrip, AnalyticsRange | void>(ranged("strips/discounts")),
  }),
});

export const {
  useGetAnalyticsOverviewQuery,
  useGetAnalyticsGrowthQuery,
  useGetAnalyticsRevenueQuery,
  useGetAnalyticsMarketplaceQuery,
  useGetAnalyticsAddonsQuery,
  useGetAnalyticsCollegesQuery,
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
