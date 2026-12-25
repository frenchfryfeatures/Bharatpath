/**
 * Two ways of taking a picture from the camera, both made small, in the browser:
 * one to look at for the live checks, which is dropped at once, and one to keep
 * for review.
 *
 * Every step after taking it may fail in some browser somewhere: a check that
 * cannot run says so (null) and the interview goes on.
 */
import { COVERED_BELOW, measureLight, type FaceSeen } from "./camera-checks";
import { findFaces, middleOf } from "./face-finder";
import type { TakenPicture } from "./photo-loop";

/** Enough to see posture and a room, about 50 KB. The server makes its own
 * smaller copy for the model. */
const KEPT_SIDE = 640;
const QUALITY = 0.7;
/** More detail to look at than to keep: an iris is a few pixels wide. */
const LOOKED_AT_SIDE = 1280;
/** Brightness needs no detail. */
const LIGHT_WIDTH = 48;

const MISSING: TakenPicture = {
  reading: { picture: "missing", faces: null, light: null, facingDown: null },
  photo: null,
};

const largest = (faces: FaceSeen[] | null) =>
  faces?.length ? faces.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a)) : null;

function delivering(video: HTMLVideoElement): boolean {
  const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
  return Boolean(track && track.readyState === "live" && !track.muted && video.videoWidth && video.readyState >= 2);
}

function draw(source: CanvasImageSource, from: number[], width: number, height: number, read = false) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d", { willReadFrequently: read });
  if (!context) throw new Error("This browser cannot draw a picture.");
  const [x, y, w, h] = from;
  context.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function grab(video: HTMLVideoElement | null, longestSide: number): HTMLCanvasElement | null {
  if (!video || !delivering(video)) return null;
  try {
    const { videoWidth: w, videoHeight: h } = video;
    const small = Math.min(1, longestSide / Math.max(w, h));
    return draw(video, [0, 0, w, h], w * small, h * small).canvas;
  } catch {
    return null;
  }
}

function lightIn(picture: HTMLCanvasElement, faces: FaceSeen[] | null) {
  try {
    const middle = middleOf(picture.width, picture.height);
    const height = (LIGHT_WIDTH * middle.height) / middle.width;
    const tiny = draw(picture, [middle.left, 0, middle.width, middle.height], LIGHT_WIDTH, height, true);
    return measureLight(tiny.context.getImageData(0, 0, tiny.canvas.width, tiny.canvas.height), largest(faces));
  } catch {
    // No brightness: the light check waits.
    return null;
  }
}

/** For the live checks. Nothing is kept. */
export async function lookThrough(video: HTMLVideoElement | null): Promise<TakenPicture> {
  const picture = grab(video, LOOKED_AT_SIDE);
  if (!picture) return MISSING;
  const faces = await findFaces(picture).catch(() => null);
  const light = lightIn(picture, faces);
  const covered = light !== null && light.picture < COVERED_BELOW && !faces?.length;
  return { reading: { picture: covered ? "covered" : "ok", faces, light, facingDown: null }, photo: null };
}

/** For the review, while an answer is recorded. */
export async function takeLivePicture(
  video: HTMLVideoElement | null,
  { maxBytes }: { maxBytes: number },
): Promise<TakenPicture> {
  const picture = grab(video, KEPT_SIDE);
  if (!picture) return MISSING;
  const light = lightIn(picture, null);
  const covered = light !== null && light.picture < COVERED_BELOW;
  // Written afresh from a drawing, so it carries nothing but the picture.
  const jpeg = await new Promise<Blob | null>((done) => picture.toBlob(done, "image/jpeg", QUALITY)).catch(() => null);
  return {
    reading: { picture: covered ? "covered" : "ok", faces: null, light, facingDown: null },
    photo: jpeg?.type === "image/jpeg" && jpeg.size <= maxBytes
      ? { uri: URL.createObjectURL(jpeg), size: jpeg.size }
      : null,
  };
}
