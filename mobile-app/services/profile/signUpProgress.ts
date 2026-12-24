/**
 * Whether a candidate has finished signing up, which is what opens the app
 * (2026-12-22).
 *
 * The app used to ask for a score instead, and sent everyone without one back
 * to step 1 of sign-up: a member who saved a resume and had not asked for a
 * score, a member whose plan had ended, and anyone at all while the server was
 * down. This is the website's rule (`onboarding-status.ts`); a test holds the
 * two equal.
 */
interface ResumeState {
  /** The resume the candidate saved as theirs. */
  current?: boolean;
  confirmed?: boolean;
}

/** The profile is complete and there is a resume to apply with. */
export function finishedSignUp(profile: { completed: boolean }, versions: readonly ResumeState[]): boolean {
  return profile.completed && versions.some((version) => Boolean(version.current || version.confirmed));
}

/**
 * Whether opening the app goes to the home page. `score` is null when it could
 * not be read, a plan that has ended included: the home page says so. One that
 * is on its way is waited for on the page that reveals it.
 */
export function opensHome(
  profile: { completed: boolean },
  versions: readonly ResumeState[],
  score: { status: string } | null,
): boolean {
  return finishedSignUp(profile, versions) && score?.status !== 'PENDING';
}

/** No network, or a server that is busy or broken: says nothing about the person. */
export function isTemporaryFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' && (status === 0 || status === 408 || status === 429 || status >= 500);
}
