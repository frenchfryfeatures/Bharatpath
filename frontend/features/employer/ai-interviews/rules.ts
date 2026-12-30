/*
 * What the employer's AI Interview screens say. The server decides who can buy,
 * who can be invited and how many seats are left; nothing here does.
 */
import type {
  EmployerQuestion,
  EvidenceLevel,
  FeedbackStatus,
  InterviewKind,
  InterviewSummary,
  JobInterview,
  Seats,
} from "./types";

/** The server's own limit on questions that are not Priority. */
export const MAX_IDEAS = 10;

/** Paise to rupees, with paise shown only when there are any. */
export function rupees(minor: number): string {
  const whole = minor % 100 === 0;
  return `₹${(minor / 100).toLocaleString("en-IN", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function packageName(kind: InterviewKind): string {
  return kind === "VIDEO" ? "Video interviews" : "Audio interviews";
}

/** For a sentence: "an audio interview", "20 video seats". */
export function kindWord(kind: InterviewKind): "audio" | "video" {
  return kind === "VIDEO" ? "video" : "audio";
}

export interface KindRow {
  kind: InterviewKind;
  /** Null when none were bought: the row is there to buy some. */
  seats: Seats | null;
  canBuy: boolean;
}

/** A job's seats, one row to a kind, always in the same order. */
export function kindRows(
  view: Pick<JobInterview, "seats_by_kind" | "offers" | "can_buy">,
  canManage: boolean,
): KindRow[] {
  return (["AUDIO", "VIDEO"] as const).flatMap((kind) => {
    const seats = view.seats_by_kind.find((held) => held.kind === kind) ?? null;
    const canBuy = canManage && view.can_buy && view.offers.some((offer) => offer.kind === kind);
    return seats || canBuy ? [{ kind, seats, canBuy }] : [];
  });
}

export function seatLine(seats: Seats): string {
  return seats.remaining > 0
    ? `${seats.remaining} of ${seats.total} seats left`
    : "No seats left";
}

const priorityCount = (questions: EmployerQuestion[]) =>
  questions.filter((question) => question.priority).length;

/** Who writes the questions, for the list as it stands. */
export function mixLine(questions: EmployerQuestion[], total: number): string {
  const own = Math.min(priorityCount(questions), total);
  const ideas = questions.length - priorityCount(questions);
  if (own === total) return `All ${total} questions are yours. The AI writes none.`;

  const mix =
    own === 0
      ? `The AI writes all ${total} questions from the job and the applicant’s resume.`
      : `${own} Priority ${own === 1 ? "question is" : "questions are"} always asked. The AI writes the other ${total - own}.`;
  if (ideas === 0) return mix;
  return `${mix} It may use your other ${ideas === 1 ? "question as an idea" : "questions as ideas"}.`;
}

export function canAdd(
  questions: EmployerQuestion[],
  priority: boolean,
  maxPriority: number,
): boolean {
  const own = priorityCount(questions);
  return priority ? own < maxPriority : questions.length - own < MAX_IDEAS;
}

/** A new question is Priority while there is room: that is what they came for. */
export function addQuestion(
  questions: EmployerQuestion[],
  maxPriority: number,
): EmployerQuestion[] {
  return [...questions, { text: "", priority: canAdd(questions, true, maxPriority) }];
}

export function moveQuestion(
  questions: EmployerQuestion[],
  index: number,
  by: -1 | 1,
): EmployerQuestion[] {
  const target = index + by;
  if (target < 0 || target >= questions.length) return questions;
  const next = [...questions];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function sameQuestions(a: EmployerQuestion[], b: EmployerQuestion[]): boolean {
  return (
    a.length === b.length &&
    a.every((question, index) => question.text === b[index].text && question.priority === b[index].priority)
  );
}

const QUESTION_PROBLEMS: Record<string, string> = {
  question_too_short: "Write a little more, so the applicant knows what you are asking.",
  question_too_long: "This is too long to read in 30 seconds. Shorten it.",
  question_too_personal:
    "Ask about the work. A question about age, gender, marriage, children, religion, caste, health or disability cannot be used.",
  question_repeated: "This question is already in the list.",
};

/** The server's reasons, by place in the list that was sent. */
export function questionProblems(error: unknown): Record<number, string> {
  const params = (error as { data?: { params?: { problems?: unknown } } } | null)?.data?.params;
  if (!Array.isArray(params?.problems)) return {};
  return Object.fromEntries(
    (params.problems as { index: number; problem: string }[]).map(({ index, problem }) => [
      index,
      QUESTION_PROBLEMS[problem] ?? "This question cannot be used. Write it another way.",
    ]),
  );
}

const BUY_REFUSALS: Record<string, string> = {
  NOT_VERIFIED: "You can add AI Interviews once your company is verified.",
  APPLIES_ELSEWHERE:
    "This job takes applications on another website. AI Interviews need applicants to apply on Bharatpath.",
  JOB_CLOSED: "This job is closed, so AI Interviews can no longer be added.",
};

/** Why a package cannot be bought for this job, or null when there is nothing to say. */
export function buyRefusal(reason: string | null): string | null {
  return reason ? (BUY_REFUSALS[reason] ?? null) : null;
}

const INVITE_REFUSALS: Record<string, string> = {
  NOT_PASSED: "Shortlist this applicant first. Only applicants you have passed can be invited.",
  ALREADY_INVITED: "This applicant has already been invited.",
  NO_SEATS: "No seats are left for this job. Buy more seats to invite more applicants.",
  JOB_CLOSED: "This job is closed, so nobody else can be invited.",
};

export function inviteRefusal(reason: string | null): string | null {
  return reason ? (INVITE_REFUSALS[reason] ?? null) : null;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function dateAndTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export interface InterviewStatusView {
  label: string;
  detail: string;
  tone: "info" | "warning" | "success" | "neutral";
}

/** Where one applicant's interview is. */
export function interviewStatus(
  interview: InterviewSummary,
  now: number = Date.now(),
): InterviewStatusView {
  switch (interview.state) {
    case "INVITED": {
      const lastDay = new Date(interview.expires_at).getTime() - now < 86_400_000;
      return {
        label: "Invited",
        detail: `${interview.offered_kind === "VIDEO" ? "Video" : "Audio"} interview. They can start until ${dateAndTime(interview.expires_at)}. The seat is held for them until then.`,
        tone: lastDay ? "warning" : "info",
      };
    }
    case "STARTED":
      return {
        label: "In progress",
        detail: "They have started. You can play the answers once they finish.",
        tone: "info",
      };
    case "SUBMITTED": {
      const audio = interview.kind === "AUDIO";
      const choseAudio = audio && interview.offered_kind === "VIDEO";
      return {
        label: audio ? "Ready to listen to" : "Ready to watch",
        detail: `${interview.submitted_at ? `Sent on ${dateAndTime(interview.submitted_at)}.` : "The interview is finished."}${choseAudio ? " They answered in audio, which every applicant may choose." : ""}`,
        tone: "success",
      };
    }
    case "DECLINED":
      return { label: "Declined", detail: "They chose not to take the interview. The seat is free again.", tone: "neutral" };
    case "CANCELLED":
      return { label: "Cancelled", detail: "The invitation was taken back. The seat is free again.", tone: "neutral" };
    case "EXPIRED":
      return { label: "Not taken", detail: "They did not start in time. The seat is free again.", tone: "neutral" };
  }
}

/** What is said beside the button that opens the feedback, or in its place. */
const FEEDBACK_NOTES: Partial<Record<FeedbackStatus, string>> = {
  PENDING: "AI feedback on the answers is being written. We will tell you when it is ready.",
  FAILED: "AI feedback could not be written for this interview. You can still play the answers.",
  NOT_AGREED: "There is no AI feedback, because this applicant started before it was added.",
};

export function feedbackNote(status: FeedbackStatus | null | undefined): string | null {
  return status ? (FEEDBACK_NOTES[status] ?? null) : null;
}

/** How much the answers showed. In words, never as a mark. */
export const LEVELS: Record<EvidenceLevel, { label: string; tone: "success" | "warning" | "neutral" }> = {
  STRONG: { label: "Clear evidence", tone: "success" },
  DEVELOPING: { label: "Some evidence", tone: "warning" },
  FOCUS_AREA: { label: "Little evidence", tone: "neutral" },
};

const FEEDBACK_REFUSALS: Record<string, string> = {
  DELETED: "This feedback was deleted with the recordings. They are kept only for a limited time after a decision.",
  NOT_SUBMITTED: "This applicant has not finished the interview yet.",
  APPLICANT_UNAVAILABLE: "This feedback cannot be shown right now.",
};

export function feedbackRefusal(error: unknown): string {
  const reason = (error as { data?: { params?: { reason?: string } } } | null)?.data?.params?.reason;
  return (
    FEEDBACK_REFUSALS[reason ?? ""] ??
    "The feedback could not be loaded. Check your connection and try again."
  );
}

/** The day the recordings go, and the feedback on them. */
export function deletionDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const RECORDING_REFUSALS: Record<string, string> = {
  DELETED: "These recordings have been deleted. They are kept only for a limited time after a decision.",
  NOT_SUBMITTED: "This applicant has not finished the interview yet.",
  APPLICANT_UNAVAILABLE: "These recordings cannot be played right now.",
};

export function recordingsRefusal(error: unknown): string {
  const reason = (error as { data?: { params?: { reason?: string } } } | null)?.data?.params?.reason;
  return (
    RECORDING_REFUSALS[reason ?? ""] ??
    "The recordings could not be loaded. Check your connection and try again."
  );
}

export type PaymentOutcome = "paid" | "failed" | "waiting";

export function paymentOutcome(payment: { status: string }): PaymentOutcome {
  if (payment.status === "SUCCEEDED") return "paid";
  return payment.status === "PENDING" ? "waiting" : "failed";
}

const SECONDS_BETWEEN = 3;

/**
 * Ask until the bank has answered. "waiting" after the last try, or while the
 * internet is down: neither is a failed payment.
 */
export async function waitForPayment(
  read: () => Promise<{ status: string }>,
  {
    tries = 20,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    stopped = () => false,
  }: { tries?: number; sleep?: (ms: number) => Promise<unknown>; stopped?: () => boolean } = {},
): Promise<PaymentOutcome> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const outcome = paymentOutcome(await read());
      if (outcome !== "waiting") return outcome;
    } catch {
      // Asked again below.
    }
    if (stopped()) break;
    if (attempt < tries) await sleep(SECONDS_BETWEEN * 1000);
  }
  return "waiting";
}
