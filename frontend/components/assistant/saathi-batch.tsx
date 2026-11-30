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
import { ArrowLeft, Check, CircleAlert, ListChecks, RotateCcw, SkipForward } from "lucide-react";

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
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import {
  PROFILE_REVIEW_MESSAGE,
  PROFILE_REVIEW_SUPPORT_HREF,
} from "@/features/student/support/links";
import { classifyApplyError, ScreeningQuestionInput } from "@/features/student/jobs/screening-controls";
import { useApplyToStudentJobMutation, useLazyGetStudentJobQuery } from "@/store/student";

export type BatchEntry =
  | { kind: "batch-status"; text: string; tone: "progress" | "success" | "warning" }
  | { kind: "batch-ask"; token: number; request: AnswerRequest; position: string }
  | { kind: "batch-summary"; jobs: BatchJob[]; outcomes: Record<string, Outcome> }
  | { kind: "batch-recover"; jobs: BatchJob[]; outcomes: Record<string, Outcome> };

/** Job ids and outcomes only -- never an answer -- so an interrupted batch
 * can be recovered from the server after a reload. */
const STORAGE_KEY = "bp.saathi.applyBatch.v1";

interface SavedBatch {
  jobs: BatchJob[];
  outcomes: Record<string, Outcome>;
}

function save(batch: SavedBatch | null) {
  try {
    if (batch) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(batch));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode or a full quota: the batch still runs, it just cannot
    // be recovered after a reload.
  }
}

function load(): SavedBatch | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedBatch) : null;
    return parsed && Array.isArray(parsed.jobs) && parsed.jobs.length ? parsed : null;
  } catch {
    return null;
  }
}

function tone(outcome: Outcome): "success" | "warning" {
  return outcome.kind === "applied" ? "success" : "warning";
}

export function useSaathiBatch(append: (entry: BatchEntry) => void) {
  const [running, setRunning] = useState(false);
  const [activeToken, setActiveToken] = useState<number | null>(null);
  const [getJob] = useLazyGetStudentJobQuery();
  const [applyToJob] = useApplyToStudentJobMutation();
  const pending = useRef<{ token: number; resolve: (response: AnswerResponse) => void } | null>(null);
  const cancelled = useRef(false);
  const tokens = useRef(0);
  const position = useRef("");
  /** The "under review" toast, once per batch however many jobs it holds. */
  const toldUnderReview = useRef(false);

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
    classify: classifyApplyError,
    toSubmission: (screening, answers) => toSubmission(screening, answers),
    carryOver: (before, after, answers) => carryOverAnswers(before, after, answers),
    collectAnswers: (request) =>
      new Promise<AnswerResponse>((resolve) => {
        const token = ++tokens.current;
        pending.current = { token, resolve };
        setActiveToken(token);
        append({ kind: "batch-ask", token, request, position: position.current });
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
    async (jobs: BatchJob[], settled: Record<string, Outcome> = {}) => {
      if (running || jobs.length === 0) return;
      cancelled.current = false;
      toldUnderReview.current = false;
      setRunning(true);
      save({ jobs, outcomes: settled });
      const outcomes = await runBatch(jobs, deps, {
        settled,
        isCancelled: () => cancelled.current,
        onStart: ({ index, total, job }) => {
          position.current = `Job ${index + 1} of ${total}`;
          append({
            kind: "batch-status",
            tone: "progress",
            text: `Applying to job ${index + 1} of ${total}: ${job.title}${job.employerName ? ` at ${job.employerName}` : ""}`,
          });
        },
        onOutcome: (_progress, outcome) => {
          const job = _progress.job;
          if (outcome.kind === "under_review" && !toldUnderReview.current) {
            toldUnderReview.current = true;
            showErrorFeedback(PROFILE_REVIEW_MESSAGE, {
              label: "Contact support",
              href: PROFILE_REVIEW_SUPPORT_HREF,
            });
          }
          append({ kind: "batch-status", tone: tone(outcome), text: outcomeText(job, outcome) });
          const saved = load();
          save({ jobs, outcomes: { ...(saved?.outcomes ?? {}), [job.id]: outcome } });
        },
      });
      setRunning(false);
      if (cancelled.current) return;
      save(summarize(jobs, outcomes).failed.length ? { jobs, outcomes } : null);
      append({ kind: "batch-summary", jobs, outcomes });
    },
    // `deps` closes over stable hooks and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [running, append, loadJob],
  );

  /** Stop after the current job; a question waiting is answered "skip". */
  const cancel = useCallback(() => {
    cancelled.current = true;
    if (pending.current) answer(pending.current.token, { kind: "skip" });
    save(null);
  }, [answer]);

  // An interrupted batch: ask the server what went through before offering
  // to resume. Runs once, when the chat first mounts.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current) return;
    recovered.current = true;
    const saved = load();
    if (!saved) return;
    void recoverBatch(saved.jobs, saved.outcomes, loadJob).then((outcomes) => {
      save({ jobs: saved.jobs, outcomes });
      append({ kind: "batch-recover", jobs: saved.jobs, outcomes });
    });
  }, [append, loadJob]);

  const discard = useCallback(() => save(null), []);

  return { running, activeToken, start, answer, cancel, discard };
}

// ---------------------------------------------------------------------------
// The chat's cards
// ---------------------------------------------------------------------------
const chip =
  "inline-flex items-center gap-1.5 rounded-full border border-[var(--assistant-border)] bg-white px-3.5 py-2 text-[12px] font-bold text-[var(--assistant-accent)] transition hover:-translate-y-0.5 disabled:opacity-50";
const primary =
  "inline-flex items-center gap-1.5 rounded-full bg-[var(--assistant-accent)] px-4 py-2 text-[12px] font-bold text-white transition hover:-translate-y-0.5 disabled:opacity-50";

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
    <div className="mb-2.5 flex items-center justify-between gap-2 rounded-2xl border border-[var(--assistant-border)] bg-[var(--assistant-soft)] px-3 py-2" role="region" aria-label="Selected jobs">
      <span className="text-[12px] font-semibold text-[#0A1931]" aria-live="polite">
        {count} {count === 1 ? "job" : "jobs"} selected
      </span>
      <span className="flex items-center gap-2">
        <button type="button" onClick={onClear} disabled={running} className="text-[11px] font-semibold text-[#5F6B80] underline-offset-2 hover:underline disabled:opacity-50">
          Clear
        </button>
        <button type="button" onClick={onApply} disabled={running} className={primary}>
          <ListChecks size={14} /> Apply to selected jobs
        </button>
      </span>
    </div>
  );
}

export function BatchStatus({ entry }: { entry: Extract<BatchEntry, { kind: "batch-status" }> }) {
  const Icon = entry.tone === "success" ? Check : entry.tone === "warning" ? CircleAlert : ListChecks;
  return (
    <p
      role="status"
      className={`mx-auto flex max-w-[92%] items-center justify-center gap-1.5 rounded-full px-3 py-2 text-center text-[11px] font-semibold ${
        entry.tone === "success"
          ? "bg-[#E9F7EF] text-[#1F7A47]"
          : entry.tone === "warning"
            ? "bg-[#FFF4E5] text-[#8A5200]"
            : "bg-[var(--assistant-soft)] text-[var(--assistant-accent)]"
      }`}
    >
      <Icon size={13} aria-hidden="true" className="shrink-0" />
      {entry.text}
    </p>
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
}: {
  entry: Extract<BatchEntry, { kind: "batch-summary" | "batch-recover" }>;
  running: boolean;
  onRetry: (jobs: BatchJob[], outcomes: Record<string, Outcome>) => void;
  recovering?: boolean;
  onDismiss?: () => void;
}) {
  const [used, setUsed] = useState(false);
  const { applied, skipped, failed, notApplied } = summarize(entry.jobs, entry.outcomes);
  const unfinished = entry.jobs.filter((job) => !entry.outcomes[job.id]);
  const resumable = recovering ? [...failed, ...unfinished].length > 0 : failed.length > 0;
  return (
    <div className="rounded-2xl border border-[var(--assistant-border)] bg-white p-3.5">
      <p className="text-[13px] font-bold text-[#0A1931]">
        {recovering ? "Your last batch was interrupted" : "Done applying to your selected jobs"}
      </p>
      {recovering ? (
        <p className="mt-0.5 text-[12px] text-[#5F6B80]">We checked with BharatPath which applications went through.</p>
      ) : null}
      <SummaryList title={`Applied (${applied.length})`} jobs={applied} />
      <SummaryList title={`Skipped (${skipped.length})`} jobs={skipped} />
      <SummaryList title={`Couldn't apply (${failed.length})`} jobs={failed} />
      <SummaryList title="Not applied" jobs={recovering ? notApplied.filter((job) => entry.outcomes[job.id]) : notApplied} />
      {recovering ? <SummaryList title="Not started" jobs={unfinished} /> : null}
      {resumable && !used ? (
        <div className="mt-3 flex flex-wrap gap-2">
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
          {onDismiss ? (
            <button type="button" onClick={() => { setUsed(true); onDismiss(); }} className={chip}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
