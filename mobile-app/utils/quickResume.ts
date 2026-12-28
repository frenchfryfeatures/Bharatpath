/** The five quick screens' rules (2026-12-28): what a row is, what it needs, and what the AI may replace. */
import { resumeDatesOutOfOrder } from './resumeDate';

export type EntryKind = 'job' | 'internship' | 'project';
export type EntryRow = Record<string, unknown>;
export type WorkSection = 'experience' | 'projects';
export interface OwnWords { section: WorkSection; own: string; polished: string[] }
type Content = { [K in WorkSection]?: unknown };

/** The server's rule (`candidate/domain.py`), so both sides sort a row the same way. A test holds them equal. */
export const INTERNSHIP = /\b(interns?|internships?|apprentice(ship)?s?|articleship)\b/i;
export const MIN_WORDS = 20;

const said = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
export const rowsOf = (content: Content, section: WorkSection) => (content[section] ?? []) as EntryRow[];
export const kindOf = (row: EntryRow): EntryKind =>
  INTERNSHIP.test(said(row.job_title)) || INTERNSHIP.test(said(row.employment_type)) ? 'internship' : 'job';
export const sectionOf = (kind: EntryKind): WorkSection => (kind === 'project' ? 'projects' : 'experience');
export const blankRow = (kind: EntryKind): EntryRow => (kind === 'internship' ? { employment_type: 'Internship' } : {});
export const isBlank = (row: EntryRow) =>
  Object.entries(row).every(([key, value]) => key === 'employment_type' || !value || (Array.isArray(value) ? !value.length : !said(value) && value !== true));

/** The same answers as another kind of work. A job and a project name their parts differently. */
export function asKind(row: EntryRow, from: EntryKind, to: EntryKind): EntryRow {
  if (from === to) return row;
  if (to === 'project') return { name: said(row.company), role: said(row.job_title), description: row.description ?? '', start_date: row.start_date ?? '', end_date: row.end_date ?? '' };
  const { employment_type, ...rest } = from === 'project'
    ? { job_title: said(row.role), company: said(row.name), description: row.description ?? '', start_date: row.start_date ?? '', end_date: row.end_date ?? '' } as EntryRow
    : row;
  if (to === 'internship') return { ...rest, employment_type: 'Internship' };
  return INTERNSHIP.test(said(employment_type)) || !employment_type ? rest : { ...rest, employment_type };
}

/** A job may end in the month it began; the picker offers only months after the one given. */
export function monthBefore(date: unknown): string {
  const [, year, month] = said(date).match(/^(\d{4})-(\d{2})/) ?? [];
  if (!year) return '';
  return month === '01' ? `${Number(year) - 1}-12` : `${year}-${String(Number(month) - 1).padStart(2, '0')}`;
}

const linesOf = (section: WorkSection, row: EntryRow) =>
  section === 'projects' ? said(row.description) : ((row.highlights as string[] | null) ?? []).join('\n');

/** What they typed about this entry, also where the AI's lines now stand in its place. */
export function wordsOf(section: WorkSection, row: EntryRow, own: OwnWords[]): string {
  const lines = linesOf(section, row);
  const mine = lines && own.find((each) => each.section === section && each.polished.join('\n') === lines);
  if (mine) return mine.own;
  return typeof row.description === 'string' && row.description ? row.description : lines;
}

/** The other way of telling this entry: their words, or the AI's lines. Null once they have edited either. */
export function otherWords(section: WorkSection, row: EntryRow, own: OwnWords[]): { to: 'own' | 'improved'; values: EntryRow } | null {
  const lines = linesOf(section, row);
  const plain = section === 'projects' || !lines ? said(row.description) : '';
  for (const each of own) {
    if (each.section !== section || !each.polished.length) continue;
    const improved = each.polished.join('\n');
    if (lines === improved) return { to: 'own', values: section === 'projects' ? { description: each.own } : { description: each.own, highlights: [] } };
    if (plain === each.own) return { to: 'improved', values: section === 'projects' ? { description: improved } : { description: '', highlights: each.polished } };
  }
  return null;
}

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

/** The AI's lines, only where the words are still the ones it was given. */
export function withPolished<T extends Content>(content: T, entries: OwnWords[]): { content: T; changed: boolean } {
  let changed = false;
  const next = { ...content } as T;
  for (const section of ['experience', 'projects'] as const) {
    if (!rowsOf(content, section).length) continue;
    (next as Record<string, unknown>)[section] = rowsOf(content, section).map((row) => {
      const made = entries.find((each) => each.section === section && each.polished.length && each.own === said(row.description));
      if (!made || (section === 'experience' && linesOf(section, row))) return row;
      changed = true;
      return section === 'projects' ? { ...row, description: made.polished.join('\n') } : { ...row, description: '', highlights: made.polished };
    });
  }
  return { content: changed ? next : content, changed };
}

/** What still has to be said about one entry, by the box it belongs to. */
export function entryErrors(kind: EntryKind, row: EntryRow, words: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (kind === 'project') {
    if (!said(row.name)) errors.name = 'Enter the project’s name.';
  } else {
    if (!said(row.job_title)) errors.job_title = 'Enter your role.';
    if (!said(row.company)) errors.company = 'Enter the company.';
    if (!said(row.start_date)) errors.start_date = 'Choose the month and year you started.';
    if (!row.is_current && !said(row.end_date)) errors.end_date = 'Choose the month and year you left, or say you work here now.';
    else if (!row.is_current && resumeDatesOutOfOrder(said(row.start_date), said(row.end_date))) errors.end_date = 'This is before the month you started.';
  }
  if (words.trim().length < MIN_WORDS) errors.description = `Say a little more: at least ${MIN_WORDS} characters.`;
  return errors;
}

export const DEGREES = ['12th', 'ITI', 'Diploma', 'BA', 'B.Com', 'B.Sc', 'BBA', 'BCA', 'B.Tech', 'MBA', 'MCA'] as const;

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
