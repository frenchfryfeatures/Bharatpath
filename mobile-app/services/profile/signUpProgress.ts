/**
 * Where a student goes when the app opens, during sign-up and at the paywall
 * (2026-12-28). The server decides (`GET /candidate/onboarding`); these only
 * name the page for its answer. The app used to work it out from "is the
 * profile complete", in six places, and somebody who had never paid could
 * open Home.
 */
import type { OnboardingState } from '../api/onboardingState';

type Answer = Pick<OnboardingState, 'next_step' | 'resume_state' | 'quick_step'>;

export type ResumeStep = 'your-resume' | 'quick' | 'check-details';

/** The page of the resume part, which a member with none saved opens from Home. */
export function resumeStep(state: Answer): ResumeStep {
  // A member's `next_step` is HOME whatever their resume is.
  if (state.next_step === 'REVIEW' || (state.next_step === 'HOME' && state.resume_state === 'WAITING')) return 'check-details';
  return state.quick_step ? 'quick' : 'your-resume';
}

export function stepFor(state: Answer): 'home' | 'subscribe' | ResumeStep {
  if (state.next_step === 'HOME') return 'home';
  return state.next_step === 'PAYMENT' ? 'subscribe' : resumeStep(state);
}

/**
 * Pages open before Home is: sign-up itself, a college's invitation (it can
 * pay for them), help, the policies and the plans. A tapped notification or
 * link can open any other page, so everything else asks the server first.
 */
export const OPEN_BEFORE_HOME: readonly string[] = [
  '/', '/college', '/support', '/privacy-policy', '/terms', '/subscription',
];

/** No network, or a server that is busy or broken: says nothing about the person. */
export function isTemporaryFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' && (status === 0 || status === 408 || status === 429 || status >= 500);
}
