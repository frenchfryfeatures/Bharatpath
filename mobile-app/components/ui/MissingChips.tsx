/** What the profile still needs, one chip each. Pressing one opens the form at that answer. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Plus } from 'phosphor-react-native';
import { Colors, Radii } from '@/theme/tokens';

export function MissingChips({ fields, most = Infinity, onPress }: {
  fields: readonly { key: string; label: string }[];
  /** How many to name before "2 more". */
  most?: number;
  onPress: (key: string) => void;
}) {
  const more = fields.length - most;
  return (
    <View style={styles.chips}>
      {fields.slice(0, most).map((field) => (
        <Pressable key={field.key} accessibilityRole="button" accessibilityLabel={`Add ${field.label.toLowerCase()}`} hitSlop={6}
          onPress={() => onPress(field.key)} style={({ pressed }) => [styles.chip, pressed && { opacity: 0.6 }]}>
          <Plus size={11} color={Colors.amber.fg} weight="bold" />
          <Text style={styles.text}>{field.label}</Text>
        </Pressable>
      ))}
      {more > 0 && <Text style={styles.more}>{`+${more} more`}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32, paddingHorizontal: 11, borderRadius: Radii.pill, backgroundColor: Colors.amber.bg },
  text: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.amber.fg },
  more: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
});
