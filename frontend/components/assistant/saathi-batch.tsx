"use client";

/**
 * "Apply to selected jobs" in BharatPath Saathi (web).
 *
 * The sequencing is `features/jobs/apply-batch.ts`; this file is the chat's
 * side of it: the hook that runs a batch and the cards it draws. **Every
 * answer is the candidate's own input** -- the model is never asked and
 * never sees the questions or the answers. Applying is the ordinary
 * `POST /candidate/applications` (the assistant still never applies).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CircleAlert, ListChecks, Loader2, RotateCcw, SkipForward } from "lucide-react";

import {
  type AnswerRequest,
  type AnswerResponse,
  type BatchDeps,
  type BatchJob,
  type BatchJobState,
  type Outcome,
  outcomeText,
  recoverBatch,
  runBatch,
  summarize,
} from "@/features/jobs/apply-batch";
import {
  answerProblem,
  carryOverAnswers,
  describeAnswer,
  problemMessage,
  screeningProblems,
  toSubmission,
  type ScreeningAnswers,
  type ScreeningSubmission,
} from "@/features/jobs/screening";
import { workModeLabel } from "@/features/student/formatters";
import type { JobListing } from "@/features/student/types";
import { getApiErrorStatus } from "@/lib/api/error-message";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import {
  PROFILE_REVIEW_MESSAGE,
  PROFILE_REVIEW_SUPPORT_HREF,
} from "@/features/student/support/links";
import { classifyApplyError, ScreeningQuestionInput } from "@/features/student/jobs/screening-controls";
import { useAppSelector } from "@/store/hooks";
import { useApplyToStudentJobMutation, useLazyGetStudentJobQuery } from "@/store/student";

export interface BatchJobCardInfo extends BatchJob {
  location?: string | null;
  workMode?: JobListing["workMode"] | null;
}

export type BatchEntry =
  | {
      kind: "batch-job";
      stepKey: string;
      job: BatchJobCardInfo;
      index: number;
      total: number;
      status: { phase: "applying" } | { phase: "done"; outcome: Outcome };
    }
  | { kind: "batch-ask"; token: number; request: AnswerRequest; position: string }
  | { kind: "batch-summary"; jobs: BatchJob[]; outcomes: Record<string, Outcome>; membershipEnded: boolean }
  | { kind: "batch-recover"; jobs: BatchJob[]; outcomes: Record<string, Outcome> };

/**
 * Job ids, titles and outcomes only -- never an answer -- so an interrupted
 * batch can be recovered from the server after a reload. It carries its owner
 * and is read back only by that account, because a campus computer is shared:
 * the next student used to be shown these jobs, marked as their own
 * applications (2026-12-23). The app keeps the same rule (BP-02).
 */
const STORAGE_KEY = "bp.saathi.applyBatch.v2";
/** v1 carried no owner, so it is never read, only deleted. */
const LEGACY_STORAGE_KEY = "bp.saathi.applyBatch.v1";

interface SavedBatch {
  jobs: BatchJob[];
  outcomes: Record<string, Outcome>;
}

function save(batch: SavedBatch | null, owner?: string) {
  try {
    if (!batch) window.localStorage.removeItem(STORAGE_KEY);
    else if (owner) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...batch, owner }));
  } catch {
    // Private mode or a full quota: the batch still runs, it just cannot
    // be recovered after a reload.
  }
}

function load(owner: string | undefined): SavedBatch | null {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw || !owner) return null;
    const { jobs, outcomes, ...saved } = JSON.parse(raw) as SavedBatch & { owner?: string };
    if (saved.owner !== owner) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return Array.isArray(jobs) && jobs.length ? { jobs, outcomes: outcomes ?? {} } : null;
  } catch {
    return null;
  }
}

export function useSaathiBatch(upsert: (entry: BatchEntry) => void) {
  const [running, setRunning] = useState(false);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [settledOutcomes, setSettledOutcomes] = useState<Record<string, Outcome>>({});
  const [activeToken, setActiveToken] = useState<number | null>(null);
  const [getJob] = useLazyGetStudentJobQuery();
  const [applyToJob] = useApplyToStudentJobMutation();
  const owner = useAppSelector((state) => state.auth.user?.id);
  const pending = useRef<{ token: number; resolve: (response: AnswerResponse) => void } | null>(null);
  const cancelled = useRef(false);
  const tokens = useRef(0);
  const runs = useRef(0);
  const position = useRef("");
  /** The "under review" toast, once per batch however many jobs it holds. */
  const toldUnderReview = useRef(false);
  /** A job was refused because the membership has ended, so a retry cannot help. */
  const membershipEnded = useRef(false);

  const loadJob = useCallback(
    async (jobId: string): Promise<BatchJobState> => {
      // Never the cache: whether they already applied, and the questions,
      // must be what the server says now.
      const job = await getJob(jobId, false).unwrap();
      return {
        applicationStage: job.applicationStage ?? null,
        eligibility: job.eligibility,
        external: job.details?.application.method === "EXTERNAL",
        screening: job.screening ?? { version: "", questions: [] },
      };
    },
    [getJob],
  );

  const deps: BatchDeps = {
    loadJob,
    apply: async (jobId, submission) => {
      await applyToJob(
        submission ? { jobId, screening: submission as ScreeningSubmission } : jobId,
      ).unwrap();
    },
    classify: (error) => {
      if (getApiErrorStatus(error) === 402) membershipEnded.current = true;
      return classifyApplyError(error);
    },
    toSubmission: (screening, answers) => toSubmission(screening, answers),
    carryOver: (before, after, answers) => carryOverAnswers(before, after, answers),
    collectAnswers: (request) =>
      new Promise<AnswerResponse>((resolve) => {
        const token = ++tokens.current;
        pending.current = { token, resolve };
        setActiveToken(token);
        upsert({ kind: "batch-ask", token, request, position: position.current });
      }),
  };

  const answer = useCallback((token: number, response: AnswerResponse) => {
    if (pending.current?.token !== token) return;
    const { resolve } = pending.current;
    pending.current = null;
    setActiveToken(null);
    resolve(response);
  }, []);

  const start = useCallback(
    async (jobs: BatchJobCardInfo[], settled: Record<string, Outcome> = {}) => {
      if (running || jobs.length === 0) return;
      cancelled.current = false;
      toldUnderReview.current = false;
      membershipEnded.current = false;
      setRunning(true);
      const runId = ++runs.current;
      const metaById = new Map<string, BatchJobCardInfo>(jobs.map((j) => [j.id, j]));
      save({ jobs, outcomes: settled }, owner);
      const outcomes = await runBatch(jobs, deps, {
        settled,
        isCancelled: () => cancelled.current,
        onStart: ({ index, total, job }) => {
          position.current = `Job ${index + 1} of ${total}`;
          setApplyingJobId(job.id);
          upsert({
            kind: "batch-job",
            stepKey: `${runId}:${job.id}`,
            job: metaById.get(job.id) ?? job,
            index,
            total,
            status: { phase: "applying" },
          });
        },
        onOutcome: ({ index, total, job }, outcome) => {
          setApplyingJobId((curr) => (curr === job.id ? null : curr));
          setSettledOutcomes((prev) => ({ ...prev, [job.id]: outcome }));
          if (outcome.kind === "under_review" && !toldUnderReview.current) {
            toldUnderReview.current = true;
            showErrorFeedback(PROFILE_REVIEW_MESSAGE, {
              label: "Contact support",
              href: PROFILE_REVIEW_SUPPORT_HREF,
            });
          }
          upsert({
            kind: "batch-job",
            stepKey: `${runId}:${job.id}`,
            job: metaById.get(job.id) ?? job,
            index,
            total,
            status: { phase: "done", outcome },
          });
          const saved = load(owner);
          save({ jobs, outcomes: { ...(saved?.outcomes ?? {}), [job.id]: outcome } }, owner);
        },
      });
      setApplyingJobId(null);
      setRunning(false);
      if (cancelled.current) return;
      save(summarize(jobs, outcomes).failed.length ? { jobs, outcomes } : null, owner);
      upsert({ kind: "batch-summary", jobs, outcomes, membershipEnded: membershipEnded.current });
    },
    // `deps` closes over stable hooks and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [running, upsert, loadJob, owner],
  );

  /** Stop after the current job; a question waiting is answered "skip". */
  const cancel = useCallback(() => {
    cancelled.current = true;
    setApplyingJobId(null);
    if (pending.current) answer(pending.current.token, { kind: "skip" });
    save(null);
  }, [answer]);

  const reset = useCallback(() => {
    cancelled.current = true;
    setApplyingJobId(null);
    setSettledOutcomes({});
    if (pending.current) answer(pending.current.token, { kind: "skip" });
    save(null);
  }, [answer]);

  // An interrupted batch: ask the server what went through before offering
  // to resume. Runs once, when the chat first knows who is signed in.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current || !owner) return;
    recovered.current = true;
    const saved = load(owner);
    if (!saved) return;
    void recoverBatch(saved.jobs, saved.outcomes, loadJob).then((outcomes) => {
      setSettledOutcomes((prev) => ({ ...outcomes, ...prev }));
      save({ jobs: saved.jobs, outcomes }, owner);
      upsert({ kind: "batch-recover", jobs: saved.jobs, outcomes });
    });
  }, [owner, upsert, loadJob]);

  const discard = useCallback(() => save(null), []);

  return { running, applyingJobId, settledOutcomes, activeToken, start, answer, cancel, reset, discard };
}

// ---------------------------------------------------------------------------
// The chat's cards
// ---------------------------------------------------------------------------
const chip =
  "inline-flex items-center gap-1.5 rounded-xl border border-[var(--assistant-border)] bg-white px-3.5 py-2 text-[12px] font-bold text-[var(--assistant-accent)] transition hover:-translate-y-0.5 disabled:opacity-50";
const primary =
  "inline-flex items-center gap-1.5 rounded-xl bg-[var(--assistant-accent)] px-4 py-2 text-[12px] font-bold text-white transition hover:-translate-y-0.5 disabled:opacity-50";

export function SelectionBar({
  count,
  running,
  onApply,
  onClear,
}: {
  count: number;
  running: boolean;
  onApply: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="flex items-center gap-2.5" role="region" aria-label="Selected jobs">
      <button
        type="button"
        onClick={onClear}
        disabled={running}
        className="inline-flex min-h-11 items-center justify-center rounded-[14px] border border-[#DCD4EB] bg-[#F8F5FC] px-4 text-[13px] font-semibold text-[#3A4761] transition hover:bg-[#EFE9F8] disabled:opacity-50"
      >
        Clear
      </button>
      <button
        type="button"
        onClick={onApply}
        disabled={running}
        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[14px] bg-[#5F4DB2] px-4 text-[13px] font-bold text-white shadow-[0_5px_14px_rgba(95,77,178,.22)] transition hover:bg-[#4F3E9E] disabled:opacity-50"
      >
        <ListChecks size={15} /> Apply to selected jobs
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-white/20 px-1.5 text-[11px] font-bold">
          {count}
        </span>
      </button>
    </div>
  );
}

export function BatchJobStatusCard({
  entry,
  onClose,
}: {
  entry: Extract<BatchEntry, { kind: "batch-job" }>;
  onClose?: () => void;
}) {
  const { job, index, total, status } = entry;

  if (status.phase === "applying") {
    return (
      <Link
        href={`/student/jobs/${job.id}`}
        onClick={onClose}
        role="status"
        aria-live="polite"
        className="bp-assistant-result block rounded-2xl border border-[#DCD4EB] bg-white p-3 transition-all hover:shadow-md"
      >
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#F1EAF7] text-[#5F4DB2]">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold leading-4 text-[#0A1931]">{job.title}</p>
            <p className="mt-1 truncate text-[11px] text-[#647087]">
              {job.employerName ?? "Employer"}
              {job.location ? ` · ${job.location}` : ""}
            </p>
          </div>
          <ArrowRight size={15} className="shrink-0 text-[var(--assistant-accent)]" />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {job.workMode ? (
            <span className="rounded-lg border border-[#E7E0D4] bg-[#F7F4EC] px-2 py-0.5 text-[11px] font-medium text-[#526078]">
              {workModeLabel(job.workMode)}
            </span>
          ) : null}
          <span className="rounded-lg bg-[#F1EAF7] px-2 py-0.5 text-[10px] font-semibold text-[#5F4DB2]">
            Applying ({index + 1} of {total})…
          </span>
        </div>
      </Link>
    );
  }

  const { outcome } = status;
  if (outcome.kind === "applied") {
    return (
      <Link
        href={`/student/jobs/${job.id}`}
        onClick={onClose}
        role="status"
        aria-live="polite"
        className="flex items-center gap-2.5 rounded-2xl border border-[#C5E4D3] bg-[#ECF8F1] p-3 transition hover:brightness-[.98]"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#D4EFE0] text-[#1F6B45]">
          <Check size={14} strokeWidth={2.5} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-4 text-[#145334]">Applied to {job.title}</p>
          {job.employerName ? (
            <p className="mt-0.5 truncate text-[11px] text-[#2E6F4E]">{job.employerName}</p>
          ) : null}
        </div>
      </Link>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 rounded-2xl border border-[#F0DEC2] bg-[#FFF7EB] p-3 text-[12px] font-medium text-[#8A5200]"
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#FBE8C8] text-[#8A5200]">
        <CircleAlert size={14} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">{outcomeText(job, outcome)}</span>
    </div>
  );
}

/**
 * A job's screening questions, one at a time, as chat turns. Then a review
 * of every answer, each editable, before anything is sent. "Skip this job"
 * is always there.
 */
export function ScreeningChatStep({
  entry,
  active,
  onAnswer,
}: {
  entry: Extract<BatchEntry, { kind: "batch-ask" }>;
  active: boolean;
  onAnswer: (token: number, response: AnswerResponse) => void;
}) {
  const { request } = entry;
  const questions = request.screening.questions;
  const reviewing = request.reason !== "first";
  const [answers, setAnswers] = useState<ScreeningAnswers>(request.answers);
  // `questions.length` is the review step.
  const [step, setStep] = useState(reviewing ? questions.length : 0);
  // Set by "Change" on the review: that one answer, then straight back.
  const [editingOne, setEditingOne] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"submitted" | "skipped" | null>(null);
  const where = request.job.employerName ? `${request.job.title} at ${request.job.employerName}` : request.job.title;

  const finish = (response: AnswerResponse) => {
    setDone(response.kind === "skip" ? "skipped" : "submitted");
    onAnswer(entry.token, response);
  };

  const next = () => {
    const question = questions[step];
    const problem = answerProblem(question, answers[question.id]);
    if (problem) return setError(problemMessage(problem));
    setError(null);
    advance();
  };

  const advance = () => {
    if (editingOne) {
      setEditingOne(false);
      setStep(questions.length);
    } else {
      setStep(step + 1);
    }
  };

  const current = questions[step];
  const blocking = screeningProblems(questions, answers);
  const live = active && !done;

  return (
    <div className="rounded-2xl border border-[var(--assistant-border)] bg-white p-3.5 shadow-[0_5px_16px_rgba(42,30,84,.045)]">
      <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[var(--assistant-accent)]">{entry.position}</p>
      <p className="mt-1 text-[13px] font-bold leading-5 text-[#0A1931]">{where}</p>
      <p className="mt-0.5 text-[12px] text-[#5F6B80]">
        {request.reason === "questions_changed"
          ? "The employer updated their questions. Your answers that still fit are kept; check the ones marked Updated."
          : request.reason === "answers_invalid"
            ? "Some answers need another look before this can be sent."
            : `This employer asks ${questions.length} ${questions.length === 1 ? "question" : "questions"}.`}
      </p>

      {/* What has been answered so far, as a transcript. */}
      {!reviewing && !editingOne && step > 0 && step < questions.length ? (
        <ol className="mt-3 space-y-2">
          {questions.slice(0, step).map((question) => (
            <li key={question.id} className="text-[12px]">
              <p className="text-[#3A4761]">{question.question}</p>
              <p className="mt-1 flex justify-end">
                <span className="bp-assistant-user rounded-[14px] rounded-br-[5px] px-3 py-1.5 text-white">{describeAnswer(answers[question.id])}</span>
              </p>
            </li>
          ))}
        </ol>
      ) : null}

      {done ? (
        <p className="mt-3 text-[12px] font-semibold text-[#5F6B80]">
          {done === "skipped" ? "Skipped." : "Answers sent with the application."}
        </p>
      ) : !live ? (
        <p className="mt-3 text-[12px] text-[#5F6B80]">This step has ended.</p>
      ) : current ? (
        <div className="mt-3">
          <p className="mb-2 text-[11px] font-semibold text-[#7C8596]">
            Question {step + 1} of {questions.length}
          </p>
          <ScreeningQuestionInput
            key={current.id}
            question={current}
            value={answers[current.id]}
            highlighted={request.highlight.includes(current.id)}
            autoFocus
            error={error ?? (request.problems[current.id] ? problemMessage(request.problems[current.id]) : null)}
            onChange={(value) => {
              setError(null);
              setAnswers({ ...answers, [current.id]: value });
            }}
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {step > 0 && !editingOne ? (
              <button type="button" onClick={() => setStep(step - 1)} className={chip}>
                <ArrowLeft size={13} /> Back
              </button>
            ) : null}
            {!current.mandatory ? (
              <button
                type="button"
                onClick={() => {
                  setAnswers({ ...answers, [current.id]: null });
                  setError(null);
                  advance();
                }}
                className={chip}
              >
                Skip question
              </button>
            ) : null}
            <button type="button" onClick={next} className={primary}>
              {editingOne ? "Back to review" : step === questions.length - 1 ? "Review answers" : "Next"}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <p className="mb-2 text-[12px] font-semibold text-[#0A1931]">Review your answers</p>
          <ol className="space-y-2">
            {questions.map((question, index) => {
              const problem = blocking[question.id] ?? request.problems[question.id];
              return (
                <li key={question.id} className={`rounded-xl border px-3 py-2 ${problem ? "border-[#E9C7BF] bg-[#FFF5F2]" : "border-[#EEE9F3]"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[12px] text-[#3A4761]">
                      {question.question}
                      {request.highlight.includes(question.id) ? <span className="ml-1.5 rounded-full bg-[#FFF4E5] px-1.5 text-[10px] font-semibold text-[#9A5B00]">Updated</span> : null}
                    </p>
                    <button type="button" onClick={() => {
                        setEditingOne(true);
                        setStep(index);
                      }} className="shrink-0 text-[11px] font-bold text-[var(--assistant-accent)] hover:underline" aria-label={`Change answer to: ${question.question}`}>
                      Change
                    </button>
                  </div>
                  <p className="mt-1 text-[12px] font-semibold text-[#0A1931]">{describeAnswer(answers[question.id], question.mandatory)}</p>
                  {problem ? <p className="mt-1 text-[11px] font-semibold text-[#B42318]">{problemMessage(problem)}</p> : null}
                </li>
              );
            })}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => finish({ kind: "submit", answers })}
              disabled={Object.keys(blocking).length > 0}
              className={primary}
            >
              <Check size={13} /> Submit application
            </button>
          </div>
          {Object.keys(blocking).length > 0 ? (
            <p className="mt-2 text-[11px] text-[#B42318]">Answer the required questions to submit.</p>
          ) : null}
        </div>
      )}

      {live ? (
        <button type="button" onClick={() => finish({ kind: "skip" })} className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#5F6B80] hover:underline">
          <SkipForward size={12} /> Skip this job and continue
        </button>
      ) : null}
    </div>
  );
}

function SummaryList({ title, jobs }: { title: string; jobs: BatchJob[] }) {
  if (!jobs.length) return null;
  return (
    <div className="mt-2">
      <p className="text-[11px] font-bold uppercase tracking-[.08em] text-[#7C8596]">{title}</p>
      <ul className="mt-1 space-y-0.5">
        {jobs.map((job) => (
          <li key={job.id} className="text-[12px] text-[#26334B]">
            {job.title}
            {job.employerName ? <span className="text-[#647087]"> · {job.employerName}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BatchSummary({
  entry,
  running,
  onRetry,
  recovering,
  onDismiss,
  onViewJobsLeft,
  onSuggestion,
  onClose,
}: {
  entry: Extract<BatchEntry, { kind: "batch-summary" | "batch-recover" }>;
  running: boolean;
  onRetry: (jobs: BatchJob[], outcomes: Record<string, Outcome>) => void;
  recovering?: boolean;
  onDismiss?: () => void;
  onViewJobsLeft?: () => void;
  onSuggestion?: (prompt: string) => void;
  onClose?: () => void;
}) {
  const [used, setUsed] = useState(false);
  const { skipped, failed, notApplied } = summarize(entry.jobs, entry.outcomes);
  const unfinished = entry.jobs.filter((job) => !entry.outcomes[job.id]);
  const resumable = recovering ? [...failed, ...unfinished].length > 0 : failed.length > 0;
  const suggestionClass =
    "inline-flex items-center gap-1 rounded-xl border border-[#E7E0D4] bg-white px-3 py-2 text-[11px] font-bold text-[#5F4DB2] shadow-xs transition hover:border-[#C9BEEB] hover:bg-[#F8F5FC] disabled:opacity-50";

  return (
    <div className="space-y-2">
      {(recovering || resumable) ? (
        <div className="rounded-2xl border border-[var(--assistant-border)] bg-white p-3.5">
          <p className="text-[13px] font-bold text-[#0A1931]">
            {recovering ? "Your last batch was interrupted" : "Some applications could not be sent"}
          </p>
          {recovering ? (
            <p className="mt-0.5 text-[12px] text-[#5F6B80]">We checked with BharatPath which applications went through.</p>
          ) : null}
          <SummaryList title={`Skipped (${skipped.length})`} jobs={skipped} />
          <SummaryList title={`Couldn't apply (${failed.length})`} jobs={failed} />
          <SummaryList title="Not applied" jobs={recovering ? notApplied.filter((job) => entry.outcomes[job.id]) : notApplied} />
          {recovering ? <SummaryList title="Not started" jobs={unfinished} /> : null}
          {resumable && !used ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {entry.kind === "batch-summary" && entry.membershipEnded ? (
                <Link href="/student/subscription" onClick={onClose} className={primary}>
                  See membership plans
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setUsed(true);
                    onRetry(entry.jobs, entry.outcomes);
                  }}
                  className={primary}
                >
                  <RotateCcw size={13} /> {recovering ? "Resume" : failed.length === 1 ? "Retry the failed job" : "Retry failed jobs"}
                </button>
              )}
              {onDismiss ? (
                <button type="button" onClick={() => { setUsed(true); onDismiss(); }} className={chip}>
                  Dismiss
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {!recovering && (onViewJobsLeft || onSuggestion) ? (
        <div className="flex flex-wrap gap-2">
          {onViewJobsLeft ? (
            <button type="button" disabled={running} onClick={onViewJobsLeft} className={suggestionClass}>
              View jobs left
            </button>
          ) : null}
          {onSuggestion ? (
            <>
              <button type="button" disabled={running} onClick={() => onSuggestion("Show more jobs")} className={suggestionClass}>
                More jobs
              </button>
              <button type="button" disabled={running} onClick={() => onSuggestion("Remote jobs")} className={suggestionClass}>
                Remote jobs
              </button>
              <button type="button" disabled={running} onClick={() => onSuggestion("Where are my applications?")} className={suggestionClass}>
                My applications
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
