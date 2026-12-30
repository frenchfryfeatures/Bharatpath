/** The small heading of one part of a resume, inside the builder's editor. Words only (2026-12-29). */
import React, { createContext } from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** On in the editor: its lists are headed as "Your details" heads them. */
export const DetailHeads = createContext(false);

export function DetailHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" accessibilityLabel={title} style={styles.title}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: 'GeneralSans-Bold', fontSize: 12, lineHeight: 16, letterSpacing: 1.2, color: '#5F6B80' },
});
