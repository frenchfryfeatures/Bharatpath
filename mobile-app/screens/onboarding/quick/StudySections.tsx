/** The highest qualification and each degree below it, each a line to open. Used while building and on "Check your details". */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { EducationField, useEducationAutoNA, useQualifications } from '@/components/inputs/EducationField';
import { YearDropdownPicker } from '@/components/inputs/MonthYearPicker';
import { BuilderField } from '@/components/resume-builder/BuilderFields';
import { Segmented } from '@/components/ui/Segmented';
import { sections } from '@/screens/onboarding/resume-builder/model';
import type { CareerDetails } from '@/services/api/career';
import { educationErrors } from '@/services/api/educationState';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { COURSE_TYPES, NEW_STUDY, NO_RECORDS, isBlankStudy, levelTitle, studiesOf, withCourse, withHighest, writeStudies, type CareerRecords, type EducationRecord, type Studies, type Study } from '@/utils/careerRecords';
import { gradeError, readGrade, writeGrade, type EntryRow } from '@/utils/quickResume';
import { AddRow, Labelled, RemoveRow, SectionTitle, TextBox, Toggle, styles } from './QuickParts';
import type { SaveAnswers } from './WorkSections';

const MOST = 20;
const said = (value: unknown) => String(value ?? '').trim();
const yearOf = (date: unknown) => said(date).slice(0, 4);

export function useStudies({ content, records = NO_RECORDS, patch }: { content: ResumeBuilderContent; records?: CareerRecords; patch: SaveAnswers }) {
  const options = useQualifications();
  const stash = useRef(new Map<string, Study>());
  const rows = (content.education ?? []) as unknown as EntryRow[];
  const { asked, others } = studiesOf(rows, records.education, options);
  const save = (next: Studies) => {
    const written = writeStudies(next);
    patch({ education: written.education } as unknown as Partial<ResumeBuilderContent>, { ...records, education: written.records });
    return written;
  };
  const all = [...asked, ...others];
  const split = (list: Study[]) => ({ asked: list.slice(0, asked.length), others: list.slice(asked.length) });
  return {
    asked, others,
    choose: (record: EducationRecord) => save(withHighest(rows, records.education, options, record, stash.current)),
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

export function studyErrors({ row, record }: Study): Record<string, string> {
  const errors = educationErrors(record as CareerDetails);
  if (!record.course && !errors.course) errors.course = 'Choose your course.';
  if (!record.course_type) errors.course_type = 'Choose your course type.';
  if (!said(row.institution)) errors.institution = 'Enter your university or institute.';
  if (!yearOf(row.start_date)) errors.start_date = 'Choose the year you started.';
  if (!yearOf(row.end_date)) errors.end_date = 'Choose the year you passed, or expect to.';
  return errors;
}

const titleOf = (study: Study, isAsked: boolean) =>
  study.level && isAsked ? levelTitle(study.level) : said(study.row.qualification) || study.record.highest_qualification || 'New qualification';
const detailOf = ({ row, record, level }: Study, isAsked: boolean) =>
  [level && isAsked && row.qualification !== record.highest_qualification ? row.qualification : '', row.institution, [yearOf(row.start_date), yearOf(row.end_date)].filter(Boolean).join(' – ')].map(said).filter(Boolean).join(' · ');

export function StudySection({ studies, open, setOpen, errorsOf, highestError, more = false, title, needed }: {
  studies: ReturnType<typeof useStudies>;
  open: number | null;
  setOpen: (open: number | null) => void;
  errorsOf?: (study: Study) => Record<string, string>;
  highestError?: string;
  /** Lets them add what is not asked for: a 12th, a diploma, a second degree. */
  more?: boolean;
  title?: string;
  needed?: React.ReactNode;
}) {
  const { asked, others } = studies;
  const [top] = asked;
  const list = [...asked, ...others];
  const unsorted = top && !top.record.highest_qualification && said(top.row.qualification);
  return (
    <View style={styles.section}>
      {title && <SectionTitle>{title}</SectionTitle>}
      {needed}
      <Labelled label="Highest qualification" error={highestError} hint={unsorted ? `Your resume says “${unsorted}”. Choose the level it belongs to.` : undefined}>
        <EducationField fieldKey="highest_qualification" label="Highest qualification" details={(top?.record ?? NEW_STUDY) as CareerDetails} invalid={Boolean(highestError)}
          onChange={(next) => {
            const typed = Object.hasOwn((next as EducationRecord).education_others, 'highest_qualification');
            studies.choose(next as EducationRecord);
            setOpen(next.highest_qualification || typed ? 0 : null);
          }} />
      </Labelled>
      {list.map((study, index) => {
        const isAsked = index < asked.length;
        const errors = isAsked && errorsOf ? errorsOf(study) : {};
        return (
          <Toggle key={isAsked ? study.level ?? 'highest' : index} title={titleOf(study, isAsked)} detail={detailOf(study, isAsked)} problem={Object.keys(errors).length ? 'Needs a few answers' : undefined}
            open={open === index} onPress={() => setOpen(open === index ? null : index)}>
            <StudyForm study={study} errors={errors} highest={!isAsked} change={(next) => { const at = studies.change(index, next); if (at >= 0 && at !== index) setOpen(at); }} />
            {!isAsked && <RemoveRow label="Remove this" onPress={() => { studies.remove(index); setOpen(null); }} />}
          </Toggle>
        );
      })}
      {more && list.length < MOST && Boolean(top) && <AddRow label="Add another qualification" onPress={() => { studies.add(); setOpen(list.length); }} />}
    </View>
  );
}

const SCALES = [{ value: 'CGPA', label: 'CGPA' }, { value: '%', label: 'Percentage' }] as const;
/** What only an uploaded resume says, shown where it does. */
const EXTRA = sections.education?.fields.filter((field) => ['location', 'description'].includes(field.key)) ?? [];
const LONGEST = 7;

function StudyForm({ study, errors, highest, change }: { study: Study; errors: Record<string, string>; highest: boolean; change: (study: Study) => void }) {
  const { row, record } = study;
  const [extra] = useState(() => EXTRA.filter(({ key }) => row[key]));
  const [scale, setScale] = useState(readGrade(row.grade).scale);
  const edit = (values: EntryRow) => change({ ...study, row: { ...(said(row.qualification) ? {} : { qualification: record.highest_qualification }), ...row, ...values } });
  const choose = (next: CareerDetails) => change(withCourse(study, next as EducationRecord));
  const plain = useEducationAutoNA(record as CareerDetails, choose);
  const read = !record.course && said(row.qualification) !== record.highest_qualification && said(row.qualification);
  const from = Number(yearOf(row.start_date)) || undefined;
  const to = Number(yearOf(row.end_date)) || undefined;
  const now = new Date().getFullYear();
  const early = from && to && to < from ? 'This is before the year you started.' : undefined;
  return <>
    {highest && <Labelled label="Qualification"><EducationField fieldKey="highest_qualification" label="Qualification" details={record as CareerDetails} onChange={choose} /></Labelled>}
    <Labelled label="Course" error={errors.course} hint={read ? `Your resume says “${read}”.` : undefined}>
      <EducationField fieldKey="course" label="Course" details={record as CareerDetails} onChange={choose} invalid={Boolean(errors.course)} />
    </Labelled>
    <Labelled label="Course type" error={errors.course_type}>
      <DropdownSelect value={record.course_type} options={COURSE_TYPES} placeholder="Choose one" modalTitle="Course type" invalid={Boolean(errors.course_type)}
        onChange={(course_type) => change({ ...study, record: { ...record, course_type } })} />
    </Labelled>
    {!plain && <Labelled label="Specialization" error={errors.specialization} hint={!record.specialization && said(row.field_of_study) ? `Your resume says “${said(row.field_of_study)}”.` : undefined}>
      <EducationField fieldKey="specialization" label="Specialization" details={record as CareerDetails} onChange={choose} invalid={Boolean(errors.specialization)} />
    </Labelled>}
    <TextBox label="University / Institute" value={String(row.institution ?? '')} onChangeText={(institution) => edit({ institution })} error={errors.institution} placeholder="e.g. Fergusson College" />
    <Labelled label="Starting year" error={errors.start_date}>
      <YearDropdownPicker value={from} minYear={1950} maxYear={now} modalTitle="Starting year" invalid={Boolean(errors.start_date)} onChange={(year) => edit({ start_date: year ? String(year) : '' })} />
    </Labelled>
    <Labelled label="Passing / expected passing year" error={early ?? errors.end_date}>
      <YearDropdownPicker value={to} minYear={Math.min(from ?? 1950, to ?? now)} maxYear={Math.max(Math.min(now, from ?? now) + LONGEST, to ?? 0)} modalTitle="Passing / expected passing year" invalid={Boolean(early ?? errors.end_date)}
        onChange={(year) => edit({ end_date: year ? String(year) : '' })} />
    </Labelled>
    <Segmented label="How were you marked?" options={SCALES} value={scale} onChange={(next) => { setScale(next); if (readGrade(row.grade).value) edit({ grade: writeGrade(readGrade(row.grade).value, next) }); }} />
    <TextBox label={scale === '%' ? 'Percentage' : 'CGPA'} optional value={readGrade(row.grade).value} keyboardType="decimal-pad" maxLength={5} placeholder={scale === '%' ? 'e.g. 78' : 'e.g. 8.2'}
      onChangeText={(text) => edit({ grade: writeGrade(text.replace(',', '.').match(/\d+(\.\d*)?/)?.[0] ?? '', scale) })} error={gradeError(row.grade)} />
    {extra.map((field) => <BuilderField key={field.key} field={field} value={row[field.key]} onChange={(value) => edit({ [field.key]: value })} />)}
  </>;
}
