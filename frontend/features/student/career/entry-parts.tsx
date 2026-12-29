"use client";

/**
 * The boxes and buttons every list of a career is made of: jobs, internships,
 * projects, studies and the lists under "More". Used by the quick screens,
 * Check your details, the resume builder and Profile details.
 */
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { ArrowLeftRight, ChevronDown, Plus, Trash2 } from "lucide-react";

import { CityCombobox } from "@/components/ui/city-combobox";
import { MonthYearSelect } from "@/components/ui/month-year-select";
import { Segmented } from "@/components/ui/segmented";
import { Field, fieldBorder, fieldClass, selectFieldClass } from "@/features/student/onboarding/components/ui";
import { MAX_LINES } from "@/lib/career/quickResume";

/** Two short boxes side by side once there is room. */
export const PAIR = "grid min-w-0 gap-4 sm:grid-cols-2";
const LINK = "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]";
/** What every list to choose from here is given. */
export const SELECT = { variant: "student", menuPlacement: "auto", portal: true } as const;
export const selectClass = (invalid = false) => `${selectFieldClass} ${invalid ? "[&>button]:!border-[#993A22]" : ""}`;
export const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/**
 * What a draft changed on the saved resume, for the page that shows it (the
 * resume builder). `index`: the entry's place in the draft's own list, or null
 * for the list itself. `key`: the answer, "" for the entry or the list as a
 * whole, "order" for the order of a list. Jobs and internships are one list,
 * "Experience". Answers null, not an empty element, where nothing changed.
 */
export interface ChangePlace { section: string; index: number | null; key: string }
export type RenderChange = (place: ChangePlace) => ReactNode;
/** What changed on these answers of one entry, ready to draw. */
export function changesOf(render: RenderChange | undefined, section: string, index: number | null, keys: readonly string[]): ReactNode[] {
  return render ? keys.flatMap((key) => { const change = render({ section, index, key }); return change ? [<div key={key || "whole"}>{change}</div>] : []; }) : [];
}

/** Puts the cursor in one box of the entry that is open, by its key in `entryFields.ts`, and brings it into view. */
export function focusField(key: string, within: ParentNode = document): boolean {
  const place = within.querySelector<HTMLElement>(`[data-career-field="${CSS.escape(key)}"]`);
  const box = place?.querySelector<HTMLElement>('input, textarea, [role="combobox"], button');
  if (!place || !box) return false;
  box.focus({ preventScroll: true });
  place.scrollIntoView({ block: "center", behavior: smooth() });
  return true;
}

export const Hint = ({ children, id }: { children: ReactNode; id?: string }) => <p id={id} className="m-0 text-[13px] leading-[19px] text-[#5F6B80]">{children}</p>;

interface BoxProps {
  label: string;
  /** Its key in `entryFields.ts`, for `focusField`. */
  name?: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  /** What the draft changed on this answer. */
  change?: ReactNode;
}
/** What a control needs to be tied to its label, its hint and what is wrong with it. */
interface Tied { id: string; invalid: boolean; describedBy: string | undefined }

/** A label, its control, and what is wrong with it. `hintFirst` is for a tall box. `group`: the control has several parts. */
export function Labelled({ label, name, error, hint, optional = false, change, hintFirst = false, group = false, children }: BoxProps & {
  hintFirst?: boolean; group?: boolean; children: (tied: Tied) => ReactNode;
}) {
  const id = useId();
  const tied = { id, invalid: Boolean(error), describedBy: [hint && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined };
  const help = hint ? <Hint id={`${id}-help`}>{hint}</Hint> : null;
  return (
    <div data-career-field={name} className="min-w-0 space-y-1.5" role={group ? "group" : undefined} aria-labelledby={group ? `${id}-label` : undefined} aria-describedby={group ? tied.describedBy : undefined}>
      <Field id={id} label={optional ? `${label} (optional)` : label} error={error} labelMode={group ? "group" : "visible"}>
        <div className="space-y-1.5">
          {hintFirst && help}
          {children(tied)}
          {!hintFirst && help}
        </div>
      </Field>
      {change}
    </div>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "value" | "onChange" | "type">;
export function TextBox({ value, onChange, multiline = false, maxLength = multiline ? 5000 : 300, placeholder, label, name, error, hint, optional, change, ...input }: BoxProps & InputProps & {
  value: string; onChange: (value: string) => void; multiline?: boolean;
}) {
  return (
    <Labelled label={label} name={name} error={error} hint={hint} optional={optional} change={change} hintFirst={multiline}>
      {({ id, invalid, describedBy }) => multiline
        ? <textarea id={id} value={value} placeholder={placeholder} maxLength={maxLength} aria-invalid={invalid || undefined} aria-describedby={describedBy}
          className={`${fieldClass} ${fieldBorder(invalid)} !h-auto min-h-24 resize-y`} onChange={(event) => onChange(event.target.value)} />
        : <input autoComplete="off" {...input} id={id} type="text" value={value} placeholder={placeholder} maxLength={maxLength} aria-invalid={invalid || undefined} aria-describedby={describedBy}
          className={`${fieldClass} ${fieldBorder(invalid)}`} onChange={(event) => onChange(event.target.value)} />}
    </Labelled>
  );
}

/** One point on each line. What is kept is the lines; the box keeps their spaces and empty lines while they type. */
export function LinesBox({ value, onChange, most = MAX_LINES, maxLength = 5000, error, ...box }: BoxProps & {
  value: string[]; onChange: (lines: string[]) => void; placeholder?: string; maxLength?: number;
  /** How many lines are kept. */
  most?: number;
}) {
  const kept = value.join("\n");
  const [typed, setTyped] = useState({ raw: kept, kept });
  // Lines that came from somewhere else take the place of what was typed.
  const raw = typed.kept === kept ? typed.raw : kept;
  const many = raw.split("\n").filter((line) => line.trim()).length > most;
  return (
    <TextBox {...box} multiline value={raw} maxLength={Math.max(maxLength, kept.length)} error={many ? `Only the first ${most} lines are kept.` : error}
      onChange={(next) => {
        const lines = next.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, most);
        setTyped({ raw: next, kept: lines.join("\n") });
        onChange(lines);
      }} />
  );
}

const YES_NO = [{ value: "YES", label: "Yes" }, { value: "NO", label: "No" }];
export function YesNo({ value, onChange, ...box }: BoxProps & { value: boolean | undefined; onChange: (yes: boolean) => void }) {
  return (
    <Labelled {...box} group>
      {() => <Segmented label={box.label} options={YES_NO} value={value === undefined ? "" : value ? "YES" : "NO"} onChange={(next) => onChange(next === "YES")} />}
    </Labelled>
  );
}

/** A month and its year. `after`: only the months after this one can be chosen. */
export function MonthYear({ value, onChange, after, hint, ...box }: BoxProps & { value: string; onChange: (value: string) => void; after?: string }) {
  const month = /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : "";
  const only = /^\d{4}$/.test(value) ? `Your resume says ${value}. Choose the month too.` : undefined;
  return (
    <Labelled {...box} hint={hint ?? only} group>
      {/* A year alone is not handed on, so it is kept until they have chosen both. */}
      {({ id, invalid, describedBy }) => <MonthYearSelect id={id} label={box.label} value={month} after={after} invalid={invalid} describedBy={describedBy} onChange={onChange} />}
    </Labelled>
  );
}

/** Any town: the list only suggests. */
export function PlaceBox({ value, onChange, ...box }: BoxProps & { value: string; onChange: (value: string) => void }) {
  return (
    <Labelled {...box}>
      {({ id, invalid, describedBy }) => (
        <CityCombobox dropdown id={id} value={value} onChange={onChange} placeholder="Search a city" invalid={invalid} describedBy={describedBy}
          inputClassName={`${fieldClass} ${fieldBorder(invalid)}`} />
      )}
    </Labelled>
  );
}

/** A list's name with the button that adds to it on the same line. `add`: absent when the list is full. */
export function ListTitle({ children, label, add }: { children: string; label: string; add?: () => void }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <h3 className="m-0 min-w-0 text-[17px] font-semibold leading-6 text-[#0A1931]">{children}</h3>
      {add && (
        <button type="button" aria-label={label} onClick={add}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#DDD6C7] bg-white px-4 text-[14px] font-semibold text-[#5F4DB2] transition-colors hover:border-[#5F4DB2] hover:bg-[#F7F4FC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none sm:min-h-9">
          <Plus size={15} aria-hidden="true" /> Add
        </button>
      )}
    </div>
  );
}

/** The line of an entry that opens and closes its boxes. */
export function EntryHead({ title, detail, problem, changed = 0, open, onToggle, controls }: {
  title: string; detail?: string;
  /** What is wrong, said in place of the detail while it is closed. */
  problem?: string;
  /** How many of its answers a draft changed. */
  changed?: number;
  open: boolean; onToggle: () => void;
  /** The id of its boxes. */
  controls?: string;
}) {
  const under = problem ?? detail;
  return (
    <button type="button" aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onToggle}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-[14px] px-3.5 py-3 text-left transition-colors hover:bg-[#FBF9FE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block text-[15px] font-semibold leading-[22px] text-[#0A1931]">{title}</span>
        {!open && under && <span className={`block text-[13px] leading-[19px] ${problem ? "font-medium text-[#993A22]" : "text-[#5F6B80]"}`}>{under}</span>}
        {!open && changed > 0 && <span className="block text-[13px] font-medium leading-[19px] text-[#1F6B45]">{`${changed} ${changed === 1 ? "change" : "changes"}`}</span>}
      </span>
      <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-[#5F4DB2] transition-transform motion-reduce:transition-none ${open ? "" : "rotate-90"}`} />
    </button>
  );
}

/** A white card whose one line opens to its boxes and closes again. */
export function EntryCard({ children, open, ...head }: Omit<Parameters<typeof EntryHead>[0], "controls"> & { children: ReactNode }) {
  const id = useId();
  const place = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  // The one closed above it was long, so the line just pressed may have moved out of sight.
  useEffect(() => {
    if (open && !was.current) place.current?.scrollIntoView({ block: "nearest", behavior: smooth() });
    was.current = open;
  }, [open]);
  return (
    <div className="rounded-[14px] border border-[#E7E0D4] bg-white">
      <div ref={place} className="scroll-my-24"><EntryHead {...head} open={open} controls={id} /></div>
      {open && <div id={id} className="space-y-4 border-t border-[#F0EBDF] p-3.5">{children}</div>}
    </div>
  );
}

/** Boxes a few people fill. Open at once when one of them says something. */
export function MoreDetails({ filled, children }: { filled: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(filled);
  const id = useId();
  return (
    <div className="space-y-4">
      <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className={`${LINK} w-full justify-between text-[#5F4DB2]`}>
        More details (optional)
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "" : "rotate-90"}`} />
      </button>
      {open && <div id={id} className="space-y-4">{children}</div>}
    </div>
  );
}

export const MoveRow = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <button type="button" onClick={onPress} className={`${LINK} text-[#5F4DB2]`}><ArrowLeftRight size={16} aria-hidden="true" /> {label}</button>
);
export const RemoveRow = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <button type="button" onClick={onPress} className={`${LINK} text-[#993A22]`}><Trash2 size={16} aria-hidden="true" /> {label}</button>
);
