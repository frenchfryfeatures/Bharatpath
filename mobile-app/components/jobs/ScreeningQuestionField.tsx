/**
 * One screening question's control: radio buttons for yes/no and single
 * choice, checkboxes for multiple choice, a line or a paragraph of text.
 * Used by the job screen's form and by Saathi, one question at a time.
 */
import React from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '@/components/AppText';
import { Check } from 'phosphor-react-native';

import {
  isChoiceOne,
  isMultiple,
  maxLength,
  type CandidateScreeningQuestion,
  type ScreeningAnswerValue,
} from '@/utils/screening';

export function ScreeningQuestionField({
  question,
  value,
  onChange,
  error,
  highlighted,
  autoFocus,
}: {
  question: CandidateScreeningQuestion;
  value: ScreeningAnswerValue | undefined;
  onChange: (value: ScreeningAnswerValue) => void;
  error?: string | null;
  highlighted?: boolean;
  autoFocus?: boolean;
}) {
  const multiple = isMultiple(question);
  const choice = multiple || isChoiceOne(question);
  const selected = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];

  return (
    <View style={styles.wrap}>
      <Text style={styles.question} accessibilityRole="header">
        {question.question}
        {question.mandatory ? <Text style={styles.required}> *</Text> : <Text style={styles.optional}> (optional)</Text>}
      </Text>
      {highlighted ? <Text style={styles.updated}>Updated by the employer</Text> : null}

      {choice ? (
        <View accessibilityRole={multiple ? undefined : 'radiogroup'} style={styles.options}>
          {question.options.map((option) => {
            const on = selected.includes(option);
            return (
              <Pressable
                key={option}
                accessibilityRole={multiple ? 'checkbox' : 'radio'}
                accessibilityState={{ checked: on }}
                accessibilityLabel={option}
                onPress={() => {
                  if (!multiple) return onChange(option);
                  const next = on ? selected.filter((item) => item !== option) : [...selected, option];
                  onChange(question.options.filter((item) => next.includes(item)));
                }}
                style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && styles.pressed]}
              >
                <View style={[multiple ? styles.box : styles.radio, on && styles.markOn]}>
                  {on ? (multiple ? <Check size={12} color="#FFFFFF" weight="bold" /> : <View style={styles.dot} />) : null}
                </View>
                <Text style={styles.optionText}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <TextInput
          value={typeof value === 'string' ? value : ''}
          onChangeText={onChange}
          autoFocus={autoFocus}
          accessibilityLabel={question.question}
          maxLength={maxLength(question)}
          multiline={question.type === 'LONG_ANSWER'}
          keyboardType={question.type === 'NUMERIC' ? 'decimal-pad' : 'default'}
          placeholder={question.type === 'LONG_ANSWER' ? 'Write your answer' : 'Your answer'}
          placeholderTextColor="#6B7385"
          style={[styles.input, question.type === 'LONG_ANSWER' && styles.textarea, !!error && styles.inputError]}
          textAlignVertical={question.type === 'LONG_ANSWER' ? 'top' : 'center'}
        />
      )}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  question: { fontSize: 15, fontWeight: '600', lineHeight: 21, color: '#0A1931' },
  required: { color: '#B42318' },
  optional: { color: '#5F6B80', fontWeight: '400' },
  updated: { alignSelf: 'flex-start', backgroundColor: '#FFF4E5', color: '#9A5B00', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  options: { gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#8A80A3', backgroundColor: '#FFFFFF', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, minHeight: 48 },
  optionOn: { borderColor: '#5F4DB2', backgroundColor: '#F6F2FC' },
  pressed: { opacity: 0.85 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#8A80A3', alignItems: 'center', justifyContent: 'center' },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: '#8A80A3', alignItems: 'center', justifyContent: 'center' },
  markOn: { borderColor: '#5F4DB2', backgroundColor: '#5F4DB2' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
  optionText: { flex: 1, fontSize: 14, color: '#26334B' },
  input: { fontFamily: 'GeneralSans-Regular', borderWidth: 1, borderColor: '#8A80A3', borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: '#0A1931', minHeight: 48 },
  textarea: { minHeight: 120 },
  inputError: { borderColor: '#B42318' },
  error: { color: '#B42318', fontSize: 12, fontWeight: '600' },
});
