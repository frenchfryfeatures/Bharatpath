/** The five quick screens' rules (2026-12-28): what a row is, and what it needs. */
import { resumeDatesOutOfOrder } from './resumeDate';

export type EntryKind = 'job' | 'internship' | 'project';
export type EntryRow = Record<string, unknown>;

/** The server's rule (`candidate/domain.py`), so both sides sort a row the same way. A test holds them equal. */
export const INTERNSHIP = /\b(interns?|internships?|apprentice(ship)?s?|articleship)\b/i;
/** How many lines the server keeps for one job. */
export const MAX_LINES = 40;

const said = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
export const kindOf = (row: EntryRow): EntryKind =>
  INTERNSHIP.test(said(row.job_title)) || INTERNSHIP.test(said(row.employment_type)) ? 'internship' : 'job';
export const blankRow = (kind: EntryKind): EntryRow => (kind === 'internship' ? { employment_type: 'Internship' } : {});
export const isBlank = (row: EntryRow) =>
  Object.entries(row).every(([key, value]) => key === 'employment_type' || !value || (Array.isArray(value) ? !value.length : !said(value) && value !== true));

/** What the resume is made from: everything but the entries left empty, which stay on the page until they are removed.
 *  The server's rule (`filled` in `resume_builder/domain.py`), where "I work here now" alone says nothing either. */
export function withoutEmpty<T extends object>(content: T): T {
  const rows = (key: string) => (content as Record<string, EntryRow[] | null | undefined>)[key];
  const kept = ['experience', 'education', 'projects', 'certifications', 'languages'].filter(rows)
    .map((key) => [key, rows(key)?.filter((row) => !isBlank({ ...row, is_current: false }))]);
  return { ...content, ...Object.fromEntries(kept) };
}

/** The same answers, as an internship. */
export const asInternship = (row: EntryRow): EntryRow => (kindOf(row) === 'internship' ? row : { ...row, employment_type: 'Internship' });

/** A job may end in the month it began; the picker offers only months after the one given. */
export function monthBefore(date: unknown): string {
  const [, year, month] = said(date).match(/^(\d{4})-(\d{2})/) ?? [];
  if (!year) return '';
  return month === '01' ? `${Number(year) - 1}-12` : `${year}-${String(Number(month) - 1).padStart(2, '0')}`;
}

/** What they did there, a line for each thing. A resume we read may have a paragraph as well. */
export const linesOf = (row: EntryRow): string[] =>
  [...(typeof row.description === 'string' ? row.description.split('\n') : []), ...((row.highlights as string[] | null | undefined) ?? [])].map((line) => line.trim()).filter(Boolean);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (date: string) => [MONTHS[Number(date.slice(5, 7)) - 1], date.slice(0, 4)].filter(Boolean).join(' ');
/** "Feb 2023 – Present" */
export const spanOf = (row: EntryRow): string => [monthOf(said(row.start_date)), row.is_current ? 'Present' : monthOf(said(row.end_date))].filter(Boolean).join(' – ');

/** One group's new rows put back among the others, in the order the resume had. */
export function regroup(rows: EntryRow[], kinds: EntryKind[], group: EntryKind, items: EntryRow[]): { rows: EntryRow[]; kinds: EntryKind[] } {
  const places = kinds.flatMap((kind, i) => (kind === group ? [i] : []));
  if (items.length < places.length) {
    const gone = places[places.findIndex((place, i) => items[i] !== rows[place])];
    return { rows: rows.filter((_, i) => i !== gone), kinds: kinds.filter((_, i) => i !== gone) };
  }
  const added = items.slice(places.length);
  return {
    rows: [...rows.map((row, i) => (kinds[i] === group ? items[places.indexOf(i)] : row)), ...added],
    kinds: [...kinds, ...added.map(() => group)],
  };
}

/** The dates that cannot be true, for an entry that may be left unfinished. */
export const outOfOrder = (row: EntryRow): string | undefined =>
  !row.is_current && resumeDatesOutOfOrder(said(row.start_date), said(row.end_date)) ? 'This is before the month you started.' : undefined;

/** What still has to be said about one entry, by the box it belongs to. `paid`: the job their profile speaks of. */
export function entryErrors(kind: EntryKind, row: EntryRow, paid?: { annual_salary: number | null; notice_period: string } | null): Record<string, string> {
  const errors: Record<string, string> = {};
  if (kind === 'project') {
    if (!said(row.name)) errors.name = 'Enter the project’s name.';
    if (!said(row.description)) errors.description = 'Write at least one line about it.';
  } else {
    if (typeof row.is_current !== 'boolean') errors.is_current = 'Say whether you work here now.';
    if (!said(row.company)) errors.company = 'Enter the company.';
    if (!said(row.job_title)) errors.job_title = kind === 'job' ? 'Enter your job title.' : 'Enter your role.';
    if (!said(row.start_date)) errors.start_date = 'Choose the month and year you started.';
    if (row.is_current === false && !said(row.end_date)) errors.end_date = 'Choose the month and year you left.';
  }
  if (paid && !paid.annual_salary) errors.annual_salary = 'Enter your annual salary.';
  if (paid && row.is_current && !paid.notice_period) errors.notice_period = 'Choose your notice period.';
  const order = outOfOrder(row);
  return order ? { ...errors, end_date: order } : errors;
}

/** "8.2 CGPA" and "78%" are how a grade is written on the resume. */
export function readGrade(grade: unknown): { scale: 'CGPA' | '%'; value: string } {
  const text = said(grade);
  return { scale: /%/.test(text) ? '%' : 'CGPA', value: text.match(/\d+(\.\d*)?/)?.[0] ?? '' };
}
export const writeGrade = (value: string, scale: 'CGPA' | '%') => (value ? (scale === '%' ? `${value}%` : `${value} CGPA`) : '');
export function gradeError(grade: unknown): string | undefined {
  const { scale, value } = readGrade(grade);
  if (!value) return undefined;
  const most = scale === '%' ? 100 : 10;
  return Number(value) > most ? `${scale === '%' ? 'A percentage' : 'CGPA'} is at most ${most}.` : undefined;
}
