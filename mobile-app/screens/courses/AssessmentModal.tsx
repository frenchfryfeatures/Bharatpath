/**
 * Taking an assessment: the questions, one Submit, then how it went.
 *
 * A modal, so the course stays as it was behind it. Closing it loses nothing: the attempt stays
 * open on the server and the answers given so far stay here until they are sent.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CheckCircle, CheckSquare, CircleIcon, RadioButton, Square, X, XCircle } from 'phosphor-react-native';

import { AssessmentWait } from '@/components/courses/AssessmentWait';
import { AppModal as Modal } from '@/components/layout/AppModal';
import { ProgressMeter } from '@/components/ProgressMeter';
import { assessmentProblem, attemptIsOver, isSubscriptionRequiredError, startAssessmentAttempt, submitAssessmentAttempt } from '@/services/api/courses';
import { Colors, Radii } from '@/theme/tokens';
import type { AssessmentQuestion, AssessmentSummary, AttemptQuestions, AttemptResult } from '@/types/course';
import { answerText, attemptsLabel, buildSubmission, isAnswered, toggleChoice, unansweredKeys, type AnswerValue, type DraftAnswers } from '@/utils/assessmentAnswers';

type Problem = { questionKey: string | null; message: string; planEnded: boolean };
const problemOf = (caught: unknown): Problem => ({ ...assessmentProblem(caught), planEnded: isSubscriptionRequiredError(caught) });

export function AssessmentModal({ courseId, assessment, onChanged, onClose }: {
  courseId: string;
  /** The assessment being taken, or null while none is. */
  assessment: AssessmentSummary | null;
  /** Reads the course again: an attempt was sent, or was already over. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<AttemptQuestions | null>(null);
  const [draft, setDraft] = useState<DraftAnswers>({});
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  // One submit at a time, whatever the taps: a ref, not state, so two quick presses inside one
  // render cannot both send.
  const inFlight = useRef(false);
  // The answers of each open attempt, so closing this and coming back shows them again.
  const drafts = useRef(new Map<string, DraftAnswers>());
  const scroller = useRef<ScrollView>(null);
  const offsets = useRef(new Map<string, number>());
  const opening = useRef(0);

  const assessmentId = assessment?.id ?? null;
  const begin = useCallback(async () => {
    if (!assessmentId) return;
    // Opening twice is harmless (the server returns the same attempt); only the last one is shown.
    const turn = ++opening.current;
    setAttempt(null);
    setResult(null);
    setProblem(null);
    setOver(null);
    setAsking(false);
    setMissing([]);
    try {
      const opened = await startAssessmentAttempt(courseId, assessmentId);
      if (turn !== opening.current) return;
      setDraft(drafts.current.get(opened.attempt_id) ?? {});
      setAttempt(opened);
    } catch (caught) {
      if (turn !== opening.current) return;
      if (attemptIsOver(caught)) {
        setOver(assessmentProblem(caught).message);
        onChanged();
      } else {
        setProblem(problemOf(caught));
      }
    }
  }, [assessmentId, courseId, onChanged]);

  const beginLatest = useRef(begin);
  useEffect(() => {
    beginLatest.current = begin;
  }, [begin]);
  useEffect(() => {
    if (assessmentId) void beginLatest.current();
    else opening.current += 1; // closed: whatever was opening is no longer wanted
  }, [assessmentId]);

  const answer = (key: string, value: AnswerValue) => {
    if (!attempt) return;
    const next = { ...draft, [key]: value };
    drafts.current.set(attempt.attempt_id, next);
    setDraft(next);
  };

  const showQuestion = (key: string | null | undefined) => {
    const y = key ? offsets.current.get(key) : undefined;
    if (y !== undefined) scroller.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
  };

  const send = async () => {
    if (!assessmentId || !attempt || inFlight.current) return;
    inFlight.current = true;
    setAsking(false);
    setProblem(null);
    setSending(true);
    try {
      const marked = await submitAssessmentAttempt(courseId, assessmentId, attempt.attempt_id, buildSubmission(attempt.questions, draft));
      drafts.current.delete(attempt.attempt_id);
      setResult(marked);
      scroller.current?.scrollTo({ y: 0, animated: false });
      onChanged();
    } catch (caught) {
      const failed = problemOf(caught);
      if (attemptIsOver(caught)) {
        setOver(failed.message);
        onChanged();
      } else {
        setProblem(failed);
        showQuestion(failed.questionKey);
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const questions = attempt?.questions ?? [];
  const unanswered = unansweredKeys(questions, draft);
  // Marks are worth saying only when questions differ in them.
  const marksDiffer = questions.some((question) => question.marks !== questions[0].marks);
  const close = () => {
    if (!sending) onClose();
  };
  const seePlans = () => {
    close(); // Or it covers the plans.
    router.push('/subscription');
  };
  const canRetry = result !== null && !result.passed && result.attempts_left > 0;

  return (
    <Modal visible={assessment !== null} animationType="slide" onRequestClose={close}>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={2}>{assessment?.title}</Text>
            <Text style={styles.sub}>{attempt ? `Attempt ${attempt.number} • ` : ''}{assessment?.pass_percent}% to pass</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close assessment" disabled={sending} onPress={close} style={styles.icon}>
            <X size={22} color={Colors.navy} />
          </Pressable>
        </View>

        {over ? (
          <Message text={over} action="Back to course" onAction={close} />
        ) : !attempt ? (
          problem ? (
            <Message
              text={problem.message}
              action={problem.planEnded ? 'See membership plans' : 'Try again'}
              onAction={problem.planEnded ? seePlans : () => void begin()}
            />
          ) : (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={Colors.brandAccent} />
              <Text style={styles.sub}>Opening the assessment…</Text>
            </View>
          )
        ) : (
          <KeyboardAvoidingView behavior="padding" style={styles.fill}>
            <ScrollView ref={scroller} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              {result ? (
                <ResultView attempt={attempt} draft={draft} result={result} />
              ) : (
                <>
                  {questions.map((question, index) => (
                    <View key={question.key} onLayout={(event) => offsets.current.set(question.key, event.nativeEvent.layout.y)}>
                      <QuestionCard
                        question={question}
                        number={index + 1}
                        showMarks={marksDiffer}
                        value={draft[question.key]}
                        disabled={sending}
                        error={problem?.questionKey === question.key ? problem.message
                          : missing.includes(question.key) && unanswered.includes(question.key) ? 'Not answered yet' : null}
                        onChange={(value) => answer(question.key, value)}
                      />
                    </View>
                  ))}
                  {problem && !questions.some((question) => question.key === problem.questionKey) ? (
                    <Text accessibilityRole="alert" style={styles.problem}>{problem.message}</Text>
                  ) : null}
                </>
              )}
            </ScrollView>

            <View style={styles.footer}>
              {result ? (
                <View style={styles.actions}>
                  {canRetry ? <Action label="Try again" secondary onPress={() => void begin()} /> : null}
                  <Action label="Back to course" onPress={close} />
                </View>
              ) : asking ? (
                // Asked here and not in a dialog: iOS cannot open a second modal over this one.
                <View accessibilityLiveRegion="polite">
                  <Text style={styles.askTitle}>{unanswered.length} unanswered, submit anyway?</Text>
                  <Text style={styles.askText}>A question left out counts as wrong. This uses one of your attempts.</Text>
                  <View style={[styles.actions, styles.askActions]}>
                    <Action label="Go back" secondary onPress={() => { setAsking(false); setMissing(unanswered); showQuestion(unanswered[0]); }} />
                    <Action label="Submit anyway" onPress={() => void send()} />
                  </View>
                </View>
              ) : (
                <>
                  <Text style={styles.count}>{questions.length - unanswered.length} of {questions.length} answered</Text>
                  <View style={styles.actions}>
                    {problem?.planEnded
                      ? <Action label="See membership plans" onPress={seePlans} />
                      : <Action label="Submit answers" busy={sending} onPress={() => (unanswered.length ? setAsking(true) : void send())} />}
                  </View>
                </>
              )}
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function Message({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  return (
    <View style={styles.center}>
      <Text accessibilityRole="alert" style={styles.message}>{text}</Text>
      <View style={styles.actions}><Action label={action} onPress={onAction} /></View>
    </View>
  );
}

function Action({ label, secondary = false, busy = false, onPress }: { label: string; secondary?: boolean; busy?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.action, secondary && styles.actionSecondary, (pressed || busy) && styles.dim]}
    >
      {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.actionText, secondary && styles.actionTextSecondary]}>{label}</Text>}
    </Pressable>
  );
}

function QuestionCard({ question, number, showMarks, value, disabled, error, onChange }: {
  question: AssessmentQuestion;
  number: number;
  showMarks: boolean;
  value: AnswerValue | undefined;
  disabled: boolean;
  error: string | null;
  onChange: (value: AnswerValue) => void;
}) {
  const several = question.type === 'MULTI';
  const hint = several ? 'Select all that apply' : question.type === 'NUMBER' ? 'Type a number' : 'Choose one';
  return (
    <View style={[styles.card, error ? styles.cardError : null]}>
      <Text style={styles.prompt}>{number}. {question.prompt}</Text>
      <Text style={styles.hint}>{hint}{showMarks ? ` • ${question.marks} ${question.marks === 1 ? 'mark' : 'marks'}` : ''}</Text>
      {question.type === 'NUMBER' ? (
        <View style={styles.numberRow}>
          {/* Sent as typed: the server reads the number, so nothing here corrects it. */}
          <TextInput
            value={typeof value === 'string' ? value : ''}
            onChangeText={onChange}
            editable={!disabled}
            // Not decimal-pad: it has no minus key, and an answer can be below zero.
            keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'}
            autoCorrect={false}
            maxLength={40}
            accessibilityLabel={`Answer to question ${number}${question.unit ? `, in ${question.unit}` : ''}`}
            style={styles.input}
          />
          {question.unit ? <Text style={styles.unit}>{question.unit}</Text> : null}
        </View>
      ) : question.options.map((option) => {
        const chosen = Array.isArray(value) ? value.includes(option.key) : value === option.key;
        const Mark = several ? (chosen ? CheckSquare : Square) : chosen ? RadioButton : CircleIcon;
        return (
          <Pressable
            key={option.key}
            accessibilityRole={several ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: chosen, disabled }}
            disabled={disabled}
            onPress={() => onChange(toggleChoice(question, value, option.key))}
            style={({ pressed }) => [styles.option, chosen && styles.optionChosen, pressed && styles.dim]}
          >
            <Mark size={22} color={chosen ? Colors.brandAccent : Colors.text.muted} weight={chosen ? 'fill' : 'regular'} />
            <Text style={styles.optionText}>{option.text}</Text>
          </Pressable>
        );
      })}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );
}

function ResultView({ attempt, draft, result }: { attempt: AttemptQuestions; draft: DraftAnswers; result: AttemptResult }) {
  const tone = result.passed ? Colors.green : Colors.amber;
  const Mark = result.passed ? CheckCircle : XCircle;
  const reviewed = (result.review ?? []).flatMap((item) => {
    const index = attempt.questions.findIndex((question) => question.key === item.question_key);
    return index < 0 ? [] : [{ ...item, index, question: attempt.questions[index] }];
  });
  return (
    <>
      <View accessibilityLiveRegion="polite" style={[styles.outcome, { backgroundColor: tone.bg }]}>
        <View style={styles.outcomeRow}>
          <Mark size={20} color={tone.fg} weight="fill" />
          <Text style={[styles.outcomeTitle, { color: tone.fg }]}>{result.passed ? 'Passed' : 'Not passed'}</Text>
        </View>
        <Text style={styles.percent}>{result.percent}%</Text>
        <ProgressMeter percent={result.percent} />
        {result.course_completed ? (
          <Text style={styles.outcomeText}>Course completed. Your learning achievement has been recorded.</Text>
        ) : null}
        {!result.passed ? (
          <Text style={styles.outcomeText}>
            {result.attempts_left > 0 || !result.available_at
              ? attemptsLabel(result.attempts_left)
              : <>You can try again <AssessmentWait until={result.available_at} /></>}
            . You can keep watching the course meanwhile.
          </Text>
        ) : null}
      </View>

      {reviewed.length ? <Text style={styles.reviewHeading}>YOUR ANSWERS</Text> : null}
      {reviewed.map((item) => {
        const color = item.correct ? Colors.green.fg : Colors.red.fg;
        const ItemMark = item.correct ? CheckCircle : XCircle;
        return (
          <View key={item.question_key} style={styles.card}>
            <Text style={styles.prompt}>{item.index + 1}. {item.question.prompt}</Text>
            <View style={styles.reviewRow}>
              <ItemMark size={18} color={color} weight="fill" />
              <Text style={[styles.reviewText, { color }]}>
                {item.correct ? 'Correct' : 'Not correct'}. {isAnswered(item.question, draft[item.question_key]) ? `You answered: ${answerText(item.question, draft[item.question_key])}` : 'You left this one out.'}
              </Text>
            </View>
            {item.correct ? null : <Text style={styles.reviewText}>Correct answer: {answerText(item.question, item.correct_answer)}</Text>}
            {item.reason ? <Text style={styles.reason}>{item.reason}</Text> : null}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Colors.surface.border, backgroundColor: '#FFFFFF' },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: Colors.navy },
  sub: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 17, color: Colors.text.muted, marginTop: 2 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radii.pill },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28 },
  message: { fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 22, color: Colors.text.primary, textAlign: 'center' },
  body: { padding: 20, gap: 14, paddingBottom: 32 },
  card: { padding: 16, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: '#FFFFFF' },
  cardError: { borderColor: '#D98E78', backgroundColor: '#FFFBF9' },
  prompt: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 22, color: Colors.navy },
  hint: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 17, color: Colors.text.muted, marginTop: -6 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, borderWidth: 1, borderColor: '#ECE7DE' },
  optionChosen: { borderColor: Colors.brandAccent, backgroundColor: '#F7F3FF' },
  optionText: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 21, color: Colors.text.primary },
  numberRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { flex: 1, maxWidth: 200, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: Colors.surface.borderSecondary, backgroundColor: '#FFFFFF', fontFamily: 'GeneralSans-Medium', fontSize: 16, color: Colors.navy },
  unit: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.text.primary },
  error: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 17, color: Colors.red.fg },
  problem: { padding: 14, borderRadius: 14, overflow: 'hidden', backgroundColor: Colors.red.bg, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.red.fg },
  footer: { paddingHorizontal: 20, paddingVertical: 14, gap: 10, borderTopWidth: 1, borderTopColor: Colors.surface.border, backgroundColor: '#FFFFFF' },
  count: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 17, color: Colors.text.muted, textAlign: 'center' },
  askTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.navy },
  askText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.text.primary, marginTop: 2 },
  askActions: { marginTop: 12 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, minHeight: 50, paddingHorizontal: 16, borderRadius: Radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.brandAccent },
  actionSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: Colors.surface.borderSecondary },
  actionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#FFFFFF', textAlign: 'center' },
  actionTextSecondary: { color: Colors.navy },
  dim: { opacity: 0.8 },
  outcome: { padding: 18, gap: 10, borderRadius: 18 },
  outcomeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  outcomeTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20 },
  percent: { fontFamily: 'GeneralSans-Semibold', fontSize: 34, lineHeight: 40, color: Colors.navy },
  outcomeText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.text.primary },
  reviewHeading: { fontFamily: 'GeneralSans-Semibold', fontSize: 12, lineHeight: 16, letterSpacing: 1, color: Colors.text.muted, marginTop: 8 },
  reviewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  reviewText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.navy },
  reason: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
});
