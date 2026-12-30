"use client";

/** Jobs, internships and projects: each one a line to open, as many as they have. The same boxes wherever a student edits them (`entryFields.ts`). */
import { useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Trash2 } from "lucide-react";

import { AppSelect } from "@/components/ui/app-select";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import type { CareerDetails } from "@/features/student/profile/career-api";
import { TaxonomyField } from "@/features/student/profile/taxonomy-field";
import { taxonomyKeys } from "@/features/student/profile/taxonomy-state";
import { CURRENCIES, NEW_JOB, NOTICE_PERIODS, isNewJob, monthsWorked, type JobRecord } from "@/lib/career/careerRecords";
import { ENTRY_FIELDS, LIMITS } from "@/lib/career/entryFields";
import { entryView } from "@/lib/career/entryView";
import { asJob, blankRow, isBlank, kindOf, linesOf, monthBefore, type EntryKind, type EntryRow } from "@/lib/career/quickResume";
import { formatSalaryDisplay, formatSalaryInput } from "@/lib/career/salaryInput";
import { BadgeListField } from "./badge-list-field";
import {
  EntryCard, Hint, Labelled, LinesBox, ListTitle, MonthYear, MoreDetails, MoveRow, PAIR, PlaceBox, RemoveRow, SELECT, TextBox, YesNo, changesOf, selectClass,
  type RenderChange,
} from "./entry-parts";
import type { OpenEntry, Work } from "./use-entries";

export const WORDS: Record<EntryKind, { tab: string; title: string; one: string; none: string }> = {
  job: { tab: "Job", title: "Jobs", one: "job", none: "Add each place you have worked, the latest first." },
  internship: { tab: "Internship", title: "Internships", one: "internship", none: "Any internship, apprenticeship or articleship." },
  project: { tab: "Project", title: "Projects", one: "project", none: "Something you made, at college, at work or on your own." },
};
/** What the draft's changes call each list, and each entry in it. */
const LISTED: Record<EntryKind, string> = { job: "Experience", internship: "Internships", project: "Projects" };
const LINES = "Write one point on each line. Press Enter to start the next one.";
const text = (value: unknown) => String(value ?? "");
const names = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);
const asked = (kind: EntryKind, key: string) => ENTRY_FIELDS[kind].find((field) => field.key === key)?.asked ?? "";

export function WorkSection({ kind, work, open, setOpen, errorsOf, needed, lastOne = false, renderChange }: {
  kind: EntryKind;
  work: Work;
  open: OpenEntry;
  setOpen: (open: OpenEntry) => void;
  /** What each still needs, once they have tried to go on. */
  errorsOf?: (kind: EntryKind, index: number) => Record<string, string>;
  /** Drawn under the list's name: what the profile still needs from it. */
  needed?: ReactNode;
  /** On a saved profile, taking out the only job makes them a fresher: say so first. */
  lastOne?: boolean;
  renderChange?: RenderChange;
}) {
  const [asking, setAsking] = useState<{ about: "move" | "remove"; index: number } | null>(null);
  /** The internship whose own title still calls it one. */
  const [titled, setTitled] = useState<number | null>(null);
  const place = useRef<HTMLElement>(null);
  const { title, one, none } = WORDS[kind];
  const rows = work.rows(kind);
  const shown = open?.kind === kind && open.index >= rows.length ? [...rows, blankRow(kind)] : rows;
  const full = kind === "project" ? shown.length >= LIMITS.projects : shown.length + work.rows(kind === "job" ? "internship" : "job").length >= LIMITS.work;
  const show = (next: OpenEntry) => { setTitled(null); setOpen(next); };
  const add = () => { work.add(kind, shown.length - rows.length + 1); show({ kind, index: shown.length }); };

  const moveNow = (index: number) => {
    const to = kind === "job" ? "internship" : "job";
    const next = work.rows(to).length;
    if (kind !== "project" && work.move(kind, index)) show({ kind: to, index: next });
  };
  const move = (index: number) => {
    if (kind === "internship" && kindOf(asJob(rows[index])) === "internship") setTitled(index);
    else if (kind === "job" && !isNewJob(work.jobs[index])) setAsking({ about: "move", index });
    else moveNow(index);
  };
  const removeNow = (index: number) => {
    if (index < rows.length) work.remove(kind, index);
    show(null);
    // The button that was pressed is gone, so the keyboard carries on from the list.
    place.current?.focus();
  };
  const remove = (index: number) => {
    if (!lastOne || kind !== "job" || isBlank(rows[index] ?? {}) || rows.filter((row) => !isBlank(row)).length > 1) removeNow(index);
    else setAsking({ about: "remove", index });
  };

  return (
    <section ref={place} tabIndex={-1} aria-label={title} className="min-w-0 space-y-3 outline-none">
      <ListTitle label={shown.length ? `Add another ${one}` : `Add ${one}`} add={full ? undefined : add}>{title}</ListTitle>
      {needed}
      {!shown.length && <Hint>{none}</Hint>}
      {changesOf(renderChange, LISTED[kind], null, ["", "order"])}
      {shown.map((row, index) => {
        const isOpen = open?.kind === kind && open.index === index;
        const errors = { ...(errorsOf?.(kind, index) ?? {}), ...work.mistakes(kind, index) };
        const view = entryView(kind, row);
        const changes = (...keys: string[]) => changesOf(renderChange, kind === "project" ? "Projects" : "Experience", work.placeOf(kind, index), keys);
        const form = { row, errors, changes, change: (values: EntryRow, record?: Partial<JobRecord>) => work.change(kind, index, values, record) };
        const job = work.jobs[index] ?? NEW_JOB;
        return (
          <EntryCard key={index} title={view.title || `New ${one}`} detail={view.detail} problem={Object.keys(errors).length ? "Needs a few answers" : undefined}
            changed={changes("", "highlights", ...ENTRY_FIELDS[kind].filter((field) => !field.private).map((field) => field.key)).length} open={isOpen}
            onToggle={() => { if (isOpen && index >= rows.length) work.add(kind); show(isOpen ? null : { kind, index }); }}>
            {changes("")}
            {kind === "project" ? <ProjectForm {...form} /> : (
              <PlaceForm {...form} kind={kind} job={kind === "job" && work.asksPrivate ? job : undefined}
                pay={<Salary job={job} typed={work.typedPay(index)} tried={Boolean(errorsOf?.(kind, index).annual_salary)} error={errors.annual_salary}
                  onChange={(typed, currency) => work.pay(index, typed, currency)} />} />
            )}
            {titled === index && (
              <p role="alert" className="rounded-xl border border-[#EBC7BA] bg-[#F8E6E0] px-3 py-2 text-[13px] leading-5 text-[#993A22] [overflow-wrap:anywhere]">
                <strong className="block font-semibold">Change “Your role” first</strong>
                {`“${text(row.job_title).trim()}” says it was an internship. Give it the title you had in the job, then press this again.`}
              </p>
            )}
            <div className="flex flex-wrap gap-x-6">
              {kind !== "project" && index < rows.length && !isBlank(row) && <MoveRow label={kind === "job" ? "This was an internship" : "This was a job"} onPress={() => move(index)} />}
              <RemoveRow label={`Remove this ${one}`} onPress={() => remove(index)} />
            </div>
          </EntryCard>
        );
      })}
      {full && <Hint>{kind === "project" ? `You can add up to ${LIMITS.projects} projects.` : `You can add up to ${LIMITS.work} jobs and internships together.`}</Hint>}
      {kind === "job" && work.asksPrivate && <TotalWork work={work} />}
      <ConfirmModal variant="student" open={asking?.about === "move"} icon={<ArrowLeftRight size={19} />} title="Was this an internship?"
        description="We will move it to Internships. Its salary, notice period and industry are only for jobs, so they are removed when this is saved."
        cancelLabel="Keep it as a job" confirmLabel="Move it" onClose={() => setAsking(null)}
        onConfirm={() => { setAsking(null); if (asking) moveNow(asking.index); }} />
      <ConfirmModal variant="student" open={asking?.about === "remove"} tone="danger" icon={<Trash2 size={19} />} title="Remove your only job?"
        description="Its salary, notice period and total work experience go with it, and your profile will say you are a fresher."
        cancelLabel="Keep it" confirmLabel="Remove it" onClose={() => setAsking(null)}
        onConfirm={() => { setAsking(null); if (asking) removeNow(asking.index); }}
        // Until it has gone the page behind it cannot be reached.
        onClosed={() => { if (document.activeElement === document.body) place.current?.focus(); }} />
    </section>
  );
}

const YEARS = Array.from({ length: 51 }, (_, n) => ({ value: String(n), label: n === 50 ? "50+ years" : `${n} ${n === 1 ? "year" : "years"}` }));
const MONTHS = Array.from({ length: 12 }, (_, n) => ({ value: String(n), label: `${n} ${n === 1 ? "month" : "months"}` }));
/** Counted from the dates of the jobs until they choose it themselves. */
function TotalWork({ work }: { work: Work }) {
  const { experience_years: years, experience_months: months } = work.records;
  const counted = years === null && months === null ? monthsWorked(work.rows("job").filter((row) => !isBlank(row))) : null;
  const total = counted === null ? { years, months } : { years: Math.min(50, Math.floor(counted / 12)), months: counted % 12 };
  return (
    <Labelled label="Total work experience" name="experience_years" group hint={counted === null ? undefined : "Counted from your dates. Change it if it is not right."}>
      {({ id }) => (
        <div className="grid grid-cols-2 gap-3">
          <AppSelect {...SELECT} id={id} className={selectClass()} value={text(total.years)} options={YEARS} placeholder="Years" searchable
            ariaLabel="Total work experience: years" onChange={(value) => work.total(Number(value), total.months ?? 0)} />
          <AppSelect {...SELECT} id={`${id}-months`} className={selectClass()} value={text(total.months)} options={MONTHS} placeholder="Months"
            ariaLabel="Total work experience: months" onChange={(value) => work.total(total.years ?? 0, Number(value))} />
        </div>
      )}
    </Labelled>
  );
}

interface FormProps {
  row: EntryRow; errors: Record<string, string>;
  change: (values: EntryRow, record?: Partial<JobRecord>) => void;
  changes: (...keys: string[]) => ReactNode[];
}

/** Kept as they type it ("7.5 LPA", "50k/month"). What it comes to in a year, or why it cannot be read, is said once they leave the box. */
function Salary({ job, typed, tried, error, onChange }: { job: JobRecord; typed?: string; tried: boolean; error?: string; onChange: (typed: string, currency: string) => void }) {
  const { annual_salary: amount, annual_salary_currency: currency } = job;
  const [raw, setRaw] = useState(typed ?? formatSalaryInput(amount, currency));
  const [left, setLeft] = useState(true);
  const say = (value: string, next = currency) => { const words = formatSalaryInput(value, next); setRaw(words); onChange(words, next); };
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[116px_minmax(0,1fr)] gap-3">
        <Labelled label={asked("job", "annual_salary_currency")} name="annual_salary_currency">
          {({ id }) => <AppSelect {...SELECT} id={id} className={selectClass()} value={currency} options={CURRENCIES} ariaLabel="Salary currency" onChange={(value) => say(raw, value)} />}
        </Labelled>
        <TextBox label={asked("job", "annual_salary")} name="annual_salary" value={raw} maxLength={40} placeholder="e.g. 3,60,000"
          error={left || tried ? error : undefined} hint={left && amount ? formatSalaryDisplay(amount, currency) : undefined}
          onChange={(value) => { setLeft(false); say(value); }} onBlur={() => setLeft(true)} />
      </div>
      <Hint>Your salary is only for your profile. It is never on your resume.</Hint>
    </div>
  );
}

const KINDS = ["Full time", "Part time", "Contract", "Freelance", "Temporary", "Volunteer"];
const oneOf = (value: string) => (!value || KINDS.includes(value) ? KINDS : [...KINDS, value]).map((kind) => ({ value: kind, label: kind }));

/** A job or an internship. `job`: what only the student and our team read, asked for a job alone. */
function PlaceForm({ kind, row, job, pay, errors, change, changes }: FormProps & { kind: "job" | "internship"; job?: JobRecord; pay: ReactNode }) {
  const now = typeof row.is_current === "boolean" ? row.is_current : undefined;
  const isJob = kind === "job";
  const more = ["location", ...(isJob ? ["employment_type"] : []), "skills_used"];
  const box = (key: string) => ({ label: asked(kind, key), name: key, error: errors[key] });
  return <>
    <YesNo {...box("is_current")} value={now} change={changes("is_current", ...(now === false ? [] : ["end_date"]))}
      onChange={(yes) => (yes ? change({ is_current: true, end_date: "" }) : change({ is_current: false }, { notice_period: "" }))} />
    <div className={PAIR}>
      <TextBox {...box("company")} value={text(row.company)} onChange={(company) => change({ company })} change={changes("company")} placeholder="e.g. Reliance Retail" />
      <TextBox {...box("job_title")} value={text(row.job_title)} onChange={(job_title) => change({ job_title })} change={changes("job_title")}
        placeholder={isJob ? "e.g. Sales executive" : "e.g. Marketing intern"} />
    </div>
    <div className={PAIR}>
      <MonthYear {...box("start_date")} value={text(row.start_date)} onChange={(start_date) => change({ start_date })} change={changes("start_date")} />
      {now === false && <MonthYear {...box("end_date")} value={text(row.end_date)} after={monthBefore(row.start_date)} onChange={(end_date) => change({ end_date })} change={changes("end_date")} />}
    </div>
    {job && <>
      {pay}
      {now && (
        <Labelled {...box("notice_period")}>
          {({ id, invalid, describedBy }) => (
            <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={job.notice_period} options={NOTICE_PERIODS} placeholder="Choose one"
              ariaLabel={asked("job", "notice_period")} ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={(value) => change({}, { notice_period: value })} />
          )}
        </Labelled>
      )}
      <div className={PAIR}>
        {taxonomyKeys.map((key) => (
          <Labelled key={key} {...box(key)}>
            {({ id, invalid }) => (
              <TaxonomyField id={id} fieldKey={key} label={asked("job", key)} details={job as unknown as CareerDetails} invalid={invalid}
                onChange={(next) => change({}, next as unknown as JobRecord)} />
            )}
          </Labelled>
        ))}
      </div>
    </>}
    <LinesBox {...box("description")} optional hint={LINES} value={linesOf(row)} change={changes("description", "highlights")}
      onChange={(highlights) => change({ description: "", highlights })} placeholder="e.g. Handled 40 customers a day at the billing counter" />
    <MoreDetails filled={Boolean(changes(...more).length || text(row.location) || (isJob && text(row.employment_type)) || names(row.skills_used).length)}>
      <div className={PAIR}>
        <PlaceBox {...box("location")} value={text(row.location)} onChange={(location) => change({ location })} change={changes("location")} />
        {isJob && (
          <Labelled {...box("employment_type")} change={changes("employment_type")}>
            {({ id }) => (
              <AppSelect {...SELECT} id={id} className={selectClass()} value={text(row.employment_type)} options={oneOf(text(row.employment_type))} placeholder="Choose one"
                ariaLabel={asked("job", "employment_type")} onChange={(employment_type) => change({ employment_type })} />
            )}
          </Labelled>
        )}
      </div>
      <div data-career-field="skills_used" className="space-y-1.5">
        <BadgeListField label={asked(kind, "skills_used")} singular="skill" plural="skills" suggest value={names(row.skills_used)} maxItems={60} maxLength={300}
          onChange={(skills_used) => change({ skills_used })} />
        {changes("skills_used")}
      </div>
    </MoreDetails>
  </>;
}

function ProjectForm({ row, errors, change, changes }: FormProps) {
  const box = (key: string) => ({ label: asked("project", key), name: key, error: errors[key], change: changes(key) });
  return <>
    <div className={PAIR}>
      <TextBox {...box("name")} value={text(row.name)} onChange={(name) => change({ name })} placeholder="e.g. Shop billing app" />
      <TextBox {...box("role")} optional value={text(row.role)} onChange={(role) => change({ role })} placeholder="e.g. Built it alone" />
      <MonthYear {...box("start_date")} optional value={text(row.start_date)} onChange={(start_date) => change({ start_date })} />
      <MonthYear {...box("end_date")} optional value={text(row.end_date)} after={monthBefore(row.start_date)} onChange={(end_date) => change({ end_date })} />
    </div>
    <div data-career-field="technologies" className="space-y-1.5">
      <BadgeListField label={`${asked("project", "technologies")} (optional)`} singular="technology" plural="technologies" suggest value={names(row.technologies)} maxItems={60} maxLength={300}
        onChange={(technologies) => change({ technologies })} />
      {changes("technologies")}
    </div>
    <TextBox {...box("url")} optional value={text(row.url)} onChange={(url) => change({ url })} inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={500} placeholder="e.g. github.com/meena/billing" />
    <TextBox {...box("description")} multiline value={text(row.description)} onChange={(description) => change({ description })} hint={LINES} placeholder="What it does, and which part you made" />
  </>;
}
