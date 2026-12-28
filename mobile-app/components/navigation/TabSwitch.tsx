/** Two or more views of one screen, side by side at its top. */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';

export function TabSwitch<Key extends string>({ options, selected, onChange }: {
  options: { key: Key; label: string }[];
  selected: Key;
  onChange: (key: Key) => void;
}) {
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {options.map(({ key, label }) => (
        <Pressable
          key={key}
          accessibilityRole="tab"
          accessibilityState={{ selected: key === selected }}
          accessibilityLabel={label}
          onPress={() => {
            if (key !== selected) onChange(key);
          }}
          style={[styles.option, key === selected && styles.optionSelected]}
        >
          <Text style={[styles.label, key === selected && styles.labelSelected]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: '#F2EEE7',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  option: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    borderRadius: 11,
  },
  optionSelected: {
    backgroundColor: 'white',
    shadowColor: '#0A1931',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  label: { fontSize: 14, fontWeight: '600', color: '#516277' },
  labelSelected: { color: '#5944AC' },
});
