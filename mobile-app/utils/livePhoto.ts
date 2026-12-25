/**
 * One picture from the front camera, made small, looked at on the phone.
 *
 * The same small picture is what the live checks read and what is sent for
 * review, so the camera is used once, not twice. Faces are found by ML Kit on
 * the phone: where a face is and which way it points, never whose it is.
 *
 * Every step after taking the picture may fail on some phone somewhere. A
 * check that cannot run says so (`null`) and the interview goes on.
 */
import type { CameraView } from 'expo-camera';
import FaceDetection, { type Face } from '@react-native-ml-kit/face-detection';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import { COVERED_BELOW, eyesCovered, measureLight, type FaceSeen } from './cameraChecks';
import type { TakenPicture } from './photoLoop';

/** Wide enough to see posture and a room, about 50 KB. The server makes its
 * own smaller copy for the model. */
const PHOTO_WIDTH = 480;
const PHOTO_QUALITY = 0.6;
/** Brightness needs no detail. */
const LIGHT_WIDTH = 48;
const GIVE_UP_MS = 4_000;
/** An eye's width against the distance between the middles of the two. */
const EYE_WIDTH = 0.48;

const MISSING: TakenPicture = {
  reading: { picture: 'missing', faces: null, light: null, facingDown: null },
  photo: null,
};

function removeTemporary(uri?: string) {
  if (uri) void deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

function within<T extends { uri: string } | undefined>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // A timed-out capture can still create a file after the preview closes.
      void work.then((latePhoto) => removeTemporary(latePhoto?.uri), () => undefined);
      reject(new Error('The camera did not answer in time.'));
    }, ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function bytesOf(base64: string): Uint8Array {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/**
 * Whether something is over the eyes of this face. ML Kit gives a place for each
 * eye and does not say that a hand is there. null when there is no telling: the
 * places are missing, the face is too far off, or this phone could not do it.
 */
async function eyesHiddenIn(picture: ImageRef, { landmarks }: Face): Promise<boolean | null> {
  const eyes = [landmarks?.leftEye?.position, landmarks?.rightEye?.position];
  const [one, two] = eyes;
  if (!one || !two) return null;
  const apart = Math.hypot(two.x - one.x, two.y - one.y);
  let uri: string | undefined;
  try {
    // Only this part of the picture is read: the whole of it is slow in JavaScript.
    const originX = Math.max(0, Math.floor(Math.min(one.x, two.x) - apart / 2));
    const originY = Math.max(0, Math.floor(Math.min(one.y, two.y) - apart / 2));
    const width = Math.min(picture.width, Math.ceil(Math.max(one.x, two.x) + apart / 2)) - originX;
    const height = Math.min(picture.height, Math.ceil(Math.max(one.y, two.y) + apart / 2)) - originY;
    const part = await ImageManipulator.manipulate(picture).crop({ originX, originY, width, height }).renderAsync();
    const saved = await part.saveAsync({ base64: true, compress: 0.9, format: SaveFormat.JPEG });
    uri = saved.uri;
    part.release();
    if (!saved.base64) return null;
    const across = { acrossX: (two.x - one.x) * EYE_WIDTH, acrossY: (two.y - one.y) * EYE_WIDTH };
    return eyesCovered(
      decode(bytesOf(saved.base64), { useTArray: true }),
      [one, two].map((eye) => ({ x: eye.x - originX, y: eye.y - originY, ...across })),
    );
  } catch {
    return null;
  } finally {
    removeTemporary(uri);
  }
}

async function facesIn(picture: ImageRef, uri: string, width: number, height: number): Promise<FaceSeen[] | null> {
  try {
    const faces = await FaceDetection.detect(uri, { performanceMode: 'fast', landmarkMode: 'all', minFaceSize: 0.1 });
    const area = ({ frame }: Face) => frame.width * frame.height;
    // The student is the nearest, and only their eyes are asked about.
    const [student] = [...faces].sort((a, b) => area(b) - area(a));
    const eyesHidden = student ? await eyesHiddenIn(picture, student) : null;
    return faces.map((face) => ({
      x: face.frame.left / width,
      y: face.frame.top / height,
      width: face.frame.width / width,
      height: face.frame.height / height,
      yaw: face.rotationY ?? 0,
      roll: face.rotationZ ?? 0,
      eyesHidden: face === student ? eyesHidden : null,
    }));
  } catch {
    return null;
  }
}

const largest = (faces: FaceSeen[] | null) =>
  faces?.length ? faces.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a)) : null;

export async function takeLivePicture(
  camera: CameraView | null,
  { maxBytes, facingDown }: { maxBytes: number; facingDown: boolean | null },
): Promise<TakenPicture> {
  if (!camera) return MISSING;
  let original: string;
  try {
    const taken = await within(
      // No sound: the microphone would record it.
      camera.takePictureAsync({ quality: 0.7, exif: false, shutterSound: false }),
      GIVE_UP_MS,
    );
    if (!taken?.uri) return MISSING;
    original = taken.uri;
  } catch {
    return MISSING;
  }

  let temporary: string | undefined;
  try {
    const picture = await ImageManipulator.manipulate(original).resize({ width: PHOTO_WIDTH }).renderAsync();
    const saved = await picture.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG });
    temporary = saved.uri;
    const faces = await facesIn(picture, saved.uri, saved.width, saved.height);

    let light = null;
    try {
      const tiny = await ImageManipulator.manipulate(picture).resize({ width: LIGHT_WIDTH }).renderAsync();
      const small = await tiny.saveAsync({ base64: true, compress: 0.9, format: SaveFormat.JPEG });
      removeTemporary(small.uri);
      tiny.release();
      if (small.base64) light = measureLight(decode(bytesOf(small.base64), { useTArray: true }), largest(faces));
    } catch {
      // No brightness: the light check waits.
    }
    picture.release();

    const info = await getInfoAsync(saved.uri);
    const size = info.exists ? info.size : 0;
    const covered = light !== null && light.picture < COVERED_BELOW && !faces?.length;
    const usable = size > 0 && size <= maxBytes;
    if (usable) temporary = undefined; // Ownership passes to the photo loop.
    return {
      reading: { picture: covered ? 'covered' : 'ok', faces, light, facingDown },
      photo: usable ? { uri: saved.uri, size } : null,
    };
  } catch {
    // The camera works; only this picture could not be made small.
    return { reading: { picture: 'ok', faces: null, light: null, facingDown }, photo: null };
  } finally {
    removeTemporary(temporary);
    removeTemporary(original);
  }
}
