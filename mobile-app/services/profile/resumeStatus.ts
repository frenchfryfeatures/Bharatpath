/**
 * What the resume screens say about a resume: which one is current, whether a
 * saved draft is waiting, and when the Bharatpath Score can next be updated.
 * The rules and the words are the website's
 * (frontend/features/student/profile/resume-details.tsx and
 * onboarding/components/structured-resume-review.tsx).
 */
import type { ResumeEditRequest, ResumeScoringWindow, ResumeVersionDetailResponse } from '@/services/api/resume';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';

/** The server marks the resume the profile uses. With none marked, the newest. */
export function pickCurrentVersion<T extends { current?: boolean }>(versions: T[]): T | undefined {
  return versions.find((version) => version.current) ?? versions[0];
}

/** How many score updates are left and the day they reset; null until the server has said. */
export function scoreUpdatesLine(window: { remaining?: number | null; resets_at?: string | null } | null | undefined) {
  if (window?.remaining == null) return null;
  return {
    title: `${window.remaining} of 10 score updates remaining`,
    detail: window.resets_at ? `Resets ${formatIst(window.resets_at).split(',')[0]}` : '',
  };
}

/** A builder draft the candidate saved but has not put on their profile. */
export function hasDraftWaiting(draft: { saved?: boolean; pushed_is_current?: boolean } | null | undefined): boolean {
  return Boolean(draft?.saved && !draft.pushed_is_current);
}

export interface ScoringState {
  /** False until the server has said. */
  known: boolean;
  /** Inside the wait between two scores. */
  cooldown: boolean;
  nextScoringAt: string | null;
}

export function scoringState(window: ResumeScoringWindow | null | undefined): ScoringState {
  if (!window) return { known: false, cooldown: false, nextScoringAt: null };
  const cooldown = window.interval_days !== 0 && window.can_confirm_now === false;
  return { known: true, cooldown, nextScoringAt: cooldown ? window.next_scoring_at ?? null : null };
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 5.5 * HOUR_MS;
// As the website prints them (en-IN writes September as "Sept").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

/** "20 Dec 2026, 4:05 pm IST", whatever time zone the phone is in. India has no daylight saving. */
export function formatIst(value: string): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return value;
  const ist = new Date(time + IST_OFFSET_MS);
  const hour = ist.getUTCHours();
  const minute = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'} IST`;
}

/** The words of the step after paying. The website's are in `missing-score.ts`. */
export const PAID_STEP = {
  title: 'Get your Bharatpath Score',
  message: 'We save this as your main resume and score it. You need a Bharatpath Score to apply for jobs.',
  score: 'Get my Bharatpath Score',
  save: 'Save my resume',
  skip: 'Save without a score',
  skipNote: 'You can ask for your score later, in Resume details.',
  changes: 'What this adds to your profile',
  unreadable: 'We could not read this file, so your profile details stay as they are.',
};

/** Whether a score can be asked for now, and what asking costs. */
export function paidStep(
  window: Pick<ResumeScoringWindow, 'remaining' | 'can_confirm_now' | 'next_scoring_at'> | null | undefined,
): { canScore: boolean; note: string } {
  if (window?.can_confirm_now === false) {
    const day = window.next_scoring_at ? formatIst(window.next_scoring_at).split(',')[0] : '';
    return {
      canScore: false,
      note: `You have no score updates left. Save your resume now, and ask for your score ${day ? `from ${day}` : 'later'}.`,
    };
  }
  const left = window?.remaining;
  if (left == null) return { canScore: true, note: 'This uses 1 score update.' };
  return {
    canScore: true,
    note: left === 1 ? 'This uses your last score update.' : `This uses 1 of your ${left} score updates.`,
  };
}

/** The same, for dates where the zone does not matter to the reader. */
export function formatWhen(value: string): string {
  return formatIst(value).replace(/ IST$/, '');
}

export function availabilityLabel(value: string, now: Date = new Date()): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return formatIst(value);
  const days = Math.max(0, Math.ceil((time - now.getTime()) / DAY_MS));
  return `${formatIst(value)} (${days === 0 ? 'today' : `in ${days} ${days === 1 ? 'day' : 'days'}`})`;
}

function timeRemaining(value: string, now: Date): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return 'later';
  // Rounded up to whole hours first, so the remainder can never read "24 hours".
  const total = Math.max(1, Math.ceil((time - now.getTime()) / HOUR_MS));
  const days = Math.floor(total / 24);
  const hours = total % 24;
  const parts = [
    days ? `${days} ${days === 1 ? 'day' : 'days'}` : '',
    hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '',
  ];
  return `${parts.filter(Boolean).join(' and ')} remaining`;
}

/** The main button under a resume. `canConfirm`: there is something to score. */
export function confirmButton(state: ScoringState, canConfirm: boolean): { label: string; disabled: boolean } {
  if (!state.known) return { label: 'Checking Bharatpath Score availability', disabled: true };
  if (state.cooldown) return { label: 'Bharatpath Score update unavailable', disabled: true };
  return canConfirm ? { label: 'Update Bharatpath Score', disabled: false } : { label: 'Already confirmed', disabled: true };
}

/** Why the button under a resume is off, if it is. */
export function reviewScoreNotice(state: ScoringState, checkFailed: boolean, now: Date = new Date()): string | undefined {
  if (!state.known) {
    return checkFailed
      ? 'We could not check Bharatpath Score availability. You can save your resume, but its Bharatpath Score will not be updated.'
      : 'Checking whether this resume can update your Bharatpath Score. You can still save your resume.';
  }
  if (!state.cooldown) return undefined;
  return state.nextScoringAt
    ? `Your next resume can be scored on ${availabilityLabel(state.nextScoringAt, now)}.`
    : 'Your resume can be saved now, but its Bharatpath Score cannot be updated yet.';
}

export function nextScoringMessage(nextScoringAt: string | null, now: Date = new Date()): string {
  return nextScoringAt
    ? `You can apply this resume on ${availabilityLabel(nextScoringAt, now)}.`
    : 'You can apply this resume when your scoring window reopens.';
}

/** The notice at the top of the builder. */
export function builderScoreNotice(state: ScoringState, now: Date = new Date()): string | undefined {
  if (!state.known) return 'Bharatpath Score availability is checked when you apply this resume.';
  return state.cooldown ? nextScoringMessage(state.nextScoringAt, now) : undefined;
}

/** Under "Current version": when this resume's score can next be refreshed. */
export function currentScoreText(window: ResumeScoringWindow | null | undefined, now: Date = new Date()): string | undefined {
  if (!window) return undefined;
  const lead = 'Your Bharatpath Score is calculated from this resume.';
  if (window.interval_days === 0 || window.can_confirm_now) return `${lead} You can refresh it now by confirming an updated resume.`;
  if (!window.next_scoring_at) return `${lead} Bharatpath Score refresh is temporarily unavailable.`;
  return `${lead} You can refresh it again on ${formatIst(window.next_scoring_at)} (${timeRemaining(window.next_scoring_at, now)}).`;
}

/**
 * An older resume is looked at before it goes on the profile. One that was
 * scored before comes back as a new copy; one never scored is confirmed as it
 * is, so the text it was read from stays what gets scored. While the score has
 * to wait, either can be saved on its own.
 */
export function restoreActions(
  restoring: boolean,
  scoredBefore: boolean,
  savedCopyId: string | null,
  state: ScoringState,
): { needsCopy: boolean; saveOnly: boolean } {
  const pending = restoring && !savedCopyId;
  return { needsCopy: pending && scoredBefore, saveOnly: pending && (!state.known || state.cooldown) };
}

export type RestoreRequest = { document: ResumeBuilderContent } | { edit: ResumeEditRequest };

/**
 * Saving an older resume makes a new copy of it. A built resume can only be
 * sent again as a document: the server refuses an edit of one.
 */
export function restoreRequest(
  details: Pick<ResumeVersionDetailResponse, 'source' | 'parsed'>,
  document: ResumeBuilderContent | null,
): RestoreRequest | null {
  if (document) return details.source === 'BUILDER' ? { document } : { edit: { structured_resume: document } };
  const text = details.parsed?.raw_text?.trim();
  return text && details.source !== 'BUILDER' ? { edit: { text } } : null;
}
