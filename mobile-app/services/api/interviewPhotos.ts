/**
 * Sends the photos of one kept answer, after its audio is stored and while the
 * next question is being answered.
 *
 * Nothing here can hold up or fail the interview: it never throws, it stops
 * when the camera was turned off, and whatever happens the photos are deleted
 * from the phone at the end.
 */
import { deleteAsync } from 'expo-file-system/legacy';
import type { AnswerPhoto } from '@/utils/photoLoop';
import { ApiError } from './client';
import {
  completeAnswerPhotos,
  issueAnswerPhotos,
  putInterviewAudio,
  turnInterviewCameraOff,
} from './interview';

/** The server waits 15 minutes for them once the interview is finished. */
const TRY_AGAIN_AFTER_MS = [2_000, 10_000, 30_000, 60_000];
const AT_ONCE = 3;
/** Asking again would get the same answer. */
const FINAL = new Set([
  'interview_camera_not_in_use',
  'interview_photos_refused',
  'interview_session_not_open',
  'interview_session_not_found',
]);

const stopped = new Set<string>();

/** The camera was turned off: photos not sent yet stay unsent. */
export function stopSendingPhotos(sessionId: string) {
  stopped.add(sessionId);
}

export function forgetPhoto(photo: { uri: string }) {
  void deleteAsync(photo.uri, { idempotent: true }).catch(() => undefined);
}

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

export async function sendAnswerPhotos(
  sessionId: string,
  questionIndex: number,
  photos: AnswerPhoto[],
  cameraOffSeconds: number,
): Promise<void> {
  const sent = new Set<number>();

  const sendMissing = async () => {
    if (sent.size === photos.length) return;
    const { urls } = await issueAnswerPhotos(sessionId, questionIndex, photos.map((photo) => photo.size));
    const missing = urls.map((_, slot) => slot).filter((slot) => !sent.has(slot));
    let failure: unknown = null;
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let slot = missing.shift(); slot !== undefined; slot = missing.shift()) {
          if (stopped.has(sessionId)) return;
          try {
            await putInterviewAudio({ url: urls[slot] }, photos[slot].uri, 'image/jpeg');
            sent.add(slot);
          } catch (caught) {
            failure = caught;
          }
        }
      }),
    );
    if (failure) throw failure;
  };

  try {
    for (let attempt = 0; !stopped.has(sessionId); attempt += 1) {
      try {
        // The last time round, what did arrive is worth reviewing.
        if (attempt <= TRY_AGAIN_AFTER_MS.length) await sendMissing();
        if (stopped.has(sessionId)) return;
        await completeAnswerPhotos(sessionId, questionIndex, cameraOffSeconds);
        return;
      } catch (caught) {
        if (caught instanceof ApiError && FINAL.has(caught.code)) return;
        if (attempt > TRY_AGAIN_AFTER_MS.length) return;
        if (attempt < TRY_AGAIN_AFTER_MS.length) await wait(TRY_AGAIN_AFTER_MS[attempt]);
      }
    }
  } finally {
    photos.forEach(forgetPhoto);
  }
}

/**
 * Tells the server to delete the photos and findings of this interview.
 * True once it has. The camera itself is already off by then.
 */
export async function withdrawCamera(sessionId: string): Promise<boolean> {
  stopSendingPhotos(sessionId);
  for (const pause of [2_000, 6_000, 0]) {
    try {
      await turnInterviewCameraOff(sessionId);
      return true;
    } catch (caught) {
      if (caught instanceof ApiError && FINAL.has(caught.code)) return true;
      if (pause) await wait(pause);
    }
  }
  return false;
}
