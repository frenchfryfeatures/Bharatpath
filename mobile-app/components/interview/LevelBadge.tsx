import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FeedbackLevel } from '@/services/api/interview';
import { Radii } from '@/theme/tokens';

const LABELS: Record<FeedbackLevel, string> = {
  STRONG: 'Strong',
  DEVELOPING: 'Developing',
  FOCUS_AREA: 'Focus area',
};

export function LevelBadge({ level }: { level: FeedbackLevel }) {
  return (
    <View style={[styles.badge, level === 'STRONG' ? styles.strong : level === 'DEVELOPING' ? styles.developing : styles.focus]}>
      <Text style={styles.text}>{LABELS[level]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.pill },
  strong: { backgroundColor: '#DFF2E6' },
  developing: { backgroundColor: '#F4EFD8' },
  focus: { backgroundColor: '#F8E2DC' },
  text: { fontFamily: 'GeneralSans-Semibold', fontSize: 11, color: '#26344D' },
});
