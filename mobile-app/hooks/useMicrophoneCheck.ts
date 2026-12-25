/**
 * Whether the microphone hears the student, before an employer's interview
 * starts: silence cannot be recorded again. It records only until it has heard
 * them, and deletes that at once.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync, type AudioRecorder } from 'expo-audio';
import { VOICE_RECORDING } from '@/screens/interview/voiceRecording';
import { deleteRecording } from '@/utils/interviewTake';

/** Below this a room is quiet; a voice near the phone is well above it. */
const SPEECH_DB = -45;
const LOOK_MS = 100;
/** So many looks at it, so one knock on the table is not a voice. */
const ENOUGH_LOOKS = 3;
/** A phone that never says how loud it is can still record. */
const BLIND_LOOKS = 20;

export type MicrophoneCheck = {
  heard: boolean;
  access: 'asking' | 'on' | 'off' | 'failed';
  /** It can only be allowed in the phone's settings. */
  settings: boolean;
  retry: () => void;
};

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(() => done(), ms); });

export function useMicrophoneCheck(recorder: AudioRecorder, on: boolean): MicrophoneCheck {
  const [heard, setHeard] = useState(false);
  const [access, setAccess] = useState<MicrophoneCheck['access']>('asking');
  const [settings, setSettings] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const now = useRef(access);
  now.current = access;
  /** One recorder: a new try waits until the last one has let go of it. */
  const last = useRef<Promise<void>>(Promise.resolve());
  const retry = useCallback(() => {
    setAccess('asking');
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!on || heard) return;
    let stopped = false;
    const listen = async () => {
      const permission = await requestRecordingPermissionsAsync();
      if (stopped) return;
      if (!permission.granted) {
        setSettings(!permission.canAskAgain);
        setAccess('off');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync(VOICE_RECORDING);
      try {
        if (stopped) return;
        recorder.record();
        setAccess('on');
        let speech = 0;
        let measured = false;
        for (let looks = 1; !stopped; looks += 1) {
          await wait(LOOK_MS);
          if (stopped) return;
          const { isRecording, metering } = recorder.getStatus();
          if (!isRecording) throw new Error('The microphone stopped.');
          if (typeof metering === 'number' && Number.isFinite(metering)) {
            measured = true;
            if (metering > SPEECH_DB) speech += 1;
          }
          if (speech >= ENOUGH_LOOKS || (!measured && looks >= BLIND_LOOKS)) {
            setHeard(true);
            return;
          }
        }
      } finally {
        await recorder.stop().catch(() => undefined);
        deleteRecording(recorder.uri);
      }
    };
    last.current = last.current.then(listen).catch(() => {
      if (!stopped) setAccess('failed');
    });
    return () => { stopped = true; };
  }, [attempt, heard, on, recorder]);

  // Allowed in Settings, or taken back from a call: nobody tells the app.
  useEffect(() => {
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active' && now.current !== 'asking') retry();
    });
    return () => app.remove();
  }, [retry]);

  return { heard, access, settings, retry };
}
