import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { StudentAudioPlayer } from '@/components/interview/StudentAudioPlayer';
import { discardSample } from './deviceCheckAudio';
import { VOICE_RECORDING } from './voiceRecording';

async function discard(uri: string | null) {
  if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri);
  else if (uri) await discardSample({ uri });
}

const resetMode = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});

export function PracticeAnswer() {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const [clip, setClip] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'recording'>('idle');
  const active = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recording = useRef(false);

  // Stop before Expo releases the native recorder in its passive cleanup.
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (recording.current) {
        recording.current = false;
        const uri = recorder.uri;
        void recorder.stop().catch(() => {}).finally(() => discard(uri));
        void resetMode();
      }
    };
  }, [recorder]);
  useEffect(() => () => { void discard(clip); }, [clip]);

  async function finish() {
    if (!recording.current) return;
    recording.current = false;
    const pendingUri = recorder.uri;
    if (timer.current) clearTimeout(timer.current);
    setState('busy');
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error();
      if (active.current) setClip(uri);
      else await discard(uri);
    } catch {
      await discard(pendingUri);
      setError(true);
    } finally {
      await resetMode();
      setState('idle');
    }
  }

  async function start() {
    setState('busy');
    setError(false);
    setClip(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted || !active.current) throw new Error();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
      if (!active.current) throw new Error();
      await recorder.prepareToRecordAsync(VOICE_RECORDING);
      if (!active.current) throw new Error();
      recorder.record();
      recording.current = true;
      timer.current = setTimeout(finish, 120_000);
      setState('recording');
    } catch {
      await resetMode();
      setError(true);
      setState('idle');
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.body}>Record up to two minutes and listen back. This stays on your device and won’t be evaluated or use a credit.</Text>
      {clip && <StudentAudioPlayer src={clip} label="Practice answer" />}
      <Pressable accessibilityRole="button" disabled={state === 'busy'} style={styles.button}
        onPress={state === 'recording' ? finish : start}>
        <Text style={styles.label}>{state === 'busy' ? 'Please wait…' : state === 'recording' ? 'Stop recording' : clip ? 'Record again' : 'Start recording'}</Text>
      </Pressable>
      {error && <Text accessibilityRole="alert" style={styles.body}>Recording failed. Check microphone access and try again.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 12, gap: 12, borderRadius: 12, backgroundColor: '#F2EFFB' },
  body: { color: '#3A4761', fontSize: 13, lineHeight: 19 },
  button: { padding: 12, alignItems: 'center', borderRadius: 12, backgroundColor: '#5F4DB2' },
  label: { color: '#FFFFFF', fontFamily: 'GeneralSans-Semibold' },
});
