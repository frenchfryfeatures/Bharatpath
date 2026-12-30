"use client";

/**
 * A student's jobs, internships, projects and studies while they edit them.
 * What only they and our team read (salary, notice period, industry, course
 * type) is in `records`, one for each job and study by order, never in
 * `content`: so this is the only place the two change, and they change
 * together. The app has the same rules (WorkSections.tsx, StudySections.tsx).
 */
import { useRef, useState } from "react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import {
  NEW_JOB, NEW_STUDY, NO_RECORDS, isBlankStudy, isNewJob, jobsBeside, studiesOf, withHighest, writeStudies,
  type CareerRecords, type EducationRecord, type JobRecord, type Studies, type Study,
} from "@/lib/career/careerRecords";
import { LIMITS } from "@/lib/career/entryFields";
import {
  asInternship, asJob, blankRow, isBlank, kindOf, regroup, workOrder, wrongDates, wrongStudy, type EntryKind, type EntryRow,
} from "@/lib/career/quickResume";
import { educationOptionsApi } from "@/features/student/profile/education-field";
import { educationErrors, educationPath } from "@/features/student/profile/education-state";
import type { CareerDetails } from "@/features/student/profile/career-api";
import { parseSalaryLpa } from "@/features/student/salary";

export type EntryContent = Partial<Pick<StructuredResume, "experience" | "projects" | "education">>;
export type SaveAnswers = (values: Partial<StructuredResume>, records?: CareerRecords) => void;
export interface EntriesInput {
  content: EntryContent;
  /** Absent when the server does not keep them: then nothing private is asked. */
  records?: CareerRecords;
  patch: SaveAnswers;
}
/** The entry whose boxes are showing. One past the last is an empty list's first, kept once they type in it or close it. */
export type OpenEntry = { kind: EntryKind; index: number } | null;
export type Work = ReturnType<typeof useWork>;
export type StudyList = ReturnType<typeof useStudies>;

/** What each entry is, and the order they are shown in: both from when the page opened. Sorting while they type
 *  would move the entry at the word "Intern", or at a new month. */
const placed = (work: EntryRow[]) => ({ kinds: work.map(kindOf), order: workOrder(work) });
const experience = (rows: EntryRow[]) => ({ experience: rows }) as unknown as Partial<StructuredResume>;

export function useWork({ content, records: given, patch }: EntriesInput) {
  const records = given ?? NO_RECORDS;
  const work = (content.experience ?? []) as unknown as EntryRow[];
  const projects = (content.projects ?? []) as unknown as EntryRow[];
  const [opened, setOpened] = useState(() => placed(work));
  const { kinds, order } = opened.kinds.length === work.length ? opened : placed(work);
  /** A salary they typed that cannot be read, by the job's place in what is kept. */
  const [unread, setUnread] = useState<Record<number, string>>({});
  /** Of the jobs made an internship, in case they change their mind. */
  const stash = useRef<JobRecord[]>([]);

  // What is kept stays in its own order; only the page shows the latest first.
  const heldAt = (kind: EntryKind) => (kind === "project" ? projects.map((_, i) => i) : work.flatMap((_, i) => (kinds[i] === kind ? [i] : [])));
  const shownAt = (kind: EntryKind) => (kind === "project" ? heldAt(kind) : order.filter((i) => kinds[i] === kind));
  const rowAt = (kind: EntryKind, i: number) => (kind === "project" ? projects : work)[i];
  const rows = (kind: EntryKind) => shownAt(kind).map((i) => rowAt(kind, i));
  const held = heldAt("job");
  const kept = jobsBeside(held.map((i) => work[i]), records.jobs);
  const recordAt = (i: number) => kept[held.indexOf(i)] ?? NEW_JOB;
  const jobs = shownAt("job").map(recordAt);
  const typedPay = (index: number): string | undefined => unread[shownAt("job")[index] ?? work.length];

  const send = (values: Partial<StructuredResume>, next?: CareerRecords) => patch(values, given && next);
  const written = (rowsOf: EntryRow[], all: JobRecord[]): CareerRecords => ({
    ...records,
    jobs: all.map((job, i) => ({ ...job, company_name: String(rowsOf[i].company ?? "").trim(), employment_start: String(rowsOf[i].start_date ?? "") })),
  });
  /** One group as it now is, in the order it is kept. */
  const save = (kind: EntryKind, items: EntryRow[], all: JobRecord[], nextOrder = order) => {
    if (kind === "project") { send({ projects: items } as unknown as Partial<StructuredResume>); return; }
    const next = regroup(work, kinds, kind, kind === "internship" ? items.map(asInternship) : items);
    setOpened({ kinds: next.kinds, order: nextOrder });
    send(experience(next.rows), kind === "job" ? written(items, all) : undefined);
  };
  const list = (kind: EntryKind) => heldAt(kind).map((i) => rowAt(kind, i));
  const recordsOf = (kind: EntryKind) => (kind === "job" ? kept : []);
  const add = (kind: EntryKind, count = 1, values: EntryRow = {}, record: Partial<JobRecord> = {}) => {
    const fresh = Array.from({ length: count }, (_, n) => n);
    save(kind, [...list(kind), ...fresh.map(() => ({ ...blankRow(kind), ...values }))],
      kind === "job" ? [...kept, ...fresh.map(() => ({ ...NEW_JOB, ...record }))] : [],
      [...order, ...fresh.map((n) => work.length + n)]);
  };
  /** Nothing was said about it. It stays on the page and is asked for nothing. */
  const isEmpty = (kind: EntryKind, index: number) =>
    isBlank(rows(kind)[index] ?? {}) && (kind !== "job" || (isNewJob(jobs[index] ?? NEW_JOB) && !typedPay(index)));

  return {
    records, kinds, rows, jobs, typedPay, isEmpty,
    /** Salary, notice period and the like can be kept, so they are asked. */
    asksPrivate: Boolean(given),
    /** How many of these say something. */
    added: (kind: EntryKind) => rows(kind).filter((_, i) => !isEmpty(kind, i)).length,
    /** Its place in the whole list, as the draft names it. */
    placeOf: (kind: EntryKind, index: number) => shownAt(kind)[index] ?? -1,
    /** Where the page shows an entry the draft names by its place in the whole list. */
    find: (i: number): { kind: EntryKind; index: number } => ({ kind: kinds[i], index: shownAt(kinds[i]).indexOf(i) }),
    change: (kind: EntryKind, index: number, values: EntryRow, record: Partial<JobRecord> = {}) => {
      const at = heldAt(kind).indexOf(shownAt(kind)[index]);
      if (at < 0) { add(kind, 1, values, record); return; }
      save(kind, list(kind).map((row, i) => (i === at ? { ...row, ...values } : row)), recordsOf(kind).map((job, i) => (i === at ? { ...job, ...record } : job)));
    },
    /** An empty one. It stays, open or closed, until they remove it, and the resume leaves it out. */
    add: (kind: EntryKind, count = 1) => add(kind, count),
    remove: (kind: EntryKind, index: number) => {
      const gone = shownAt(kind)[index];
      const at = heldAt(kind).indexOf(gone);
      const after = (i: number) => (i > gone ? i - 1 : i);
      if (kind !== "project") setUnread(Object.fromEntries(Object.entries(unread).filter(([i]) => Number(i) !== gone).map(([i, typed]) => [after(Number(i)), typed])));
      save(kind, list(kind).filter((_, i) => i !== at), recordsOf(kind).filter((_, i) => i !== at), kind === "project" ? order : order.filter((i) => i !== gone).map(after));
    },
    /** A job was an internship, or the other way round. False while its own title says it is an internship. */
    move: (kind: "job" | "internship", index: number): boolean => {
      const at = shownAt(kind)[index];
      const to = kind === "job" ? "internship" : "job";
      const row = to === "job" ? asJob(work[at]) : asInternship(work[at]);
      if (kindOf(row) !== to) return false;
      if (kind === "job") stash.current.unshift(recordAt(at));
      const back = to === "job" ? jobsBeside([row], stash.current)[0] : NEW_JOB;
      const nextKinds = kinds.map((each, i) => (i === at ? to : each));
      const next = work.map((each, i) => (i === at ? row : each));
      const now = next.flatMap((_, i) => (nextKinds[i] === "job" ? [i] : []));
      setOpened({ kinds: nextKinds, order: [...order.filter((i) => i !== at), at] });
      send(experience(next), written(now.map((i) => next[i]), now.map((i) => (i === at ? back : recordAt(i)))));
      return true;
    },
    /** What they typed for a salary, read on every change. What cannot be read is never kept as another number. */
    pay: (index: number, typed: string, currency: string) => {
      const at = shownAt("job")[index] ?? work.length;
      const { value, error } = typed.trim() ? parseSalaryLpa(typed, currency) : { value: null, error: undefined };
      setUnread({ ...Object.fromEntries(Object.entries(unread).filter(([i]) => Number(i) !== at)), ...(error ? { [at]: typed } : {}) });
      const record = { annual_salary: value || null, annual_salary_currency: currency };
      if (at < work.length) save("job", list("job"), kept.map((job, i) => (held[i] === at ? { ...job, ...record } : job)));
      else add("job", 1, {}, record);
    },
    /** What cannot be true of an entry, finished or not. */
    mistakes: (kind: EntryKind, index: number): Record<string, string> => {
      const at = shownAt(kind)[index];
      if (at === undefined) return {};
      const typed = kind === "job" ? unread[at] : undefined;
      return { ...wrongDates(rowAt(kind, at)), ...(typed ? { annual_salary: parseSalaryLpa(typed, recordAt(at).annual_salary_currency).error ?? "" } : {}) };
    },
    total: (years: number, months: number) => send({}, { ...written(held.map((i) => work[i]), kept), experience_years: years, experience_months: months }),
    /** Every job as an internship: a fresher said so. Nobody is paid a yearly salary for one. */
    noJobs: () => {
      setOpened({ kinds: work.map(() => "internship"), order });
      send(experience(work.map(asInternship)), { ...records, jobs: [], experience_years: null, experience_months: null });
    },
  };
}

/** The job their profile speaks of: where they work now, or the latest to start. An empty one is not it. */
export const latestJob = (jobs: EntryRow[]) => workOrder(jobs).find((i) => !isBlank(jobs[i])) ?? 0;

export function useStudies({ content, records: given, patch }: EntriesInput) {
  const records = given ?? NO_RECORDS;
  const { data } = educationOptionsApi.useGetEducationOptionsQuery(educationPath("highest_qualification", ""));
  const options = data?.items ?? [];
  const stash = useRef(new Map<string, Study>());
  const rows = (content.education ?? []) as unknown as EntryRow[];
  const { asked, others } = studiesOf(rows, records.education, options);
  const save = (next: Studies) => {
    const written = writeStudies(next);
    patch({ education: written.education } as unknown as Partial<StructuredResume>, given && { ...records, education: written.records });
    return written;
  };
  const all = [...asked, ...others];
  const split = (list: Study[]): Studies => ({ asked: list.slice(0, asked.length), others: list.slice(asked.length) });
  return {
    asked, others,
    asksPrivate: Boolean(given),
    /** Its place in the whole list, as the draft names it. */
    placeOf: (study: Study) => rows.indexOf(study.row),
    choose: (record: EducationRecord) => { save(withHighest(rows, records.education, options, record, stash.current)); },
    /** Where it stands afterwards: choosing its level may move it among the ones asked for. */
    change: (index: number, study: Study) => {
      const next = save(split(all.map((each, i) => (i === index ? study : each))));
      const now = studiesOf(next.education, next.records, options);
      return [...now.asked, ...now.others].findIndex((each) => each.row === study.row);
    },
    /** An empty one. It stays, open or closed, until they remove it, and the resume leaves it out. */
    add: () => { save(split([...all, { level: null, row: {}, record: NEW_STUDY }])); },
    remove: (index: number) => { save(split(all.filter((_, i) => i !== index))); },
    /** Without a first one that was opened and left empty. */
    tidy: () => { if (asked[0] && isBlankStudy(asked[0]) && !asked[0].record.highest_qualification) save({ asked: [], others }); },
  };
}

const said = (value: unknown) => String(value ?? "").trim();
/** What cannot be true of it, finished or not. */
export const studyMistakes = ({ row, level }: Study) => wrongStudy(row, level === "phd" ? LIMITS.phdYears : LIMITS.years);
/** What one asked for still needs. A 12th or a diploma needs nothing but the words for an "Others". */
export function studyErrors({ row, record, level }: Study): Record<string, string> {
  const errors = educationErrors(record as unknown as CareerDetails);
  if (!level) return errors;
  if (!record.course && !errors.course) errors.course = "Choose your course.";
  if (!record.course_type) errors.course_type = "Choose your course type.";
  if (!said(row.institution)) errors.institution = "Enter your university or institute.";
  if (!said(row.start_date).slice(0, 4)) errors.start_date = "Choose the year you started.";
  if (!said(row.end_date).slice(0, 4)) errors.end_date = "Choose the year you passed, or expect to.";
  return errors;
}
