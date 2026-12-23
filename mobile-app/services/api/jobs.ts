/**
 * BharatPath - Jobs Service
 * Integrates with the candidate jobs and mixed feed endpoints.
 *
 * The candidate job board. Both endpoints require CANDIDATE role + an active
 * subscription (R13/R15). A lapsed subscriber gets 402 `subscription_required`.
 *
 * The board is cursor-paginated and `total` is deliberately `null` - the
 * backend does not compute a total count for candidates. Use `next_cursor`
 * for infinite scroll; never render "Showing X of Y".
 *
 * `eligibility` is the only signal a candidate gets about whether they can
 * apply. The backend omits `min_score` from the response (R11 - the score is
 * never explained, and the threshold/gap must never be shown).
 */
import { apiRequest, ApiError } from './client';
import { publishApplicationChange } from '@/services/applicationEvents';
import type { ScreeningSubmission } from '@/utils/screening';
import type { ApplyFailure } from '@/utils/applyBatch';
import {
  BoardJobSummary,
  BoardJobDetail,
  JobFeedPage,
  JobBoardQuery,
  WorkMode,
} from '@/types/job';

/**
 * Build the query string for `GET /candidate/job-feed` (or its `/count`), omitting
 * empty params. A count takes the same filters and no paging, so `cursor` and `limit`
 * are left out of it.
 */
function buildJobQuery(opts?: JobBoardQuery, path = '/candidate/job-feed'): string {
  const params = new URLSearchParams();
  const counting = path.endsWith('/count');
  if (opts?.q && opts.q.trim()) params.set('q', opts.q.trim());
  if (opts?.location && opts.location.trim())
    params.set('location', opts.location.trim());
  if (opts?.work_mode) params.set('work_mode', opts.work_mode);
  if (opts?.skill && opts.skill.trim()) params.set('skill', opts.skill.trim());
  if (opts?.min_salary_minor != null)
    params.set('min_salary_minor', String(opts.min_salary_minor));
  if (opts?.verified_only) params.set('verified_only', 'true');
  if (opts?.eligible_only) params.set('eligible_only', 'true');
  if (opts?.exclude_applied) params.set('exclude_applied', 'true');
  // A count is the same whatever the order, so only the feed is sent one.
  if (!counting && opts?.sort && opts.sort !== 'relevant') params.set('sort', opts.sort);
  if (!counting && opts?.cursor) params.set('cursor', opts.cursor);
  if (!counting && opts?.limit != null) params.set('limit', String(opts.limit));
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * Search the candidate job board.
 *
 * Pass a `cursor` from a previous response's `next_cursor` to load the next
 * page. `limit` caps a page (1–100, backend default 50). The response's
 * `total` is `null`: a count comes from `getJobCount`, which the filter sheet shows.
 */
export async function searchJobs(opts?: JobBoardQuery): Promise<JobFeedPage> {
  const endpoint = buildJobQuery(opts);
  return apiRequest<JobFeedPage>(endpoint);
}

/**
 * How many jobs the feed lists for these filters - `GET /candidate/job-feed/count`
 * (2026-12-15). Takes the filters `searchJobs` takes and no paging; the number is
 * what scrolling the feed would reach, so it is what "Show N jobs" delivers. The
 * filter sheet is the one place it is shown.
 */
export async function getJobCount(opts?: JobBoardQuery): Promise<number> {
  const body = await apiRequest<{ count: number }>(
    buildJobQuery(opts, '/candidate/job-feed/count'),
  );
  return body.count;
}

/**
 * Fetch a single published job's detail.
 *
 * Returns `BoardJobDetail` (summary + `description`). 404 for anything not
 * currently on the board (draft, paused, closed all look the same).
 */
export async function getJobDetail(jobId: string): Promise<BoardJobDetail> {
  return apiRequest<BoardJobDetail>(`/candidate/jobs/${jobId}`);
}

/**
 * Skills that live jobs ask for, for the board's skill filter (2026-11-23).
 * Labels only, most asked-for first; every one leads to at least one job.
 */
export async function getBoardSkills(q?: string, limit = 40): Promise<string[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q && q.trim()) params.set('q', q.trim());
  const page = await apiRequest<{ items: string[] }>(`/candidate/jobs/skills?${params.toString()}`);
  return page.items;
}

export type RecommendationKind = 'similar-to-applied' | 'matching-profile';
export interface RecommendedJob extends BoardJobSummary { matched_skills: string[]; match_reasons?: string[] }
export function getRecommendedJobs(kind: RecommendationKind, limit = 12): Promise<{ items: RecommendedJob[]; has_basis: boolean }> {
  return apiRequest(`/candidate/recommended-jobs/${kind}?limit=${limit}`);
}

/**
 * Apply to a job - `POST /candidate/applications { job_id }`.
 *
 * The request body is just `{ job_id}`: no stage, no score, no tenant.
 * Eligibility is re-checked server-side against the stored score.
 *
 * Returns the created `ApplicationResponse`:
 *   - 201 - new application
 *   - 200 - already applied (returns the existing application)
 *
 * Throws `ApiError` for:
 *   - 403 `eligibility_below_threshold` - re-render detail as not eligible
 *   - 409 `score_pending`              - no score yet
 *   - 409 `application_unavailable`     - job no longer accepting applications
 *   - 404                              - job has closed
 *   - 402 `subscription_required`       - paywall
 */
export async function applyToJob(jobId: string, screening?: ScreeningSubmission | null, expectedResumeVersionId?: string): Promise<{
  id: string;
  job_id: string;
  job_title: string | null;
  employer_name: string | null;
  stage: string;
  hire_confirmation: string;
  interview: { interview_at: string; meeting_url: string } | null;
  created_at: string;
  updated_at: string;
}> {
  const application = await apiRequest<Awaited<ReturnType<typeof applyToJob>>>('/candidate/applications', {
    method: 'POST',
    // Answers go with the application, in the same request: the server saves
    // both or neither. A retry is safe (200, the same application).
    body: { job_id: jobId, ...(screening ? { screening } : {}), ...(expectedResumeVersionId ? { expected_resume_version_id: expectedResumeVersionId } : {}) },
  });
  // 201 new or 200 already applied: either way every screen now knows.
  publishApplicationChange(application as any);
  return application;
}

// ─── Error helpers ─────────────────────────────────────────────

/**
 * Map an apply-flow `ApiError` to a user-facing message.
 *
 * Follows `docs/screen-flows.md` S18: never show the threshold number or the
 * gap on `eligibility_below_threshold`. `profile_under_review` (2026-11-26)
 * is a HIGH integrity review: say so, never why, and point at support.
 */
export function applyErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'eligibility_below_threshold':
        return 'Your Bharatpath Score does not meet this employer’s requirement.';
      case 'experience_requirement':
        return 'This role asks for more experience than your profile shows.';
      case 'score_pending':
        return 'You need a Bharatpath Score to apply for this job.';
      case 'application_unavailable':
        return 'Your profile is still being checked. Try again in a minute.';
      case 'profile_under_review':
        return PROFILE_REVIEW_MESSAGE;
      case 'subscription_required':
        return 'Membership is required to apply.';
      default:
        if (error.status === 404) return 'This job has closed.';
        if (error.status === 402) return 'Membership is required to apply.';
        return error.problem.title || fallback;
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** How an apply error reads for the screening form and Saathi's batch. */
export function classifyApplyError(error: unknown): ApplyFailure {
  if (error instanceof ApiError) {
    if (error.code === 'screening_questions_changed') return { kind: 'questions_changed' };
    if (error.code === 'screening_answers_invalid') {
      const problems = error.problem.params?.problems;
      return { kind: 'answers_invalid', problems: problems && typeof problems === 'object' ? problems : {} };
    }
    if (error.code === 'profile_under_review') return { kind: 'under_review' };
    if (error.status === 404 || error.code === 'job_not_found') return { kind: 'closed' };
    if (['eligibility_below_threshold', 'experience_requirement', 'score_pending', 'application_unavailable'].includes(error.code)) {
      return { kind: 'not_eligible' };
    }
    // Status 0 is the network or a timeout: the request may have gone
    // through, and a retry is safe because apply is idempotent.
    const retryable = error.status === 0 || error.status === 429 || error.status >= 500;
    return { kind: 'failed', message: applyErrorMessage(error, 'Could not submit this application.'), retryable };
  }
  return { kind: 'failed', message: applyErrorMessage(error, 'Could not submit this application.'), retryable: true };
}

/** Whether an apply error means the detail screen should re-render as not eligible. */
export function isEligibilityError(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === 'eligibility_below_threshold'
  );
}

/** Whether an apply error means the job is gone. Only a 404: an
 * `application_unavailable` is about the candidate, never the job, and
 * reading it as "closed" sent people back from jobs that were open. */
export function isJobGoneError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 404;
}

export const PROFILE_REVIEW_MESSAGE =
  "Your profile is being reviewed, so you can't apply to jobs right now. Contact support and we'll help.";

/** Where "Contact support" goes from a held apply. */
export const PROFILE_REVIEW_SUPPORT_ROUTE = '/support?new=PROFILE_REVIEW';

// ─── Re-exports for convenience ────────────────────────────────
export type {
  BoardJobSummary,
  BoardJobDetail,
  JobFeedPage,
  JobBoardQuery,
  WorkMode,
};

export function getRelatedJobs(id:string,limit:number):ReturnType<typeof getRecommendedJobs>{
  return apiRequest(`/candidate/jobs/${id}/similar?limit=${Math.min(20,limit)}`);
}

let feedbackRevision = 0;
export const getFeedbackRevision = () => feedbackRevision;

export async function rankingEvent(event:'seen'|'open'|'dismiss'|'hide_company', exposure_ids:string[]=[]):Promise<boolean>{
  if(!exposure_ids.length) return false;
  try {
    await apiRequest('/candidate/jobs/ranking-events',{method:'POST',body:{event,exposure_ids}});
    if (event === 'dismiss' || event === 'hide_company') feedbackRevision++;
    return true;
  } catch { return false; }
}
