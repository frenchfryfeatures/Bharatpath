"use client";

import { CircleCheck, CircleX } from "lucide-react";

import { MeterBar } from "@/features/student/components";
import type { AttemptQuestions, AttemptResult } from "@/store/student/learning.api";

import { answerText, attemptsLabel, type DraftAnswers, isAnswered } from "./assessment-answers";
import { AssessmentDialog, dialogPrimary, dialogSecondary } from "./assessment-dialog";
import { AssessmentWait } from "./assessment-wait";

/** How an attempt went. The right answers are shown only when the server sends them. */
export function AssessmentResult({ open, instead, title, passPercent, attempt, draft, result, retrying, onRetry, onClose }: {
  open: boolean;
  instead: boolean;
  title: string;
  passPercent: number;
  attempt: AttemptQuestions;
  draft: DraftAnswers;
  result: AttemptResult;
  retrying: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const canRetry = !result.passed && result.attempts_left > 0;
  const reviewed = result.review?.flatMap((item) => {
    const index = attempt.questions.findIndex((question) => question.key === item.question_key);
    return index < 0 ? [] : [{ ...item, index, question: attempt.questions[index] }];
  });

  return (
    <AssessmentDialog
      open={open}
      instead={instead}
      title={title}
      subtitle={`Attempt ${attempt.number} · ${passPercent}% to pass`}
      busy={retrying}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-end">
          {canRetry ? <button type="button" className={dialogSecondary} disabled={retrying} onClick={onRetry}>{retrying ? "Opening…" : "Try again"}</button> : null}
          <button type="button" className={dialogPrimary} disabled={retrying} onClick={onClose}>Back to course</button>
        </div>
      }
    >
      <section role="status" className={`rounded-[18px] p-5 ${result.passed ? "bg-[#F0F8F3]" : "bg-[#FBF5E6]"}`}>
        <p className={`flex items-center gap-2 text-[14px] font-bold ${result.passed ? "text-[#1F6B45]" : "text-[#7A5C0E]"}`}>
          {result.passed ? <CircleCheck size={18} /> : <CircleX size={18} />} {result.passed ? "Passed" : "Not passed"}
        </p>
        <p className="mt-2 text-[34px] font-semibold leading-10 tracking-[-0.03em] text-[#0A1931]">{result.percent}%</p>
        <div className="mt-3"><MeterBar value={result.percent} height={7} /></div>
        {result.course_completed ? (
          <p className="mt-4 text-[13px] leading-5 text-[#1F6B45]"><strong className="font-bold">Course completed.</strong> Your learning achievement has been recorded.</p>
        ) : null}
        {!result.passed ? (
          <p className="mt-4 text-[13px] leading-5 text-[#3A4761]">
            {canRetry ? attemptsLabel(result.attempts_left) : result.available_at ? <>You can try again <AssessmentWait until={result.available_at} /></> : attemptsLabel(0)}. You can keep watching the course meanwhile.
          </p>
        ) : null}
      </section>

      {reviewed?.length ? (
        <section className="mt-6">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#5F6B80]">Your answers</h3>
          <ol className="mt-3 space-y-3">
            {reviewed.map((item) => (
              <li key={item.question_key} className="rounded-[18px] border border-[#E7E0D4] p-4">
                <p className="whitespace-pre-line break-words text-[14px] font-semibold leading-6 text-[#0A1931]">{item.index + 1}. {item.question.prompt}</p>
                <p className={`mt-2 flex items-start gap-2 text-[13px] leading-5 ${item.correct ? "text-[#1F6B45]" : "text-[#993A22]"}`}>
                  {item.correct ? <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <CircleX size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 break-words"><strong className="font-bold">{item.correct ? "Correct" : "Not correct"}.</strong> {isAnswered(item.question, draft[item.question_key]) ? `You answered: ${answerText(item.question, draft[item.question_key])}` : "You left this one out."}</span>
                </p>
                {item.correct ? null : <p className="mt-1.5 break-words pl-6 text-[13px] leading-5 text-[#0A1931]">Correct answer: <strong className="font-semibold">{answerText(item.question, item.correct_answer)}</strong></p>}
                {item.reason ? <p className="mt-1.5 whitespace-pre-line break-words pl-6 text-[13px] leading-5 text-[#5F6B80]">{item.reason}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </AssessmentDialog>
  );
}
