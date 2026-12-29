/** The Languages tab of Profile details: each language and how well they know it. */
import React from 'react';
import { View } from 'react-native';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { Hint, Labelled, ListTitle, RemoveRow, TextBox, Toggle, styles } from '@/screens/onboarding/quick/QuickParts';
import type { StructuredResumeLanguage } from '@/services/api/resumeBuilder';
import { proficiencyOptions } from '@/screens/onboarding/resume-builder/model';

export const MAX_LANGUAGES = 20;
const said = (value?: string | null) => (value ?? '').trim();
/** A level with no language beside it says nothing. An entry left empty is only left off the resume. */
export const languageError = (row: StructuredResumeLanguage) => (!said(row.name) && said(row.proficiency) ? 'Enter the language.' : undefined);

export function LanguageSection({ languages, onChange, open, setOpen }: {
  languages: StructuredResumeLanguage[];
  onChange: (languages: StructuredResumeLanguage[]) => void;
  open: number | null;
  setOpen: (open: number | null) => void;
}) {
  const full = languages.length >= MAX_LANGUAGES;
  const change = (at: number, values: Partial<StructuredResumeLanguage>) => onChange(languages.map((row, index) => (index === at ? { ...row, ...values } : row)));
  const add = () => { onChange([...languages, { name: '', proficiency: '' }]); setOpen(languages.length); };
  return (
    <View style={styles.section}>
      <ListTitle label={languages.length ? 'Add another language' : 'Add language'} add={full ? undefined : add}>Languages</ListTitle>
      {!languages.length && <Hint>Add each language you can speak, read or write.</Hint>}
      {languages.map((row, index) => (
        <Toggle key={index} title={said(row.name) || 'New language'} detail={said(row.proficiency)} problem={languageError(row)} open={open === index} onPress={() => setOpen(open === index ? null : index)}>
          <TextBox label="Language" value={row.name ?? ''} placeholder="e.g. Hindi" autoCapitalize="words" error={languageError(row)} onChangeText={(name) => change(index, { name })} />
          <Labelled label="How well you know it (optional)">
            <DropdownSelect value={said(row.proficiency)} options={proficiencyOptions(said(row.proficiency)).map((level) => ({ value: level, label: level }))} placeholder="Choose a level" modalTitle="How well you know it" onChange={(proficiency) => change(index, { proficiency })} />
          </Labelled>
          <RemoveRow label="Remove this language" onPress={() => { onChange(languages.filter((_, at) => at !== index)); setOpen(null); }} />
        </Toggle>
      ))}
      {full && <Hint>{`You can add up to ${MAX_LANGUAGES} languages.`}</Hint>}
    </View>
  );
}
