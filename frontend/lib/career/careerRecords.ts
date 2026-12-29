/**
 * What a job or a course holds beside its resume entry (2026-12-28): salary,
 * notice period, industry, course type. Employers read the resume, so these are
 * kept apart from it, on the student's own profile. The rules are the server's
 * (`candidate/records.py`); a record names the entry it belongs to.
 */
import type { EntryRow } from './quickResume';

export type JobRecord = {
  company_name: string; job_title: string; employment_start: string; annual_salary_currency: string; annual_salary: number | null; notice_period: string;
  industry: string; industry_id: string | null; department: string; department_id: string | null;
  role_category: string; role_category_id: string | null; job_role: string; job_role_id: string | null; taxonomy_others: Record<string, string>;
};
export type EducationRecord = {
  qualification: string; institution: string; starting_year: number | null;
  highest_qualification: string; highest_qualification_id: string | null; course: string; course_id: string | null;
  specialization: string; specialization_id: string | null; education_others: Record<string, string>; course_type: string;
};
export type CareerRecords = { experience_years: number | null; experience_months: number | null; jobs: JobRecord[]; education: EducationRecord[] };

export const NEW_JOB: JobRecord = {
  company_name: '', job_title: '', employment_start: '', annual_salary_currency: 'INR', annual_salary: null, notice_period: '',
  industry: '', industry_id: null, department: '', department_id: null, role_category: '', role_category_id: null, job_role: '', job_role_id: null, taxonomy_others: {},
};
export const NEW_STUDY: EducationRecord = {
  qualification: '', institution: '', starting_year: null, highest_qualification: '', highest_qualification_id: null, course: '', course_id: null,
  specialization: '', specialization_id: null, education_others: {}, course_type: '',
};
export const NO_RECORDS: CareerRecords = { experience_years: null, experience_months: null, jobs: [], education: [] };

// The server's own choices and words. A test holds them equal.
export const CURRENCIES = [{ value: 'INR', label: '₹ INR' }, { value: 'USD', label: '$ USD' }];
export const NOTICE_PERIODS = [
  { value: 'IMMEDIATE', label: 'Immediately' }, { value: '15_DAYS', label: '15 days' }, { value: '30_DAYS', label: '30 days' },
  { value: '60_DAYS', label: '60 days' }, { value: '90_DAYS', label: '90 days' }, { value: 'MORE_THAN_90_DAYS', label: 'More than 90 days' },
];
export const COURSE_TYPES = [
  { value: 'FULL_TIME', label: 'Full time' }, { value: 'PART_TIME', label: 'Part time' }, { value: 'DISTANCE', label: 'Distance learning' }, { value: 'ONLINE', label: 'Online' },
];

const said = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
type Name = [string, string, string];
const named = (...parts: unknown[]) => parts.map((part) => String(part ?? '').trim().toLowerCase()) as Name;

/** Each entry's record, the surest match first. One is never used twice. */
function beside<T>(entries: Name[], records: T[], nameOf: (record: T) => Name): (T | undefined)[] {
  const left = [...records];
  const found: (T | undefined)[] = entries.map(() => undefined);
  const same: ((a: Name, b: Name) => boolean)[] = [
    (a, b) => a.every((part, i) => part === b[i]),
    (a, b) => Boolean(a[0]) && a[0] === b[0] && a[2] === b[2],
    // A company or a college spelled better than before.
    (a, b) => Boolean(a[1]) && a[1] === b[1] && a[2] === b[2],
  ];
  for (const rule of same) entries.forEach((entry, i) => {
    const at = found[i] === undefined ? left.findIndex((record) => rule(entry, nameOf(record))) : -1;
    if (at >= 0) [found[i]] = left.splice(at, 1);
  });
  return found;
}

const asJob = (record: JobRecord, row: EntryRow): JobRecord => ({ ...record, company_name: said(row.company), job_title: said(row.job_title), employment_start: said(row.start_date) });
/** One record for each job, in the jobs' order. */
export const jobsBeside = (rows: EntryRow[], records: JobRecord[]): JobRecord[] =>
  beside(rows.map((row) => named(row.company, said(row.start_date).slice(0, 7), '')), records, (each) => named(each.company_name, each.employment_start.slice(0, 7), ''))
    .map((record, i) => asJob(record ?? NEW_JOB, rows[i]));
export const isNewJob = (record: JobRecord) => record.annual_salary === null && !record.notice_period && !record.industry && !Object.keys(record.taxonomy_others).length;

/** Every month worked, once. Null while a date is missing. */
export function monthsWorked(rows: EntryRow[], now = new Date().toISOString().slice(0, 7)): number | null {
  const covered = new Set<number>();
  const count = (date: string) => (/^\d{4}-\d{2}/.test(date) ? Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) : NaN);
  for (const row of rows) {
    const from = count(said(row.start_date));
    const to = count(row.is_current ? now : said(row.end_date));
    if (!(from <= to)) return null;
    for (let month = from; month <= to; month += 1) covered.add(month);
  }
  return covered.size || null;
}

export type Level = 'phd' | 'masters' | 'bachelors';
/** Highest first: "Post Graduation" is also a graduation. */
const LEVELS: { level: Level; rule: RegExp; title: string }[] = [
  { level: 'phd', rule: /ph\.?\s?d|doctor/i, title: 'PhD' },
  { level: 'masters', rule: /post[\s-]?grad|master/i, title: 'Master’s degree' },
  { level: 'bachelors', rule: /graduat|bachelor/i, title: 'Bachelor’s degree' },
];
export const levelTitle = (level: Level) => LEVELS.find((each) => each.level === level)?.title ?? '';
export const levelNamed = (name: string) => LEVELS.find(({ rule }) => rule.test(name))?.level ?? null;
const OTHERS = '__other__';
const isOther = (record: EducationRecord) => Object.hasOwn(record.education_others, 'highest_qualification');
/** Only a choice from the list has a level: typed text would change it half-way through a word. */
const levelOf = (record: EducationRecord) => (record.highest_qualification_id ? levelNamed(record.highest_qualification) : null);
const keyOf = (record: EducationRecord) => levelOf(record) ?? (isOther(record) ? OTHERS : record.highest_qualification);

export interface Study { level: Level | null; row: EntryRow; record: EducationRecord }
export interface Studies { asked: Study[]; others: Study[] }
type Options = { id: string; name: string }[];

function blankStudy(level: Level, options: Options): Study {
  const option = options.find((each) => levelNamed(each.name) === level);
  return { level, row: {}, record: option ? { ...NEW_STUDY, highest_qualification: option.name, highest_qualification_id: option.id } : NEW_STUDY };
}

/** What each qualification holds beside the resume, in the order of the rows. */
export const recordsBeside = (rows: EntryRow[], records: EducationRecord[]): EducationRecord[] =>
  beside(rows.map((row) => named(row.institution, said(row.start_date).slice(0, 4), row.qualification)), records,
    (each) => named(each.institution, each.starting_year, each.qualification)).map((record) => record ?? NEW_STUDY);

/** The highest and each one below it, down to the Bachelor's; then what else the resume says. */
export function studiesOf(rows: EntryRow[], records: EducationRecord[], options: Options): Studies {
  const kept = recordsBeside(rows, records);
  const all = rows.map((row, i): Study => ({ row, record: kept[i], level: levelOf(kept[i]) }));
  const top = LEVELS.findIndex(({ level }) => all.some((study) => study.level === level));
  const asked = top < 0 ? all.slice(0, 1) : LEVELS.slice(top).map(({ level }) => all.find((study) => study.level === level) ?? blankStudy(level, options));
  return { asked, others: all.filter((study) => !asked.includes(study)) };
}

export const isBlankStudy = ({ row, record }: Study) =>
  (!said(row.qualification) || said(row.qualification) === record.highest_qualification) && !['field_of_study', 'institution', 'start_date', 'end_date', 'grade', 'description', 'location'].some((key) => said(row[key])) && !record.course && !record.course_type;

/** As the draft holds them. One below the highest that was never filled in is left out. */
export function writeStudies({ asked, others }: Studies): { education: EntryRow[]; records: EducationRecord[] } {
  const all = [...asked.filter((study, i) => i === 0 || !isBlankStudy(study)), ...others];
  return {
    education: all.map((study) => study.row),
    records: all.map(({ row, record }) => ({ ...record, qualification: said(row.qualification), institution: said(row.institution), starting_year: Number(said(row.start_date).slice(0, 4)) || null })),
  };
}

/** What the resume calls it: the course, or for school the class with its board. */
const nameOf = ({ course, highest_qualification: highest }: EducationRecord) =>
  course && /^(1[02]th|below)/i.test(highest) ? `${highest} (${course})` : course || highest;

/** A choice from the lists, and what the resume then says. Words read from their file stay until they choose a course. */
export function withCourse(study: Study, record: EducationRecord): Study {
  const before = study.record;
  const row = { ...study.row };
  if (record.course !== before.course || !said(row.qualification) || row.qualification === before.highest_qualification) row.qualification = nameOf(record);
  const plain = (name: string) => (/not applicable/i.test(name) ? '' : name);
  const subject = plain(record.specialization);
  // Written only when it changes: a file they changed nothing in stays their resume.
  if ((subject || said(row.field_of_study) === plain(before.specialization)) && said(row.field_of_study) !== subject) row.field_of_study = subject;
  return { level: levelOf(record), row, record };
}

/** Another highest qualification. What was typed under the one before waits in `stash`, for a change of mind. */
export function withHighest(rows: EntryRow[], records: EducationRecord[], options: Options, chosen: EducationRecord, stash: Map<string, Study>): Studies {
  const now = studiesOf(rows, records, options);
  const [top] = now.asked;
  if (top && (!keyOf(top.record) || keyOf(top.record) === keyOf(chosen))) {
    const changed = withCourse(top, { ...chosen, course_type: top.record.course_type });
    const next = writeStudies({ asked: [changed, ...now.asked.slice(1)], others: now.others });
    return studiesOf(next.education, next.records, options);
  }
  now.asked.forEach((study) => stash.set(keyOf(study.record), study));
  const key = keyOf(chosen);
  if (!key) return { asked: [], others: now.others };
  const level = levelOf(chosen);
  const fresh = withCourse({ level, row: {}, record: NEW_STUDY }, { ...NEW_STUDY, highest_qualification: chosen.highest_qualification, highest_qualification_id: chosen.highest_qualification_id, education_others: isOther(chosen) ? { highest_qualification: chosen.highest_qualification } : {} });
  if (!level) return { asked: [stash.get(key) ?? fresh], others: now.others };
  const below = LEVELS.slice(LEVELS.findIndex((each) => each.level === level) + 1);
  return { asked: [stash.get(key) ?? fresh, ...below.map((each) => stash.get(each.level) ?? blankStudy(each.level, options))], others: now.others };
}
