/** Jobs, internships and projects: each one a line to open, as many as they have. Used while building and on "Check your details". */
import React, { useState } from 'react';
import { View } from 'react-native';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { MonthYearPicker } from '@/components/inputs/MonthYearPicker';
import { TaxonomyField } from '@/components/inputs/TaxonomyField';
import { BuilderField } from '@/components/resume-builder/BuilderFields';
import { Segmented } from '@/components/ui/Segmented';
import { sections } from '@/screens/onboarding/resume-builder/model';
import type { CareerDetails } from '@/services/api/career';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { taxonomyKeys } from '@/services/api/taxonomyState';
import { CURRENCIES, NEW_JOB, NOTICE_PERIODS, NO_RECORDS, isNewJob, jobsBeside, monthsWorked, type CareerRecords, type JobRecord } from '@/utils/careerRecords';
import { asInternship, blankRow, isBlank, kindOf, linesOf, monthBefore, outOfOrder, regroup, spanOf, type EntryKind, type EntryRow } from '@/utils/quickResume';
import { formatSalaryInput } from '@/utils/salaryInput';
import { AddRow, Hint, Labelled, LinesBox, RemoveRow, SectionTitle, TextBox, Toggle, styles } from './QuickParts';

export type SaveAnswers = (values: Partial<ResumeBuilderContent>, records?: CareerRecords) => void;
/** The entry whose boxes are showing. One past the last is a new one, kept only once they type. */
export type OpenEntry = { kind: EntryKind; index: number } | null;
type Work = ReturnType<typeof useWork>;

export function useWork({ content, records = NO_RECORDS, patch }: { content: ResumeBuilderContent; records?: CareerRecords; patch: SaveAnswers }) {
  const work = (content.experience ?? []) as unknown as EntryRow[];
  const projects = (content.projects ?? []) as unknown as EntryRow[];
  // Sorted once, on opening: sorting as they type would move the entry at the word "Intern".
  const [sorted, setSorted] = useState<EntryKind[]>(() => work.map(kindOf));
  const kinds = sorted.length === work.length ? sorted : work.map(kindOf);
  const rows = (kind: EntryKind) => (kind === 'project' ? projects : work.filter((_, i) => kinds[i] === kind));
  const jobs = jobsBeside(rows('job'), records.jobs);
  const save = (kind: EntryKind, items: EntryRow[], kept: JobRecord[]) => {
    if (kind === 'project') { patch({ projects: items } as unknown as Partial<ResumeBuilderContent>); return; }
    const next = regroup(work, kinds, kind, kind === 'internship' ? items.map(asInternship) : items);
    setSorted(next.kinds);
    patch({ experience: next.rows } as unknown as Partial<ResumeBuilderContent>,
      kind === 'job' ? { ...records, jobs: kept.map((job, i) => ({ ...job, company_name: String(items[i].company ?? '').trim(), employment_start: String(items[i].start_date ?? '') })) } : undefined);
  };
  return {
    records, kinds, rows, jobs,
    change: (kind: EntryKind, index: number, values: EntryRow, record: Partial<JobRecord> = {}) => {
      const now = rows(kind);
      const items = index < now.length ? now.map((row, i) => (i === index ? { ...row, ...values } : row)) : [...now, { ...blankRow(kind), ...values }];
      save(kind, items, kind === 'job' ? items.map((_, i) => ({ ...(jobs[i] ?? NEW_JOB), ...(i === index ? record : {}) })) : []);
    },
    remove: (kind: EntryKind, index: number) => save(kind, rows(kind).filter((_, i) => i !== index), jobs.filter((_, i) => i !== index)),
    total: (years: number, months: number) => patch({}, { ...records, jobs, experience_years: years, experience_months: months }),
    /** Every job as an internship: a fresher said so. Nobody is paid a yearly salary for one. */
    noJobs: () => {
      setSorted(work.map(() => 'internship'));
      patch({ experience: work.map(asInternship) } as unknown as Partial<ResumeBuilderContent>, { ...records, jobs: [], experience_years: null, experience_months: null });
    },
    /** Without the ones opened and left empty. */
    tidy: () => {
      const paid = jobs.filter((job, i) => !isBlank(rows('job')[i]) || !isNewJob(job));
      const left = work.map((row, i) => !isBlank(row) || (kinds[i] === 'job' && !isNewJob(jobs[kinds.slice(0, i).filter((kind) => kind === 'job').length])));
      const made = projects.filter((row) => !isBlank(row));
      if (left.every(Boolean) && made.length === projects.length) return false;
      setSorted(kinds.filter((_, i) => left[i]));
      patch({ experience: work.filter((_, i) => left[i]), projects: made } as unknown as Partial<ResumeBuilderContent>, { ...records, jobs: paid });
      return true;
    },
  };
}
/** The job their profile speaks of: where they work now, or the first one. */
export const latestJob = (jobs: EntryRow[]) => Math.max(0, jobs.findIndex((job) => job.is_current));

export const WORDS: Record<EntryKind, { tab: string; title: string; one: string; none: string; most: number }> = {
  job: { tab: 'Job', title: 'Jobs', one: 'job', none: 'Add each place you have worked, the latest first.', most: 40 },
  internship: { tab: 'Internship', title: 'Internships', one: 'internship', none: 'Any internship, apprenticeship or articleship.', most: 40 },
  project: { tab: 'Project', title: 'Projects', one: 'project', none: 'Something you made, at college, at work or on your own.', most: 40 },
};
const YES_NO = [{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }] as const;
const LINES = 'Write one point on each line. Press Enter to start the next one.';
const text = (value: unknown) => String(value ?? '');
const titleOf = (kind: EntryKind, row: EntryRow) => text(kind === 'project' ? row.name : row.job_title || row.company).trim() || `New ${WORDS[kind].one}`;
const detailOf = (kind: EntryKind, row: EntryRow) => [kind === 'project' ? row.role : row.job_title ? row.company : '', spanOf(row)].filter(Boolean).join(' · ');

export function WorkSection({ kind, work, open, setOpen, errorsOf, needed, titled = true, look }: {
  kind: EntryKind;
  work: Work;
  open: OpenEntry;
  setOpen: (open: OpenEntry) => void;
  /** What each still needs, once they have tried to go on. */
  errorsOf?: (kind: EntryKind, index: number) => Record<string, string>;
  needed?: React.ReactNode;
  /** Off under a tab, which says it already. */
  titled?: boolean;
  look?: number;
}) {
  const { title, one, none, most } = WORDS[kind];
  const rows = work.rows(kind);
  const shown = open?.kind === kind && open.index >= rows.length ? [...rows, blankRow(kind)] : rows;
  return (
    <View style={styles.section}>
      {titled && <SectionTitle>{title}</SectionTitle>}
      {needed}
      {kind === 'job' && <TotalWork work={work} />}
      {!shown.length && <Hint>{none}</Hint>}
      {shown.map((row, index) => {
        const isOpen = open?.kind === kind && open.index === index;
        const errors = errorsOf?.(kind, index) ?? {};
        const form = { row, errors: { ...errors, ...(outOfOrder(row) ? { end_date: outOfOrder(row) as string } : {}) }, change: (values: EntryRow, record?: Partial<JobRecord>) => work.change(kind, index, values, record) };
        return (
          <Toggle key={index} title={titleOf(kind, row)} detail={detailOf(kind, row)} problem={Object.keys(errors).length ? 'Needs a few answers' : undefined}
            open={isOpen} look={look} onPress={() => setOpen(isOpen ? null : { kind, index })}>
            {kind === 'project' ? <ProjectForm {...form} /> : <PlaceForm {...form} kind={kind} job={kind === 'job' ? work.jobs[index] ?? NEW_JOB : undefined} />}
            <RemoveRow label={`Remove this ${one}`} onPress={() => { if (index < rows.length) work.remove(kind, index); setOpen(null); }} />
          </Toggle>
        );
      })}
      {shown.length < most && <AddRow label={shown.length ? `Add another ${one}` : `Add ${one}`} onPress={() => setOpen({ kind, index: rows.length })} />}
    </View>
  );
}

const YEARS = Array.from({ length: 51 }, (_, n) => ({ value: String(n), label: n === 50 ? '50+ years' : `${n} ${n === 1 ? 'year' : 'years'}` }));
const MONTHS = Array.from({ length: 12 }, (_, n) => ({ value: String(n), label: `${n} ${n === 1 ? 'month' : 'months'}` }));
/** Counted from the dates of the jobs until they choose it themselves. */
function TotalWork({ work }: { work: Work }) {
  const { experience_years: years, experience_months: months } = work.records;
  const counted = years === null && months === null ? monthsWorked(work.rows('job')) : null;
  const total = counted === null ? { years, months } : { years: Math.min(50, Math.floor(counted / 12)), months: counted % 12 };
  return (
    <Labelled label="Total work experience" hint={counted === null ? undefined : 'Counted from your dates. Change it if it is not right.'}>
      <View style={styles.row}>
        <View style={styles.fill}><DropdownSelect value={text(total.years)} options={YEARS} placeholder="Years" modalTitle="Total work experience: years" onChange={(value) => work.total(Number(value), total.months ?? 0)} /></View>
        <View style={styles.fill}><DropdownSelect value={text(total.months)} options={MONTHS} placeholder="Months" modalTitle="Total work experience: months" onChange={(value) => work.total(total.years ?? 0, Number(value))} /></View>
      </View>
    </Labelled>
  );
}

type FormProps = { row: EntryRow; errors: Record<string, string>; change: (values: EntryRow, record?: Partial<JobRecord>) => void };
/** What only an uploaded resume says, shown where it does. */
const EXTRA = sections.experience?.fields.filter((field) => ['location', 'employment_type', 'skills_used'].includes(field.key)) ?? [];
const yearOnly = (date: unknown) => (/^\d{4}$/.test(text(date)) ? `Your resume says ${text(date)}. Choose the month too.` : undefined);

function PlaceForm({ kind, row, job, errors, change }: FormProps & { kind: EntryKind; job?: JobRecord }) {
  const [extra] = useState(() => EXTRA.filter(({ key }) => (Array.isArray(row[key]) ? (row[key] as unknown[]).length : row[key] && !(kind === 'internship' && key === 'employment_type'))));
  const now = typeof row.is_current === 'boolean' ? (row.is_current ? 'YES' : 'NO') : '';
  const asked = job ? 'Are you currently employed here?' : 'Are you still interning here?';
  return <>
    <Labelled label={asked} error={errors.is_current}>
      <Segmented label={asked} options={YES_NO} value={now as 'YES'} onChange={(value) => (value === 'YES' ? change({ is_current: true, end_date: '' }) : change({ is_current: false }, { notice_period: '' }))} />
    </Labelled>
    <TextBox label="Company name" value={text(row.company)} onChangeText={(company) => change({ company })} error={errors.company} placeholder="e.g. Reliance Retail" />
    <TextBox label={job ? 'Job title' : 'Your role'} value={text(row.job_title)} onChangeText={(job_title) => change({ job_title })} error={errors.job_title} placeholder={job ? 'e.g. Sales executive' : 'e.g. Marketing intern'} />
    <Labelled label={job ? 'Employment starting month' : 'Starting month'} error={errors.start_date} hint={yearOnly(row.start_date)}>
      <MonthYearPicker dateKind="starting" value={text(row.start_date).slice(0, 7)} invalid={Boolean(errors.start_date)} onChange={(start_date) => change({ start_date })} />
    </Labelled>
    {now === 'NO' && <Labelled label={job ? 'Employment ending month' : 'Ending month'} error={errors.end_date} hint={yearOnly(row.end_date)}>
      <MonthYearPicker dateKind="ending" after={monthBefore(row.start_date)} value={text(row.end_date).slice(0, 7)} invalid={Boolean(errors.end_date)} onChange={(end_date) => change({ end_date })} />
    </Labelled>}
    {job && <>
      <View style={[styles.row, styles.apart]}>
        <View style={styles.currency}><Labelled label="Salary currency">
          <DropdownSelect value={job.annual_salary_currency} options={CURRENCIES} modalTitle="Salary currency" onChange={(value) => change({}, { annual_salary_currency: value })} />
        </Labelled></View>
        <View style={styles.fill}><TextBox label="Annual salary" value={formatSalaryInput(job.annual_salary, job.annual_salary_currency)} keyboardType="number-pad" maxLength={13} placeholder="e.g. 3,60,000" error={errors.annual_salary}
          onChangeText={(typed) => change({}, { annual_salary: Number(typed.replace(/\D/g, '').slice(0, 9)) || null })} /></View>
      </View>
      <Hint>Your salary is only for your profile. It is never on your resume.</Hint>
      {now === 'YES' && <Labelled label="Notice period" error={errors.notice_period}>
        <DropdownSelect value={job.notice_period} options={NOTICE_PERIODS} placeholder="Choose one" modalTitle="Notice period" invalid={Boolean(errors.notice_period)} onChange={(value) => change({}, { notice_period: value })} />
      </Labelled>}
      {taxonomyKeys.map((key) => (
        <Labelled key={key} label={TAXONOMY[key]}>
          <TaxonomyField fieldKey={key} label={TAXONOMY[key]} details={job as CareerDetails} onChange={(next) => change({}, next as unknown as JobRecord)} />
        </Labelled>
      ))}
    </>}
    {extra.map((field) => <BuilderField key={field.key} field={field} value={row[field.key]} onChange={(value) => change({ [field.key]: value })} />)}
    <LinesBox label="Description" optional hint={LINES} value={linesOf(row)} onChange={(highlights) => change({ description: '', highlights })} placeholder="e.g. Handled 40 customers a day at the billing counter" />
  </>;
}
const TAXONOMY = { industry: 'Industry', department: 'Department', role_category: 'Role category', job_role: 'Job role' } as const;

const TOOLS = sections.projects?.fields.find((field) => field.key === 'technologies');
function ProjectForm({ row, errors, change }: FormProps) {
  return <>
    <TextBox label="Project name" value={text(row.name)} onChangeText={(name) => change({ name })} error={errors.name} placeholder="e.g. Shop billing app" />
    <TextBox label="Your role" optional value={text(row.role)} onChangeText={(role) => change({ role })} placeholder="e.g. Built it alone" />
    <Labelled label="Starting month (optional)" hint={yearOnly(row.start_date)}>
      <MonthYearPicker dateKind="starting" value={text(row.start_date).slice(0, 7)} onChange={(start_date) => change({ start_date })} />
    </Labelled>
    <Labelled label="Ending month (optional)" error={errors.end_date} hint={yearOnly(row.end_date)}>
      <MonthYearPicker dateKind="ending" after={monthBefore(row.start_date)} value={text(row.end_date).slice(0, 7)} onChange={(end_date) => change({ end_date })} />
    </Labelled>
    {TOOLS && <BuilderField field={{ ...TOOLS, label: 'Technologies used, separated by commas (optional)' }} value={row.technologies} onChange={(technologies) => change({ technologies })} />}
    <TextBox label="Project link" optional value={text(row.url)} onChangeText={(url) => change({ url })} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={500} placeholder="e.g. github.com/meena/billing" />
    <TextBox label="Description" multiline value={text(row.description)} onChangeText={(description) => change({ description })} error={errors.description} hint={LINES} placeholder="What it does, and which part you made" />
  </>;
}
