/*
 * The job form's minimum-score threshold.
 *
 * The slider runs from 690 to 900. Below 700 it filters nobody out: such a
 * value is sent to the API as `null` (no threshold), which the backend
 * requires, because `min_score` must be null or between 700 and 990. 900 is
 * the highest score a resume can earn (`scoring.domain`: 700 for everyone and
 * up to 200 for the resume), so a higher minimum would let nobody apply.
 */
/** One step under the floor means "no minimum". */
export const THRESHOLD_MIN = 690;
export const THRESHOLD_MAX = 900;
export const API_THRESHOLD_MAX = 990;
/** The threshold preview only accepts multiples of this step. */
export const THRESHOLD_STEP = 10;
/** The lowest score a candidate can hold. */
export const SCORE_FLOOR = 700;

/** Where the slider ends: further along only for a job that already asks for
 * more, so opening it for editing never changes its number. */
export function sliderMax(minScore: number): number {
  return Math.max(THRESHOLD_MAX, minScore);
}

export function hasThreshold(minScore: number): boolean {
  return minScore >= SCORE_FLOOR;
}

/** The value to send as `min_score`: null when it would filter nobody. */
export function thresholdForApi(minScore: number): number | null {
  return hasThreshold(minScore) ? Math.min(minScore, API_THRESHOLD_MAX) : null;
}

/** A stored threshold (possibly null) as a slider position. */
export function thresholdFromApi(minScore: number | null | undefined): number {
  return minScore ?? THRESHOLD_MIN;
}

/** What the estimate under the slider says. The count is already coarse. */
export function reachSentence(
  reach: { fewer_than_ten: boolean; approximate_count: number | null },
  minScore: number,
): string {
  const who = reach.fewer_than_ten
    ? "Fewer than 10 candidates"
    : `About ${reach.approximate_count ?? 0} candidates`;
  return `${who} have ${hasThreshold(minScore) ? "this score, " : ""}the minimum experience and the primary or first required skill. This is an estimate.`;
}

/** The nearest threshold the preview endpoint accepts. */
export function previewThreshold(minScore: number): number {
  return Math.min(
    Math.round(minScore / THRESHOLD_STEP) * THRESHOLD_STEP,
    API_THRESHOLD_MAX,
  );
}
