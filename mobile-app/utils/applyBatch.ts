/**
 * BharatPath Saathi's "Apply to selected jobs": one job at a time, in the
 * order shown when the candidate started, each through the ordinary
 * `POST /candidate/applications` with its rules and errors.
 *
 * **The backend is the source of truth for every outcome.** A job counts as
 * applied only once the server answered with the application (201 new, or
 * 200 for a retry of one that already went through). Eligibility, duplicates,
 * the questions and their validation are all the server's; this file only
 * sequences them and words what came back.
 *
 * Everything with a side effect is passed in (`BatchDeps`), so the same file
 * runs on the web portal (`frontend/features/jobs/apply-batch.ts`), in the app (`mobile-app/utils/applyBatch.ts`, the
 * same text) and in `frontend/tests/screening-and-batch.test.mjs`. No imports.
 */

export interface BatchJob {
  id: string;
  title: string;
  employerName: string | null;
}

/** What the batch needs to know about a job, freshly read before applying. */
export interface BatchJobState {
  /** The candidate's application on it, if any (any stage). */
  applicationStage: string | null;
  eligibility: string;
  /** Takes applications on the employer's own site, not through us. */
  external: boolean;
  screening: {
    version: string;
    questions: { id: string; question: string; type: string; options: string[]; mandatory: boolean }[];
  };
}

export type Outcome =
  | { kind: "applied" }
  | { kind: "already_applied" }
  | { kind: "skipped" }
  | { kind: "closed" }
  | { kind: "not_eligible" }
  | { kind: "under_review" }
  | { kind: "external" }
  | { kind: "failed"; message: string; retryable: boolean };

/** How an apply error reads, as the client's error helpers classify it. */
export type ApplyFailure =
  | { kind: "questions_changed" }
  | { kind: "answers_invalid"; problems: Record<string, string> }
  | { kind: "closed" }
  | { kind: "not_eligible" }
  /** Held back by a review: told so, and pointed at support (2026-11-26). */
  | { kind: "under_review" }
  | { kind: "failed"; message: string; retryable: boolean };

export type AnswerRequest = {
  job: BatchJob;
  screening: BatchJobState["screening"];
  /** Answers to start from: carried over after a change, or after a refusal. */
  answers: Record<string, string | string[] | null>;
  /** Question ids to point out: changed by the employer, or refused. */
  highlight: string[];
  /** Why the questions are being shown again, if they are. */
  reason: "first" | "questions_changed" | "answers_invalid";
  problems: Record<string, string>;
};

export type AnswerResponse =
  | { kind: "submit"; answers: Record<string, string | string[] | null> }
  | { kind: "skip" };

export interface BatchDeps {
  loadJob(jobId: string): Promise<BatchJobState>;
  /** Resolves with nothing on success; rejects with what `classify` reads. */
  apply(jobId: string, submission: { version: string; answers: unknown[] } | null): Promise<void>;
  classify(error: unknown): ApplyFailure;
  /** Asks the candidate, in whatever UI the caller has; resolves on Submit or Skip. */
  collectAnswers(request: AnswerRequest): Promise<AnswerResponse>;
  /** Builds the request body's `screening` (`toSubmission` in `screening.ts`). */
  toSubmission(
    screening: BatchJobState["screening"],
    answers: Record<string, string | string[] | null>,
  ): { version: string; answers: unknown[] };
  /** The answers still valid against new questions (`carryOverAnswers`). */
  carryOver(
    before: BatchJobState["screening"]["questions"],
    after: BatchJobState["screening"]["questions"],
    answers: Record<string, string | string[] | null>,
  ): { answers: Record<string, string | string[] | null>; changed: string[] };
}

const CLOSED_STAGES = ["WITHDRAWN", "REJECTED", "EXPIRED"];
/** A job whose questions keep changing under the candidate stops asking. */
const MAX_ROUNDS = 4;

export function hasActiveApplication(stage: string | null | undefined): boolean {
  return !!stage && !CLOSED_STAGES.includes(stage);
}

function failureOutcome(failure: ApplyFailure): Outcome {
  if (failure.kind === "closed") return { kind: "closed" };
  if (failure.kind === "not_eligible") return { kind: "not_eligible" };
  if (failure.kind === "under_review") return { kind: "under_review" };
  if (failure.kind === "failed") return failure;
  return { kind: "failed", message: "Could not submit this application.", retryable: true };
}

/**
 * One job, start to finish. Never throws: every way it can end is an
 * `Outcome`. `retry` is set when the candidate retries a failed job: then an
 * application found on the job is the earlier request having gone through,
 * which is `applied`, not `already_applied`.
 */
export async function processJob(
  job: BatchJob,
  deps: BatchDeps,
  options: { retry?: boolean } = {},
): Promise<Outcome> {
  let state: BatchJobState;
  try {
    state = await deps.loadJob(job.id);
  } catch (error) {
    return failureOutcome(deps.classify(error));
  }
  if (hasActiveApplication(state.applicationStage)) {
    return { kind: options.retry ? "applied" : "already_applied" };
  }
  if (state.external) return { kind: "external" };
  if (state.eligibility !== "ELIGIBLE") return { kind: "not_eligible" };

  let answers: Record<string, string | string[] | null> = {};
  let request: Omit<AnswerRequest, "job" | "screening" | "answers"> = {
    highlight: [],
    reason: "first",
    problems: {},
  };
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const asks = state.screening.questions.length > 0;
    if (asks) {
      const response = await deps.collectAnswers({
        job,
        screening: state.screening,
        answers,
        ...request,
      });
      if (response.kind === "skip") return { kind: "skipped" };
      answers = response.answers;
    }
    try {
      await deps.apply(job.id, asks ? deps.toSubmission(state.screening, answers) : null);
      return { kind: "applied" };
    } catch (error) {
      const failure = deps.classify(error);
      if (failure.kind === "answers_invalid") {
        request = { highlight: Object.keys(failure.problems), reason: "answers_invalid", problems: failure.problems };
        continue;
      }
      if (failure.kind !== "questions_changed") return failureOutcome(failure);
      // The employer edited the questions: read them again, keep what still
      // fits, and have the candidate review before anything is sent.
      const before = state.screening.questions;
      try {
        state = await deps.loadJob(job.id);
      } catch (reload) {
        return failureOutcome(deps.classify(reload));
      }
      if (hasActiveApplication(state.applicationStage)) return { kind: "applied" };
      const carried = deps.carryOver(before, state.screening.questions, answers);
      answers = carried.answers;
      request = { highlight: carried.changed, reason: "questions_changed", problems: {} };
    }
  }
  return { kind: "failed", message: "This job's questions kept changing. Try again later.", retryable: true };
}

export interface BatchProgress {
  index: number;
  total: number;
  job: BatchJob;
}

/**
 * Every selected job, in order. `onStart` fires before each job ("Applying to
 * job 2 of 4"), `onOutcome` after it; `isCancelled` is checked between jobs.
 */
export async function runBatch(
  jobs: BatchJob[],
  deps: BatchDeps,
  hooks: {
    onStart?: (progress: BatchProgress) => void;
    onOutcome?: (progress: BatchProgress, outcome: Outcome) => void;
    isCancelled?: () => boolean;
    /** Outcomes already settled (a resumed batch); those jobs are not redone. */
    settled?: Record<string, Outcome>;
  } = {},
): Promise<Record<string, Outcome>> {
  const outcomes: Record<string, Outcome> = { ...(hooks.settled ?? {}) };
  for (let index = 0; index < jobs.length; index += 1) {
    if (hooks.isCancelled?.()) break;
    const job = jobs[index];
    if (outcomes[job.id] && outcomes[job.id].kind !== "failed") continue;
    const progress = { index, total: jobs.length, job };
    hooks.onStart?.(progress);
    const outcome = await processJob(job, deps, { retry: outcomes[job.id]?.kind === "failed" });
    outcomes[job.id] = outcome;
    hooks.onOutcome?.(progress, outcome);
  }
  return outcomes;
}

/**
 * After an interruption (the chat closed, the app was killed, the network
 * dropped mid-request), ask the server what happened to every job without a
 * settled outcome. An application found there is `applied`: the request
 * went through before the client heard. Nothing is sent.
 */
export async function recoverBatch(
  jobs: BatchJob[],
  saved: Record<string, Outcome>,
  loadJob: BatchDeps["loadJob"],
): Promise<Record<string, Outcome>> {
  const outcomes: Record<string, Outcome> = { ...saved };
  for (const job of jobs) {
    const known = outcomes[job.id];
    if (known && known.kind !== "failed") continue;
    try {
      const state = await loadJob(job.id);
      if (hasActiveApplication(state.applicationStage)) outcomes[job.id] = { kind: "applied" };
    } catch {
      // Unknown stays unknown: the candidate can resume or retry it.
    }
  }
  return outcomes;
}

/** "Applied to Data Analyst at Acme" and the rest, for the chat. */
export function outcomeText(job: BatchJob, outcome: Outcome): string {
  const where = job.employerName ? `${job.title} at ${job.employerName}` : job.title;
  switch (outcome.kind) {
    case "applied":
      return `Applied to ${where}.`;
    case "already_applied":
      return `You had already applied to ${where}.`;
    case "skipped":
      return `Skipped ${where}.`;
    case "closed":
      return `${where} is no longer accepting applications.`;
    case "not_eligible":
      return `${where} isn't open to you right now.`;
    case "under_review":
      return `Couldn't apply to ${where}: your profile is being reviewed. Contact support and we'll help.`;
    case "external":
      return `${where} takes applications on the company's own site. Open the job to apply there.`;
    case "failed":
      return `Couldn't apply to ${where}: ${outcome.message}`;
  }
}

export function summarize(jobs: BatchJob[], outcomes: Record<string, Outcome>) {
  const applied: BatchJob[] = [];
  const skipped: BatchJob[] = [];
  const failed: BatchJob[] = [];
  const notApplied: BatchJob[] = [];
  for (const job of jobs) {
    const outcome = outcomes[job.id];
    if (!outcome) notApplied.push(job);
    else if (outcome.kind === "applied") applied.push(job);
    else if (outcome.kind === "skipped") skipped.push(job);
    else if (outcome.kind === "failed") failed.push(job);
    else notApplied.push(job);
  }
  return { applied, skipped, failed, notApplied };
}
