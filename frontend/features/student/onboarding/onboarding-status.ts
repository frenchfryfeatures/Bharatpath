import type { CareerProfile } from "@/features/student/profile/career-api";
import type { StudentProfile } from "@/features/student/types";
import type { ResumeVersionSummary } from "@/store/student/resume.api";

/** Use saved server state, rather than a browser flag, to finish onboarding. */
export function isStudentOnboardingComplete(
  profile: StudentProfile,
  career: CareerProfile,
  versions: ResumeVersionSummary[],
): boolean {
  // A later draft must not lock an already onboarded candidate out of the portal.
  return Boolean(
    profile.fullName?.trim() &&
    career.completed &&
    versions.some((version) => version.current || version.confirmed),
  );
}

/** A background refresh can fail while a learner is answering a quiz.
 * Keep the mounted page only when the saved data still proves completion
 * and every failed check was a transport error. HTTP refusals still block.
 */
export function blocksOnboarding(
  complete: boolean,
  checks: ReadonlyArray<{ isError: boolean; error?: unknown }>,
): boolean {
  return checks.some(({ isError, error }) => {
    if (!isError) return false;
    if (!complete || !error || typeof error !== "object" || !("status" in error)) return true;
    return error.status !== "FETCH_ERROR" && error.status !== "TIMEOUT_ERROR";
  });
}
