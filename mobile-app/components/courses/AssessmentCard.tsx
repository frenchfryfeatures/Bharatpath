/**
 * One assessment in a course's syllabus: after the lesson it follows, at the end of its module,
 * or after the last one. It never holds a video back; the lessons stay playable while it waits.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle, ClipboardText, Clock, Lock } from 'phosphor-react-native';

import { AssessmentWait } from '@/components/courses/AssessmentWait';
import { Colors, Radii } from '@/theme/tokens';
import type { AssessmentSummary } from '@/types/course';
import { attemptsLabel, stateLabel, type AssessmentState } from '@/utils/assessmentAnswers';

const TONES: Record<AssessmentState, { fg: string; bg: string }> = {
  LOCKED: { fg: Colors.text.muted, bg: Colors.surface.tint },
  AVAILABLE: Colors.indigoSemantic,
  COOLDOWN: Colors.amber,
  PASSED: Colors.green,
};

export function AssessmentCard({ assessment, onStart, onChanged }: {
  assessment: AssessmentSummary;
  onStart: (assessment: AssessmentSummary) => void;
  /** Reads the course again, once a wait is over. */
  onChanged: () => void;
}) {
  const { state, best_percent: best } = assessment;
  const tone = TONES[state];
  const Icon = state === 'PASSED' ? CheckCircle : state === 'LOCKED' ? Lock : state === 'COOLDOWN' ? Clock : ClipboardText;

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Icon size={22} color={state === 'LOCKED' ? Colors.text.muted : tone.fg} weight={state === 'PASSED' ? 'fill' : 'regular'} />
        <View style={styles.content}>
          <Text style={styles.title}>{assessment.title}</Text>
          <Text style={styles.meta}>
            {assessment.required ? 'Required' : 'Optional'} assessment • {assessment.question_count}{' '}
            {assessment.question_count === 1 ? 'question' : 'questions'} • {assessment.pass_percent}% to pass
          </Text>
          <View style={styles.stateRow}>
            <View style={[styles.chip, { backgroundColor: tone.bg }]}>
              <Text style={[styles.chipText, { color: tone.fg }]}>{stateLabel(state)}</Text>
            </View>
            <Text style={styles.stateText}>
              {state === 'LOCKED' ? `Watch the ${assessment.anchor_kind === 'LESSON' ? 'lesson' : 'lessons'} above to unlock`
                : state === 'PASSED' ? (best === null ? 'Passed' : `Passed with ${best}%`)
                  : (
                    <>
                      {state === 'COOLDOWN' && assessment.available_at
                        ? <>Try again <AssessmentWait until={assessment.available_at} onOver={onChanged} /></>
                        : attemptsLabel(assessment.attempts_left)}
                      {best === null ? '' : ` • Best so far ${best}%`}
                    </>
                  )}
            </Text>
          </View>
        </View>
      </View>
      {state === 'AVAILABLE' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Start ${assessment.title}`}
          onPress={() => onStart(assessment)}
          style={({ pressed }) => [styles.start, pressed && styles.pressed]}
        >
          <Text style={styles.startText}>Start</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CFC3EB',
    backgroundColor: '#FBF9FF',
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  content: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.navy },
  meta: { fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 17, color: Colors.text.muted, marginTop: 2 },
  stateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.pill },
  chipText: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, lineHeight: 15 },
  stateText: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 12, lineHeight: 17, color: Colors.text.primary },
  start: { minHeight: 44, borderRadius: Radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.brandAccent },
  startText: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 18, color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
});
