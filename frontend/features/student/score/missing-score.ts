/**
 * What to say when there is no Bharatpath Score to show (2026-12-22).
 *
 * Only `PENDING` is a score on its way. `NOT_REQUESTED` means nothing is
 * coming: the candidate has not asked for a score, or the request failed for
 * good. Told "being prepared" they would wait for ever, and nobody can apply
 * without a score.
 *
 * The app says the same words (`mobile-app/screens/score/score-view.ts`), and
 * `mobile-app/tests/missing-score.cjs` fails if either side changes alone.
 */
export type MissingScoreKind = "pending" | "ask" | "membership" | "unavailable";

export interface MissingScore {
  kind: MissingScoreKind;
  title: string;
  message: string;
  /** What the button says; null when there is nothing to do but wait. */
  action: string | null;
  /** Where it goes; null when it reloads instead. */
  href: string | null;
}

export function missingScore(status: string | null | undefined, error?: unknown): MissingScore {
  if (status === "PENDING") {
    return {
      kind: "pending",
      title: "Your Bharatpath Score is being prepared",
      message: "Once your confirmed resume has been scored, it will appear here.",
      action: null,
      href: null,
    };
  }
  if (status === "NOT_REQUESTED") {
    return {
      kind: "ask",
      title: "Get your Bharatpath Score",
      message: "Your resume has not been scored yet. You need a Bharatpath Score to apply for jobs.",
      action: "Get my Bharatpath Score",
      href: "/student/profile/resume",
    };
  }
  if ((error as { status?: unknown } | null | undefined)?.status === 402) {
    return {
      kind: "membership",
      title: "Your membership is not active",
      message: "You need an active membership to see your Bharatpath Score and apply for jobs.",
      action: "See membership plans",
      href: "/student/subscription",
    };
  }
  return {
    kind: "unavailable",
    title: "Bharatpath Score unavailable",
    message: "We could not load your Bharatpath Score just now.",
    action: "Try again",
    href: null,
  };
}

/** For a job in a list, where all we know is that there is no score. */
export const SCORE_NEEDED_LABEL = "Needs a Bharatpath Score";

/** The waiting page, when the request has failed for good. */
export const SCORE_FAILED =
  "We could not score your resume this time. Your score update was given back, so you can ask again in Resume details.";

/** What a job page says to someone who cannot apply for want of a score. */
export function scoreForJob(status: string | null | undefined): {
  title: string;
  message: string;
  action: string | null;
} {
  if (status === "NOT_REQUESTED") {
    return {
      title: "Get your Bharatpath Score to apply",
      message: "Your resume has not been scored yet.",
      action: "Get my Bharatpath Score",
    };
  }
  if (status === "PENDING") {
    return {
      title: "Your Bharatpath Score is being prepared",
      message: "Check back in a few minutes to see whether you can apply.",
      action: null,
    };
  }
  return {
    title: "You need a Bharatpath Score to apply",
    message: "You can apply once your resume has been scored.",
    action: null,
  };
}

/** The words of the step after paying. The app's are in `resumeStatus.ts`. */
export const PAID_STEP = {
  title: "Get your Bharatpath Score",
  message: "We save this as your main resume and score it. You need a Bharatpath Score to apply for jobs.",
  score: "Get my Bharatpath Score",
  save: "Save my resume",
  skip: "Save without a score",
  skipNote: "You can ask for your score later, in Resume details.",
  changes: "What this adds to your profile",
  unreadable: "We could not read this file, so your profile details stay as they are.",
};

const INDIAN_DAY = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

/** Whether a score can be asked for now, and what asking costs. */
export function paidStep(
  window: { remaining?: number | null; canConfirmNow: boolean; nextScoringAt: string | null } | null | undefined,
): { canScore: boolean; note: string } {
  if (window?.canConfirmNow === false) {
    const day = window.nextScoringAt ? INDIAN_DAY.format(new Date(window.nextScoringAt)) : "";
    return {
      canScore: false,
      note: `You have no score updates left. Save your resume now, and ask for your score ${day ? `from ${day}` : "later"}.`,
    };
  }
  const left = window?.remaining;
  if (left == null) return { canScore: true, note: "This uses 1 score update." };
  return {
    canScore: true,
    note: left === 1 ? "This uses your last score update." : `This uses 1 of your ${left} score updates.`,
  };
}
