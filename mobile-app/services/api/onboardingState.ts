import { apiRequest } from './client';
import type { CareerDetails } from './career';

/**
 * Where a student goes next, decided by the server (2026-12-28): the same
 * answer opens the app, follows sign-up and stands behind the paywall.
 * `docs/backend-guide/05-jobs-and-discovery-apis.md`, `GET /candidate/onboarding`.
 */
export type OnboardingNextStep = 'RESUME' | 'REVIEW' | 'PAYMENT' | 'HOME';

export interface MissingField {
  key: string;
  label: string;
  /** Asked in the resume's own section, or among "A few more details". */
  held_by: 'RESUME' | 'DETAILS';
}

export interface OnboardingState {
  next_step: OnboardingNextStep;
  /** NONE: no resume. WAITING: one to check. SAVED: one they approved. */
  resume_state: 'NONE' | 'WAITING' | 'SAVED';
  /** The resume to open on "Check your details". Null: show the draft. */
  review_version_id: string | null;
  /** The quick screen they stopped at. */
  quick_step: number | null;
  has_access: boolean;
  through_college: boolean;
  profile_percent: number;
  missing_fields: MissingField[];
  /** They paid and approved a resume, and nothing has been scored yet. */
  score_due: boolean;
  /** Null: draw no strip. Never a number of our own. */
  applications_yesterday: number | null;
}

/** `check` is Check your details: what is missing from the page, not from the saved profile. */
export const getOnboardingState = (check = false) =>
  apiRequest<OnboardingState>(check ? '/candidate/onboarding?check=true' : '/candidate/onboarding');

export interface ApproveResumeRequest {
  /** The draft the student is looking at: 409 when another device changed it. */
  expected_updated_at?: string | null;
  /** Only for "Use my file as it is", when the file could not be read. */
  resume_version_id?: string;
  details?: CareerDetails;
}

/** "This is right, continue". Safe to send twice. */
export const approveResume = (request: ApproveResumeRequest) =>
  apiRequest<OnboardingState>('/candidate/onboarding/approve', { method: 'POST', body: request });

/** After paying, or a college seat: sends the approved resume to be scored. */
export const finishOnboarding = () =>
  apiRequest<OnboardingState>('/candidate/onboarding/finish', { method: 'POST' });
