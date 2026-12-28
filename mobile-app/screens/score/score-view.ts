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

export type MissingScoreKind = 'pending' | 'ask' | 'membership' | 'unavailable';

export interface MissingScore {
  kind: MissingScoreKind;
  title: string;
  message: string;
  /** What the button says; null when there is nothing to do but wait. */
  action: string | null;
}

/**
 * What to say when there is no number (2026-12-22). Only PENDING is a score on
 * its way. NOT_REQUESTED is nobody's: the candidate has not asked for one, or
 * the request failed for good, so "being prepared" would have them wait for
 * ever. The same words are in the website's `missing-score.ts`; a test holds
 * the two equal.
 */
export function missingScore(status: string | null | undefined, error?: unknown): MissingScore {
  if (status === 'PENDING') {
    return { kind: 'pending', title: SCORE_PENDING_TITLE, message: SCORE_PENDING_MESSAGE, action: null };
  }
  if (status === 'NOT_REQUESTED') {
    return {
      kind: 'ask',
      title: 'Get your Bharatpath Score',
      message: 'Your resume has not been scored yet. You need a Bharatpath Score to apply for jobs.',
      action: 'Get my Bharatpath Score',
    };
  }
  if ((error as { status?: unknown } | null | undefined)?.status === 402) {
    return {
      kind: 'membership',
      title: 'Your membership is not active',
      message: 'You need an active membership to see your Bharatpath Score and apply for jobs.',
      action: 'See membership plans',
    };
  }
  return {
    kind: 'unavailable',
    title: 'Bharatpath Score unavailable',
    message: 'We could not load your Bharatpath Score just now.',
    action: 'Try again',
  };
}

/** For a job in a list, where all we know is that there is no score. */
export const SCORE_NEEDED_LABEL = 'Needs a Bharatpath Score';

/** The waiting page, when the request has failed for good. */
export const SCORE_FAILED =
  'We could not score your resume this time. Your score update was given back, so you can ask again in Resume details.';

/** What a job page says to someone who cannot apply for want of a score. */
export function scoreForJob(status: string | null | undefined): {
  title: string;
  message: string;
  action: string | null;
} {
  if (status === 'NOT_REQUESTED') {
    return {
      title: 'Get your Bharatpath Score to apply',
      message: 'Your resume has not been scored yet.',
      action: 'Get my Bharatpath Score',
    };
  }
  if (status === 'PENDING') {
    return {
      title: SCORE_PENDING_TITLE,
      message: 'Check back in a few minutes to see whether you can apply.',
      action: null,
    };
  }
  return {
    title: 'You need a Bharatpath Score to apply',
    message: 'You can apply once your resume has been scored.',
    action: null,
  };
}

/** Where pressing the score goes. The score page has its own "Try again". */
export function scoreRoute(missing: MissingScore | null | undefined): '/score' | '/resume-details' | '/subscription' {
  if (missing?.kind === 'ask') return '/resume-details';
  if (missing?.kind === 'membership') return '/subscription';
  return '/score';
}

export const SCORE_DETAILS = {
  title: 'Bharatpath Score details',
  heading: 'Your Bharatpath Score stays private and consistent',
  note: 'BharatPath shows your current Bharatpath Score and band, without a category breakdown or point-level explanation.',
  button: 'Back to Bharatpath Score',
} as const;

export const SCORE_IMPROVE = {
  title: 'Update your resume',
  heading: 'Keep your resume accurate',
  note: 'BharatPath does not explain your score or suggest how to raise it. Update your resume only when your real education, skills or experience changes.',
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
