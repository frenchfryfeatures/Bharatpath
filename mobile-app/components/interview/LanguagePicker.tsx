/** Which language the interviewer speaks, for an audio or a video interview (2026-12-25). */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DropdownSelect } from '@/components/inputs/DropdownSelect';
import { LANGUAGE_HEADING, LANGUAGE_NOTE, LANGUAGES, type InterviewLanguage } from '@/utils/interviewLanguages';

const OPTIONS = LANGUAGES.map(({ code, name }) => ({ value: code, label: name }));

export function LanguagePicker({ value, busy, onChange }: {
  value: InterviewLanguage;
  busy: boolean;
  onChange: (language: InterviewLanguage) => void;
}) {
  return (
    <View style={styles.picker}>
      <View style={styles.row}>
        <Text style={styles.heading}>{LANGUAGE_HEADING}</Text>
        <DropdownSelect value={value} options={OPTIONS} modalTitle={LANGUAGE_HEADING} disabled={busy}
          triggerStyle={styles.trigger} onChange={(code) => onChange(code as InterviewLanguage)} />
      </View>
      <Text style={styles.note}>{LANGUAGE_NOTE}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heading: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: '#0A1931' },
  trigger: { width: 132, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  note: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: '#5F6B80' },
});
