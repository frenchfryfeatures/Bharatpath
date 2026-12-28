import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Plus, X } from 'phosphor-react-native';
import { Colors, Radii } from '@/theme/tokens';

/** A short answer to tap. `sign` says what a tap does when it is not simply choosing it. */
export function Chip({ label, selected = false, sign, onPress, accessibilityLabel }: {
  label: string;
  selected?: boolean;
  sign?: 'add' | 'remove';
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const color = selected ? '#FFFFFF' : Colors.indigoSemantic.fg;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ selected }}
      onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}>
      {sign === 'add' && <Plus size={13} color={color} weight="bold" />}
      <Text style={[styles.text, { color }]}>{label}</Text>
      {sign === 'remove' && <X size={13} color={color} weight="bold" />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 40, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radii.pill, borderWidth: 1, borderColor: '#D4C7F5', backgroundColor: Colors.surface.card },
  selected: { backgroundColor: Colors.brandAccent, borderColor: Colors.brandAccent },
  pressed: { opacity: 0.85 },
  text: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, flexShrink: 1 },
});
