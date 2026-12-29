/** The five quick screens' rules (2026-12-28): what a row is, and what it needs. */
import { LIMITS } from './entryFields';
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
  const kept = ['experience', 'education', 'projects', 'certifications', 'languages', 'other_sections'].filter(rows)
    .map((key) => [key, rows(key)?.filter((row) => !isBlank({ ...row, is_current: false }))]);
  const contacts = (content as { contacts?: { others?: EntryRow[] | null } | null }).contacts;
  const links = contacts?.others?.length ? { contacts: { ...contacts, others: contacts.others.filter((link) => !isBlank(link)) } } : {};
  return { ...content, ...Object.fromEntries(kept), ...links };
}

/** The same answers, as an internship. */
export const asInternship = (row: EntryRow): EntryRow => (kindOf(row) === 'internship' ? row : { ...row, employment_type: 'Internship' });
/** The same answers, as a job. Its own title may still say it was an internship. */
export const asJob = (row: EntryRow): EntryRow => (INTERNSHIP.test(said(row.employment_type)) ? { ...row, employment_type: '' } : row);

/** Jobs, then internships. In each the current one, then the latest to start; one with no start follows,
 *  where the student put it. The server's rule (`work_order` in `candidate/professional.py`). */
export function workOrder(rows: EntryRow[]): number[] {
  const start = (i: number) => said(rows[i].start_date);
  const last = (i: number) => (start(i) ? 0 : i + 1);
  return rows.map((_, i) => i).sort((a, b) => (kindOf(rows[a]) === kindOf(rows[b]) ? 0 : kindOf(rows[a]) === 'job' ? -1 : 1)
    || Number(Boolean(rows[b].is_current)) - Number(Boolean(rows[a].is_current))
    || last(a) - last(b) || (start(a) === start(b) ? a - b : start(a) < start(b) ? 1 : -1));
}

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
/** "Feb 2023", or "2023" when that is all we have. A date the resume wrote its own way stays as it is. */
export const monthOf = (date: string) => {
  const [, year, month] = date.match(/^(\d{4})(?:-(\d{2}))?/) ?? [];
  return year ? [MONTHS[Number(month) - 1], year].filter(Boolean).join(' ') : date;
};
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

const thisMonth = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; };
/** The dates that cannot be true, for a job, an internship or a project that may be left unfinished. */
export function wrongDates(row: EntryRow, now = thisMonth()): Record<string, string> {
  const [start, end] = [said(row.start_date), row.is_current ? '' : said(row.end_date)];
  const ahead = (date: string) => date.slice(0, 7) > now.slice(0, Math.min(7, date.length));
  if (ahead(start)) return { start_date: 'This month has not come yet.' };
  if (resumeDatesOutOfOrder(start, end)) return { end_date: 'This is before the month you started.' };
  return ahead(end) ? { end_date: 'This month has not come yet.' } : {};
}
/** What cannot be true of a qualification. `longest`: the years its course may take. */
export function wrongStudy(row: EntryRow, longest = LIMITS.years): Record<string, string> {
  const [from, to, now] = [Number(said(row.start_date).slice(0, 4)), Number(said(row.end_date).slice(0, 4)), new Date().getFullYear()];
  const grade = gradeError(row.grade);
  return {
    ...(from > now ? { start_date: 'This year has not come yet.' } : {}),
    ...(from && to && to < from ? { end_date: 'This is before the year you started.' } : to > (from || now) + longest ? { end_date: `A course takes at most ${longest} years. Check the two years.` } : {}),
    ...(grade ? { grade } : {}),
  };
}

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
  return { ...errors, ...wrongDates(row) };
}

export type Scale = 'CGPA' | '%' | 'OTHER';
/** "8.2 CGPA" and "78%" are how a grade is written on the resume. Anything else ("First class", "A+") is their own words. */
export function readGrade(grade: unknown): { scale: Scale; value: string } {
  const text = said(grade);
  const [, value, scale] = text.match(/^(\d+(?:\.\d*)?)\s*(%|cgpa)$/i) ?? [];
  return value ? { scale: scale === '%' ? '%' : 'CGPA', value } : { scale: text ? 'OTHER' : 'CGPA', value: text };
}
export const writeGrade = (value: string, scale: Scale) => (value && scale !== 'OTHER' ? (scale === '%' ? `${value}%` : `${value} CGPA`) : value);
export function gradeError(grade: unknown): string | undefined {
  const { scale, value } = readGrade(grade);
  if (!value || scale === 'OTHER') return undefined;
  const most = scale === '%' ? 100 : 10;
  return Number(value) > most ? `${scale === '%' ? 'A percentage' : 'CGPA'} is at most ${most}.` : undefined;
}
