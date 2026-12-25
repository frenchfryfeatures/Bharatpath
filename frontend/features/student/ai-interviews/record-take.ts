/**
 * One take of one answer, from a camera and microphone (or a microphone alone)
 * that are already open. Three minutes at these rates is about 16 MB of video
 * or 1.5 MB of sound.
 */
import type { InterviewKind } from "./interview-words";

const TYPES: Record<InterviewKind, string[]> = {
  VIDEO: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"],
  AUDIO: ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"],
};
const SOUND_RATE = 64_000;
const PICTURE_RATE = 640_000;

export function recordingType(kind: InterviewKind): string | undefined {
  return typeof MediaRecorder === "undefined"
    ? undefined
    : TYPES[kind].find((type) => MediaRecorder.isTypeSupported(type));
}

export function recordTake(stream: MediaStream, kind: InterviewKind, on: {
  done: (clip: Blob, durationMs: number) => void;
  /** The device stopped by itself: what there is, is not an answer. */
  failed: () => void;
}) {
  const mimeType = recordingType(kind);
  if (!mimeType) throw new Error("This browser cannot record an interview.");
  const recorder = new MediaRecorder(stream, {
    mimeType,
    audioBitsPerSecond: SOUND_RATE,
    ...(kind === "VIDEO" ? { videoBitsPerSecond: PICTURE_RATE } : {}),
  });
  const parts: Blob[] = [];
  const tracks = stream.getTracks();
  let over = false;

  const end = () => {
    over = true;
    tracks.forEach((track) => track.removeEventListener("ended", fail));
    if (recorder.state !== "inactive") recorder.stop();
  };
  function fail() {
    if (over) return;
    end();
    on.failed();
  }

  let finishing = false;
  let durationMs = 0;
  recorder.ondataavailable = ({ data }) => {
    if (data.size) parts.push(data);
  };
  recorder.onerror = fail;
  recorder.onstop = () => {
    if (finishing) return on.done(new Blob(parts, { type: mimeType.split(";")[0] }), durationMs);
    fail();
  };
  tracks.forEach((track) => track.addEventListener("ended", fail));
  const started = performance.now();
  recorder.start();

  return {
    finish() {
      if (over) return;
      finishing = true;
      durationMs = Math.round(performance.now() - started);
      end();
    },
    /** Leaving: nothing is kept and nobody is told. */
    discard() {
      if (!over) end();
    },
  };
}

export type TakeInProgress = ReturnType<typeof recordTake>;
