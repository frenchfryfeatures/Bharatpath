"use client";

import { useState } from "react";
import { CircleCheck, ClipboardCheck, Clock3, LockKeyhole } from "lucide-react";

import { StatusChip, StudentErrorState, type ChipTone } from "@/features/student/components";
import { useHeld, usePresence } from "@/hooks/use-presence";
import { getApiErrorCode, getApiErrorMessage, getApiErrorParams } from "@/lib/api/error-message";
import {
  type AssessmentSummary,
  type AttemptQuestions,
  type AttemptResult,
  useStartAssessmentAttemptMutation,
  useSubmitAssessmentAttemptMutation,
} from "@/store/student/learning.api";

import { type AssessmentState, attemptsLabel, buildSubmission, type DraftAnswers, stateLabel } from "./assessment-answers";
import { AssessmentResult } from "./assessment-result";
import { type AnswerProblem, AssessmentRunner } from "./assessment-runner";
import { AssessmentWait } from "./assessment-wait";
import { createSubmitGuard } from "./submit-guard";

const STATE_TONES: Record<AssessmentState, ChipTone> = {
  LOCKED: "neutral",
  AVAILABLE: "progress",
  COOLDOWN: "short",
  PASSED: "paid",
};

/** Refusals that mean this attempt is over: the row, refreshed, says what is true now. */
const ATTEMPT_OVER = new Set([
  "assessment_attempt_not_open",
  "assessment_locked",
  "assessment_cooldown",
  "assessment_already_passed",
  "assessment_not_found",
]);

/**
 * One assessment in the syllabus, and taking it. It never holds a video back: a learner can
 * always go on watching with an assessment pending.
 */
export function AssessmentPanel({ courseId, assessment, onChanged, onOpen }: {
  courseId: string;
  assessment: AssessmentSummary;
  /** Reads the course again. Starting and submitting do that by themselves. */
  onChanged: () => void;
  /** The questions are about to cover the page, so a playing lesson can stop. */
  onOpen: () => void;
}) {
  const [start, starting] = useStartAssessmentAttemptMutation();
  const [submit, submitting] = useSubmitAssessmentAttemptMutation();
  const [guard] = useState(createSubmitGuard);
  const [open, setOpen] = useState(false);
  /** The sheet on screen gives its place to the next one, and has not just opened. */
  const [instead, setInstead] = useState(false);
  const [attempt, setAttempt] = useState<AttemptQuestions | null>(null);
  const [draft, setDraft] = useState<DraftAnswers>({});
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [problem, setProblem] = useState<AnswerProblem | null>(null);
  const [refusal, setRefusal] = useState<unknown>(null);
  const unfinished = attempt !== null && result === null;

  async function begin() {
    setRefusal(null);
    try {
      const opened = await guard.run(() => start({ courseId, assessmentId: assessment.id }).unwrap());
      if (!opened) return;
      // The same attempt comes back while it is open, so what was already answered stays.
      if (opened.attempt_id !== attempt?.attempt_id) setDraft({});
      setAttempt(opened);
      setResult(null);
      setProblem(null);
      setInstead(open);
      setOpen(true);
      onOpen();
    } catch (error) {
      setOpen(false);
      setRefusal(error);
    }
  }

  async function send() {
    if (!attempt) return;
    setProblem(null);
    try {
      const marked = await guard.run(() => submit({
        courseId,
        assessmentId: assessment.id,
        attemptId: attempt.attempt_id,
        answers: buildSubmission(attempt.questions, draft),
      }).unwrap());
      if (marked) {
        setInstead(true);
        setResult(marked);
      }
    } catch (error) {
      const code = getApiErrorCode(error);
      if (code && ATTEMPT_OVER.has(code)) {
        setOpen(false);
        setAttempt(null);
        setRefusal(error);
        return;
      }
      const params = code === "assessment_answer_invalid" ? getApiErrorParams(error) : undefined;
      setProblem({
        questionKey: typeof params?.question_key === "string" ? params.question_key : null,
        message: params?.reason === "not_a_number"
          ? "Enter a number, for example 12.5"
          : getApiErrorMessage(error, "Your answers could not be sent. They are still here, so please try again."),
        error,
      });
    }
  }

  const { state } = assessment;
  return (
    <div className="rounded-[16px] border border-dashed border-[#CFC3EB] bg-[#FBF9FF] p-4">
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${state === "PASSED" ? "bg-[#23835B] text-white" : "bg-[#F1EAF7] text-[#5F4DB2]"}`}>
          {state === "PASSED" ? <CircleCheck size={16} /> : state === "LOCKED" ? <LockKeyhole size={14} /> : state === "COOLDOWN" ? <Clock3 size={15} /> : <ClipboardCheck size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h4 className="min-w-0 break-words text-[14px] font-bold leading-5 text-[#0A1931]">{assessment.title}</h4>
            <StatusChip tone={STATE_TONES[state]}>{stateLabel(state)}</StatusChip>
          </div>
          <p className="mt-1 text-[12px] leading-5 text-[#5F6B80]">
            {assessment.required ? "Required" : "Optional"} assessment · {assessment.question_count} {assessment.question_count === 1 ? "question" : "questions"} · {assessment.pass_percent}% to pass
          </p>
          <p className="mt-1 text-[12px] leading-5 text-[#3A4761]">
            {state === "LOCKED" ? `Watch the ${assessment.anchor_kind === "LESSON" ? "lesson" : "lessons"} above to unlock`
              : state === "PASSED" ? `Passed${assessment.best_percent === null ? "" : ` with ${assessment.best_percent}%`}`
                : <>
                  {state === "COOLDOWN" && assessment.available_at ? <>Try again <AssessmentWait until={assessment.available_at} onOver={onChanged} /></> : attemptsLabel(assessment.attempts_left)}
                  {assessment.best_percent === null ? null : ` · Best so far ${assessment.best_percent}%`}
                </>}
          </p>
          {refusal ? <StudentErrorState variant="inline" error={refusal} fallback="This assessment could not be opened. Please try again." className="mt-2" /> : null}
        </div>
        {state === "AVAILABLE" ? (
          <button
            type="button"
            onClick={() => void begin()}
            disabled={starting.isLoading}
            aria-label={`${unfinished ? "Continue" : "Start"} ${assessment.title}`}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#5F4DB2] px-5 text-[12px] font-bold text-white transition hover:bg-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {starting.isLoading ? "Opening…" : unfinished ? "Continue" : "Start"}
          </button>
        ) : null}
      </div>

      <AssessmentSheet
        open={open}
        instead={instead}
        title={assessment.title}
        passPercent={assessment.pass_percent}
        attempt={attempt}
        draft={draft}
        result={result}
        problem={problem}
        submitting={submitting.isLoading}
        retrying={starting.isLoading}
        onDraft={setDraft}
        onSubmit={() => void send()}
        onRetry={() => void begin()}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

interface AssessmentSheetProps {
  open: boolean;
  instead: boolean;
  title: string;
  passPercent: number;
  attempt: AttemptQuestions | null;
  draft: DraftAnswers;
  result: AttemptResult | null;
  problem: AnswerProblem | null;
  submitting: boolean;
  retrying: boolean;
  onDraft: (draft: DraftAnswers) => void;
  onSubmit: () => void;
  onRetry: () => void;
  onClose: () => void;
}

/** The questions, then how they went. It stays as it was, and does nothing, while it leaves. */
function AssessmentSheet(props: Readonly<AssessmentSheetProps>) {
  const { open } = props;
  const { mounted } = usePresence(open);
  const { attempt, result, title, passPercent, draft, problem, submitting, retrying, instead, ...run } = useHeld(props, open);
  if (!mounted || !attempt) return null;
  const only = (act: () => void) => () => { if (open) act(); };
  const shared = { open, instead, title, passPercent, attempt, draft, onClose: run.onClose };
  return result
    ? <AssessmentResult {...shared} result={result} retrying={retrying} onRetry={only(run.onRetry)} />
    : <AssessmentRunner {...shared} problem={problem} submitting={submitting} onDraft={run.onDraft} onSubmit={only(run.onSubmit)} />;
}
