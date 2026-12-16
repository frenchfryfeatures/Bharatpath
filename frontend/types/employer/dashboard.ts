export type EmployerDashboardApplicationStage =
  | "SUBMITTED"
  | "VIEWED"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "DECISION"
  | "HIRED"
  | "REJECTED"
  | "WITHDRAWN"
  | "EXPIRED";

export type EmployerDashboardJobStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "PAUSED"
  | "CLOSED";

export type EmployerDashboardActivityKind =
  | "STAGE_CHANGED"
  | "INTERVIEW_SCHEDULED"
  | "HIRE_PROPOSED"
  | "HIRE_DISPUTED";

export type EmployerDashboardActivityActor =
  | "CANDIDATE"
  | "EMPLOYER"
  | "SYSTEM";

export interface EmployerDashboardApiResponse {
  generated_at: string;
  jobs: {
    total: number;
    active: number;
    draft: number;
    paused: number;
    closed: number;
  };
  applications: {
    total: number;
    open: number;
    distinct_candidates: number;
    new_last_7_days: number;
    new_last_30_days: number;
    by_stage: Record<EmployerDashboardApplicationStage, number>;
  };
  needs_attention: {
    unreviewed: number;
    interviews_to_schedule: number;
    interviews_next_7_days: number;
    hires_awaiting_candidate: number;
    hires_disputed: number;
    expiring_within_7_days: number;
  };
  candidates_revealed: {
    total: number;
    last_7_days: number;
  };
  top_jobs: Array<{
    job_id: string;
    title: string;
    status: EmployerDashboardJobStatus;
    applications: number;
    open: number;
    new_last_7_days: number;
    /** Absent from an API older than the dashboard's funnel. */
    unreviewed?: number;
    hired?: number;
    last_applied_at: string;
  }>;
  upcoming_interviews: Array<{
    application_id: string;
    job_id: string;
    job_title: string;
    interview_at: string;
    meeting_url: string;
  }>;
  applications_per_day: Array<{
    date: string;
    count: number;
  }>;
  /** How many applications ever got to each stage. Absent from an older API. */
  funnel?: {
    applied: number;
    viewed: number;
    shortlisted: number;
    interview: number;
    decision: number;
    hired: number;
  };
  review_speed?: {
    median_hours_to_first_view: number | null;
    opened: number;
    oldest_unreviewed_at: string | null;
  };
  jobs_without_applicants?: {
    total: number;
    jobs: Array<{
      job_id: string;
      title: string;
      published_at: string;
    }>;
  };
}

export interface EmployerDashboardActivityItemApiResponse {
  id: string;
  application_id: string;
  job_id: string;
  job_title: string | null;
  kind: EmployerDashboardActivityKind;
  from_stage: EmployerDashboardApplicationStage | null;
  to_stage: EmployerDashboardApplicationStage;
  by: EmployerDashboardActivityActor;
  actor_id: string | null;
  occurred_at: string;
}

export interface EmployerDashboardActivityPageApiResponse {
  items: EmployerDashboardActivityItemApiResponse[];
  next_cursor: string | null;
  total: number | null;
}