"use client";

/** Answer it as a student would. Nothing is recorded, and the answers are checked by the server. */

import { useState } from "react";
import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { type AssessmentPreview as Result, usePreviewAdminAssessmentMutation } from "@/store/api/admin-api";

import { INPUT_HEIGHT, inputClass } from "../shared/form";
import type { EditorQuestion } from "./assessment-form";
import { FormAlert, editorError } from "./course-parts";

function answerText(question: EditorQuestion, answer: string | string[]) {
  if (question.type === "NUMBER") return `${String(answer)}${question.unit ? ` ${question.unit}` : ""}`;
  const keys = Array.isArray(answer) ? answer : [answer];
  return keys.map((key) => question.options.find((option) => option.key === key)?.text ?? key).join(", ");
}

export function AssessmentPreview({ assessmentId, questions, onBack }: { assessmentId: string; questions: EditorQuestion[]; onBack: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, { isLoading }] = usePreviewAdminAssessmentMutation();

  function answer(key: string, value: string | string[]) {
    setResult(null);
    setAnswers((old) => ({ ...old, [key]: value }));
  }
  async function check() {
    setError(null);
    try {
      const given = Object.fromEntries(Object.entries(answers).filter(([, value]) => value.length > 0));
      setResult(await preview({ id: assessmentId, answers: given }).unwrap());
    } catch (failure) { setError(editorError(failure)); }
  }

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-[#f1effc] px-3 py-2.5 text-[12px] text-[#4539af]">This is how a student answers it. Nothing here is recorded.</p>
      {result ? (
        <p role="status" className={`rounded-lg px-3 py-2.5 text-[13px] font-semibold ${result.passed ? "bg-[#eef7f1] text-[#2f7b4b]" : "bg-[#fff7f6] text-[#a83d44]"}`}>
          {result.percent}% · {result.passed ? "This would pass" : "This would not pass"}
        </p>
      ) : null}
      {questions.map((question, index) => {
        const given = answers[question.key];
        const chosen = Array.isArray(given) ? given : given ? [given] : [];
        const review = result?.review.find((item) => item.question_key === question.key);
        const name = `preview-${question.key}`;
        return (
          <fieldset key={question.key} className="rounded-xl border border-[#e5e8ee] p-4">
            <legend className="sr-only">Question {index + 1}</legend>
            <p id={name} className="whitespace-pre-wrap break-words text-[13px] font-semibold text-[#172033]">{index + 1}. {question.prompt || "No question text yet"}</p>
            {question.type === "NUMBER" ? (
              <div className="mt-3 flex items-center gap-2">
                <input inputMode="decimal" aria-labelledby={name} value={typeof given === "string" ? given : ""} onChange={(event) => answer(question.key, event.target.value.trim())} className={inputClass(false, `${INPUT_HEIGHT} max-w-[180px]`)} />
                {question.unit ? <span className="text-[12px] text-[#5f6b80]">{question.unit}</span> : null}
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                {question.options.map((option) => (
                  <label key={option.key} className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[#344054]">
                    <input
                      type={question.type === "SINGLE" ? "radio" : "checkbox"}
                      name={name}
                      checked={chosen.includes(option.key)}
                      onChange={(event) => answer(question.key, question.type === "SINGLE" ? option.key : event.target.checked ? [...chosen, option.key] : chosen.filter((key) => key !== option.key))}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#5b4fcf]"
                    />
                    <span className="min-w-0 break-words">{option.text || "No text yet"}</span>
                  </label>
                ))}
              </div>
            )}
            {review ? (
              <div className={`mt-3 rounded-lg px-3 py-2 text-[12px] ${review.correct ? "bg-[#eef7f1] text-[#2f7b4b]" : "bg-[#fff7f6] text-[#8f2f36]"}`}>
                <p className="flex items-center gap-1.5 font-semibold">{review.correct ? <Check size={14} /> : <X size={14} />}{review.correct ? "Correct" : `Not correct. The answer is ${answerText(question, review.correct_answer)}`}</p>
                {review.reason ? <p className="mt-1 whitespace-pre-wrap break-words text-[#47566f]">{review.reason}</p> : null}
              </div>
            ) : null}
          </fieldset>
        );
      })}
      {error ? <FormAlert>{error}</FormAlert> : null}
      <div className="flex justify-between gap-2 border-t border-[#edf0f3] pt-4">
        <Button type="button" variant="secondary" onClick={onBack}>Back to editing</Button>
        <Button type="button" isLoading={isLoading} onClick={() => void check()}>Check answers</Button>
      </div>
    </div>
  );
}
