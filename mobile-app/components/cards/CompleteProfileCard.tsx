/**
 * What a member has left to do, under the streak (2026-12-28). A bar and never
 * a ring or a dial: it sits near the score, and it is not part of it.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight } from 'phosphor-react-native';
import type { MissingField, OnboardingState } from '@/services/api/onboardingState';
import { Colors, Radii, Spacing } from '@/theme/tokens';

const NAMED = 3;
function left(fields: MissingField[]) {
  const names = fields.slice(0, NAMED).map((field) => field.label.toLowerCase());
  const more = fields.length - names.length;
  return `${fields.length} ${fields.length === 1 ? 'detail' : 'details'} left: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

export function CompleteProfileCard({ state, onResume, onDetails }: {
  state: Pick<OnboardingState, 'resume_state' | 'profile_percent' | 'missing_fields'> | null;
  onResume: () => void;
  onDetails: (field: string) => void;
}) {
  if (!state) return null;
  if (state.resume_state !== 'SAVED') {
    const waiting = state.resume_state === 'WAITING';
    const label = waiting ? 'Check your resume' : 'Add your resume';
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>{waiting ? 'Your resume is waiting for you' : 'Your resume is missing'}</Text>
        <Text style={styles.text}>{waiting ? 'Check what it says, and your Bharatpath Score starts from it.' : 'You need one to get your Bharatpath Score and apply for jobs.'}</Text>
        <Action label={label} onPress={onResume} />
      </View>
    );
  }
  const [first] = state.missing_fields;
  if (!first || state.profile_percent >= 100) return null;
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={styles.title}>Complete your profile</Text>
        <Text style={styles.percent}>{`${state.profile_percent}%`}</Text>
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel="Profile completed" accessibilityValue={{ min: 0, max: 100, now: state.profile_percent }} style={styles.track}>
        <View style={[styles.fill, { width: `${state.profile_percent}%` }]} />
      </View>
      <Text style={styles.text}>{left(state.missing_fields)}</Text>
      <Text style={styles.note}>Not part of your Bharatpath Score.</Text>
      <Action label="Finish profile" onPress={() => onDetails(first.key)} />
    </View>
  );
}

const Action = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.button, pressed && { opacity: 0.8 }]}>
    <Text style={styles.buttonText}>{label}</Text>
    <ArrowRight size={15} color="#FFFFFF" weight="bold" />
  </Pressable>
);

const styles = StyleSheet.create({
  card: { gap: 10, padding: Spacing.lg, borderRadius: Radii.card, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1, fontFamily: 'GeneralSans-Semibold', fontSize: 17, lineHeight: 23, color: Colors.navy },
  percent: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.brandAccent },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: Colors.surface.tint },
  fill: { height: 8, borderRadius: 4, backgroundColor: Colors.brandAccent },
  text: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Colors.text.primary },
  note: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
  button: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: Radii.pill, backgroundColor: Colors.brandAccent },
  buttonText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#FFFFFF' },
});
