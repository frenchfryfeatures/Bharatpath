import React, { useState } from 'react';
import { View } from 'react-native';
import { YearDropdownPicker } from '@/components/inputs/MonthYearPicker';
import { Chip } from '@/components/ui/Chip';
import { Segmented } from '@/components/ui/Segmented';
import { DEGREES, gradeError, isBlank, readGrade, writeGrade, type EntryRow } from '@/utils/quickResume';
import type { StepProps } from './AboutStep';
import { FieldError, Labelled, QuickPage, TextBox, styles } from './QuickParts';

const SCALES = [{ value: 'CGPA', label: 'CGPA' }, { value: '%', label: 'Percentage' }] as const;

export function StudyStep({ content, patch, onBack, onNext, notSaved }: StepProps) {
  const rows = (content.education ?? []) as unknown as EntryRow[];
  const row = rows[0] ?? {};
  const degree = String(row.qualification ?? '');
  const listed = (DEGREES as readonly string[]).includes(degree);
  const [other, setOther] = useState(Boolean(degree) && !listed);
  const [scale, setScale] = useState(readGrade(row.grade).scale);
  const [tried, setTried] = useState(false);
  const change = (values: EntryRow) => patch({ education: [{ ...row, ...values }, ...rows.slice(1)] } as unknown as Partial<typeof content>);
  const errors = {
    degree: degree.trim() ? undefined : 'Choose your degree or class.',
    college: String(row.institution ?? '').trim() ? undefined : 'Enter your college or school.',
    grade: gradeError(row.grade),
  };
  const leave = () => {
    if (rows.length && isBlank(row)) patch({ education: rows.slice(1) } as unknown as Partial<typeof content>);
    onNext();
  };
  return (
    <QuickPage step={4} title="Where did you study?" subtitle="Your latest degree or class." onBack={onBack} notSaved={notSaved} skip={leave}
      onContinue={() => (Object.values(errors).some(Boolean) ? setTried(true) : leave())}>
      <Labelled label="Degree">
        <View style={styles.chips}>
          {DEGREES.map((name) => <Chip key={name} label={name} selected={!other && degree === name} onPress={() => { setOther(false); change({ qualification: name }); }} />)}
          <Chip label="Other" selected={other} onPress={() => { setOther(true); if (listed) change({ qualification: '' }); }} />
        </View>
        {!other && <FieldError>{tried ? errors.degree : undefined}</FieldError>}
      </Labelled>
      {other && <TextBox label="Your degree" value={degree} onChangeText={(qualification) => change({ qualification })} error={tried ? errors.degree : undefined} placeholder="e.g. B.Pharm" />}
      <TextBox label="College or school" value={String(row.institution ?? '')} onChangeText={(institution) => change({ institution })} error={tried ? errors.college : undefined} placeholder="e.g. Fergusson College" />
      <Labelled label="Graduation year (optional)">
        <YearDropdownPicker value={String(row.end_date ?? '').slice(0, 4)} maxYear={new Date().getFullYear() + 8} pastYears={70} modalTitle="Graduation year"
          onChange={(year) => change({ end_date: year ? String(year) : '' })} />
      </Labelled>
      <Segmented label="How were you marked?" options={SCALES} value={scale} onChange={(next) => { setScale(next); if (readGrade(row.grade).value) change({ grade: writeGrade(readGrade(row.grade).value, next) }); }} />
      <TextBox label={scale === '%' ? 'Percentage' : 'CGPA'} optional value={readGrade(row.grade).value} keyboardType="decimal-pad" maxLength={5} placeholder={scale === '%' ? 'e.g. 78' : 'e.g. 8.2'}
        onChangeText={(text) => change({ grade: writeGrade(text.replace(',', '.').match(/\d+(\.\d*)?/)?.[0] ?? '', scale) })} error={errors.grade} />
    </QuickPage>
  );
}
