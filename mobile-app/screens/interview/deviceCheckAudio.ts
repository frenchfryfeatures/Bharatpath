import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import { VOICE_RECORDING } from './voiceRecording';

export type Sample = { uri: string } | { clip: Blob };

export async function discardSample(sample?: Sample | null) {
  if (sample && 'uri' in sample) {
    await FileSystem.deleteAsync(sample.uri, { idempotent: true }).catch(() => {});
  }
}

const SAMPLE_MS = 2_000;
const MIN_SPEECH_DB = -45;
const MAX_BACKGROUND_DB = -38;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function checkSignal(levels: number[], quiet: boolean) {
  if (levels.length < 5 || !levels.some((db) => db > -150)) {
    throw new Error('The microphone did not produce a usable sample.');
  }
  const meanPower = levels.reduce((sum, db) => sum + 10 ** (db / 10), 0) / levels.length;
  if (quiet && 10 * Math.log10(meanPower) > MAX_BACKGROUND_DB) {
    throw new Error('Move somewhere quieter, then try again.');
  }
  if (!quiet && Math.max(...levels) < MIN_SPEECH_DB) {
    throw new Error('Speak closer to the microphone and check that it is unmuted.');
  }
}

async function sampleBrowserAudio(quiet: boolean, active: () => boolean): Promise<Sample> {
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  try {
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: quiet ? { noiseSuppression: false, autoGainControl: false } : true,
    });
    if (!active()) throw new Error('The recording was interrupted.');
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);
    const mime = ['audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
    const activeRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder = activeRecorder;
    const chunks: BlobPart[] = [];
    const recorded = new Promise<Blob>((resolve, reject) => {
      activeRecorder.ondataavailable = ({ data }) => chunks.push(data);
      activeRecorder.onstop = () => resolve(new Blob(chunks, { type: activeRecorder.mimeType }));
      activeRecorder.onerror = () => reject(new Error('Audio recording failed.'));
    });
    void recorded.catch(() => {});
    const levels: number[] = [];
    const started = performance.now();
    activeRecorder.start();
    while (active() && performance.now() - started < SAMPLE_MS) {
      await wait(80);
      analyser.getFloatTimeDomainData(buffer);
      let power = 0;
      for (const value of buffer) power += value * value;
      levels.push(10 * Math.log10(power / buffer.length));
    }
    if (!active() || !stream.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted)
        || activeRecorder.state !== 'recording') {
      throw new Error('The recording was interrupted.');
    }
    activeRecorder.stop();
    const clip = await recorded;
    if (!clip.size || !levels.some(Number.isFinite)) throw new Error('The microphone did not produce a usable sample.');
    checkSignal(levels, quiet);
    return { clip };
  } finally {
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    await context.close();
  }
}

export function useDeviceCheckAudio() {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const player = useAudioPlayer(require('@/assets/audio/interview-test-tone.wav'));
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function sampleAudio(quiet: boolean): Promise<Sample> {
    if (Platform.OS === 'web') return sampleBrowserAudio(quiet, () => mounted.current);
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) throw new Error('Allow microphone access in Settings and retry.');
    if (!mounted.current) throw new Error('The recording was interrupted.');
    let uri: string | null = null;
    let prepared = false;
    let keepSample = false;
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (!mounted.current) throw new Error('The recording was interrupted.');
      await recorder.prepareToRecordAsync(VOICE_RECORDING);
      prepared = true;
      if (!mounted.current) throw new Error('The recording was interrupted.');
      recorder.record();
      const levels: number[] = [];
      const started = performance.now();
      while (mounted.current && performance.now() - started < SAMPLE_MS) {
        await wait(100);
        if (!mounted.current) break;
        const status = recorder.getStatus();
        if (status.mediaServicesDidReset || (!status.isRecording && status.durationMillis > 0)) {
          throw new Error('The microphone stopped during the test.');
        }
        if (status.isRecording && typeof status.metering === 'number' && Number.isFinite(status.metering)) {
          levels.push(status.metering);
        }
      }
      if (!mounted.current) throw new Error('The recording was interrupted.');
      await recorder.stop();
      prepared = false;
      uri = recorder.uri;
      if (!uri) throw new Error('The microphone did not create a recording.');
      const file = await FileSystem.getInfoAsync(uri);
      if (!file.exists || !file.size) throw new Error('The microphone did not create a usable recording.');
      checkSignal(levels, quiet);
      keepSample = true;
      return { uri };
    } finally {
      if (prepared) {
        await recorder.stop().catch(() => {});
        uri = recorder.uri;
      }
      if (!keepSample && uri) await discardSample({ uri });
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  }

  async function playTone() {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (!mounted.current) return;
    await player.seekTo(0);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        subscription.remove();
        if (mounted.current) player.pause();
        reject(new Error('The test tone could not play.'));
      }, 4_000);
      const subscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          clearTimeout(timer);
          subscription.remove();
          resolve();
        }
      });
      try {
        player.play();
      } catch (error) {
        clearTimeout(timer);
        subscription.remove();
        reject(error);
      }
    });
  }

  return { sampleAudio, playTone };
}

export async function verifyStorage(sample: Sample): Promise<number> {
  if ('clip' in sample) {
    const cacheName = 'interview-device-check-' + crypto.randomUUID();
    const key = new URL('/interview-storage-test', location.origin).href;
    try {
      const cache = await caches.open(cacheName);
      await cache.put(key, new Response(sample.clip));
      if ((await (await cache.match(key))?.blob())?.size !== sample.clip.size) {
        throw new Error('The browser could not store the test recording.');
      }
      const { quota, usage } = await navigator.storage.estimate();
      if (quota == null || usage == null) throw new Error('Available browser storage could not be measured.');
      return Math.max(0, Math.floor((quota - usage) / 1024 / 1024));
    } finally {
      await caches.delete(cacheName);
    }
  }

  const copy = sample.uri + '.storage-test';
  try {
    await FileSystem.copyAsync({ from: sample.uri, to: copy });
    const file = await FileSystem.getInfoAsync(copy);
    if (!file.exists || !file.size) throw new Error('The recording could not be written to device storage.');
    return Math.floor((await FileSystem.getFreeDiskStorageAsync()) / 1024 / 1024);
  } finally {
    await FileSystem.deleteAsync(copy, { idempotent: true }).catch(() => {});
  }
}
