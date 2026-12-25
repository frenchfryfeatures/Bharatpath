import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { Glass } from './GlassPanel';

/** White on the glass for the one thing to do next, an outline for the rest. */
export function GlassButton({ label, onPress, icon, quiet, busy, style }: {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  quiet?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ busy: Boolean(busy), disabled: Boolean(busy) }}
      style={({ pressed }) => [styles.button, quiet && styles.quiet, pressed && styles.pressed, style]}
    >
      {busy ? <ActivityIndicator color={quiet ? Glass.text : '#0A1931'} /> : (
        <>
          {icon}
          <Text style={[styles.label, quiet && styles.quietLabel]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    borderRadius: 25,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Glass.text,
  },
  quiet: { backgroundColor: Glass.fill, borderWidth: 1, borderColor: Glass.line },
  pressed: { opacity: 0.82 },
  label: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#0A1931' },
  quietLabel: { color: Glass.text },
});
