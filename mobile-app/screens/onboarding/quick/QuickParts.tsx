/** The frame and the boxes the five quick screens share. */
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { KeyboardFrame } from '@/components/layout/KeyboardFrame';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'phosphor-react-native';
import { PrimaryButton } from '@/components/buttons/PrimaryButton';
import { BuilderScroll, useReveal } from '@/components/resume-builder/BuilderFields';
import { OnboardingProgress } from '@/screens/onboarding/OnboardingProgress';
import { Colors, Radii } from '@/theme/tokens';

export function QuickPage({ step, title, subtitle, onBack, onContinue, continueLabel = 'Continue', skip, busy = false, notSaved = false, children }: {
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
        <BuilderScroll>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </View>
          {children}
        </BuilderScroll>
        <View style={styles.footer}>
          {notSaved && <Text accessibilityLiveRegion="polite" style={styles.hint}>Not saved yet. Your answers are kept on this phone.</Text>}
          <PrimaryButton label={continueLabel} onPress={onContinue} loading={busy} />
          {skip && <Pressable onPress={skip} disabled={busy} accessibilityRole="button" hitSlop={6} style={styles.skip}><Text style={styles.link}>Skip for now</Text></Pressable>}
        </View>
      </KeyboardFrame>
    </SafeAreaView>
  );
}

export const FieldError = ({ children }: { children?: string }) =>
  children ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{children}</Text> : null;

/** A label, its control, and what is wrong with it. */
export function Labelled({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
      <FieldError>{error}</FieldError>
    </View>
  );
}

export function TextBox({ label, error, hint, optional, multiline, ...input }: TextInputProps & { label: string; error?: string; hint?: string; optional?: boolean }) {
  const reveal = useReveal();
  const box = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Labelled label={optional ? `${label} (optional)` : label} error={error} hint={hint}>
      <TextInput ref={box} accessibilityLabel={label} placeholderTextColor={Colors.text.muted} maxLength={multiline ? 5000 : 300} {...input}
        multiline={multiline} onFocus={() => { setFocused(true); reveal?.(box.current); }} onBlur={() => setFocused(false)}
        style={[styles.input, multiline && styles.long, focused && styles.focused, !!error && styles.invalid]} />
    </Labelled>
  );
}

// The words of these screens, drawn where their font is named.
export const Title = ({ children }: { children: React.ReactNode }) => <Text accessibilityRole="header" style={styles.title}>{children}</Text>;
export const Subtitle = ({ children }: { children: React.ReactNode }) => <Text style={styles.subtitle}>{children}</Text>;
export const CardTitle = ({ children }: { children: React.ReactNode }) => <Text style={styles.cardTitle}>{children}</Text>;
export const Hint = ({ children }: { children: React.ReactNode }) => <Text style={styles.hint}>{children}</Text>;
export const Label = ({ children }: { children: React.ReactNode }) => <Text style={styles.label}>{children}</Text>;
export const LinkText = ({ children, danger = false }: { children: React.ReactNode; danger?: boolean }) => <Text style={[styles.link, danger && styles.danger]}>{children}</Text>;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.offWhite },
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 10 },
  back: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card, alignItems: 'center', justifyContent: 'center' },
  heading: { gap: 6 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 26, lineHeight: 32, letterSpacing: -0.5, color: Colors.navy },
  subtitle: { fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.text.muted },
  footer: { gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  link: { fontFamily: 'GeneralSans-Semibold', fontSize: 15, lineHeight: 21, color: Colors.brandAccent },
  danger: { color: Colors.red.fg },
  field: { gap: 7 },
  label: { fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.navy },
  hint: { fontFamily: 'GeneralSans-Regular', fontSize: 13, lineHeight: 19, color: Colors.text.muted },
  error: { fontFamily: 'GeneralSans-Medium', fontSize: 13, lineHeight: 19, color: Colors.red.fg },
  input: { minHeight: 52, borderWidth: 1, borderColor: Colors.surface.borderSecondary, borderRadius: Radii.input, paddingHorizontal: 14, paddingVertical: 13, fontFamily: 'GeneralSans-Regular', fontSize: 16, color: Colors.navy, backgroundColor: Colors.surface.card },
  long: { minHeight: 120, textAlignVertical: 'top' },
  focused: { borderColor: Colors.brandAccent },
  invalid: { borderColor: Colors.red.fg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  card: { gap: 14, padding: 16, borderRadius: Radii.card, borderWidth: 1, borderColor: Colors.surface.border, backgroundColor: Colors.surface.card },
  cardTitle: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: Colors.brandAccent, alignItems: 'center', justifyContent: 'center' },
  ticked: { backgroundColor: Colors.brandAccent },
  action: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
