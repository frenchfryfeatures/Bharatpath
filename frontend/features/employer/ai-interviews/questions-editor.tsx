"use client";

import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { SIGNUP_LOCALES } from "@/features/student/onboarding/constants";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useSaveInterviewQuestionsMutation } from "@/store/employer/ai-interviews";

import {
  addQuestion,
  canAdd,
  MAX_IDEAS,
  mixLine,
  moveQuestion,
  questionProblems,
  sameQuestions,
} from "./rules";
import type { EmployerQuestion } from "./types";

interface QuestionsEditorProps {
  jobId: string;
  questions: EmployerQuestion[];
  language: string;
  total: number;
  maxPriority: number;
  readOnly: boolean;
}

const ICON_BUTTON =
  "grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[#4f5969] transition-colors hover:bg-[#eef1f5] disabled:cursor-default disabled:text-[#c5c9d0] disabled:hover:bg-transparent";

/** The employer's own questions, in the order they are asked. */
export function QuestionsEditor({
  jobId,
  questions: saved,
  language: savedLanguage,
  total,
  maxPriority,
  readOnly,
}: Readonly<QuestionsEditorProps>) {
  const [questions, setQuestions] = useState(saved);
  const [language, setLanguage] = useState(savedLanguage);
  const [problems, setProblems] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [save, { isLoading: saving }] = useSaveInterviewQuestionsMutation();
  const id = useId();

  if (readOnly) return <QuestionList questions={saved} total={total} />;

  const changed = !sameQuestions(questions, saved) || language !== savedLanguage;
  const full = !canAdd(questions, true, maxPriority) && !canAdd(questions, false, maxPriority);

  const change = (next: EmployerQuestion[]) => {
    setQuestions(next);
    // The marks are by place in the list, so any change makes them stale.
    setProblems({});
    setError(null);
  };
  const patch = (index: number, part: Partial<EmployerQuestion>) =>
    change(questions.map((question, at) => (at === index ? { ...question, ...part } : question)));

  const submit = async () => {
    setError(null);
    try {
      await save({ jobId, questions, language }).unwrap();
    } catch (reason) {
      setProblems(questionProblems(reason));
      setError(getApiErrorMessage(reason, "The questions could not be saved. They are still here."));
    }
  };

  return (
    <div>
      <p className="text-[13px] leading-[19px] text-[#4f5969]">{mixLine(questions, total)}</p>

      {questions.length > 0 ? (
        <ol className="mt-3 flex flex-col gap-3">
          {questions.map((question, index) => {
            const problem = problems[index];
            const problemId = `${id}-problem-${index}`;
            const switchable =
              question.priority || canAdd(questions, true, maxPriority);
            return (
              <li key={index} className="rounded-[12px] border border-[#e1e5ea] bg-[#fbfcfd] p-3">
                <textarea
                  aria-label={`Question ${index + 1}`}
                  aria-invalid={Boolean(problem)}
                  aria-describedby={problem ? problemId : undefined}
                  value={question.text}
                  rows={2}
                  maxLength={400}
                  disabled={saving}
                  placeholder="For example: How would you handle a customer who says their bill is wrong?"
                  onChange={(event) => patch(index, { text: event.target.value })}
                  className={`w-full resize-y rounded-[8px] border bg-white px-3 py-2 text-[13px] leading-[19px] text-[#151b2b] outline-none placeholder:text-[#98a1b0] focus:border-[#3566b8] ${
                    problem ? "border-[#cf4c54]" : "border-[#dfe3e9]"
                  }`}
                />
                {problem ? (
                  <p id={problemId} className="mt-1.5 text-[12px] leading-[17px] text-[#9f2f36]">
                    {problem}
                  </p>
                ) : null}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[#283247]">
                    <input
                      type="checkbox"
                      checked={question.priority}
                      disabled={saving || !switchable}
                      onChange={(event) => patch(index, { priority: event.target.checked })}
                      className="h-4 w-4 accent-[#3566b8]"
                    />
                    Priority: always ask this
                  </label>
                  <div className="flex">
                    <button
                      type="button"
                      aria-label={`Move question ${index + 1} up`}
                      disabled={saving || index === 0}
                      onClick={() => change(moveQuestion(questions, index, -1))}
                      className={ICON_BUTTON}
                    >
                      <ChevronUp size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move question ${index + 1} down`}
                      disabled={saving || index === questions.length - 1}
                      onClick={() => change(moveQuestion(questions, index, 1))}
                      className={ICON_BUTTON}
                    >
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove question ${index + 1}`}
                      disabled={saving}
                      onClick={() => change(questions.filter((_, at) => at !== index))}
                      className={ICON_BUTTON}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          disabled={saving || full}
          icon={<Plus size={15} aria-hidden="true" />}
          onClick={() => change(addQuestion(questions, maxPriority))}
        >
          Add a question
        </Button>
        <label className="flex items-center gap-2 text-[12px] font-medium text-[#4f5969]">
          Interview language
          <select
            value={language}
            disabled={saving}
            onChange={(event) => setLanguage(event.target.value)}
            className="h-9 cursor-pointer rounded-[8px] border border-[#dfe2e8] bg-white px-2 text-[13px] text-[#151b2b]"
          >
            {SIGNUP_LOCALES.map((locale) => (
              <option key={locale.code} value={locale.code}>
                {locale.english}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 text-[12px] leading-[17px] text-[#687386]">
        {full
          ? `That is the most there can be: ${maxPriority} Priority questions and ${MAX_IDEAS} ideas.`
          : "Without Priority, a question is only an idea the AI may use. Applicants who have already started keep the questions they started with."}
      </p>

      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] bg-[#fff0f0] px-3.5 py-3 text-[13px] text-[#9f2f36]">
          {error}
        </p>
      ) : null}
      {changed ? (
        <div className="mt-4 flex gap-2">
          <Button variant="dark" isLoading={saving} onClick={() => void submit()}>
            Save questions
          </Button>
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              change(saved);
              setLanguage(savedLanguage);
            }}
          >
            Undo changes
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function QuestionList({ questions, total }: Readonly<{ questions: EmployerQuestion[]; total: number }>) {
  return (
    <div>
      <p className="text-[13px] leading-[19px] text-[#4f5969]">{mixLine(questions, total)}</p>
      <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-[13px] leading-[19px] text-[#151b2b]">
        {questions.map((question, index) => (
          <li key={index}>
            {question.text}{" "}
            <span className="text-[12px] text-[#687386]">{question.priority ? "(Priority)" : "(An idea)"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
