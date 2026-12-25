/**
 * Takes a picture every few seconds while an answer is recorded, and holds on
 * to them until the student keeps the answer.
 *
 * Recording again throws them away here, on the device: photos of a take the
 * student did not keep are never sent, whether they threw it away or its
 * recording failed. A picture still being taken when that happens belongs to
 * the old take, so it goes too.
 *
 * No imports, so it is tested with a fake clock (tests/photo-loop.cjs). The
 * website has the same file (frontend/features/student/interview/photo-loop.ts)
 * and a test there fails if the two differ.
 */
import type { CameraReading } from './camera-checks';

export interface AnswerPhoto {
  uri: string;
  size: number;
}

export interface TakenPicture {
  reading: CameraReading;
  /** null when there is nothing worth keeping. */
  photo: AnswerPhoto | null;
}

/** Soon enough to say something useful early in a short answer. */
const FIRST_AFTER_MS = 1_000;

export interface PhotoLoopOptions {
  everyMs: number;
  maxPhotos: number;
  take: () => Promise<TakenPicture>;
  drop: (photo: AnswerPhoto) => void;
  onReading: (reading: CameraReading, answerMs: number) => void;
  now?: () => number;
}

export function createPhotoLoop({ everyMs, maxPhotos, take, drop, onReading, now = Date.now }: PhotoLoopOptions) {
  const newTake = () => ({ photos: [] as AnswerPhoto[], unseenMs: 0, over: false });
  let current = newTake();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startedAt = 0;
  let slot = 0;
  let away = false;
  let working: Promise<void> = Promise.resolve();

  const shoot = async (keep: boolean) => {
    const mine = current;
    const { reading, photo } = await take();
    const wanted = keep && !mine.over;
    if (wanted && reading.picture !== 'ok') mine.unseenMs += everyMs;
    if (photo) {
      if (wanted && reading.picture === 'ok' && mine.photos.length < maxPhotos) mine.photos.push(photo);
      else drop(photo);
    }
    if (mine === current) onReading(reading, now() - startedAt);
  };

  const next = (keep: boolean) => {
    timer = setTimeout(async () => {
      timer = null;
      const run = startedAt;
      working = shoot(keep).catch(() => undefined);
      await working;
      if (run !== startedAt || slot < 0) return;
      // A slow device skips a picture rather than falling behind.
      const due = Math.max(slot + 1, Math.floor((now() - startedAt - FIRST_AFTER_MS) / everyMs) + 1);
      if (away && keep) current.unseenMs += (due - slot - 1) * everyMs;
      away = false;
      slot = due;
      next(keep);
    }, Math.max(0, startedAt + FIRST_AFTER_MS + slot * everyMs - now()));
  };

  const discard = () => {
    current.over = true;
    current.photos.forEach(drop);
    current = newTake();
  };

  return {
    /** `keep` while an answer is recorded; false only looks. */
    start(keep: boolean) {
      if (timer) clearTimeout(timer);
      discard();
      startedAt = now();
      slot = 0;
      away = false;
      next(keep);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      slot = -1;
    },
    /** The app went to the background: pictures missed meanwhile count as the
     * camera being off, which is what a slow device's do not. */
    wentAway() {
      away = true;
    },
    discard,
    /** The kept answer's photos, once the last one is ready. */
    async handOver(): Promise<{ photos: AnswerPhoto[]; cameraOffSeconds: number }> {
      const mine = current;
      const last = working;
      current = newTake();
      await last;
      mine.over = true;
      return { photos: mine.photos, cameraOffSeconds: Math.round(mine.unseenMs / 1000) };
    },
  };
}

export type PhotoLoop = ReturnType<typeof createPhotoLoop>;
