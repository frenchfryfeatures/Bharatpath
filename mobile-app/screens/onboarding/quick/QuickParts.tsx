/** The frame and the boxes the five quick screens share. */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { KeyboardFrame } from '@/components/layout/KeyboardFrame';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowsLeftRight, CaretDown, CaretLeft, Plus, Trash } from 'phosphor-react-native';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { changesWord, FieldDiff, useEntryChanges } from '@/components/resume-builder/DraftChanges';
import { BuilderScroll, useReveal } from '@/components/resume-builder/BuilderFields';
import { OnboardingProgress } from '@/screens/onboarding/OnboardingProgress';
import { Colors, FormBox, FormText, Radii } from '@/theme/tokens';
import { MAX_LINES } from '@/utils/quickResume';

export function QuickPage({ step, title, subtitle, onBack, onContinue, continueLabel = 'Continue', skip, busy = false, notSaved = false, jump, children }: {
  step: number;
  title: string;
  subtitle: string;
  onBack: () => void;
  onContinue: () => void;
  continueLabel?: string;
  /** Shown only where the answer is not needed. */
  skip?: () => void;
  busy?: boolean;
  notSaved?: boolean;
  /** Scrolls here each time it is a new one. */
  jump?: { y: number } | null;
  children: React.ReactNode;
}) {
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => listener.remove();
  }, []);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <KeyboardFrame style={styles.fill}>
        <View style={styles.top}>
          <Pressable onPress={onBack} disabled={busy} accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}>
            <ArrowLeft size={20} color={Colors.navy} />
          </Pressable>
          <View style={styles.fill}><OnboardingProgress step={step - 1} total={5} bottomSpacing={0} /></View>
        </View>
        <BuilderScroll jump={jump}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </View>
          {children}
        </BuilderScroll>
        <View style={styles.footer}>
          {notSaved && <Text accessibilityLiveRegion="polite" style={styles.hint}>Not saved yet. Your answers are kept on this phone.</Text>}
          <PrimaryButton slim label={continueLabel} onPress={onContinue} loading={busy} />
          {skip && <Pressable onPress={skip} disabled={busy} accessibilityRole="button" hitSlop={6} style={styles.skip}><Text style={styles.link}>Skip for now</Text></Pressable>}
        </View>
      </KeyboardFrame>
    </SafeAreaView>
  );
}

export const FieldError = ({ children }: { children?: string }) =>
  children ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{children}</Text> : null;

/** A label, its control, and what is wrong with it. `hintFirst` is for a tall box, where a keyboard covers what is below. */
/** The box they came to fill, by its label: it is brought into view. */
export const WantedBox = createContext('');
/** `changes`: which answers of its entry it shows, for what the resume builder's draft changes on them. */
export function Labelled({ label, error, hint, hintFirst = false, changes, children }: { label: string; error?: string; hint?: string; hintFirst?: boolean; changes?: string | string[]; children: React.ReactNode }) {
  const wanted = useContext(WantedBox) === label;
  const reveal = useRef(useReveal());
  const place = useRef<View>(null);
  useEffect(() => { if (wanted) reveal.current?.(place.current, 60); }, [wanted]);
  return (
    <View ref={place} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {!!hint && hintFirst && <Text style={styles.hint}>{hint}</Text>}
      {children}
      {!!hint && !hintFirst && <Text style={styles.hint}>{hint}</Text>}
      <FieldError>{error}</FieldError>
      {changes && <FieldDiff of={changes} />}
    </View>
  );
}

export function TextBox({ label, error, hint, optional, multiline, onBlur, changes, ...input }: TextInputProps & { label: string; error?: string; hint?: string; optional?: boolean; changes?: string | string[] }) {
  const reveal = useReveal();
  const box = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Labelled label={optional ? `${label} (optional)` : label} error={error} hint={hint} hintFirst={multiline} changes={changes}>
      <TextInput ref={box} accessibilityLabel={label} placeholderTextColor={Colors.text.muted} maxLength={multiline ? 5000 : 300} {...input}
        multiline={multiline} onFocus={() => { setFocused(true); reveal?.(box.current); }} onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        style={[styles.input, multiline && styles.long, focused && styles.focused, !!error && styles.invalid]} />
    </Labelled>
  );
}

/** One point on each line. What is kept is the lines; the box keeps their spaces and empty lines while they type. */
export function LinesBox({ value, onChange, ...box }: { label: string; hint?: string; optional?: boolean; placeholder?: string; changes?: string | string[]; value: string[]; onChange: (lines: string[]) => void }) {
  const kept = value.join('\n');
  const [raw, setRaw] = useState(kept);
  const own = useRef(kept);
  useEffect(() => { if (own.current !== kept) { own.current = kept; setRaw(kept); } }, [kept]);
  const many = raw.split('\n').filter((line) => line.trim()).length > MAX_LINES;
  return (
    <TextBox {...box} multiline value={raw} maxLength={Math.max(5000, kept.length)} error={many ? `Only the first ${MAX_LINES} lines are kept.` : undefined}
      onChangeText={(typed) => {
        const lines = typed.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, MAX_LINES);
        own.current = lines.join('\n');
        setRaw(typed);
        onChange(lines);
      }} />
  );
}

/** A white card whose one line opens to its boxes and closes again. While open, the page scrolls to it for every new `look`; 0 stays put. */
export function Toggle({ title, detail, problem, open, look = 1, onPress, children }: { title: string; detail?: string; problem?: string; open: boolean; look?: number; onPress: () => void; children: React.ReactNode }) {
  const Caret = open ? CaretDown : CaretLeft;
  const changed = useEntryChanges().length;
  const reveal = useRef(useReveal());
  const place = useRef<View>(null);
  // The one closed above it was long, so this one has moved.
  const elsewhere = useContext(WantedBox) !== '';
  useEffect(() => { if (open && look && !elsewhere) reveal.current?.(place.current, 8); }, [open, look, elsewhere]);
  return (
    <View ref={place} style={styles.toggle}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}>
        <View style={styles.fill}>
          <Text style={styles.toggleTitle}>{title}</Text>
          {!open && !!(problem ?? detail) && <Text style={problem ? styles.error : styles.hint}>{problem ?? detail}</Text>}
          {!open && changed > 0 && <Text style={styles.changed}>{changesWord(changed)}</Text>}
        </View>
        <Caret size={18} color={Colors.brandAccent} weight="bold" />
      </Pressable>
      {open && <View style={styles.opened}>{children}</View>}
    </View>
  );
}
/** Old boxes a few people fill. Open at once when one of them says something. */
export function MoreDetails({ filled, children }: { filled: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(filled);
  const Caret = open ? CaretDown : CaretLeft;
  return <>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.row, styles.more]}>
      <Text style={[styles.link, styles.fill]}>More details (optional)</Text><Caret size={16} color={Colors.brandAccent} weight="bold" />
    </Pressable>
    {open && children}
  </>;
}
export const SectionTitle = ({ children }: { children: React.ReactNode }) => <Text accessibilityRole="header" style={styles.sectionTitle}>{children}</Text>;
/** A list's name with the button that adds to it on the same line. `add`: absent when the list is full. */
export const ListTitle = ({ children, label, add }: { children: string; label: string; add?: () => void }) => (
  <View style={[styles.row, styles.listTitle]}>
    <SectionTitle>{children}</SectionTitle>
    {add && <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 5, bottom: 5, left: 12, right: 8 }} onPress={add} style={({ pressed }) => [styles.row, styles.addBeside, pressed && styles.pressed]}>
      <Plus size={14} color={Colors.brandAccent} weight="bold" /><Text style={styles.addWord}>Add</Text>
    </Pressable>}
  </View>
);
export const AddRow = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={[styles.row, styles.add]}><Plus size={18} color={Colors.brandAccent} weight="bold" /><Text style={styles.link}>{label}</Text></Pressable>
);
export const MoveRow = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={[styles.row, styles.add, styles.remove]}><ArrowsLeftRight size={18} color={Colors.brandAccent} /><Text style={styles.link}>{label}</Text></Pressable>
);
export const RemoveRow = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={[styles.row, styles.add, styles.remove]}><Trash size={18} color={Colors.red.fg} /><Text style={[styles.link, styles.danger]}>{label}</Text></Pressable>
);

// The words of these screens, drawn where their font is named.
export const Title = ({ children }: { children: React.ReactNode }) => <Text accessibilityRole="header" style={styles.title}>{children}</Text>;
export const Subtitle = ({ children }: { children: React.ReactNode }) => <Text style={styles.subtitle}>{children}</Text>;
export const Hint = ({ children }: { children: React.ReactNode }) => <Text style={styles.hint}>{children}</Text>;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 10 },
  back: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card, alignItems: 'center', justifyContent: 'center' },
  heading: { gap: 6 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 26, lineHeight: 32, letterSpacing: -0.5, color: Colors.navy },
  subtitle: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.muted },
  footer: { gap: 6, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.brandAccent },
  danger: { color: Colors.red.fg },
  field: { gap: 6 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
  hint: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  changed: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.green.fg },
  error: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.red.fg },
  input: { ...FormBox, borderWidth: 1, borderColor: Colors.surface.borderSecondary, fontFamily: 'GeneralSans-Regular', fontSize: FormText, color: Colors.navy, backgroundColor: Colors.surface.card },
  long: { minHeight: 96, textAlignVertical: 'top' },
  focused: { borderColor: Colors.brandAccent },
  invalid: { borderColor: Colors.red.fg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  apart: { alignItems: 'flex-start' },
  currency: { width: 124 },
  section: { gap: 12 },
  sectionTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 18, lineHeight: 25, color: Colors.navy },
  // As wide as the tabs above it and the button below, with one slim space on every side of its boxes.
  toggle: { borderWidth: 1, borderRadius: 14, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  toggleRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  pressed: { opacity: 0.6 },
  toggleTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  opened: { gap: 14, padding: 12, borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  listTitle: { justifyContent: 'space-between' },
  addBeside: { minHeight: 34, gap: 5, paddingHorizontal: 12, borderRadius: Radii.pill, borderWidth: 1, borderColor: Colors.surface.borderSecondary },
  addWord: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 20, color: Colors.brandAccent },
  add: { minHeight: 44, alignSelf: 'flex-start' },
  more: { minHeight: 44, marginVertical: -8 },
  // 44 to press, and no more room on the page than its words need.
  remove: { marginVertical: -8 },
});
