/** The highest qualification and each degree below it, each a line to open. The same boxes wherever a student edits them (`entryFields.ts`). */
import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { EducationField, useEducationAutoNA, useQualifications } from '@/components/inputs/EducationField';
import { YearDropdownPicker } from '@/components/inputs/MonthYearPicker';
import { EntryDiff, FieldDiff, useChanged } from '@/components/resume-builder/DraftChanges';
import { BuilderField } from '@/components/resume-builder/BuilderFields';
import { Segmented } from '@/components/ui/Segmented';
import { sections } from '@/screens/onboarding/resume-builder/model';
import type { CareerDetails } from '@/services/api/career';
import { educationErrors } from '@/services/api/educationState';
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';
import { COURSE_TYPES, NEW_STUDY, NO_RECORDS, isBlankStudy, levelTitle, studiesOf, withCourse, withHighest, writeStudies, type CareerRecords, type EducationRecord, type Studies, type Study } from '@/utils/careerRecords';
import { LIMITS } from '@/utils/entryFields';
import { entryView } from '@/utils/entryView';
import { readGrade, writeGrade, wrongStudy, type EntryRow, type Scale } from '@/utils/quickResume';
import { Hint, Labelled, ListTitle, MoreDetails, RemoveRow, SectionTitle, TextBox, Toggle, styles } from './QuickParts';
import type { SaveAnswers } from './WorkSections';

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
    /** Its place in the whole list, as the draft names it. */
    placeOf: (study: Study) => rows.indexOf(study.row),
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

/** What cannot be true of it, finished or not. */
export const studyMistakes = ({ row, level }: Study) => wrongStudy(row, level === 'phd' ? LIMITS.phdYears : LIMITS.years);
/** What one asked for still needs. A 12th or a diploma needs nothing but the words for an "Others". */
export function studyErrors({ row, record, level }: Study): Record<string, string> {
  const errors = educationErrors(record as CareerDetails);
  if (!level) return errors;
  if (!record.course && !errors.course) errors.course = 'Choose your course.';
  if (!record.course_type) errors.course_type = 'Choose your course type.';
  if (!said(row.institution)) errors.institution = 'Enter your university or institute.';
  if (!yearOf(row.start_date)) errors.start_date = 'Choose the year you started.';
  if (!yearOf(row.end_date)) errors.end_date = 'Choose the year you passed, or expect to.';
  return errors;
}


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
      {more ? <ListTitle label="Add another qualification" add={top && list.length < LIMITS.studies ? () => { studies.add(); setOpen(list.length); } : undefined}>Education</ListTitle> : title && <SectionTitle>{title}</SectionTitle>}
      {needed}
      <Labelled label="Highest qualification" error={highestError} hint={unsorted ? `Your resume says “${unsorted}”. Choose the level it belongs to.` : undefined}>
        <EducationField fieldKey="highest_qualification" label="Highest qualification" details={(top?.record ?? NEW_STUDY) as CareerDetails} invalid={Boolean(highestError)}
          onChange={(next) => {
            const typed = Object.hasOwn((next as EducationRecord).education_others, 'highest_qualification');
            studies.choose(next as EducationRecord);
            setOpen(next.highest_qualification || typed ? 0 : null);
          }} />
      </Labelled>
      <FieldDiff of="Education" />
      <FieldDiff titled of="Education · Order" />
      {list.map((study, index) => {
        const isAsked = index < asked.length;
        const errors = { ...(isAsked && errorsOf ? errorsOf(study) : {}), ...studyMistakes(study) };
        const view = entryView('study', study.row, { record: study.record, level: study.level && isAsked ? levelTitle(study.level) : undefined });
        return (
          <EntryDiff.Provider key={isAsked ? study.level ?? 'highest' : index} value={{ section: 'Education', index: studies.placeOf(study) }}>
          <Toggle title={view.title || 'New qualification'} detail={view.detail} problem={Object.keys(errors).length ? 'Needs a few answers' : undefined}
            open={open === index} onPress={() => setOpen(open === index ? null : index)}>
            <FieldDiff of="" />
            <StudyForm study={study} errors={errors} highest={!isAsked} change={(next) => { const at = studies.change(index, next); if (at >= 0 && at !== index) setOpen(at); }} />
            {!isAsked && <RemoveRow label="Remove this" onPress={() => { studies.remove(index); setOpen(null); }} />}
          </Toggle>
          </EntryDiff.Provider>
        );
      })}
      {more && list.length >= LIMITS.studies && <Hint>You can add up to {LIMITS.studies} qualifications.</Hint>}
    </View>
  );
}

const SCALES = [{ value: 'CGPA', label: 'CGPA' }, { value: '%', label: 'Percentage' }, { value: 'OTHER', label: 'Other' }] as const;
const CITY = sections.education?.fields.find((field) => field.key === 'location');
const EXAMPLES: Record<Scale, string> = { CGPA: 'e.g. 8.2', '%': 'e.g. 78', OTHER: 'e.g. First class' };

function StudyForm({ study, errors, highest, change }: { study: Study; errors: Record<string, string>; highest: boolean; change: (study: Study) => void }) {
  const { row, record } = study;
  const grade = readGrade(row.grade);
  const [scale, setScale] = useState<Scale>(grade.scale);
  const longest = study.level === 'phd' ? LIMITS.phdYears : LIMITS.years;
  const edit = (values: EntryRow) => change({ ...study, row: { ...(said(row.qualification) ? {} : { qualification: record.highest_qualification }), ...row, ...values } });
  const choose = (next: CareerDetails) => change(withCourse(study, next as EducationRecord));
  const plain = useEducationAutoNA(record as CareerDetails, choose);
  const moreChanged = useChanged(['location', 'description']);
  const read = !record.course && said(row.qualification) !== record.highest_qualification && said(row.qualification);
  const from = Number(yearOf(row.start_date)) || undefined;
  const to = Number(yearOf(row.end_date)) || undefined;
  const now = new Date().getFullYear();
  return <>
    {highest && <Labelled label="Qualification"><EducationField fieldKey="highest_qualification" label="Qualification" details={record as CareerDetails} onChange={choose} /></Labelled>}
    <Labelled label="Course" changes={plain ? ['qualification', 'field_of_study'] : 'qualification'} error={errors.course} hint={read ? `Your resume says “${read}”.` : undefined}>
      <EducationField fieldKey="course" label="Course" details={record as CareerDetails} onChange={choose} invalid={Boolean(errors.course)} />
    </Labelled>
    <Labelled label="Course type" error={errors.course_type}>
      <DropdownSelect value={record.course_type} options={COURSE_TYPES} placeholder="Choose one" modalTitle="Course type" invalid={Boolean(errors.course_type)}
        onChange={(course_type) => change({ ...study, record: { ...record, course_type } })} />
    </Labelled>
    {!plain && <Labelled label="Specialization" changes="field_of_study" error={errors.specialization} hint={!record.specialization && said(row.field_of_study) ? `Your resume says “${said(row.field_of_study)}”.` : undefined}>
      <EducationField fieldKey="specialization" label="Specialization" details={record as CareerDetails} onChange={choose} invalid={Boolean(errors.specialization)} />
    </Labelled>}
    <TextBox label="University / Institute" changes="institution" value={String(row.institution ?? '')} onChangeText={(institution) => edit({ institution })} error={errors.institution} placeholder="e.g. Fergusson College" />
    <Labelled label="Starting year" changes="start_date" error={errors.start_date}>
      <YearDropdownPicker value={from} minYear={1950} maxYear={now} modalTitle="Starting year" invalid={Boolean(errors.start_date)} onChange={(year) => edit({ start_date: year ? String(year) : '' })} />
    </Labelled>
    <Labelled label="Passing / expected passing year" changes="end_date" error={errors.end_date}>
      <YearDropdownPicker value={to} minYear={Math.min(from ?? 1950, to ?? now)} maxYear={Math.max(Math.min(now, from ?? now) + longest, to ?? 0)} modalTitle="Passing / expected passing year" invalid={Boolean(errors.end_date)}
        onChange={(year) => edit({ end_date: year ? String(year) : '' })} />
    </Labelled>
    <Labelled label="How were you marked? (optional)">
      <Segmented label="How were you marked?" options={SCALES} value={scale} onChange={(next) => { setScale(next); if (grade.value && grade.scale !== 'OTHER' && next !== 'OTHER') edit({ grade: writeGrade(grade.value, next) }); }} />
    </Labelled>
    {scale === 'OTHER'
      ? <TextBox label="Marks" changes="grade" value={String(row.grade ?? '')} placeholder={EXAMPLES[scale]} onChangeText={(text) => edit({ grade: text })} error={errors.grade} />
      : <TextBox changes="grade" label={scale === '%' ? 'Percentage' : 'CGPA'} value={grade.scale === 'OTHER' ? '' : grade.value} keyboardType="decimal-pad" maxLength={5} placeholder={EXAMPLES[scale]} hint={grade.scale === 'OTHER' ? `Your resume says “${grade.value}”.` : undefined}
        onChangeText={(text) => edit({ grade: writeGrade(text.replace(',', '.').match(/\d+(\.\d*)?/)?.[0] ?? '', scale) })} error={errors.grade} />}
    <MoreDetails filled={Boolean(moreChanged || said(row.location) || said(row.description))}>
      {CITY && <BuilderField changes="location" field={{ ...CITY, label: 'City' }} value={row.location} onChange={(location) => edit({ location })} />}
      <TextBox label="Description" changes="description" multiline value={String(row.description ?? '')} onChangeText={(description) => edit({ description })} placeholder="e.g. A prize, or what you studied most" />
    </MoreDetails>
  </>;
}
