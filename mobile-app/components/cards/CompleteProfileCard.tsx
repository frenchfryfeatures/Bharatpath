/**
 * What a member has left to do, under the streak (2026-12-28). A bar and never
 * a ring or a dial: it sits near the score, and it is not part of it. Drawn to
 * the streak card's own measures, because the two sit one above the other.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, FileText, UserCircle, type Icon } from 'phosphor-react-native';
import { MissingChips } from '@/components/ui/MissingChips';
import type { OnboardingState } from '@/services/api/onboardingState';
import { Colors, Radii, Spacing } from '@/theme/tokens';

const NAMED = 3;

export function CompleteProfileCard({ state, onResume, onDetails }: {
  state: Pick<OnboardingState, 'resume_state' | 'profile_percent' | 'missing_fields'> | null;
  onResume: () => void;
  onDetails: (field: string) => void;
}) {
  if (!state) return null;
  if (state.resume_state !== 'SAVED') {
    const waiting = state.resume_state === 'WAITING';
    return (
      <View style={styles.card}>
        <Heading icon={FileText} title={waiting ? 'Your resume is waiting for you' : 'Your resume is missing'}
          detail={waiting ? 'Check what it says, and your Bharatpath Score starts from it.' : 'You need one to get your Bharatpath Score and apply for jobs.'} />
        <Action label={waiting ? 'Check your resume' : 'Add your resume'} onPress={onResume} />
      </View>
    );
  }
  const { missing_fields: missing, profile_percent: percent } = state;
  if (!missing.length || percent >= 100) return null;
  return (
    <View style={styles.card}>
      <Heading icon={UserCircle} title="Complete your profile" detail={`${missing.length} ${missing.length === 1 ? 'detail' : 'details'} left`} percent={percent} />
      <View accessibilityRole="progressbar" accessibilityLabel="Profile completed" accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.track}>
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <MissingChips fields={missing} most={NAMED} onPress={onDetails} />
      <Action label="Finish profile" onPress={() => onDetails(missing[0].key)} />
      <Text style={styles.note}>Not part of your Bharatpath Score.</Text>
    </View>
  );
}

const Heading = ({ icon: Picture, title, detail, percent }: { icon: Icon; title: string; detail: string; percent?: number }) => (
  <View style={styles.row}>
    <View style={styles.badge}><Picture size={22} color={Colors.brandAccent} /></View>
    <View style={styles.words}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.detail}>{detail}</Text>
    </View>
    {percent !== undefined && <Text style={styles.percent}>{`${percent}%`}</Text>}
  </View>
);

const Action = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.button, pressed && { opacity: 0.8 }]}>
    <Text style={styles.buttonText}>{label}</Text>
    <ArrowRight size={15} color="#FFFFFF" weight="bold" />
  </Pressable>
);

const styles = StyleSheet.create({
  // StreakCard's box, to the pixel.
  card: {
    gap: 14, padding: Spacing.base + 2, width: '100%', borderRadius: Radii.card, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card,
    shadowColor: '#0A1931', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.nav.activeBg },
  words: { flex: 1, gap: 1 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  detail: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
  percent: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 24, color: Colors.brandAccent },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: Colors.surface.hairline },
  fill: { height: 6, borderRadius: 3, backgroundColor: Colors.brandAccent },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, borderRadius: Radii.pill, backgroundColor: Colors.brandAccent },
  buttonText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#FFFFFF' },
  note: { marginTop: -4, textAlign: 'center', fontFamily: 'GeneralSans-Regular', fontSize: 12, lineHeight: 16, color: Colors.text.muted },
});
