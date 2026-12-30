import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Colors, Radii } from '@/theme/tokens';

/** One choice out of two or three, side by side. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.track}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected, checked: selected }}
            hitSlop={{ top: 5, bottom: 5 }} onPress={() => onChange(option.value)} style={[styles.part, selected && styles.selected]}>
            <Text style={[styles.text, selected && styles.selectedText]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 3, padding: 3, borderRadius: Radii.pill, backgroundColor: Colors.surface.tint, borderWidth: 1, borderColor: Colors.surface.border },
  part: { flex: 1, minHeight: 34, paddingHorizontal: 8, borderRadius: Radii.pill, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: Colors.brandAccent },
  text: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.text.primary, textAlign: 'center' },
  selectedText: { fontFamily: 'GeneralSans-Semibold', color: '#FFFFFF' },
});
