"use client";

/** One question of an assessment: its text, its answer, and the reason shown with the result. */

import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";

import { SelectDropdown } from "@/components/ui/select-dropdown";
import type { MarksMode } from "@/store/api/admin-api";

import { FormField, INPUT_HEIGHT, inputClass } from "../shared/form";
import { type EditorQuestion, MAX_OPTIONS, type QuestionType, addOption, changeType, issues, removeOption, setCorrect } from "./assessment-form";

const TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: "SINGLE", label: "One answer (radio)" },
  { value: "MULTI", label: "Several answers (checkbox)" },
  { value: "NUMBER", label: "A number" },
];

const iconButton = "grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[#687182] hover:bg-[#f0f2f5] disabled:cursor-not-allowed disabled:opacity-35";

export function QuestionEditor({ question, index, count, mode, onChange, onMove, onRemove }: {
  question: EditorQuestion;
  index: number;
  count: number;
  mode: MarksMode;
  onChange: (question: EditorQuestion) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const id = `question-${question.key}`;
  const number = index + 1;
  const set = (patch: Partial<EditorQuestion>) => onChange({ ...question, ...patch });
  const unfinished = issues([question], mode).length > 0;

  return (
    <fieldset className="rounded-xl border border-[#e5e8ee] bg-white">
      <legend className="sr-only">Question {number}</legend>
      <div className="flex items-center gap-2 border-b border-[#edf0f3] px-4 py-2.5">
        <span className="text-[12px] font-semibold text-[#172033]">Question {number}</span>
        {unfinished ? <span className="rounded-full bg-[#fdf4e3] px-2 py-0.5 text-[10px] font-semibold text-[#8a5a12]">Not finished</span> : null}
        <div className="ml-auto flex items-center">
          <button type="button" className={iconButton} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move question ${number} up`}><ArrowUp size={15} /></button>
          <button type="button" className={iconButton} disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move question ${number} down`}><ArrowDown size={15} /></button>
          <button type="button" className={`${iconButton} hover:text-[#a83d44]`} onClick={onRemove} aria-label={`Remove question ${number}`}><Trash2 size={15} /></button>
        </div>
      </div>
      <div className="space-y-4 p-4">
        <FormField id={`${id}-prompt`} label="Question">
          <textarea id={`${id}-prompt`} rows={2} maxLength={2000} value={question.prompt} onChange={(event) => set({ prompt: event.target.value })} placeholder="What should the student answer?" className={inputClass(false, "min-h-[64px] resize-y py-2.5")} />
        </FormField>
        <div className={`grid gap-3 ${mode === "MANUAL" ? "sm:grid-cols-[1fr_96px]" : ""}`}>
          <FormField id={`${id}-type`} label="Answer type">
            <SelectDropdown id={`${id}-type`} ariaLabel={`Answer type for question ${number}`} options={TYPES} value={question.type} onChange={(type) => onChange(changeType(question, type as QuestionType))} />
          </FormField>
          {mode === "MANUAL" ? (
            <FormField id={`${id}-marks`} label="Marks">
              <input id={`${id}-marks`} inputMode="numeric" maxLength={3} value={question.marks ?? ""} onChange={(event) => { const digits = event.target.value.replace(/\D/g, ""); set({ marks: digits ? Number(digits) : null }); }} placeholder="1" className={inputClass(false, INPUT_HEIGHT)} />
            </FormField>
          ) : null}
        </div>
        {question.type === "NUMBER" ? <NumberAnswer id={id} question={question} set={set} /> : <Options id={id} number={number} question={question} onChange={onChange} />}
        <FormField id={`${id}-reason`} label="Reason (optional)" hint="Shown with the correct answer when the student reviews the result.">
          <textarea id={`${id}-reason`} rows={2} maxLength={1000} value={question.reason} onChange={(event) => set({ reason: event.target.value })} placeholder="Why this is the right answer" className={inputClass(false, "min-h-[56px] resize-y py-2.5")} />
        </FormField>
      </div>
    </fieldset>
  );
}

function Options({ id, number, question, onChange }: { id: string; number: number; question: EditorQuestion; onChange: (question: EditorQuestion) => void }) {
  const single = question.type === "SINGLE";
  return (
    <div>
      <p id={`${id}-options`} className="mb-1.5 text-[12px] font-semibold text-[#344054]">
        Options <span className="font-normal text-[#7b8494]">· {single ? "select the correct one" : "tick every correct one"}</span>
      </p>
      <div role={single ? "radiogroup" : "group"} aria-labelledby={`${id}-options`} className="space-y-2">
        {question.options.map((option, at) => (
          <div key={option.key} className="flex items-center gap-2">
            <input
              type={single ? "radio" : "checkbox"}
              name={`${id}-correct`}
              checked={question.correct.includes(option.key)}
              onChange={(event) => onChange(setCorrect(question, option.key, event.target.checked))}
              aria-label={`Option ${at + 1} of question ${number} is correct`}
              className="h-4 w-4 shrink-0 cursor-pointer accent-[#2f7b4b]"
            />
            <input
              value={option.text}
              maxLength={500}
              aria-label={`Text of option ${at + 1}, question ${number}`}
              placeholder={`Option ${at + 1}`}
              onChange={(event) => onChange({ ...question, options: question.options.map((item) => (item.key === option.key ? { ...item, text: event.target.value } : item)) })}
              className={inputClass(false, "h-9")}
            />
            <button type="button" className={iconButton} disabled={question.options.length <= 2} onClick={() => onChange(removeOption(question, option.key))} aria-label={`Remove option ${at + 1} of question ${number}`}><X size={15} /></button>
          </div>
        ))}
      </div>
      {question.options.length < MAX_OPTIONS ? (
        <button type="button" onClick={() => onChange(addOption(question))} className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[12px] font-semibold text-[#315c9f] hover:underline"><Plus size={14} /> Add option</button>
      ) : null}
    </div>
  );
}

function NumberAnswer({ id, question, set }: { id: string; question: EditorQuestion; set: (patch: Partial<EditorQuestion>) => void }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-value`} label="Correct number">
          <input id={`${id}-value`} inputMode="decimal" maxLength={40} value={question.value} onChange={(event) => set({ value: event.target.value })} placeholder="12.5" className={inputClass(false, INPUT_HEIGHT)} />
        </FormField>
        <FormField id={`${id}-unit`} label="Unit (optional)">
          <input id={`${id}-unit`} maxLength={20} value={question.unit} onChange={(event) => set({ unit: event.target.value })} placeholder="kg" className={inputClass(false, INPUT_HEIGHT)} />
        </FormField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-tolerance`} label="Allowed difference" hint="Leave empty to accept only the exact number.">
          <input id={`${id}-tolerance`} inputMode="decimal" maxLength={40} value={question.tolerance} onChange={(event) => set({ tolerance: event.target.value })} placeholder="0" className={inputClass(false, INPUT_HEIGHT)} />
        </FormField>
        <FormField id={`${id}-kind`} label="Difference is">
          <SelectDropdown
            id={`${id}-kind`}
            ariaLabel="How the allowed difference is measured"
            options={[{ value: "ABSOLUTE", label: "In the same unit" }, { value: "PERCENT", label: "A percentage" }]}
            value={question.toleranceKind}
            onChange={(kind) => set({ toleranceKind: kind as EditorQuestion["toleranceKind"] })}
          />
        </FormField>
      </div>
    </div>
  );
}
