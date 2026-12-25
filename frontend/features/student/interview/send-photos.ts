/**
 * Sends the photos of one kept answer, after its audio is stored and while the
 * next question is being answered. As in the app
 * (mobile-app/services/api/interviewPhotos.ts).
 *
 * Nothing here can hold up or fail the interview: it never throws, it stops
 * when the camera was turned off, and whatever happens the photos are gone
 * from the browser at the end.
 */
import type { AnswerPhoto } from "./photo-loop";

/** What it asks of the server. A refusal is thrown with its `code`. */
export interface PhotoServer {
  links(index: number, sizes: number[]): Promise<{ urls: string[] }>;
  finished(index: number, cameraOffSeconds: number): Promise<unknown>;
  /** What the review saw in the answers given so far. */
  tips(): Promise<{ code: string; text: string }[]>;
  cameraOff(): Promise<unknown>;
  codeOf(error: unknown): string | undefined;
}

/** The server waits 15 minutes for them once the interview is finished. */
const TRY_AGAIN_AFTER_MS = [2_000, 10_000, 30_000, 60_000];
const AT_ONCE = 3;
/** Asking again would get the same answer. */
const FINAL = new Set([
  "interview_camera_not_in_use",
  "interview_photos_refused",
  "interview_session_not_open",
  "interview_session_not_found",
]);

const stopped = new Set<string>();

export function forgetPhoto(photo: { uri: string }) {
  URL.revokeObjectURL(photo.uri);
}

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

async function put(url: string, photo: AnswerPhoto) {
  const body = await (await fetch(photo.uri)).blob();
  const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body });
  if (!response.ok) throw new Error("Interview storage did not accept a photo.");
}

export async function sendAnswerPhotos(
  server: PhotoServer,
  sessionId: string,
  index: number,
  photos: AnswerPhoto[],
  cameraOffSeconds: number,
): Promise<void> {
  const sent = new Set<number>();
  const final = (error: unknown) => FINAL.has(server.codeOf(error) ?? "");

  const sendMissing = async () => {
    if (sent.size === photos.length) return;
    const { urls } = await server.links(index, photos.map((photo) => photo.size));
    const missing = urls.map((_, slot) => slot).filter((slot) => !sent.has(slot));
    let failure: unknown = null;
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let slot = missing.shift(); slot !== undefined; slot = missing.shift()) {
          if (stopped.has(sessionId)) return;
          try {
            await put(urls[slot], photos[slot]);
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
        await server.finished(index, cameraOffSeconds);
        return;
      } catch (caught) {
        if (final(caught) || attempt > TRY_AGAIN_AFTER_MS.length) return;
        if (attempt < TRY_AGAIN_AFTER_MS.length) await wait(TRY_AGAIN_AFTER_MS[attempt]);
      }
    }
  } finally {
    photos.forEach(forgetPhoto);
  }
}

/**
 * Tells the server to delete the photos and findings of this interview. True
 * once it has. The camera itself is already off by then, and photos not sent
 * yet stay unsent.
 */
export async function withdrawCamera(server: PhotoServer, sessionId: string): Promise<boolean> {
  stopped.add(sessionId);
  for (const pause of [2_000, 6_000, 0]) {
    try {
      await server.cameraOff();
      return true;
    } catch (caught) {
      if (FINAL.has(server.codeOf(caught) ?? "")) return true;
      if (pause) await wait(pause);
    }
  }
  return false;
}
