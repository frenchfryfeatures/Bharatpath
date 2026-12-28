/**
 * One way to show a job, an internship, a project or a qualification (2026-12-29):
 * its title, one line about it, a bullet for each line, and every answer. The boxes
 * and their labels are `entryFields.ts`.
 */
import { COURSE_TYPES, NOTICE_PERIODS, type EducationRecord, type JobRecord } from './careerRecords';
import { ENTRY_FIELDS, type EntryType } from './entryFields';
import { linesOf, monthOf, spanOf, type EntryRow } from './quickResume';
import { formatSalaryDisplay } from './salaryInput';

export interface EntryFact { label: string; value: string; private: boolean }
export interface EntryView { title: string; detail: string; lines: string[]; facts: EntryFact[] }

const said = (value: unknown) => (Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '').trim();
const yearOf = (date: unknown) => said(date).slice(0, 4);
const nameIn = (options: { value: string; label: string }[], value: unknown) => options.find((each) => each.value === value)?.label ?? '';

function answer(type: EntryType, key: string, row: EntryRow, record: Partial<JobRecord & EducationRecord>): string {
  switch (key) {
    case 'start_date': return type === 'study' ? yearOf(row.start_date) : monthOf(said(row.start_date));
    case 'end_date': return type === 'study' ? yearOf(row.end_date) : row.is_current ? 'Present' : monthOf(said(row.end_date));
    case 'annual_salary': return record.annual_salary ? formatSalaryDisplay(record.annual_salary, record.annual_salary_currency) : '';
    case 'notice_period': return row.is_current === false ? '' : nameIn(NOTICE_PERIODS, record.notice_period);
    case 'course_type': return nameIn(COURSE_TYPES, record.course_type);
    // What the resume says, which is what is printed; the choice from the list when it says nothing.
    case 'course': return said(row.qualification) || said(record.course);
    case 'specialization': return said(row.field_of_study) || said(record.specialization);
    default: return said(row[key]) || said(record[key as keyof typeof record]);
  }
}

/** `record`: what only the student and our team read. `level`: the level of a qualification, when it is known. */
export function entryView(type: EntryType, row: EntryRow, more: { record?: Partial<JobRecord> | Partial<EducationRecord>; level?: string } = {}): EntryView {
  const facts = ENTRY_FIELDS[type].filter((field) => field.shown && field.key !== 'description')
    .map((field) => ({ label: field.shown, value: answer(type, field.key, row, more.record ?? {}), private: Boolean(field.private) }))
    .filter((fact) => fact.value);
  const line = (...parts: unknown[]) => parts.map(said).filter(Boolean).join(' · ');
  if (type === 'project') return { title: said(row.name), detail: line(row.role, spanOf(row)), lines: linesOf(row), facts };
  if (type !== 'study') return { title: said(row.job_title) || said(row.company), detail: line(said(row.job_title) ? row.company : '', spanOf(row)), lines: linesOf(row), facts };
  const [name, chosen] = [said(row.qualification), said(more.record && 'highest_qualification' in more.record ? more.record.highest_qualification : '')];
  const years = [yearOf(row.start_date), yearOf(row.end_date)].filter(Boolean).join(' – ');
  return { title: more.level || name || chosen, detail: line(more.level && name !== chosen ? name : '', row.institution, years, row.grade), lines: linesOf(row), facts };
}
