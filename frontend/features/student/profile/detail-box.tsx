"use client";

/** One answer of the profile that is not part of a job or a study, with its name and what is wrong with it. */
import { useState, type ReactNode } from "react";
import { X } from "lucide-react";

import { AppSelect } from "@/components/ui/app-select";
import { CityCombobox } from "@/components/ui/city-combobox";
import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { Hint, SELECT, selectClass } from "@/features/student/career/entry-parts";
import { fieldBorder, fieldClass } from "@/features/student/onboarding/components/ui";
import { formatSalaryDisplay, formatSalaryInput, salaryCaretPosition } from "@/lib/career/salaryInput";
import { isProfileSalary } from "../salary";
import type { CareerDetails, CareerField } from "./career-api";
import { parseConversationAnswer } from "./conversation-validation";

const MOST_CITIES = 5;
interface Tied { id: string; invalid: boolean; describedBy?: string; required: boolean }

/** A star when it must be filled, and "Required" until it is. `plain`: never asked for, and always answered. */
export function NamedBox({ name, label, required = false, needed = false, plain = false, hint, error, group = false, children }: {
  name: string; label: string; required?: boolean; needed?: boolean; plain?: boolean; hint?: string; error?: string;
  /** Several controls under one name. */
  group?: boolean;
  children: (tied: Tied) => ReactNode;
}) {
  const id = `profile-box-${name}`;
  const describedBy = [hint && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const words = <>
    {label}
    {required ? <span aria-hidden="true" className="text-[#993A22]"> *</span> : !plain && <span className="font-normal text-[#5F6B80]"> (optional)</span>}
  </>;
  const className = "min-w-0 text-[13px] font-semibold text-[#0A1931]";
  return (
    <div data-career-field={name} role={group ? "group" : undefined} aria-labelledby={group ? `${id}-label` : undefined} aria-describedby={group ? describedBy : undefined} className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        {group ? <span id={`${id}-label`} className={className}>{words}</span> : <label htmlFor={id} className={className}>{words}</label>}
        {needed && <span className="shrink-0 text-[12px] font-medium leading-4 text-[#7A5C0E]">Required</span>}
      </div>
      {children({ id, invalid: Boolean(error), describedBy, required })}
      {hint && <Hint id={`${id}-help`}>{hint}</Hint>}
      {error && <p id={`${id}-error`} role="alert" className="m-0 text-[13px] font-medium leading-5 text-[#993A22]">{error}</p>}
    </div>
  );
}

export function DetailBox({ field, label, details, text, required, needed, error, onChange }: {
  field: CareerField; label: string; details: CareerDetails;
  /** What was typed, where it is not what is kept: a salary in words, a list with its commas. */
  text?: string;
  required: boolean; needed: boolean; error?: string;
  onChange: (value: CareerDetails[string], text?: string) => void;
}) {
  // Half of an amount is a different amount, so it is read once they leave the box.
  const [typing, setTyping] = useState(false);
  const value = details[field.key];
  const currency = details[`${field.key}_currency`];
  const salary = isProfileSalary(field.key);
  const read = salary && !typing ? parseConversationAnswer(field, text ?? String(value ?? ""), false, details) : undefined;
  const hint = field.key === "phone" ? "Select your country code, then enter your mobile number."
    : read?.value != null ? formatSalaryDisplay(Number(read.value), currency)
      : field.key === "gender" ? "Gender does not affect your Bharatpath Score." : undefined;
  return (
    <NamedBox name={field.key} label={label} required={required} needed={needed} plain={field.key.endsWith("_salary_currency")} hint={hint} error={error || read?.error} group={field.type === "select"}>
      {({ id, invalid, describedBy }) => {
        const box = { id, "aria-required": required || undefined, "aria-invalid": invalid || undefined, "aria-describedby": describedBy, className: `${fieldClass} ${fieldBorder(invalid)}` };
        if (field.type === "select") return <Choices id={id} field={field} label={label} value={String(value ?? "")} invalid={invalid} onChange={onChange} />;
        if (field.key === "phone") {
          return <PhoneNumberInput id={id} variant="student" value={String(value ?? "")} onChange={(next) => onChange(next)} ariaLabel={label} ariaInvalid={invalid} ariaDescribedBy={describedBy} inputClassName={fieldClass} />;
        }
        if (field.key === "current_city") {
          return <CityCombobox dropdown id={id} value={String(value ?? "")} placeholder="Select your city" invalid={invalid} describedBy={describedBy} inputClassName={box.className} onChange={(next) => onChange(next)} />;
        }
        if (field.key === "preferred_locations") return <Cities id={id} value={Array.isArray(value) ? value : []} invalid={invalid} describedBy={describedBy} onChange={onChange} />;
        if (salary) {
          return (
            <input {...box} type="text" autoComplete="off" maxLength={40} value={formatSalaryInput(text ?? value, currency)}
              placeholder={currency === "USD" ? "For example, 75,000" : "For example, 12 LPA or 12,00,000"} onBlur={() => setTyping(false)}
              onChange={({ currentTarget: input }) => {
                const raw = input.value;
                const caret = salaryCaretPosition(raw, formatSalaryInput(raw, currency), input.selectionStart ?? raw.length);
                setTyping(true);
                onChange(parseConversationAnswer(field, raw, false, details).value ?? null, raw);
                requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(caret, caret); });
              }} />
          );
        }
        if (field.type === "list") {
          return <input {...box} type="text" value={text ?? (Array.isArray(value) ? value.join(", ") : "")} placeholder="Separate with commas"
            onChange={(event) => onChange(event.target.value.split(",").map((part) => part.trim()).filter(Boolean), event.target.value)} />;
        }
        return <input {...box} type="text" inputMode={field.type === "number" ? "numeric" : undefined} value={String(value ?? "")} placeholder={label}
          onChange={({ target: { value: raw } }) => onChange(field.type === "number" ? (raw ? Number(raw) : null) : raw)} />;
      }}
    </NamedBox>
  );
}

/** Pressing the chosen one takes the choice back, as in the app. A long list opens instead. */
function Choices({ id, field, label, value, invalid, onChange }: { id: string; field: CareerField; label: string; value: string; invalid: boolean; onChange: (value: string) => void }) {
  if (field.options.length > 6) {
    return <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={value} options={[{ value: "", label: "Select" }, ...field.options]} ariaLabel={label} ariaInvalid={invalid} onChange={onChange} />;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {field.options.map((option) => {
        const chosen = option.value === value;
        return (
          <button key={option.value} type="button" aria-pressed={chosen} onClick={() => onChange(chosen ? "" : option.value)}
            className={`min-h-11 cursor-pointer rounded-[10px] border-[1.5px] px-3.5 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none ${chosen ? "border-[#5F4DB2] bg-[#F1EAF7] text-[#4A3E8F]" : `${invalid ? "border-[#993A22]" : "border-[#E7E0D4]"} bg-white text-[#3A4761] hover:border-[#C9BEEB]`}`}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Cities({ id, value, invalid, describedBy, onChange }: { id: string; value: string[]; invalid: boolean; describedBy?: string; onChange: (value: string[]) => void }) {
  const [typed, setTyped] = useState("");
  const add = (name = typed) => {
    const city = name.trim().replace(/\s+/g, " ");
    setTyped("");
    if (city && value.length < MOST_CITIES && !value.some((each) => each.toLowerCase() === city.toLowerCase())) onChange([...value, city]);
  };
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Preferred work locations">
          {value.map((city) => (
            <li key={city} className="flex max-w-full items-center gap-1 rounded-full border border-[#D6C9F0] bg-[#F1EAF7] py-1 pl-3 pr-1 text-[13px] font-medium text-[#4A3E8F]">
              <span className="min-w-0 break-words">{city}</span>
              <button type="button" aria-label={`Remove ${city}`} onClick={() => onChange(value.filter((each) => each !== city))}
                className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-[#E2D6F5] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < MOST_CITIES
        ? <CityCombobox dropdown id={id} value={typed} chosen={value} placeholder="Select preferred Indian cities" invalid={invalid} describedBy={describedBy} maxLength={100}
          inputClassName={`${fieldClass} ${fieldBorder(invalid)}`} onChange={setTyped} onSelectCity={(city) => add(city.label)} onEnter={() => add()} onBlur={() => add()} />
        : <Hint>{`You can choose up to ${MOST_CITIES}.`}</Hint>}
    </div>
  );
}
