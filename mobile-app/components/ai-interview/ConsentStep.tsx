/** What a student agrees to for one company, in the server's words. No box is
 * ticked beforehand. */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, WarningCircle } from 'phosphor-react-native';
import { Colors } from '@/theme/tokens';
import type { InterviewConsent } from '@/services/api/aiInterviews';
import { Points, SetupButton, SetupPage } from './SetupPage';

export function ConsentStep({ consent, company, canChooseAudio, notice, onAgree, onChooseAudio, onBack }: {
  consent: InterviewConsent;
  company: string;
  /** The employer chose video: a student may still answer with sound alone. */
  canChooseAudio: boolean;
  /** Why they are asked again. */
  notice: string | null;
  onAgree: () => void;
  onChooseAudio: () => void;
  onBack: () => void;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [missing, setMissing] = useState(false);
  const agreed = consent.confirmations.every((line) => ticked.includes(line));
  return (
    <SetupPage onBack={onBack}>
      <Text accessibilityRole="header" style={styles.heading}>What {company} will receive</Text>
      {notice ? (
        <View style={styles.notice} accessibilityRole="alert">
          <WarningCircle size={18} color={Colors.amber.fg} weight="fill" />
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
      <Points lines={consent.statements} />
      <View style={styles.agreement}>
        <Text accessibilityRole="header" style={styles.title}>Your agreement</Text>
        {consent.confirmations.map((line) => {
          const on = ticked.includes(line);
          const wanted = missing && !on;
          return (
            <Pressable
              key={line}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={line}
              style={styles.row}
              hitSlop={6}
              onPress={() => {
                setTicked((now) => (on ? now.filter((one) => one !== line) : [...now, line]));
                setMissing(false);
              }}
            >
              <View style={[styles.box, on && styles.boxOn, wanted && styles.boxWanted]}>
                {on ? <Check size={14} weight="bold" color={Colors.button.primaryText} /> : null}
              </View>
              <Text style={[styles.confirmation, wanted && styles.wanted]}>{line}</Text>
            </Pressable>
          );
        })}
        {missing && !agreed ? (
          <Text accessibilityRole="alert" style={styles.wanted}>
            {consent.confirmations.length === 1 ? 'Tick the box to continue.' : 'Tick every box to continue.'}
          </Text>
        ) : null}
        <SetupButton label="Agree and continue" onPress={() => (agreed ? onAgree() : setMissing(true))} />
      </View>
      {canChooseAudio ? (
        <View style={styles.audio}>
          <Text style={styles.audioText}>Under 18, or no camera?</Text>
          <Pressable accessibilityRole="button" onPress={onChooseAudio} hitSlop={12}>
            <Text style={styles.audioLink}>Answer in audio instead</Text>
          </Pressable>
        </View>
      ) : null}
    </SetupPage>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: 'GeneralSans-Semibold', fontSize: 24, lineHeight: 31, letterSpacing: -0.3, color: Colors.navy },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 16, lineHeight: 22, color: Colors.navy },
  notice: { flexDirection: 'row', gap: 10, borderRadius: 14, padding: 14, backgroundColor: Colors.amber.bg },
  noticeText: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Colors.amber.fg },
  agreement: { gap: 16, paddingTop: 20, borderTopWidth: 1, borderTopColor: Colors.surface.hairline },
  row: { flexDirection: 'row', gap: 12 },
  box: {
    width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: Colors.text.muted,
    alignItems: 'center', justifyContent: 'center',
  },
  boxOn: { backgroundColor: Colors.button.primaryBg, borderColor: Colors.button.primaryBg },
  boxWanted: { borderColor: Colors.red.fg },
  confirmation: { flex: 1, fontFamily: 'GeneralSans-Regular', fontSize: 15, lineHeight: 22, color: Colors.navy },
  wanted: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 21, color: Colors.red.fg },
  audio: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 },
  audioText: { fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 21, color: Colors.text.primary },
  audioLink: { fontFamily: 'GeneralSans-Semibold', fontSize: 14, lineHeight: 21, color: Colors.brandAccent, textDecorationLine: 'underline' },
});
