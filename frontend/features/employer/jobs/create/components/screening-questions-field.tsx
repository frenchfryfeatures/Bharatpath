"use client";

import { useState } from "react";

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";

import {
  QUESTION_TYPE_LABELS,
  optionsOf,
  type QuestionType,
  type ScreeningQuestion,
} from "@/features/jobs/job-details";

import { CheckboxRow, Field, FieldGrid, SelectInput, TextInput } from "./job-form-fields";
import { screeningQuestionError } from "../schemas/job.schema";

const MAX_QUESTIONS = 10;
const MAX_OPTIONS = 10;
const CHOICE = new Set<QuestionType>(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]);

/** Single choice draws radio buttons for the candidate, multiple choice
 * checkboxes, short text one line and long text a paragraph. */
const TYPE_HINTS: Record<QuestionType, string> = {
  YES_NO: "Candidates pick Yes or No.",
  SINGLE_CHOICE: "Candidates pick one option (radio buttons).",
  MULTIPLE_CHOICE: "Candidates tick any number of options (checkboxes).",
  SHORT_ANSWER: "One line of text, up to 300 characters.",
  LONG_ANSWER: "A paragraph, up to 3,000 characters.",
  NUMERIC: "A number.",
};

function newQuestion(): ScreeningQuestion {
  return {
    question: "",
    type: "SINGLE_CHOICE",
    options: ["", ""],
    mandatory: true,
    knockout: false,
    accepted_answers: [],
  };
}

/** Puts the cursor in a field that was just added, once React has drawn it
 * (a click's update is committed before a timer runs), so the next keystroke
 * goes there rather than into the field before it. */
function focusField(ariaLabel: string) {
  window.setTimeout(() => {
    document.querySelector<HTMLInputElement>(`input[aria-label="${ariaLabel}"]`)?.focus();
  }, 0);
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

const iconButton =
  "grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-[#e1e5ea] bg-white text-[#283247] transition hover:bg-[#f7f8fa] disabled:cursor-not-allowed disabled:opacity-40";

export function ScreeningQuestionsField({
  value,
  onChange,
  errors,
  disabled,
}: {
  value: ScreeningQuestion[];
  onChange: (questions: ScreeningQuestion[]) => void;
  errors: Partial<Record<string, string>>;
  disabled?: boolean;
}) {
  const update = (index: number, patch: Partial<ScreeningQuestion>) =>
    onChange(
      value.map((question, at) => (at === index ? { ...question, ...patch } : question)),
    );
  const questionErrors = value.map(screeningQuestionError);
  const firstIncompleteIndex = questionErrors.findIndex(Boolean);
  const [addAttempted, setAddAttempted] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {value.length === 0 ? (
        <p className="rounded-[10px] bg-[#f7f8fa] px-4 py-3.5 text-xs leading-[17px] text-[#687386]">
          No screening questions yet. Add up to {MAX_QUESTIONS} questions every applicant
          answers when they apply.
        </p>
      ) : null}

      {value.map((question, index) => {
        const label = `Question ${index + 1}`;
        const isChoice = CHOICE.has(question.type);
        const canKnockout = isChoice || question.type === "YES_NO";
        const answerChoices =
          question.type === "YES_NO"
            ? ["Yes", "No"]
            : question.options.map((option) => option.trim()).filter(Boolean);
        const setOptions = (options: string[]) =>
          update(index, {
            options,
            accepted_answers: question.accepted_answers.filter((answer) =>
              options.map((o) => o.trim()).includes(answer),
            ),
          });

        return (
          <div
            // An unsaved question has no id yet; its position is its key
            // until the server gives it one.
            key={question.id ?? `new-${index}`}
            className="rounded-[12px] border border-[#e1e5ea] bg-[#fbfcfd] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#283247]">{label}</span>
              {!disabled ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChange(move(value, index, index - 1))}
                    disabled={index === 0}
                    aria-label={`Move ${label.toLowerCase()} up`}
                    className={iconButton}
                  >
                    <ArrowUp size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(move(value, index, index + 1))}
                    disabled={index === value.length - 1}
                    aria-label={`Move ${label.toLowerCase()} down`}
                    className={iconButton}
                  >
                    <ArrowDown size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(value.filter((_, at) => at !== index))}
                    aria-label={`Remove ${label.toLowerCase()}`}
                    className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border border-[#efc8c4] bg-white text-[#b42318] transition hover:bg-[#fff4f2]"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>

            <FieldGrid>
              <Field label="Question" required wide error={errors[`screening.${index}`]}>
                <TextInput
                  value={question.question}
                  maxLength={300}
                  disabled={disabled}
                  invalid={Boolean(errors[`screening.${index}`])}
                  ariaLabel={`${label} text`}
                  placeholder="Are you comfortable working rotational shifts?"
                  onChange={(text) => update(index, { question: text })}
                />
              </Field>

              <Field label="Answer type" required hint={TYPE_HINTS[question.type]}>
                <SelectInput<QuestionType>
                  value={question.type}
                  options={optionsOf(QUESTION_TYPE_LABELS)}
                  disabled={disabled}
                  ariaLabel={`${label} answer type`}
                  onChange={(type) =>
                    update(index, {
                      type,
                      // A choice question starts with two empty options to fill.
                      options: CHOICE.has(type)
                        ? [...question.options, "", ""].slice(0, Math.max(2, question.options.length))
                        : [],
                      knockout: CHOICE.has(type) || type === "YES_NO" ? question.knockout : false,
                      accepted_answers: [],
                    })
                  }
                />
              </Field>

              <div className="flex flex-col justify-end">
                <CheckboxRow
                  label="Required"
                  hint={question.mandatory ? "Applicants must answer." : "Applicants may skip it."}
                  checked={question.mandatory}
                  disabled={disabled}
                  onChange={(mandatory) => update(index, { mandatory })}
                />
              </div>

              {isChoice ? (
                <Field label="Options" required wide hint="At least two, each different.">
                  <ol className="flex flex-col gap-2">
                    {question.options.map((option, at) => (
                      <li key={at} className="flex items-center gap-1.5">
                        <span className="w-5 shrink-0 text-right text-xs text-[#7b8493]">
                          {at + 1}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <TextInput
                            value={option}
                            maxLength={80}
                            disabled={disabled}
                            ariaLabel={`${label} option ${at + 1}`}
                            placeholder={`Option ${at + 1}`}
                            onChange={(text) =>
                              setOptions(question.options.map((o, i) => (i === at ? text : o)))
                            }
                          />
                        </div>
                        {!disabled ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setOptions(move(question.options, at, at - 1))}
                              disabled={at === 0}
                              aria-label={`Move ${label.toLowerCase()} option ${at + 1} up`}
                              className={iconButton}
                            >
                              <ArrowUp size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setOptions(move(question.options, at, at + 1))}
                              disabled={at === question.options.length - 1}
                              aria-label={`Move ${label.toLowerCase()} option ${at + 1} down`}
                              className={iconButton}
                            >
                              <ArrowDown size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOptions(question.options.filter((_, i) => i !== at))
                              }
                              disabled={question.options.length <= 2}
                              aria-label={`Remove ${label.toLowerCase()} option ${at + 1}`}
                              className={iconButton}
                            >
                              <X size={13} aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                  {!disabled && question.options.length < MAX_OPTIONS ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOptions([...question.options, ""]);
                        focusField(`${label} option ${question.options.length + 1}`);
                      }}
                      className="mt-2 inline-flex w-fit cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#5F4DB2] hover:underline"
                    >
                      <Plus size={13} aria-hidden="true" /> Add option
                    </button>
                  ) : null}
                </Field>
              ) : null}

              {canKnockout ? (
                <div className="sm:col-span-2">
                  <CheckboxRow
                    label="Flag answers that don't match"
                    hint="You'll see which applicants gave a different answer. Nobody is blocked from applying."
                    checked={question.knockout}
                    disabled={disabled}
                    onChange={(knockout) => update(index, { knockout, accepted_answers: [] })}
                  />
                </div>
              ) : null}

              {question.knockout && canKnockout ? (
                <Field label="Answers you're looking for" required wide>
                  <div className="flex flex-wrap gap-2">
                    {answerChoices.length === 0 ? (
                      <span className="text-xs text-[#7b8493]">Add options first.</span>
                    ) : null}
                    {answerChoices.map((answer) => {
                      const selected = question.accepted_answers.includes(answer);
                      return (
                        <button
                          key={answer}
                          type="button"
                          aria-pressed={selected}
                          disabled={disabled}
                          onClick={() =>
                            update(index, {
                              accepted_answers: selected
                                ? question.accepted_answers.filter((a) => a !== answer)
                                : [...question.accepted_answers, answer],
                            })
                          }
                          className={`cursor-pointer rounded-full px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed ${
                            selected
                              ? "bg-[#151b2b] text-white"
                              : "bg-[#f4f5f7] text-[#283247] hover:bg-[#e9ecf0]"
                          }`}
                        >
                          {answer}
                        </button>
                      );
                    })}
                  </div>
                </Field>
              ) : null}
            </FieldGrid>
          </div>
        );
      })}

      {!disabled && value.length < MAX_QUESTIONS ? (
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            aria-describedby={
              addAttempted && firstIncompleteIndex !== -1 ? "screening-add-requirement" : undefined
            }
            onClick={() => {
              if (firstIncompleteIndex !== -1) {
                setAddAttempted(true);
              } else {
                setAddAttempted(false);
                onChange([...value, newQuestion()]);
                focusField(`Question ${value.length + 1} text`);
              }
            }}
            className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa]"
          >
            <Plus size={15} aria-hidden="true" />
            Add screening question
          </button>
          {!value.some(item=>item.question.includes("driving licence")) && <button type="button" disabled={disabled||firstIncompleteIndex!==-1} className="text-left text-xs font-semibold text-[#5944AC] disabled:opacity-50" onClick={()=>onChange([...value,{...newQuestion(),type:"YES_NO",question:"Do you hold a valid driving licence for this role?",options:["Yes","No"],mandatory:false}])}>Add driving licence question for roles that require driving</button>}
          {addAttempted && firstIncompleteIndex !== -1 ? (
            <p id="screening-add-requirement" className="text-xs leading-[17px] text-[#b42318]">
              Complete question {firstIncompleteIndex + 1} before adding another:{" "}
              {questionErrors[firstIncompleteIndex]}
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="text-xs leading-[17px] text-[#7b8493]">
        Applicants answer these when they apply, on the website, in the app and in BharatPath
        Saathi. Answers already received keep the wording they were given, even if you edit the
        questions later.
      </p>
    </div>
  );
}
