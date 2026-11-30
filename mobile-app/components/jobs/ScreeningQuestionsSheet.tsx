/**
 * The job screen's screening form: every question at once, then one Submit
 * that sends the application and the answers together. Submit is held while
 * a required question is unanswered; the server checks the same rules again.
 */
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'phosphor-react-native';

import { AppModal as Modal } from '@/components/layout/AppModal';
import { ScreeningQuestionField } from '@/components/jobs/ScreeningQuestionField';
import {
  problemMessage,
  screeningProblems,
  type CandidateScreening,
  type ScreeningAnswers,
} from '@/utils/screening';

export function ScreeningQuestionsSheet({
  visible,
  jobTitle,
  companyName,
  screening,
  answers,
  onAnswersChange,
  highlight = [],
  serverProblems = {},
  notice,
  submitting,
  submitError,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  jobTitle: string;
  companyName: string;
  screening: CandidateScreening | null;
  answers: ScreeningAnswers;
  onAnswersChange: (answers: ScreeningAnswers) => void;
  highlight?: string[];
  serverProblems?: Record<string, string>;
  notice?: string | null;
  submitting: boolean;
  submitError?: string;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const [attempted, setAttempted] = useState(false);
  const questions = screening?.questions ?? [];
  const problems = attempted ? screeningProblems(questions, answers) : {};

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !submitting && onClose()}>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>A few questions</Text>
            <Text style={styles.sub}>{jobTitle} · {companyName}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close questions" disabled={submitting} onPress={onClose} style={styles.icon}>
            <X size={22} color="#0A1931" />
          </Pressable>
        </View>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.lead}>The employer asks these before you apply. Your answers are sent with your application.</Text>
            {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}
            {questions.map((question, index) => {
              const problem = problems[question.id] ?? serverProblems[question.id];
              return (
                <ScreeningQuestionField
                  key={question.id}
                  question={question}
                  value={answers[question.id]}
                  highlighted={highlight.includes(question.id)}
                  autoFocus={false}
                  error={problem ? problemMessage(problem) : null}
                  onChange={(value) => onAnswersChange({ ...answers, [question.id]: value })}
                />
              );
            })}
            {submitError ? <Text accessibilityRole="alert" style={styles.submitError}>{submitError}</Text> : null}
          </ScrollView>
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Submit application"
              disabled={submitting}
              onPress={() => {
                setAttempted(true);
                if (Object.keys(screeningProblems(questions, answers)).length === 0) onSubmit();
              }}
              style={({ pressed }) => [styles.submit, (pressed || submitting) && { opacity: 0.8 }]}
            >
              {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.submitText}>Submit application</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FBFAFD' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EEE8E0', backgroundColor: '#FFFFFF' },
  title: { fontSize: 18, fontWeight: '700', color: '#0A1931' },
  sub: { marginTop: 2, fontSize: 13, color: '#5F6B80' },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  body: { padding: 20, gap: 22, paddingBottom: 40 },
  lead: { fontSize: 13, lineHeight: 19, color: '#5F6B80' },
  notice: { backgroundColor: '#FFF4E5', color: '#7A4A00', fontSize: 13, lineHeight: 19, padding: 12, borderRadius: 12 },
  submitError: { color: '#B42318', fontSize: 13, fontWeight: '600' },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: '#EEE8E0', backgroundColor: '#FFFFFF' },
  submit: { backgroundColor: '#5F4DB2', borderRadius: 999, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
