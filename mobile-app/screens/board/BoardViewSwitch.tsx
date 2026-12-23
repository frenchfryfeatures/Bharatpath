/**
 * The switch at the top of the Board tab (2026-12-15).
 *
 * The tab opens on Invites -- employer invitations to apply, which need an
 * answer -- and carries the applications board beside it. The web portal has
 * the two as separate pages (Invites, Board); the app has four tabs, so one
 * tab holds both.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';

export type BoardView = 'invites' | 'applications';

/** The view a route parameter names. Anything but `applications` is Invites. */
export function boardViewFromParam(value: string | string[] | undefined): BoardView {
  const first = Array.isArray(value) ? value[0] : value;
  return first === 'applications' ? 'applications' : 'invites';
}

const OPTIONS: { key: BoardView; label: string }[] = [
  { key: 'invites', label: 'Invites' },
  { key: 'applications', label: 'Applications' },
];

export function BoardViewSwitch({
  view,
  onChange,
}: {
  view: BoardView;
  onChange: (view: BoardView) => void;
}) {
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {OPTIONS.map(({ key, label }) => {
        const selected = key === view;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            onPress={() => {
              if (!selected) onChange(key);
            }}
            style={[styles.option, selected && styles.optionSelected]}
          >
            <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
          </Pressable>
        );
      })}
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
