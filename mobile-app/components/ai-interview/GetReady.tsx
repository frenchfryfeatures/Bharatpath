/** The last look before an employer's interview starts. It does not start until
 * the microphone has heard them: silence cannot be recorded again. */
import React, { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CheckCircle, Microphone, WarningCircle } from 'phosphor-react-native';
import { CameraFrame } from '@/components/interview/CameraFrame';
import { GlassBrand } from '@/components/interview/GlassBrand';
import { GlassButton } from '@/components/interview/GlassButton';
import { Glass, GlassPanel } from '@/components/interview/GlassPanel';
import type { MicrophoneCheck } from '@/hooks/useMicrophoneCheck';
import type { InterviewKind } from '@/utils/interviewWords';
import { VoiceRings } from './VoiceRings';

const NOT_HEARD = 'We have not heard you yet. Speak closer to the microphone, and check that it is not covered.';
const TROUBLE = {
  off: 'Microphone access is off. Your answers are recorded with their sound, so allow it to carry on.',
  failed: 'The microphone did not start. Close any other app that is using it, then try again.',
};

export function GetReady({ kind, check, level, resuming, busy, error, onStart, onBack }: {
  kind: InterviewKind;
  check: MicrophoneCheck;
  level: () => number | undefined;
  resuming: boolean;
  busy: boolean;
  /** Why it did not start. */
  error: string | null;
  onStart: () => void;
  onBack: () => void;
}) {
  const [asked, setAsked] = useState(false);
  const video = kind === 'VIDEO';
  const { heard } = check;
  const trouble = check.access === 'off' || check.access === 'failed' ? TROUBLE[check.access] : null;
  const wrong = trouble ?? error ?? (asked && !heard ? NOT_HEARD : null);
  return (
    <>
      <GlassBrand />
      {video ? <CameraFrame /> : (
        <View style={styles.voice}>
          <VoiceRings level={level} size={136}><Microphone size={42} color={Glass.text} weight="fill" /></VoiceRings>
        </View>
      )}
      <GlassPanel style={styles.panel}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.words} showsVerticalScrollIndicator={false}>
          <Text accessibilityRole="header" style={styles.title}>{video ? 'Check your camera and microphone' : 'Check your microphone'}</Text>
          <Text style={styles.body}>
            {video ? 'Keep your face and shoulders inside the corners, with light in front of you. ' : ''}
            Nothing from this check is kept.
          </Text>
          {trouble ? null : (
            <View style={styles.row} accessibilityLiveRegion="polite">
              {video ? <VoiceRings level={level} size={34}><Microphone size={17} color={Glass.text} weight="fill" /></VoiceRings> : null}
              <Text style={styles.heard}>{heard ? 'We can hear you.' : 'Say hello, so we know your microphone works.'}</Text>
              {heard ? <CheckCircle size={20} color="#6FE3A5" weight="fill" /> : null}
            </View>
          )}
          {wrong ? (
            <View style={styles.row} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <WarningCircle size={18} color={Glass.amber} weight="fill" />
              <Text style={styles.wrong}>{wrong}</Text>
            </View>
          ) : null}
        </ScrollView>
        {trouble ? (
          <GlassButton
            label={check.access === 'failed' ? 'Try again' : check.settings ? 'Open settings' : 'Allow microphone'}
            onPress={() => (check.access === 'off' && check.settings ? void Linking.openSettings() : check.retry())}
          />
        ) : (
          <GlassButton
            label={resuming ? 'Continue interview' : 'Start interview'}
            busy={busy}
            onPress={() => (heard ? onStart() : setAsked(true))}
          />
        )}
        <GlassButton quiet label="Go back" onPress={onBack} />
      </GlassPanel>
    </>
  );
}

const styles = StyleSheet.create({
  voice: { flex: 1, minHeight: 200, alignItems: 'center', justifyContent: 'center' },
  panel: { padding: 18, gap: 10, maxHeight: '72%' },
  scroll: { flexGrow: 0 },
  words: { gap: 14, paddingBottom: 6 },
  title: { fontFamily: 'GeneralSans-Semibold', fontSize: 20, lineHeight: 27, color: Glass.text },
  body: { marginTop: -8, fontFamily: 'GeneralSans-Regular', fontSize: 14, lineHeight: 20, color: Glass.quiet },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heard: { flexShrink: 1, fontFamily: 'GeneralSans-Medium', fontSize: 15, lineHeight: 21, color: Glass.text },
  wrong: { flex: 1, fontFamily: 'GeneralSans-Medium', fontSize: 14, lineHeight: 20, color: Glass.amber },
});
