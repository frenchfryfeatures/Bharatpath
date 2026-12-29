/** Every filter in the app: one head, one kind of choice, one foot (2026-12-29). Drawn in a `BottomSheet`. */
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { X } from 'phosphor-react-native';
import { Text } from '@/components/AppText';
import { Colors, FormBox, FormText } from '@/theme/tokens';

export function FilterPanel({ subtitle, warn = false, onClose, onReset, onApply, apply = 'Apply filters', disabled = false, busy = false, scroll, children }: {
  /** The line under the name. Its room is kept when it is '', and there is none when it is left out. */
  subtitle?: string;
  warn?: boolean;
  onClose: () => void;
  onReset: () => void;
  onApply: () => void;
  apply?: string;
  disabled?: boolean;
  /** `apply` is being worked out again: it keeps its look, and can be pressed whatever it last said. */
  busy?: boolean;
  scroll?: React.Ref<ScrollView>;
  children: React.ReactNode;
}) {
  return (
    <>
      <View style={styles.head}>
        <View style={styles.fill}>
          <Text accessibilityRole="header" style={styles.name}>Filters</Text>
          {subtitle !== undefined && <Text accessibilityLiveRegion="polite" style={[styles.subtitle, warn && styles.warn]}>{subtitle}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close filters" hitSlop={8} onPress={onClose} style={styles.close}>
          <X size={16} color={Colors.navy} weight="bold" />
        </Pressable>
      </View>
      <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.sections} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      <View style={styles.foot}>
        <Pressable accessibilityRole="button" onPress={onReset} style={({ pressed }) => [styles.reset, pressed && styles.pressed]}>
          <Text style={styles.resetText}>Reset</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled && !busy, busy }} disabled={disabled && !busy} onPress={onApply}
          style={({ pressed }) => [styles.apply, disabled && styles.off, pressed && styles.pressed]}>
          {/* Beside the words and not in their row, which would move them each time it comes and goes. */}
          {busy && <ActivityIndicator size="small" color="#FFFFFF" style={styles.busy} />}
          <Text style={styles.applyText} numberOfLines={1}>{apply}</Text>
        </Pressable>
      </View>
    </>
  );
}

export const FilterSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    {children}
  </View>
);

/** Its border is there chosen or not, so choosing it moves nothing beside it. */
export const FilterChip = ({ label, spoken, selected, onPress }: { label: string; spoken?: string; selected: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={spoken} accessibilityState={{ selected }} onPress={onPress}
    style={({ pressed }) => [styles.chip, selected && styles.chosen, pressed && styles.pressed]}>
    <Text style={[styles.chipText, selected && styles.chosenText]} numberOfLines={1}>{label}</Text>
  </Pressable>
);

export function FilterChips<T>({ options, value, onSelect }: { options: readonly { label: string; value: T }[]; value: T | undefined; onSelect: (value: T) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((option) => <FilterChip key={option.label} label={option.label} selected={option.value === value} onPress={() => onSelect(option.value)} />)}
    </View>
  );
}

/** The box to type in, the same as a form's. */
export const FilterBox = ({ children, ...input }: Omit<TextInputProps, 'style'>) => (
  <View style={styles.box}>
    <TextInput placeholderTextColor="#566073" {...input} style={styles.boxText} />
    {children}
  </View>
);

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: Colors.surface.hairline },
  name: { fontFamily: 'GeneralSans-Semibold', fontSize: 19, lineHeight: 25, letterSpacing: -0.3, color: Colors.navy },
  subtitle: { minHeight: 18, fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 18, color: Colors.text.muted },
  warn: { color: '#9A4B12' },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface.tint },
  scroll: { flexGrow: 0, flexShrink: 1 },
  sections: { gap: 22, paddingHorizontal: 20, paddingVertical: 18 },
  section: { gap: 10 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.navy },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  chosen: { borderColor: Colors.brandAccent, backgroundColor: Colors.indigoSemantic.bg },
  chipText: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 18, color: Colors.text.primary },
  chosenText: { color: Colors.indigoSemantic.fg },
  box: { ...FormBox, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: Colors.surface.borderSecondary, backgroundColor: Colors.surface.card },
  boxText: { flex: 1, padding: 0, fontFamily: 'GeneralSans-Regular', fontSize: FormText, color: Colors.navy },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  reset: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14 },
  resetText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: Colors.brandAccent },
  apply: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 44, borderRadius: 24, backgroundColor: Colors.brandAccent },
  applyText: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 20, color: '#FFFFFF' },
  busy: { position: 'absolute', left: 18 },
  off: { backgroundColor: '#B9B2D6' },
  pressed: { opacity: 0.75 },
});
