/**
 * What a student is told about an AI Interview from an employer, and what a
 * refused request means. Kept identical in the student portal and native client.
 *
 * A student is told they are recorded, never how (the client, 2026-12-24).
 */

export type InterviewKind = "AUDIO" | "VIDEO";
export type InterviewState = "INVITED" | "STARTED" | "SUBMITTED" | "DECLINED" | "CANCELLED" | "EXPIRED";

type Interview = {
  state: InterviewState;
  employer_name: string | null;
  expires_at: string;
  /** A day after it was started. */
  finish_by: string | null;
  submitted_at: string | null;
  /** Only the server knows whether the application has been closed since. */
  can_continue?: boolean;
};

export type Standing = {
  title: string;
  body: string;
  tone: "info" | "warning" | "success" | "neutral";
  /** What the student can still do. */
  next: "answer" | "continue" | null;
};

const DAY = 86_400_000;

export const company = (interview: { employer_name: string | null }) => interview.employer_name || "the employer";

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Where one invitation stands, for the list and for its own page. */
export function standing(interview: Interview, now: number = Date.now()): Standing {
  const who = company(interview);
  const over = (title: string, body: string): Standing => ({ title, body, tone: "neutral", next: null });
  switch (interview.state) {
    case "INVITED":
      return {
        title: "You are invited",
        body: `Start by ${when(interview.expires_at)}.`,
        tone: Date.parse(interview.expires_at) - now < DAY ? "warning" : "info",
        next: "answer",
      };
    case "STARTED": {
      const open = interview.can_continue ?? (interview.finish_by === null || Date.parse(interview.finish_by) > now);
      if (!open) return over("This interview has ended", `The answers you recorded go to ${who}.`);
      return {
        title: "You have started",
        body: interview.finish_by ? `Finish by ${when(interview.finish_by)}.` : "Go on where you stopped.",
        tone: "warning",
        next: "continue",
      };
    }
    case "SUBMITTED":
      return {
        title: `Your interview was sent to ${who}`,
        body: "They will look at your answers and update your application. You do not need to do anything else.",
        tone: "success",
        next: null,
      };
    case "DECLINED":
      return over("You declined this interview", "Your application stays with the employer.");
    case "CANCELLED":
      return over("This invitation was closed", `${who === "the employer" ? "The employer" : who} is no longer interviewing for this job, or your application has closed.`);
    case "EXPIRED":
      return over("This invitation has ended", `It ended on ${day(interview.expires_at)}. ${who === "the employer" ? "The employer" : who} can invite you again.`);
  }
}

type Sizes = { questions_total: number; read_seconds: number; answer_seconds: number; finish_hours: number };

export const minutesInAll = (sizes: Sizes) =>
  Math.round((sizes.questions_total * (sizes.read_seconds + sizes.answer_seconds)) / 60);

/** What to know before starting, because none of it can be undone after. */
export function facts(sizes: Sizes, kind: InterviewKind): string[] {
  return [
    `There are ${sizes.questions_total} questions, one at a time. It takes ${minutesInAll(sizes)} minutes at most.`,
    `You get ${sizes.read_seconds} seconds to read each question. Then recording starts, and you have up to ${sizes.answer_seconds / 60} minutes to answer.`,
    "Each answer is recorded once. You cannot record it again.",
    kind === "VIDEO"
      ? "Sit alone in a quiet, well-lit place, with your face clearly in the camera."
      : "Sit alone in a quiet place and speak clearly.",
    "If your internet drops, keep this open. Your answer is kept and sent when it is back.",
    `Once you start, you have ${sizes.finish_hours} hours to finish.`,
  ];
}

/** 3:00 down to 0:00. A part of a second counts as one still left. */
export function timeLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const CLOSED = ["ai_interview_not_open", "ai_interview_not_found", "ai_interview_question_not_found"];

/** What a failed request means while an interview runs; see `interview-run`.
 * Anything unknown is tried again: an answer is never thrown away on a guess. */
export function whyFailed(error: unknown): "again" | "closed" | "redo" | "stored" {
  const code = (error as { data?: { code?: string } } | null)?.data?.code ?? "";
  if (CLOSED.includes(code)) return "closed";
  if (code === "ai_interview_answer_already_stored") return "stored";
  return code.startsWith("answer_") ? "redo" : "again";
}
