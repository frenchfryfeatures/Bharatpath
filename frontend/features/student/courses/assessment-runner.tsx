"use client";

import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";

import { ConfirmModal } from "@/components/ui/confirm-modal";
import { StudentErrorState } from "@/features/student/components";
import { fieldBorder, fieldClass } from "@/features/student/onboarding/components/ui";
import type { AssessmentQuestion, AttemptQuestions } from "@/store/student/learning.api";

import { type AnswerValue, type DraftAnswers, toggleChoice, unansweredKeys } from "./assessment-answers";
import { AssessmentDialog, dialogPrimary } from "./assessment-dialog";

/** Something wrong with what was sent: one question's answer, or the sending itself. */
export type AnswerProblem = { questionKey: string | null; message: string; error: unknown };

const questionId = (attemptId: string, key: string) => `assessment-${attemptId}-${key}`;

/** The questions of one attempt. It never knows which answer is right. */
export function AssessmentRunner({ open, instead, title, passPercent, attempt, draft, problem, submitting, onDraft, onSubmit, onClose }: {
  open: boolean;
  instead: boolean;
  title: string;
  passPercent: number;
  attempt: AttemptQuestions;
  draft: DraftAnswers;
  problem: AnswerProblem | null;
  submitting: boolean;
  onDraft: (draft: DraftAnswers) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const { questions } = attempt;
  const unanswered = unansweredKeys(questions, draft);
  // Marks are worth saying only when questions differ in them.
  const marksDiffer = questions.some((question) => question.marks !== questions[0].marks);

  const show = (key: string) => document.getElementById(questionId(attempt.attempt_id, key))?.scrollIntoView({ block: "center", behavior: "smooth" });
  const problemKey = problem?.questionKey;
  useEffect(() => {
    if (problemKey) document.getElementById(questionId(attempt.attempt_id, problemKey))?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [attempt.attempt_id, problemKey]);

  return (
    <AssessmentDialog
      open={open}
      instead={instead}
      title={title}
      subtitle={`Attempt ${attempt.number} · ${passPercent}% to pass`}
      busy={submitting}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-[#5F6B80]" aria-live="polite">{questions.length - unanswered.length} of {questions.length} answered</p>
          <button type="button" className={dialogPrimary} disabled={submitting} onClick={() => (unanswered.length ? setAsking(true) : onSubmit())}>
            {submitting ? "Submitting…" : "Submit answers"}
          </button>
        </div>
      }
    >
      <ol className="space-y-4">
        {questions.map((question, index) => (
          <li key={question.key} id={questionId(attempt.attempt_id, question.key)}>
            <QuestionCard
              question={question}
              name={questionId(attempt.attempt_id, question.key)}
              number={index + 1}
              showMarks={marksDiffer}
              value={draft[question.key]}
              disabled={submitting}
              error={problem?.questionKey === question.key ? problem.message : missing.includes(question.key) && unanswered.includes(question.key) ? "Not answered yet" : null}
              onChange={(value) => onDraft({ ...draft, [question.key]: value })}
            />
          </li>
        ))}
      </ol>
      {problem && !questions.some((question) => question.key === problem.questionKey) ? (
        <StudentErrorState variant="inline" error={problem.error} message={problem.message} className="mt-4" />
      ) : null}

      <ConfirmModal
        open={asking}
        variant="student"
        icon={<ClipboardCheck size={19} />}
        title={`${unanswered.length} unanswered, submit anyway?`}
        description={`A question left out counts as wrong. This uses one of your attempts.`}
        cancelLabel="Go back"
        confirmLabel="Submit anyway"
        onClose={() => {
          setAsking(false);
          setMissing(unanswered);
          if (unanswered[0]) show(unanswered[0]);
        }}
        onConfirm={() => {
          setAsking(false);
          onSubmit();
        }}
      />
    </AssessmentDialog>
  );
}

function QuestionCard({ question, name, number, showMarks, value, disabled, error, onChange }: {
  question: AssessmentQuestion;
  name: string;
  number: number;
  showMarks: boolean;
  value: AnswerValue | undefined;
  disabled: boolean;
  error: string | null;
  onChange: (value: AnswerValue) => void;
}) {
  const errorId = `${name}-error`;
  const hintId = `${name}-hint`;
  const hint = question.type === "MULTI" ? "Select all that apply" : question.type === "NUMBER" ? "Type a number" : "Choose one";
  const described = error ? `${hintId} ${errorId}` : hintId;

  return (
    <fieldset disabled={disabled} aria-describedby={described} className={`min-w-0 rounded-[18px] border p-4 sm:p-5 ${error ? "border-[#D98E78] bg-[#FFFBF9]" : "border-[#E7E0D4] bg-white"}`}>
      <legend className="float-left mb-1 w-full whitespace-pre-line break-words text-[15px] font-semibold leading-6 text-[#0A1931]">{number}. {question.prompt}</legend>
      <p id={hintId} className="clear-both text-[12px] leading-5 text-[#5F6B80]">{hint}{showMarks ? ` · ${question.marks} ${question.marks === 1 ? "mark" : "marks"}` : ""}</p>
      {question.type === "NUMBER" ? (
        <div className="mt-3 flex items-center gap-3">
          {/* Sent as typed: the server reads the number, so nothing here corrects it. */}
          <input
            // No numeric keypad: an iPhone's has no minus key, and an answer can be below zero.
            type="text"
            autoComplete="off"
            maxLength={40}
            aria-label={`Answer to question ${number}${question.unit ? `, in ${question.unit}` : ""}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={described}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value)}
            className={`${fieldClass} ${fieldBorder(!!error)} max-w-[220px]`}
          />
          {question.unit ? <span className="min-w-0 break-words text-[14px] font-medium text-[#3A4761]">{question.unit}</span> : null}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {question.options.map((option) => {
            const chosen = Array.isArray(value) ? value.includes(option.key) : value === option.key;
            return (
              <label key={option.key} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-[14px] border px-4 py-3 text-[14px] leading-6 transition ${chosen ? "border-[#5F4DB2] bg-[#F7F3FF] text-[#0A1931]" : "border-[#ECE7DE] bg-white text-[#3A4761] hover:border-[#CFC3EB]"}`}>
                <input
                  type={question.type === "MULTI" ? "checkbox" : "radio"}
                  name={name}
                  checked={chosen}
                  onChange={() => onChange(toggleChoice(question, value, option.key))}
                  className="mt-1 size-4 shrink-0 cursor-pointer accent-[#5F4DB2]"
                />
                <span className="min-w-0 break-words">{option.text}</span>
              </label>
            );
          })}
        </div>
      )}
      {error ? <p id={errorId} role="alert" className="mt-3 text-[12px] font-semibold leading-5 text-[#993A22]">{error}</p> : null}
    </fieldset>
  );
}
