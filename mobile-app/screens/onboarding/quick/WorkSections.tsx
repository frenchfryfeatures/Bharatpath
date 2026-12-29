/** Jobs, internships and projects: each one a line to open, as many as they have. The same boxes wherever a student edits them (`entryFields.ts`). */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { AppAlert } from '@/components/feedback/AppAlert';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { MonthYearPicker } from '@/components/inputs/MonthYearPicker';
import { TaxonomyField } from '@/components/inputs/TaxonomyField';
import { EntryDiff, FieldDiff, useChanged } from '@/components/resume-builder/DraftChanges';
import { BuilderField } from '@/components/resume-builder/BuilderFields';
import { Segmented } from '@/components/ui/Segmented';
import { parseSalaryInput } from '@/screens/onboarding/conversationValidation';
import { sections } from '@/screens/onboarding/resume-builder/model';
import type { CareerDetails } from '@/services/api/career';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { taxonomyKeys } from '@/services/api/taxonomyState';
import { CURRENCIES, NEW_JOB, NOTICE_PERIODS, NO_RECORDS, isNewJob, jobsBeside, monthsWorked, type CareerRecords, type JobRecord } from '@/utils/careerRecords';
import { LIMITS } from '@/utils/entryFields';
import { entryView } from '@/utils/entryView';
import { asInternship, asJob, blankRow, isBlank, kindOf, linesOf, monthBefore, regroup, workOrder, wrongDates, type EntryKind, type EntryRow } from '@/utils/quickResume';
import { formatSalaryDisplay, formatSalaryInput } from '@/utils/salaryInput';
import { AddRow, Hint, Labelled, LinesBox, ListTitle, MoreDetails, MoveRow, RemoveRow, SectionTitle, TextBox, Toggle, styles } from './QuickParts';

export type SaveAnswers = (values: Partial<ResumeBuilderContent>, records?: CareerRecords) => void;
/** The entry whose boxes are showing. One past the last is an empty tab's first, kept once they type in it or close it. */
export type OpenEntry = { kind: EntryKind; index: number } | null;
type Work = ReturnType<typeof useWork>;

/** What each entry is, and the order they are shown in: both from when the page opened. Sorting while they type
 *  would move the entry at the word "Intern", or at a new month. */
const placed = (work: EntryRow[]) => ({ kinds: work.map(kindOf), order: workOrder(work) });

export function useWork({ content, records = NO_RECORDS, patch }: { content: ResumeBuilderContent; records?: CareerRecords; patch: SaveAnswers }) {
  const work = (content.experience ?? []) as unknown as EntryRow[];
  const projects = (content.projects ?? []) as unknown as EntryRow[];
  const [opened, setOpened] = useState(() => placed(work));
  const { kinds, order } = opened.kinds.length === work.length ? opened : placed(work);
  /** A salary they typed that cannot be read, by the job's place in what is kept. */
  const [unread, setUnread] = useState<Record<number, string>>({});
  /** Of the jobs made an internship, in case they change their mind. */
  const stash = useRef<JobRecord[]>([]);

  // What is kept stays in its own order; only the page shows the latest first.
  const heldAt = (kind: EntryKind) => (kind === 'project' ? projects.map((_, i) => i) : work.flatMap((_, i) => (kinds[i] === kind ? [i] : [])));
  const shownAt = (kind: EntryKind) => (kind === 'project' ? heldAt(kind) : order.filter((i) => kinds[i] === kind));
  const rowAt = (kind: EntryKind, i: number) => (kind === 'project' ? projects : work)[i];
  const rows = (kind: EntryKind) => shownAt(kind).map((i) => rowAt(kind, i));
  const held = heldAt('job');
  const kept = jobsBeside(held.map((i) => work[i]), records.jobs);
  const recordAt = (i: number) => kept[held.indexOf(i)] ?? NEW_JOB;
  const jobs = shownAt('job').map(recordAt);

  const written = (rowsOf: EntryRow[], all: JobRecord[]) => ({ ...records, jobs: all.map((job, i) => ({ ...job, company_name: String(rowsOf[i].company ?? '').trim(), employment_start: String(rowsOf[i].start_date ?? '') })) });
  /** One group as it now is, in the order it is kept. */
  const save = (kind: EntryKind, items: EntryRow[], all: JobRecord[], nextOrder = order) => {
    if (kind === 'project') { patch({ projects: items } as unknown as Partial<ResumeBuilderContent>); return; }
    const next = regroup(work, kinds, kind, kind === 'internship' ? items.map(asInternship) : items);
    setOpened({ kinds: next.kinds, order: nextOrder });
    patch({ experience: next.rows } as unknown as Partial<ResumeBuilderContent>, kind === 'job' ? written(items, all) : undefined);
  };
  const list = (kind: EntryKind) => heldAt(kind).map((i) => rowAt(kind, i));
  const recordsOf = (kind: EntryKind) => (kind === 'job' ? kept : []);
  const add = (kind: EntryKind, count = 1, values: EntryRow = {}, record: Partial<JobRecord> = {}) => {
    const fresh = Array.from({ length: count }, (_, n) => n);
    save(kind, [...list(kind), ...fresh.map(() => ({ ...blankRow(kind), ...values }))], kind === 'job' ? [...kept, ...fresh.map(() => ({ ...NEW_JOB, ...record }))] : [], [...order, ...fresh.map((n) => work.length + n)]);
  };
  return {
    records, kinds, rows, jobs,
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
      if (kind !== 'project') setUnread(Object.fromEntries(Object.entries(unread).filter(([i]) => Number(i) !== gone).map(([i, typed]) => [after(Number(i)), typed])));
      save(kind, list(kind).filter((_, i) => i !== at), recordsOf(kind).filter((_, i) => i !== at), kind === 'project' ? order : order.filter((i) => i !== gone).map(after));
    },
    /** A job was an internship, or the other way round. False while its own title says it is an internship. */
    move: (kind: 'job' | 'internship', index: number): boolean => {
      const at = shownAt(kind)[index];
      const to = kind === 'job' ? 'internship' : 'job';
      const row = to === 'job' ? asJob(work[at]) : asInternship(work[at]);
      if (kindOf(row) !== to) return false;
      if (kind === 'job') stash.current.unshift(recordAt(at));
      const back = to === 'job' ? jobsBeside([row], stash.current)[0] : NEW_JOB;
      const nextKinds = kinds.map((each, i) => (i === at ? to : each));
      const next = work.map((each, i) => (i === at ? row : each));
      const now = next.flatMap((_, i) => (nextKinds[i] === 'job' ? [i] : []));
      setOpened({ kinds: nextKinds, order: [...order.filter((i) => i !== at), at] });
      patch({ experience: next } as unknown as Partial<ResumeBuilderContent>, written(now.map((i) => next[i]), now.map((i) => (i === at ? back : recordAt(i)))));
      return true;
    },
    /** What they typed for a salary, read on every change. What cannot be read is never kept as another number. */
    pay: (index: number, typed: string, currency: string) => {
      const at = shownAt('job')[index] ?? work.length;
      const { value, error } = typed.trim() ? parseSalaryInput(typed, currency) : { value: null, error: undefined };
      setUnread({ ...Object.fromEntries(Object.entries(unread).filter(([i]) => Number(i) !== at)), ...(error ? { [at]: typed } : {}) });
      const record = { annual_salary: error ? null : (value as number | null) || null, annual_salary_currency: currency };
      if (at < work.length) save('job', list('job'), kept.map((job, i) => (held[i] === at ? { ...job, ...record } : job)));
      else add('job', 1, {}, record);
    },
    typedPay: (index: number): string | undefined => unread[shownAt('job')[index] ?? work.length],
    /** What cannot be true of an entry, finished or not. */
    mistakes: (kind: EntryKind, index: number): Record<string, string> => {
      const at = shownAt(kind)[index];
      if (at === undefined) return {};
      const typed = kind === 'job' ? unread[at] : undefined;
      return { ...wrongDates(rowAt(kind, at)), ...(typed ? { annual_salary: parseSalaryInput(typed, recordAt(at).annual_salary_currency).error ?? '' } : {}) };
    },
    total: (years: number, months: number) => patch({}, { ...written(held.map((i) => work[i]), kept), experience_years: years, experience_months: months }),
    /** Every job as an internship: a fresher said so. Nobody is paid a yearly salary for one. */
    noJobs: () => {
      setOpened({ kinds: work.map(() => 'internship'), order });
      patch({ experience: work.map(asInternship) } as unknown as Partial<ResumeBuilderContent>, { ...records, jobs: [], experience_years: null, experience_months: null });
    },
  };
}
/** The job their profile speaks of: where they work now, or the latest to start. An empty one is not it. */
export const latestJob = (jobs: EntryRow[]) => workOrder(jobs).find((i) => !isBlank(jobs[i])) ?? 0;

export const WORDS: Record<EntryKind, { tab: string; title: string; one: string; none: string }> = {
  job: { tab: 'Job', title: 'Jobs', one: 'job', none: 'Add each place you have worked, the latest first.' },
  internship: { tab: 'Internship', title: 'Internships', one: 'internship', none: 'Any internship, apprenticeship or articleship.' },
  project: { tab: 'Project', title: 'Projects', one: 'project', none: 'Something you made, at college, at work or on your own.' },
};
/** What the draft's changes call each list. */
const LISTED: Record<EntryKind, string> = { job: 'Experience', internship: 'Internships', project: 'Projects' };
const YES_NO = [{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }] as const;
const LINES = 'Write one point on each line. Press Enter to start the next one.';
const text = (value: unknown) => String(value ?? '');

export function WorkSection({ kind, work, open, setOpen, errorsOf, needed, titled = true, addBeside = false, look, lastOne = false }: {
  kind: EntryKind;
  work: Work;
  open: OpenEntry;
  setOpen: (open: OpenEntry) => void;
  /** What each still needs, once they have tried to go on. */
  errorsOf?: (kind: EntryKind, index: number) => Record<string, string>;
  needed?: React.ReactNode;
  /** Off under a tab, which says it already. */
  titled?: boolean;
  /** All three lists on one page: the button is beside the name, not a line of its own. */
  addBeside?: boolean;
  look?: number;
  /** On a saved profile, taking out the only job makes them a fresher: say so first. */
  lastOne?: boolean;
}) {
  const { title, one, none } = WORDS[kind];
  const rows = work.rows(kind);
  const shown = open?.kind === kind && open.index >= rows.length ? [...rows, blankRow(kind)] : rows;
  const full = kind === 'project' ? shown.length >= LIMITS.projects : shown.length + work.rows(kind === 'job' ? 'internship' : 'job').length >= LIMITS.work;
  const addLabel = shown.length ? `Add another ${one}` : `Add ${one}`;
  const add = () => { work.add(kind, shown.length - rows.length + 1); setOpen({ kind, index: shown.length }); };
  const move = (from: 'job' | 'internship', index: number) => {
    const to = from === 'job' ? 'internship' : 'job';
    const go = () => { const next = work.rows(to).length; if (work.move(from, index)) setOpen({ kind: to, index: next }); };
    const name = text(rows[index].job_title).trim();
    if (to === 'job' && kindOf(asJob(rows[index])) === 'internship') AppAlert.alert('Change “Your role” first', `“${name}” says it was an internship. Give it the title you had in the job, then press this again.`);
    else if (from === 'job' && !isNewJob(work.jobs[index])) AppAlert.alert('Was this an internship?', 'We will move it to Internships. Its salary, notice period and industry are only for jobs, so they are removed when this is saved.', [
      { text: 'Keep it as a job', style: 'cancel' }, { text: 'Move it', onPress: go },
    ]);
    else go();
  };
  const remove = (index: number) => {
    const go = () => { if (index < rows.length) work.remove(kind, index); setOpen(null); };
    if (!lastOne || kind !== 'job' || isBlank(rows[index] ?? {}) || rows.filter((row) => !isBlank(row)).length > 1) { go(); return; }
    AppAlert.alert('Remove your only job?', 'Its salary, notice period and total work experience go with it, and your profile will say you are a fresher.', [
      { text: 'Keep it', style: 'cancel' }, { text: 'Remove it', style: 'destructive', onPress: go },
    ]);
  };
  return (
    <View style={styles.section}>
      {titled && (addBeside ? <ListTitle label={addLabel} add={full ? undefined : add}>{title}</ListTitle> : <SectionTitle>{title}</SectionTitle>)}
      {needed}
      {kind === 'job' && !addBeside && <TotalWork work={work} />}
      {!shown.length && <Hint>{none}</Hint>}
      <FieldDiff of={LISTED[kind]} />
      <FieldDiff titled of={`${LISTED[kind]} · Order`} />
      {shown.map((row, index) => {
        const isOpen = open?.kind === kind && open.index === index;
        const errors = { ...(errorsOf?.(kind, index) ?? {}), ...work.mistakes(kind, index) };
        const form = { row, errors, change: (values: EntryRow, record?: Partial<JobRecord>) => work.change(kind, index, values, record) };
        const view = entryView(kind, row);
        return (
          <EntryDiff.Provider key={index} value={{ section: kind === 'project' ? 'Projects' : 'Experience', index: work.placeOf(kind, index) }}>
          <Toggle title={view.title || `New ${one}`} detail={view.detail} problem={Object.keys(errors).length ? 'Needs a few answers' : undefined}
            open={isOpen} look={look} onPress={() => { if (isOpen && index >= rows.length) work.add(kind); setOpen(isOpen ? null : { kind, index }); }}>
            <FieldDiff of="" />
            {kind === 'project' ? <ProjectForm {...form} /> : <PlaceForm {...form} job={kind === 'job' ? work.jobs[index] ?? NEW_JOB : undefined}
              pay={kind === 'job' ? <Salary job={work.jobs[index] ?? NEW_JOB} typed={work.typedPay(index)} tried={Boolean(errorsOf?.(kind, index).annual_salary)} error={errors.annual_salary} onChange={(typed, currency) => work.pay(index, typed, currency)} /> : null} />}
            {kind !== 'project' && index < rows.length && !isBlank(row) && <MoveRow label={kind === 'job' ? 'This was an internship' : 'This was a job'} onPress={() => move(kind, index)} />}
            <RemoveRow label={`Remove this ${one}`} onPress={() => remove(index)} />
          </Toggle>
          </EntryDiff.Provider>
        );
      })}
      {full && <Hint>{kind === 'project' ? `You can add up to ${LIMITS.projects} projects.` : `You can add up to ${LIMITS.work} jobs and internships together.`}</Hint>}
      {!full && !addBeside && <AddRow label={addLabel} onPress={add} />}
      {kind === 'job' && addBeside && <TotalWork work={work} />}
    </View>
  );
}

const YEARS = Array.from({ length: 51 }, (_, n) => ({ value: String(n), label: n === 50 ? '50+ years' : `${n} ${n === 1 ? 'year' : 'years'}` }));
const MONTHS = Array.from({ length: 12 }, (_, n) => ({ value: String(n), label: `${n} ${n === 1 ? 'month' : 'months'}` }));
/** Counted from the dates of the jobs until they choose it themselves. */
function TotalWork({ work }: { work: Work }) {
  const { experience_years: years, experience_months: months } = work.records;
  const counted = years === null && months === null ? monthsWorked(work.rows('job').filter((row) => !isBlank(row))) : null;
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
const [PLACE, SKILLS] = ['location', 'skills_used'].map((key) => sections.experience?.fields.find((field) => field.key === key));
const KINDS = ['Full time', 'Part time', 'Contract', 'Freelance', 'Temporary', 'Volunteer'];
const oneOf = (value: string) => (!value || KINDS.includes(value) ? KINDS : [...KINDS, value]).map((kind) => ({ value: kind, label: kind }));
const yearOnly = (date: unknown) => (/^\d{4}$/.test(text(date)) ? `Your resume says ${text(date)}. Choose the month too.` : undefined);

/** Kept as they type it ("7.5 LPA", "50k/month"). What it comes to in a year, or why it cannot be read, is said once they leave the box. */
function Salary({ job, typed, tried, error, onChange }: { job: JobRecord; typed?: string; tried: boolean; error?: string; onChange: (typed: string, currency: string) => void }) {
  const { annual_salary: amount, annual_salary_currency: currency } = job;
  const [raw, setRaw] = useState(typed ?? formatSalaryInput(amount, currency));
  const [left, setLeft] = useState(true);
  const say = (value: string, next = currency) => { const words = formatSalaryInput(value, next); setRaw(words); onChange(words, next); };
  return <>
    <View style={[styles.row, styles.apart]}>
      <View style={styles.currency}><Labelled label="Salary currency">
        <DropdownSelect value={currency} options={CURRENCIES} modalTitle="Salary currency" onChange={(value) => say(raw, value)} />
      </Labelled></View>
      <View style={styles.fill}><TextBox label="Annual salary" value={raw} maxLength={40} placeholder="e.g. 3,60,000" error={left || tried ? error : undefined} hint={left && amount ? formatSalaryDisplay(amount, currency) : undefined}
        onChangeText={(value) => { setLeft(false); say(value); }} onBlur={() => setLeft(true)} /></View>
    </View>
    <Hint>Your salary is only for your profile. It is never on your resume.</Hint>
  </>;
}

function PlaceForm({ row, job, pay, errors, change }: FormProps & { job?: JobRecord; pay: React.ReactNode }) {
  const now = typeof row.is_current === 'boolean' ? (row.is_current ? 'YES' : 'NO') : '';
  const moreChanged = useChanged(['location', 'employment_type', 'skills_used']);
  const asked = job ? 'Are you currently employed here?' : 'Are you still interning here?';
  return <>
    <Labelled label={asked} error={errors.is_current} changes={now === 'NO' ? 'is_current' : ['is_current', 'end_date']}>
      <Segmented label={asked} options={YES_NO} value={now as 'YES'} onChange={(value) => (value === 'YES' ? change({ is_current: true, end_date: '' }) : change({ is_current: false }, { notice_period: '' }))} />
    </Labelled>
    <TextBox label="Company name" value={text(row.company)} onChangeText={(company) => change({ company })} error={errors.company} changes="company" placeholder="e.g. Reliance Retail" />
    <TextBox label={job ? 'Job title' : 'Your role'} value={text(row.job_title)} onChangeText={(job_title) => change({ job_title })} error={errors.job_title} changes="job_title" placeholder={job ? 'e.g. Sales executive' : 'e.g. Marketing intern'} />
    <Labelled label={job ? 'Employment starting month' : 'Starting month'} changes="start_date" error={errors.start_date} hint={yearOnly(row.start_date)}>
      <MonthYearPicker dateKind="starting" value={text(row.start_date).slice(0, 7)} invalid={Boolean(errors.start_date)} onChange={(start_date) => change({ start_date })} />
    </Labelled>
    {now === 'NO' && <Labelled label={job ? 'Employment ending month' : 'Ending month'} changes="end_date" error={errors.end_date} hint={yearOnly(row.end_date)}>
      <MonthYearPicker dateKind="ending" after={monthBefore(row.start_date)} value={text(row.end_date).slice(0, 7)} invalid={Boolean(errors.end_date)} onChange={(end_date) => change({ end_date })} />
    </Labelled>}
    {job && <>
      {pay}
      {now === 'YES' && <Labelled label="Notice period" error={errors.notice_period}>
        <DropdownSelect value={job.notice_period} options={NOTICE_PERIODS} placeholder="Choose one" modalTitle="Notice period" invalid={Boolean(errors.notice_period)} onChange={(value) => change({}, { notice_period: value })} />
      </Labelled>}
      {taxonomyKeys.map((key) => (
        <Labelled key={key} label={TAXONOMY[key]}>
          <TaxonomyField fieldKey={key} label={TAXONOMY[key]} details={job as CareerDetails} onChange={(next) => change({}, next as unknown as JobRecord)} />
        </Labelled>
      ))}
    </>}
    <LinesBox label="Description" changes={['description', 'highlights']} optional hint={LINES} value={linesOf(row)} onChange={(highlights) => change({ description: '', highlights })} placeholder="e.g. Handled 40 customers a day at the billing counter" />
    <MoreDetails filled={Boolean(moreChanged || text(row.location) || (job && text(row.employment_type)) || (row.skills_used as unknown[] | null | undefined)?.length)}>
      {PLACE && <BuilderField changes="location" field={PLACE} value={row.location} onChange={(location) => change({ location })} />}
      {job && <Labelled label="Employment type" changes="employment_type"><DropdownSelect value={text(row.employment_type)} options={oneOf(text(row.employment_type))} placeholder="Choose one" modalTitle="Employment type" onChange={(employment_type) => change({ employment_type })} /></Labelled>}
      {SKILLS && <BuilderField changes="skills_used" field={{ ...SKILLS, label: 'Skills used' }} value={row.skills_used} onChange={(skills_used) => change({ skills_used })} />}
    </MoreDetails>
  </>;
}
const TAXONOMY = { industry: 'Industry', department: 'Department', role_category: 'Role category', job_role: 'Job role' } as const;

const TOOLS = sections.projects?.fields.find((field) => field.key === 'technologies');
function ProjectForm({ row, errors, change }: FormProps) {
  return <>
    <TextBox label="Project name" changes="name" value={text(row.name)} onChangeText={(name) => change({ name })} error={errors.name} placeholder="e.g. Shop billing app" />
    <TextBox label="Your role" changes="role" optional value={text(row.role)} onChangeText={(role) => change({ role })} placeholder="e.g. Built it alone" />
    <Labelled label="Starting month (optional)" changes="start_date" error={errors.start_date} hint={yearOnly(row.start_date)}>
      <MonthYearPicker dateKind="starting" value={text(row.start_date).slice(0, 7)} onChange={(start_date) => change({ start_date })} />
    </Labelled>
    <Labelled label="Ending month (optional)" changes="end_date" error={errors.end_date} hint={yearOnly(row.end_date)}>
      <MonthYearPicker dateKind="ending" after={monthBefore(row.start_date)} value={text(row.end_date).slice(0, 7)} onChange={(end_date) => change({ end_date })} />
    </Labelled>
    {TOOLS && <BuilderField changes="technologies" field={{ ...TOOLS, label: 'Technologies used (optional)' }} value={row.technologies} onChange={(technologies) => change({ technologies })} />}
    <TextBox label="Project link" changes="url" optional value={text(row.url)} onChangeText={(url) => change({ url })} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={500} placeholder="e.g. github.com/meena/billing" />
    <TextBox label="Description" changes="description" multiline value={text(row.description)} onChangeText={(description) => change({ description })} error={errors.description} hint={LINES} placeholder="What it does, and which part you made" />
  </>;
}
