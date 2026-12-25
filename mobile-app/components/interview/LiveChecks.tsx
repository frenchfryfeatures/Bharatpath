/** The live checklist: always there, never loud. A state is said by its icon
 * and its words, not by colour alone. */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Eye, Sun, User, UserFocus, Warning } from 'phosphor-react-native';
import type { CheckCode, LiveCheck } from '@/utils/cameraChecks';
import { Glass } from './GlassPanel';

const ICONS: Record<CheckCode, typeof Eye> = {
  IN_FRAME: UserFocus,
  FACING: Eye,
  LIGHT: Sun,
  ALONE: User,
};
const SPOKEN = { ok: 'fine', fix: 'needs fixing', waiting: 'not checked yet' } as const;

export function LiveChecks({ checks }: { checks: LiveCheck[] }) {
  return (
    <View style={styles.row}>
      {checks.map(({ code, state, label }) => {
        const Icon = state === 'fix' ? Warning : ICONS[code];
        return (
          <View key={code} style={[styles.check, state === 'waiting' && styles.waiting]} accessible
            accessibilityLabel={`${label}: ${SPOKEN[state]}`}>
            <Icon size={20} color={state === 'fix' ? Glass.amber : Glass.text} weight={state === 'waiting' ? 'regular' : 'fill'} />
            <Text style={[styles.label, state === 'fix' && styles.fix]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  // As wide as its words first: equal quarters cut the longest one short.
  check: { flexGrow: 1, flexShrink: 1, alignItems: 'center', gap: 5 },
  waiting: { opacity: 0.5 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 11, lineHeight: 14, color: Glass.text },
  fix: { color: Glass.amber },
});
