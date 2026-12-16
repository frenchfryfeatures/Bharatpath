/**
 * The score pages' words and band-bar rule (2026-12-15).
 *
 * The website has three score pages -- the score, "Bharatpath Score details",
 * "Update your resume" (`frontend/features/student/score/`). The app now has
 * the same three, in the same words, and `tests/score-pages.cjs` holds the
 * wording equal to the website's source so the two cannot drift apart.
 *
 * Nothing here explains the score. The pages say so, in so many words (R11):
 * no category breakdown, no point-level explanation, no point-targeted
 * suggestion, and the band bar shows where the candidate stands and nothing
 * about the distance to the next band.
 */
import type { ScoreScaleResponse } from '@/services/api/scoring';

export const SCORE_PAGE_TITLE = 'Your Bharatpath Score';
export const SCORE_NOTE =
  'Your Bharatpath Score is computed from your confirmed resume. BharatPath does not expose a point-by-point breakdown.';
export const SCORE_PENDING_TITLE = 'Your Bharatpath Score is being prepared';
export const SCORE_PENDING_MESSAGE =
  'Once your confirmed resume has been scored, it will appear here.';

export const SCORE_DETAILS = {
  title: 'Bharatpath Score details',
  heading: 'Your Bharatpath Score stays private and consistent',
  note: 'BharatPath shows your current Bharatpath Score and band, without a category breakdown or point-level explanation.',
  button: 'Back to Bharatpath Score',
} as const;

export const SCORE_IMPROVE = {
  title: 'Update your resume',
  heading: 'Keep your resume accurate',
  note: 'BharatPath does not generate point-targeted suggestions. Update your resume only when your real education, skills or experience changes.',
  button: 'Go to profile',
} as const;

/**
 * Which band of the scale the candidate is in: by the band code the backend
 * returned, else by where the value falls. -1 when neither places it.
 */
export function scaleBandIndex(
  scale: ScoreScaleResponse,
  band: string | null | undefined,
  value?: number | null,
): number {
  const bands = [...scale.bands].sort((a, b) => a.lowest - b.lowest);
  if (band) {
    const byCode = bands.findIndex((range) => range.band === band);
    if (byCode >= 0) return byCode;
  }
  if (value != null) {
    return bands.findIndex((range) => value >= range.lowest && value <= range.highest);
  }
  return -1;
}

/** The bands in order, each marked reached (up to and including the candidate's). */
export function bandSegments(
  scale: ScoreScaleResponse,
  band: string | null | undefined,
  value?: number | null,
): { band: string; reached: boolean }[] {
  const bands = [...scale.bands].sort((a, b) => a.lowest - b.lowest);
  const current = scaleBandIndex(scale, band, value);
  return bands.map((range, index) => ({ band: String(range.band), reached: index <= current }));
}

/** "Last computed 12 Dec 2026, 4:15 pm", in India time, as the website writes it. */
export function formatComputedAt(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}
