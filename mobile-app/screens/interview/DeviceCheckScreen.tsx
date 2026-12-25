import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'phosphor-react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';
import { ApiError } from '@/services/api/client';
import { recordDeviceCheck, testInterviewUpload } from '@/services/api/interview';
import type { DeviceCheckReadings } from '@/services/api/interview';
import { discardSample, useDeviceCheckAudio, verifyStorage } from './deviceCheckAudio';
import type { Sample } from './deviceCheckAudio';

const STEPS = [
  { title: 'Microphone', prompt: 'Speak for two seconds after tapping Test microphone.', action: 'Test microphone' },
  { title: 'Audio output', prompt: 'Play a tone and confirm whether you heard it.', action: 'Play test tone' },
  { title: 'Connection', prompt: 'Send a small test file to check your connection.', action: 'Test upload' },
  { title: 'Storage', prompt: 'Write a temporary recording and measure available storage.', action: 'Test storage' },
  { title: 'Background noise', prompt: 'Stay quiet for two seconds while we measure background noise.', action: 'Measure noise' },
];

const INITIAL: DeviceCheckReadings = {
  mic_ok: false, audio_out_ok: false, storage_mb: null, quiet_env_ok: false,
};

/**
 * Our own advice, or the service's; never the phone's own words. A fault from
 * the phone carries a `code` or its own kind of error.
 */
function plainReason(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) return caught.message;
  const ours = caught instanceof Error && caught.name === 'Error' && !('code' in caught);
  return ours ? caught.message : fallback;
}

export function DeviceCheckScreen({ onBack }: { onBack?: () => void }) {
  const router = useRouter();
  const { sampleAudio, playTone } = useDeviceCheckAudio();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [heardPrompt, setHeardPrompt] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<Record<number, string>>({});
  const readings = useRef(INITIAL);
  const sample = useRef<Sample | null>(null);
  const inFlight = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      void discardSample(sample.current);
    };
  }, []);

  function back() {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/mock-interview');
  }

  async function fail(message: string) {
    if (!active.current) return;
    setError(message);
    try {
      await recordDeviceCheck({
        ...readings.current, probe_id: undefined, upload_elapsed_ms: undefined,
      });
    } catch {
      if (active.current) setError(message + ' The result could not be saved. Check your connection and retry.');
    }
  }

  async function run(heard?: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      switch (step) {
        case 0: {
          const recording = await sampleAudio(false);
          if (!active.current) {
            await discardSample(recording);
            return;
          }
          sample.current = recording;
          readings.current = { ...readings.current, mic_ok: true };
          break;
        }
        case 1:
          if (heard === undefined) {
            setHeardPrompt(false);
            await playTone();
            if (active.current) setHeardPrompt(true);
            return;
          }
          setHeardPrompt(false);
          if (!heard) throw new Error('Turn up the sound or switch output devices, then replay the tone.');
          readings.current = { ...readings.current, audio_out_ok: true };
          break;
        case 2: {
          const { kbps, ...probe } = await testInterviewUpload();
          if (kbps < 16) throw new Error('The upload was too slow. Switch to a stronger connection and retry.');
          readings.current = { ...readings.current, ...probe };
          if (active.current) setSummary((current) => ({ ...current, 2: kbps + ' kbps upload' }));
          break;
        }
        case 3: {
          if (!sample.current) throw new Error('The microphone test recording is unavailable.');
          const free = await verifyStorage(sample.current);
          if (free < 20) throw new Error('Free at least 20 MB of storage and retry.');
          readings.current = { ...readings.current, storage_mb: free };
          if (active.current) setSummary((current) => ({ ...current, 3: free + ' MB available' }));
          break;
        }
        case 4: {
          await discardSample(await sampleAudio(true));
          if (!active.current) return;
          let result;
          try {
            result = await recordDeviceCheck({ ...readings.current, quiet_env_ok: true });
          } catch (saveError) {
            if (!active.current) return;
            const message =
              saveError instanceof Error &&
              saveError.message &&
              saveError.message !== 'Internal error'
                ? saveError.message
                : 'Could not verify and save your device check right now. Check your connection and tap Test again.';
            setError(message);
            return;
          }
          if (!active.current) return;
          if (!result.passed) {
            setStep(2);
            setError('The upload could not be verified. Run the connection check again.');
            return;
          }
          await discardSample(sample.current);
          sample.current = null;
          break;
        }
      }
      if (active.current) setStep(step + 1);
    } catch (caught) {
      const fallback = step === 0 ? 'Allow microphone access and try recording again.'
        : step === 1 ? 'Audio playback failed. Check your output device and retry.'
        : step === 2 ? 'The test file did not go through. Check your connection and retry.'
        : step === 3 ? 'Could not verify device storage. Check available space and retry.'
        : 'The quiet-room check could not finish. Check microphone access and retry.';
      await fail(plainReason(caught, fallback));
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Go back" accessibilityRole="button" onPress={back} style={styles.back}>
          <ArrowLeft size={18} color={Colors.navy} weight="bold" />
        </Pressable>
        <Text style={styles.title}>Device check</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.prompt}>Complete each check before continuing to payment or starting your interview.</Text>
        {STEPS.map(({ title, prompt, action }, index) => (
          <View key={title} style={styles.row}>
            <View style={styles.rowHeader}>
              <Text style={styles.rowTitle}>{title}</Text>
              <Text style={index < step ? styles.passed : styles.prompt}>
                {index < step ? 'Passed' + (summary[index] ? ' · ' + summary[index] : '') : index > step ? 'Pending' : busy ? 'Testing…' : error ? 'Retry needed' : 'Not tested'}
              </Text>
            </View>
            {index === step && (
              <>
                <Text style={styles.prompt}>{heardPrompt ? 'Did you hear the tone?' : prompt}</Text>
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                {busy ? <ActivityIndicator color="#5F4DB2" /> : (
                  <View style={styles.actions}>
                    {heardPrompt && (
                      <>
                        <Action label="I heard it" onPress={() => void run(true)} />
                        <Action label="I did not hear it" onPress={() => void run(false)} secondary />
                      </>
                    )}
                    <Action label={heardPrompt ? 'Replay tone' : error ? 'Test again' : action} onPress={() => void run()} secondary={heardPrompt} />
                  </View>
                )}
              </>
            )}
          </View>
        ))}
        {step === STEPS.length && (
          <>
            <Text accessibilityLiveRegion="polite" style={styles.passed}>All device checks passed.</Text>
            <Action label="Continue to mock interview" onPress={back} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({ label, onPress, secondary }: { label: string; onPress: () => void; secondary?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.action, secondary && styles.secondary]}>
      <Text style={secondary ? styles.secondaryText : styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.offWhite },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.base,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface.border,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: Radii.pill,
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontFamily: 'GeneralSans-Semibold', color: Colors.navy, fontSize: 16 },
  content: { padding: Spacing.base, paddingBottom: 40, gap: 12 },
  row: {
    padding: Spacing.base,
    gap: 10,
    backgroundColor: Colors.surface.card,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.surface.border,
  },
  rowHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  rowTitle: { fontFamily: 'GeneralSans-Semibold', color: Colors.navy, fontSize: 15 },
  prompt: { fontFamily: 'GeneralSans-Regular', color: '#5F6B80', fontSize: 13, lineHeight: 19 },
  passed: { fontFamily: 'GeneralSans-Semibold', color: '#1F6B45', fontSize: 13 },
  error: { fontFamily: 'GeneralSans-Medium', color: '#993A22', fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: {
    borderRadius: Radii.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#5F4DB2',
    alignSelf: 'flex-start',
  },
  actionText: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#FFFFFF' },
  secondary: { backgroundColor: '#F1EAF7' },
  secondaryText: { fontFamily: 'GeneralSans-Semibold', fontSize: 13, color: '#4A3E8F' },
});
