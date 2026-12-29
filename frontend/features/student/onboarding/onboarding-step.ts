/**
 * Where a student goes when the site opens, during sign-up and at the plans.
 * The server decides (`GET /candidate/onboarding`); these only name the page
 * for its answer. The app has the same rules (`signUpProgress.ts`), held equal
 * by a test.
 */
import type { OnboardingState } from "@/store/student/onboarding.api";

type Answer = Pick<OnboardingState, "next_step" | "resume_state" | "quick_step">;

export type ResumeStep = "your-resume" | "quick" | "check-details";

/** The page of the resume part, which a member with none saved opens from Home. */
export function resumeStep(state: Answer): ResumeStep {
  // A member's `next_step` is HOME whatever their resume is.
  if (state.next_step === "REVIEW" || (state.next_step === "HOME" && state.resume_state === "WAITING")) return "check-details";
  return state.quick_step ? "quick" : "your-resume";
}

export function stepFor(state: Answer): "home" | "subscribe" | ResumeStep {
  if (state.next_step === "HOME") return "home";
  return state.next_step === "PAYMENT" ? "subscribe" : resumeStep(state);
}

/**
 * Pages open before Home is: a college's invitation (it can pay for them),
 * help, the plans and the policy with the way to delete an account. Every
 * other page of the portal asks the server first. Sign-up and the public
 * policies are outside the portal.
 */
export const OPEN_BEFORE_HOME: readonly string[] = [
  "/student/college", "/student/support", "/student/subscription", "/student/profile/privacy-policy",
];

/** No network, or a server that is busy or broken: says nothing about the person. */
export function isTemporaryFailure(error: unknown): boolean {
  const { status, originalStatus } = (error ?? {}) as { status?: unknown; originalStatus?: unknown };
  if (status === "FETCH_ERROR" || status === "TIMEOUT_ERROR") return true;
  // A page from in front of the API, in place of its answer.
  const answered = status === "PARSING_ERROR" ? originalStatus : status;
  return typeof answered === "number" && (answered === 0 || answered === 408 || answered === 429 || answered >= 500);
}
