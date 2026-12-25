/**
 * One take of one answer for an employer's interview (2026-12-24), from the
 * camera and microphone or the microphone alone. Three minutes at these rates
 * is about 20 MB of video or under 1 MB of sound.
 *
 * It ends one of three ways. `done`: the student finished, or the time ran out.
 * `failed`: the phone stopped by itself -- a call, another app -- and what there
 * is, is not an answer. `discard`: they left, and nobody is told. A file that is
 * not handed over is deleted.
 */
import { Platform } from 'react-native';
import type { CameraView } from 'expo-camera';
import { setAudioModeAsync, type AudioRecorder } from 'expo-audio';
import { deleteAsync } from 'expo-file-system/legacy';
import { VOICE_RECORDING } from '@/screens/interview/voiceRecording';

export type TakeInProgress = { finish: () => void; discard: () => void };
export type TakeEvents = {
  done: (uri: string, durationMs: number) => void;
  failed: () => void;
};

/** Video is recorded at this rate. An iPhone keeps to it only for H.264, which
 * is also what every employer's browser can play. */
export const PICTURE_RATE = 800_000;
/** Our own clock ends an answer. The camera's is behind it, in case ours stops. */
const SPARE_SECONDS = 4;
/** How long the camera may take to write a whole answer of video. */
const WRITING_MS = 20_000;
const LOOK_MS = 500;

export const deleteRecording = (uri?: string | null) => {
  if (uri) void deleteAsync(uri, { idempotent: true }).catch(() => undefined);
};

export async function cameraTake(camera: CameraView, wholeMs: number, on: TakeEvents): Promise<TakeInProgress> {
  const started = performance.now();
  const elapsed = () => Math.min(wholeMs, Math.round(performance.now() - started));
  let finishedAt: number | null = null;
  let over = false;
  let writing: ReturnType<typeof setTimeout> | undefined;

  const end = (tell: () => void) => {
    if (over) return false;
    over = true;
    clearTimeout(writing);
    tell();
    return true;
  };

  camera
    .recordAsync({
      maxDuration: Math.ceil(wholeMs / 1000) + SPARE_SECONDS,
      ...(Platform.OS === 'ios' ? { codec: 'avc1' as const } : {}),
    })
    .then((file) => {
      const ms = finishedAt ?? (elapsed() >= wholeMs ? wholeMs : null);
      const kept = Boolean(file?.uri) && ms !== null && end(() => on.done(file!.uri, ms));
      if (!kept) {
        deleteRecording(file?.uri);
        end(on.failed);
      }
    })
    .catch(() => end(on.failed));

  return {
    finish() {
      if (over || finishedAt !== null) return;
      finishedAt = elapsed();
      writing = setTimeout(() => end(on.failed), WRITING_MS);
      camera.stopRecording();
    },
    discard() {
      if (end(() => undefined)) camera.stopRecording();
    },
  };
}

export async function voiceTake(recorder: AudioRecorder, wholeMs: number, on: TakeEvents): Promise<TakeInProgress> {
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  await recorder.prepareToRecordAsync(VOICE_RECORDING);
  recorder.record();
  const started = performance.now();
  let over = false;

  const stop = async () => {
    over = true;
    clearInterval(looking);
    try {
      await recorder.stop();
    } catch {
      // It had stopped already, or the screen has closed.
    }
    return recorder.uri ?? recorder.getStatus().url;
  };
  const fail = async () => {
    deleteRecording(await stop().catch(() => null));
    on.failed();
  };
  const looking = setInterval(() => {
    if (!over && !recorder.getStatus().isRecording) void fail();
  }, LOOK_MS);

  return {
    finish() {
      if (over) return;
      const ms = Math.min(wholeMs, Math.round(performance.now() - started));
      void stop().then((uri) => (uri ? on.done(uri, ms) : on.failed()), on.failed);
    },
    discard() {
      if (!over) void stop().then(deleteRecording, () => undefined);
    },
  };
}
