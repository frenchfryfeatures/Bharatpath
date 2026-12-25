import type { CandidateScreening } from '@/utils/screening';
/**
 * BharatPath - Job types
 *
 * Mirrors the backend candidate-facing job board contract:
 *   - `BoardJobSummary`  → `GET /candidate/jobs`        (list)
 *   - `BoardJobDetail`   → `GET /candidate/jobs/{id}`  (detail)
 *
 * Money is integer paise (minor units), never a float - columns are named
 * `*_minor`. Convert for display only.
 *
 * `eligibility` is the ONLY signal a candidate gets about whether they can
 * apply. The backend deliberately omits `min_score` from the board response
 * (R11 - the score is never explained, and the threshold/gap must never be
 * shown). Do not add a `min_score` field here.
 */

/** Work mode for a job. `null` means the employer did not specify one. */
export type WorkMode = "FIELD" | 'ONSITE' | 'HYBRID' | 'REMOTE';

/**
 * Eligibility of the signed-in candidate for a job, computed server-side
 * against the candidate's stored score.
 *
 * - `ELIGIBLE`        - candidate's score meets the job's `min_score`.
 * - `BELOW_THRESHOLD` - score is below the job's `min_score`. Never show the
 *                       threshold number or the gap (R11).
 * - `SCORE_PENDING`   - the candidate's score is still being calculated.
 *                       `SCORE_PENDING` wins over `ELIGIBLE`/`BELOW_THRESHOLD`.
 */
export type EligibilityStatus =
  | 'ELIGIBLE'
  | 'BELOW_THRESHOLD'
  | 'SCORE_PENDING';

/**
 * A job summary on the candidate board (`BoardJobSummary`).
 *
 * NOTE: there is intentionally NO `min_score` field. The backend does not
 * send the threshold to candidates (R11). `eligibility` is the only signal.
 */
export interface BoardJobSummary {
  exposure_id?:string; fit_reasons?:string[]; missing_skills?:string[];
  /** Absent on older APIs; null means no previous application. */
  application_id?: string | null;
  application_stage?: import('./application').ApplicationStage | null;
  id: string;
  title: string;
  /** Resolved employer display name. `null` if the employer has no public name. */
  employer_name: string | null;
  /** Skills the employer asked for. May be empty. */
  skills: string[];
  /** Free-text location. `null` if unspecified. */
  location: string | null;
  /** Work mode. `null` if unspecified. */
  work_mode: WorkMode | null;
  /** Minimum experience required, in months. Show as years. */
  experience_min_months: number | null;
  /** Minimum monthly salary, integer paise. Always present (NOT NULL in DB). */
  salary_min_minor: number;
  /** Maximum monthly salary, integer paise. Always present (NOT NULL in DB). */
  salary_max_minor: number;
  /** False when the employer chose not to show the range (PRD 5.2). */
  salary_disclosed?: boolean;
  walk_in_date?:string;match_band?:string;pay_kind?:string;pay_period?:string;
  /** When the job was published (ISO 8601). */
  published_at: string;
  /** The last day applications are taken, `YYYY-MM-DD` (an Indian calendar day); null when none was set. */
  deadline?: string | null;
  /** Eligibility of the signed-in candidate for this job. */
  eligibility: EligibilityStatus;
  /** False when the role asks for more experience than the profile shows. */
  experience_met?: boolean;
  /** Employer logo presigned link; null without one. */
  employer_logo_url?: string | null;
  /** Shortlisted applicants take an AI Interview, in this way (2026-12-24). */
  ai_interview?: 'AUDIO' | 'VIDEO' | null;
  /** The candidate bookmarked this job (2026-12-01). Absent on older APIs. */
  saved?: boolean;
}

/**
 * A job on the candidate's saved list, `GET /candidate/saved-jobs`
 * (2026-12-01). A job that closed or paused stays listed with
 * `is_open: false`: show it as no longer open and don't open its detail
 * screen, which answers 404.
 */
export interface SavedJob extends BoardJobSummary {
  saved: true;
  saved_at: string;
  is_open: boolean;
}

export interface CandidateJobBasics {
  job_type?: string;
  employment_type?: string;
  department?: string;
  category?: string;
  industry?: string;
  openings?: number | null;
}

export interface CandidateJobLocation {
  additional_locations?: string[];
  relocation_assistance?: boolean;
}

export interface CandidateJobCompensation {
  experience_max_months?: number | null;
  period?: string;
  salary_type?: string;
  disclosed?: boolean;
  negotiable?: boolean;
}

export interface CandidateJobContent {
  responsibilities?: string[];
  required_qualifications?: string[];
  preferred_qualifications?: string[];
  nice_to_have_skills?: string[];
  benefits?: string[];
}

export interface CandidateSkillExperience {
  skill: string;
  years: number;
}

export interface CandidateJobSkills {
  preferred?: string[];
  tools?: string[];
  primary?: string;
  experience?: CandidateSkillExperience[];
}

export interface CandidateJobEducation {
  minimum?: string;
  ug_qualification?: string;
  ug_specialization?: string;
  pg_qualification?: string;
  pg_specialization?: string;
  certifications?: string[];
}

export interface CandidateJobRequirements {
  languages?: string[];
  notice_period?: string;
  shift?: string;
  travel?: string;
  work_authorization?: string;
  relocation?: string;
}

export interface CandidateJobApplication {
  deadline?: string | null;
  method?: 'BHARATPATH' | 'EXTERNAL';
  email?: string;
  external_url?: string;
  resume_required?: boolean;
  cover_letter_required?: boolean;
  portfolio_required?: boolean;
}

/** How hiring will run: the employer's own words, shown as written. */
export interface CandidateJobHiring {
  interview_rounds?: string[];
  timeline?: '' | 'WITHIN_1_WEEK' | 'WITHIN_2_WEEKS' | 'WITHIN_1_MONTH' | 'WITHIN_3_MONTHS' | 'FLEXIBLE';
  priority?: 'NORMAL' | 'URGENT';
  expected_joining_date?: string | null;
}

export interface CandidateJobDetails {
  posting?:Posting;
  basics?: CandidateJobBasics;
  location?: CandidateJobLocation;
  compensation?: CandidateJobCompensation;
  content?: CandidateJobContent;
  skills?: CandidateJobSkills;
  education?: CandidateJobEducation;
  requirements?: CandidateJobRequirements;
  application?: CandidateJobApplication;
  hiring?: CandidateJobHiring;
  featured?: boolean;
}

/**
 * A single job's detail (`BoardJobDetail`). Extends the summary with the
 * full description and projection details.
 */
export interface BoardJobDetail extends BoardJobSummary {
  /** Full job description (20–20,000 chars on the backend). */
  description: string;
  /** Extended details projection when provided by backend. */
  details?: CandidateJobDetails;
  /** True when the candidate can apply externally via company site / email. */
  can_apply_externally?: boolean;
  /** The apply form (2026-11-26): questions to ask before applying, and the
   * version to send back with the answers. No questions: apply as before. */
  screening?: CandidateScreening;
}

/**
 * Cursor-paginated page of jobs (`Page[BoardJobSummary]`).
 *
 * `total` is deliberately `null` on the board - the backend does not compute
 * a total count for candidates. Do not render "Showing X of Y". Use
 * `next_cursor` for infinite scroll.
 */
export interface ExternalJobSummary {
  exposure_id?:string; fit_reasons?:string[]; missing_skills?:string[]; match_band?:string;
  id: string;
  provider: 'greenhouse' | 'workday' | 'lever' | 'ashby' | 'smartrecruiters' | 'recruitee';
  title: string;
  company: string;
  locations: string[];
  skills: string[];
  work_mode: string | null;
  employment_type: string | null;
  posted_at: string | null;
  posted_label: string | null;
  /** When the company stops taking applications (ISO 8601); null when it gave no date. */
  valid_through?: string | null;
  compensation: {
    minimum_minor: number | null;
    maximum_minor: number | null;
    period: string | null;
  } | null;
}

export type JobFeedEntry = BoardJobSummary | ExternalJobSummary;

export interface JobFeedPage {
  items: JobFeedEntry[];
  next_cursor: string | null;
}

export interface JobPage {
  items: BoardJobSummary[];
  next_cursor: string | null;
  total: number | null;
}

/** `relevant` (the job engine), `newest` (posted, latest first) or `deadline` (closing soonest first). */
export type JobSort = 'relevant' | 'newest' | 'deadline';

/** What a candidate can pick, in the order they are shown. */
export const JOB_SORT_OPTIONS: readonly { value: JobSort; label: string }[] = [
  { value: 'relevant', label: 'Relevant' },
  { value: 'newest', label: 'Newest' },
  { value: 'deadline', label: 'Closing soon' },
];

/**
 * Query parameters for `GET /candidate/jobs`. All optional.
 */
export interface JobBoardQuery {
  /** Words in title or description. ≤ 100 chars. */
  q?: string;
  /** Free-text location filter. ≤ 100 chars. */
  location?: string;
  /** Work mode filter. */
  work_mode?: WorkMode;
  /** A single skill that must match. ≤ 80 chars. */
  skill?: string;
  /** Floor on monthly salary, in paise. */
  min_salary_minor?: number;
  /** When true, only return jobs the candidate is `ELIGIBLE` for. */
  verified_only?: boolean;
  eligible_only?: boolean;
  /**
   * When true, the server leaves out jobs this candidate already applied to,
   * before paging. The jobs tab hides them anyway, so without it a page of
   * applied jobs reads as an empty board.
   */
  exclude_applied?: boolean;
  /**
   * The order to read the feed in (2026-12-15). Left out, it is `relevant`, the job
   * engine's own ranking. Sent to the feed only: a count has no order. A cursor belongs
   * to the order it came from, so a new order always starts from the first page.
   */
  sort?: JobSort;
  /** Keyset cursor from a previous page's `next_cursor`. */
  cursor?: string;
  /** Page size, 1–100. Backend default is 50. */
  limit?: number;
}

/**
 * Filters captured in the filters sheet, before mapping to `JobBoardQuery`.
 *
 * `min_salary_minor` is `null` when "no minimum" is selected. `work_mode`
 * is `null` when "any" is selected. These map directly to the query params.
 */
export interface JobFilters {
  verified_only?: boolean;
  eligible_only: boolean;
  location: string;
  work_mode: WorkMode | null;
  min_salary_minor: number | null;
  skill: string;
}

/** The default, empty filter state. */
export const DEFAULT_JOB_FILTERS: JobFilters = {
  verified_only:false,
  eligible_only: false,
  location: '',
  work_mode: null,
  min_salary_minor: null,
  skill: '',
};

export interface Posting {
 client_company:string; schedule_start:string|null; schedule_end:string|null; flexible:boolean; working_days:number|null; weekly_off:string;
 address:string; unit:string; landmark:string; locality:string; state:string; pin:string; latitude:number|null; longitude:number|null; address_public:boolean;
 territory:string; office_days:number|null; radius_km:5|10|20|50|null; accepts_relocation:boolean|null;
 incentive_min_minor:number|null; incentive_max_minor:number|null; incentive_basis:string; candidate_fee:boolean|null;
 experience:"ANY"|"RANGE"|"FRESHER"|"EXPERIENCED"; relevant_months:number|null; english:string; languages:string[];
 degrees:string[]; industries:string[]; equipment:string[]; supplied:string[];
 interviews:string[]; venue:string; walk_dates:string[]; walk_start:string|null; walk_end:string|null; contact:string; documents:string[]; instructions:string; registration:boolean; capacity:number|null; formatted_description:boolean;
}
