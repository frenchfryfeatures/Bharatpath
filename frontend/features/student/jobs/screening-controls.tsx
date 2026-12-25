"use client";

import { useId, useState } from "react";

import {
  isChoiceOne,
  isMultiple,
  maxLength,
  problemMessage,
  screeningProblems,
  type CandidateScreening,
  type CandidateScreeningQuestion,
  type ScreeningAnswers,
  type ScreeningAnswerValue,
} from "@/features/jobs/screening";
import {
  getApiErrorCode,
  getApiErrorMessage,
  getApiErrorParams,
  getApiErrorStatus,
} from "@/lib/api/error-message";
import type { ApplyFailure } from "@/features/jobs/apply-batch";

/** How an apply error reads, for the job page and for Saathi alike. */
export function classifyApplyError(error: unknown): ApplyFailure {
  const code = getApiErrorCode(error);
  const status = getApiErrorStatus(error);
  if (code === "screening_questions_changed") return { kind: "questions_changed" };
  if (code === "screening_answers_invalid") {
    const problems = getApiErrorParams(error)?.problems;
    return {
      kind: "answers_invalid",
      problems: problems && typeof problems === "object" ? (problems as Record<string, string>) : {},
    };
  }
  if (code === "profile_under_review") return { kind: "under_review" };
  if (code === "job_not_found" || status === 404) return { kind: "closed" };
  if (code === "eligibility_below_threshold" || code === "experience_requirement" || code === "score_pending" || code === "application_unavailable") {
    return { kind: "not_eligible" };
  }
  // No status is a network failure or a timeout: the request may or may not
  // have reached us, and retrying is safe because apply is idempotent.
  const retryable = status === undefined || status === 429 || status >= 500;
  return {
    kind: "failed",
    message: status === 402 ? "Membership is required to apply." : getApiErrorMessage(error, "Could not submit this application."),
    retryable,
  };
}

const fieldClass =
  "w-full rounded-[12px] border border-[#D9D2E6] bg-white px-3 py-2.5 text-[14px] leading-5 text-[#0A1931] outline-none transition focus:border-[#5F4DB2] focus:shadow-[0_0_0_3px_rgba(95,77,178,.15)]";

/** One question's control: radios, checkboxes, a line or a paragraph. */
export function ScreeningQuestionInput({
  question,
  value,
  onChange,
  error,
  highlighted,
  autoFocus,
}: {
  question: CandidateScreeningQuestion;
  value: ScreeningAnswerValue | undefined;
  onChange: (value: ScreeningAnswerValue) => void;
  error?: string | null;
  highlighted?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : undefined;
  const legend = (
    <span className="text-[14px] font-semibold leading-5 text-[#0A1931]">
      {question.question}
      {question.mandatory ? (
        <span className="text-[#B42318]" aria-hidden="true"> *</span>
      ) : (
        <span className="font-normal text-[#5F6B80]"> (optional)</span>
      )}
      {highlighted ? (
        <span className="ml-2 rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-semibold text-[#9A5B00]">
          Updated
        </span>
      ) : null}
    </span>
  );

  let control;
  if (isChoiceOne(question) || isMultiple(question)) {
    const multiple = isMultiple(question);
    const selected = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    control = (
      <fieldset aria-describedby={describedBy} aria-required={question.mandatory} className="flex flex-col gap-2">
        <legend className="mb-2">{legend}</legend>
        {question.options.map((option, index) => (
          <label
            key={option}
            className="flex cursor-pointer items-center gap-2.5 rounded-[12px] border border-[#E7E1EF] bg-white px-3 py-2.5 text-[13px] text-[#26334B] transition hover:border-[#C9B9EC] has-[:checked]:border-[#5F4DB2] has-[:checked]:bg-[#F6F2FC]"
          >
            <input
              type={multiple ? "checkbox" : "radio"}
              name={id}
              value={option}
              autoFocus={autoFocus && index === 0}
              checked={selected.includes(option)}
              onChange={(event) => {
                if (!multiple) return onChange(option);
                const next = event.target.checked
                  ? [...selected, option]
                  : selected.filter((item) => item !== option);
                onChange(question.options.filter((item) => next.includes(item)));
              }}
              className="size-4 accent-[#5F4DB2]"
            />
            {option}
          </label>
        ))}
      </fieldset>
    );
  } else {
    const text = typeof value === "string" ? value : "";
    const limit = maxLength(question);
    const inputId = `${id}-input`;
    control = (
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId}>{legend}</label>
        {question.type === "LONG_ANSWER" ? (
          <textarea
            id={inputId}
            rows={5}
            maxLength={limit}
            value={text}
            autoFocus={autoFocus}
            aria-required={question.mandatory}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.target.value)}
            className={`${fieldClass} resize-y`}
          />
        ) : (
          <input
            id={inputId}
            type="text"
            inputMode={question.type === "NUMERIC" ? "decimal" : undefined}
            maxLength={limit}
            value={text}
            autoFocus={autoFocus}
            aria-required={question.mandatory}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.target.value)}
            className={fieldClass}
          />
        )}
        {question.type !== "NUMERIC" ? (
          <span className="self-end text-[11px] text-[#7C8596]">
            {text.length}/{limit}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {control}
      {error ? (
        <p id={errorId} role="alert" className="mt-1.5 text-[12px] font-medium text-[#B42318]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Every question at once, for the job page. Submit is refused here while a
 * required question is unanswered; the server checks the same rules again.
 */
export function ScreeningForm({
  screening,
  answers,
  onAnswersChange,
  highlight = [],
  serverProblems = {},
  notice,
  submitting,
  submitLabel = "Submit application",
  onSubmit,
  onCancel,
}: {
  screening: CandidateScreening;
  answers: ScreeningAnswers;
  onAnswersChange: (answers: ScreeningAnswers) => void;
  highlight?: string[];
  serverProblems?: Record<string, string>;
  notice?: string | null;
  submitting?: boolean;
  submitLabel?: string;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const [attempted, setAttempted] = useState(false);
  const problems = attempted ? screeningProblems(screening.questions, answers) : {};

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (Object.keys(screeningProblems(screening.questions, answers)).length === 0) onSubmit();
      }}
      className="flex flex-col gap-5"
    >
      {notice ? (
        <p role="status" className="rounded-[12px] bg-[#FFF4E5] px-3.5 py-3 text-[13px] leading-5 text-[#7A4A00]">
          {notice}
        </p>
      ) : null}
      {screening.questions.map((question, index) => {
        const problem = problems[question.id] ?? serverProblems[question.id];
        return (
          <ScreeningQuestionInput
            key={question.id}
            question={question}
            value={answers[question.id]}
            highlighted={highlight.includes(question.id)}
            autoFocus={index === 0}
            error={problem ? problemMessage(problem) : null}
            onChange={(value) => onAnswersChange({ ...answers, [question.id]: value })}
          />
        );
      })}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="rounded-full border border-[#D9D2E6] px-5 py-2.5 text-[14px] font-semibold text-[#3A4761] transition hover:bg-[#F6F2FC] disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-full bg-[#5F4DB2] px-5 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#4A3E8F] disabled:opacity-60"
        >
          {submitting ? "Submitting…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
