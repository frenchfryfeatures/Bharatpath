/**
 * Finds faces in a picture, in the browser: where each one is, which way it
 * points and whether its eyes are on the screen. Never whose it is, and nothing
 * is sent anywhere: the finder is Google's MediaPipe, served from our own site
 * (scripts/copy-face-detection.mjs).
 *
 * **Pinned on purpose.** MediaPipe's newer package (`@mediapipe/tasks-vision`
 * 1.x) reports how it is used to Google every minute. This one reports nothing.
 *
 * It is about 6 MB to fetch, so it loads behind the camera. Until it is ready,
 * and for good if it cannot load, the answer is null: "not known", never
 * "nobody is there".
 */
import { eyesCovered, type EyeSpot, type FaceSeen } from "./camera-checks";

/** The folder the copy script makes. A test holds it to package.json. */
export const FACE_FINDER_VERSION = "0.4.1633559619";
const FOLDER = `/face-detection/${FACE_FINDER_VERSION}/`;

/** At 0.6 somebody standing behind the student was missed (2026-12-25). */
const SURE_ENOUGH = 0.5;
const GIVE_UP_MS = 2_000;
const TRIES = 3;

/** One of the 478 points of a face, in pixels. `z` grows away from the camera. */
export interface FacePoint {
  x: number;
  y: number;
  z: number;
}
interface Finder {
  setOptions(options: {
    maxNumFaces: number;
    refineLandmarks: boolean;
    minDetectionConfidence: number;
    minTrackingConfidence: number;
  }): void;
  onResults(listener: (results: { multiFaceLandmarks?: FacePoint[][] }) => void): void;
  initialize(): Promise<void>;
  send(input: { image: HTMLCanvasElement }): Promise<void>;
}
type FinderClass = new (config: { locateFile: (file: string) => string }) => Finder;

/** The part of the picture the checks are about: the middle square of a wide
 * one, all of a tall one. A laptop's picture is mostly room either side, and
 * the checks' sizes were set on a phone. */
export function middleOf(width: number, height: number) {
  const across = Math.min(width, height);
  return { left: (width - across) / 2, width: across, height };
}

// MediaPipe's own numbers for the points used here.
const [FOREHEAD, CHIN, RIGHT_CHEEK, LEFT_CHEEK] = [10, 152, 234, 454];
/** Two corners, the middle of the iris, and the two lids, for each eye. */
const EYES = [[33, 133, 468, 159, 145], [362, 263, 473, 386, 374]];
/** The points of the face itself; the rest are the irises. */
const FACE_POINTS = 468;

/** An eyeball is about 12 mm in radius and the open eye about 30 mm wide, so the
 * iris moving this share of the eye's width is one radian's sine. */
const EYE_WIDTHS_PER_RADIUS = 30 / 12;
/** Degrees from the lens. Reading a wide screen under a camera stays within
 * about 20; a second screen or a phone beside it does not. */
const MAX_LOOK_ASIDE = 28;
/** A bowed head with lowered eyes. Not the eyes alone: some people's are narrow. */
const BOWED = 22;
const LOWERED_LIDS = 0.3;

const degrees = (radians: number) => (radians * 180) / Math.PI;
const between = (a: FacePoint, b: FacePoint) => Math.hypot(b.x - a.x, b.y - a.y);

/** The head and the eyes together: a turned head with the eyes on the lens is
 * looking at the lens. */
function looksAway(points: FacePoint[], yaw: number): boolean {
  let aside = 0;
  let open = 0;
  for (const [from, to, iris, upper, lower] of EYES) {
    const [a, b, c] = [points[from], points[to], points[iris]];
    const width = Math.max(between(a, b), 1);
    // How far the iris is from the middle of the eye, along the eye.
    aside += ((c.x - (a.x + b.x) / 2) * (b.x - a.x) + (c.y - (a.y + b.y) / 2) * (b.y - a.y)) / width ** 2 / 2;
    open += between(points[upper], points[lower]) / width / 2;
  }
  const eyes = degrees(Math.asin(Math.max(-1, Math.min(1, aside * EYE_WIDTHS_PER_RADIUS))));
  const bowed = degrees(
    Math.atan2(points[CHIN].z - points[FOREHEAD].z, between(points[FOREHEAD], points[CHIN])),
  );
  return Math.abs(yaw + eyes) > MAX_LOOK_ASIDE || (bowed > BOWED && open < LOWERED_LIDS);
}

/** From points in the pixels of a picture this big. */
export function seenFace(points: FacePoint[], width: number, height: number): FaceSeen {
  const middle = middleOf(width, height);
  const face = points.slice(0, FACE_POINTS);
  const [xs, ys] = [face.map((point) => point.x), face.map((point) => point.y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [right, leftSide] = [points[RIGHT_CHEEK], points[LEFT_CHEEK]];
  const [eyeFrom, eyeTo] = [points[EYES[0][0]], points[EYES[1][1]]];
  const yaw = degrees(Math.atan2(leftSide.z - right.z, leftSide.x - right.x));
  return {
    x: (left - middle.left) / middle.width,
    y: top / height,
    width: (Math.max(...xs) - left) / middle.width,
    height: (Math.max(...ys) - top) / height,
    yaw,
    roll: degrees(Math.atan2(eyeTo.y - eyeFrom.y, eyeTo.x - eyeFrom.x)),
    eyesAway: points.length > FACE_POINTS ? looksAway(points, yaw) : null,
  };
}

/** **One each, never one for both.** A finder follows a face from picture to
 * picture, and one that was shown the room in between lost the student in a
 * quarter of its looks. */
interface Finders {
  student: Finder;
  room: Finder | null;
}

let finders: Finders | null = null;
let loading = false;
let failed = 0;
let busy = false;
let found: FacePoint[][] = [];

function loadScript(src: string): Promise<void> {
  return new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => done();
    script.onerror = () => {
      script.remove();
      fail(new Error("The face finder could not be loaded."));
    };
    document.head.append(script);
  });
}

/** Has it look at an empty picture once, which is the slow part. */
async function start(make: FinderClass, irises: boolean): Promise<Finder> {
  const next = new make({ locateFile: (file) => FOLDER + file });
  next.setOptions({
    maxNumFaces: 2,
    refineLandmarks: irises,
    minDetectionConfidence: SURE_ENOUGH,
    minTrackingConfidence: SURE_ENOUGH,
  });
  next.onResults(({ multiFaceLandmarks }) => {
    found = multiFaceLandmarks ?? [];
  });
  await next.initialize();
  const empty = document.createElement("canvas");
  empty.width = empty.height = 128;
  empty.getContext("2d")?.fillRect(0, 0, 128, 128);
  await next.send({ image: empty });
  return next;
}

/** Fetches the finder and starts it. Safe to call again. */
export async function readyFaceFinder(): Promise<void> {
  if (finders || loading || failed >= TRIES) return;
  loading = true;
  try {
    const page = window as unknown as { FaceMesh?: FinderClass };
    if (!page.FaceMesh) await loadScript(`${FOLDER}face_mesh.js`);
    if (!page.FaceMesh) throw new Error("The face finder did not start.");
    const student = await start(page.FaceMesh, true);
    // Without the second one the student's own checks still work.
    finders = { student, room: await start(page.FaceMesh, false).catch(() => null) };
  } catch {
    failed += 1;
  } finally {
    loading = false;
  }
}

/** From the top. */
interface Part {
  left: number;
  width: number;
  height: number;
}

/** The faces in part of a picture, in the pixels of all of it. */
async function facesIn(using: Finder, picture: HTMLCanvasElement, part: Part) {
  let image = picture;
  if (part.width < picture.width) {
    image = document.createElement("canvas");
    image.width = part.width;
    image.height = part.height;
    image.getContext("2d")?.drawImage(picture, -part.left, 0);
  }
  found = [];
  await using.send({ image });
  return found.map((face) =>
    face.map(({ x, y, z }) => ({ x: x * image.width + part.left, y: y * image.height, z: z * image.width })),
  );
}

/** Whether something is over the eyes. The finder itself never says so. */
function eyesHidden(picture: HTMLCanvasElement, points: FacePoint[]): boolean | null {
  try {
    const spots: EyeSpot[] = EYES.map(([from, to]) => {
      const [a, b] = [points[from], points[to]];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, acrossX: b.x - a.x, acrossY: b.y - a.y };
    });
    const room = Math.max(...spots.map((eye) => Math.hypot(eye.acrossX, eye.acrossY)));
    const [xs, ys] = [spots.map((eye) => eye.x), spots.map((eye) => eye.y)];
    const left = Math.max(0, Math.floor(Math.min(...xs) - room));
    const top = Math.max(0, Math.floor(Math.min(...ys) - room));
    const width = Math.min(picture.width, Math.ceil(Math.max(...xs) + room)) - left;
    const height = Math.min(picture.height, Math.ceil(Math.max(...ys) + room)) - top;
    const pixels = picture.getContext("2d")?.getImageData(left, top, width, height);
    return pixels ? eyesCovered(pixels, spots.map((eye) => ({ ...eye, x: eye.x - left, y: eye.y - top }))) : null;
  } catch {
    return null;
  }
}

const holds = (face: FaceSeen, other: FaceSeen) => {
  const [x, y] = [other.x + other.width / 2, other.y + other.height / 2];
  return x > face.x && x < face.x + face.width && y > face.y && y < face.y + face.height;
};

/** One of each person, however many squares they were seen in. A face cut off by
 * the edge of a square is smaller than the whole one, and inside it. */
function distinct(faces: FaceSeen[]): FaceSeen[] {
  const people: FaceSeen[] = [];
  for (const face of [...faces].sort((a, b) => b.width * b.height - a.width * a.height)) {
    if (!people.some((one) => holds(one, face) || holds(face, one))) people.push(face);
  }
  return people;
}

/** How much of the height a close look at the room takes in, from the top. */
const CLOSE = 0.75;
/** What was last seen in each of the three close looks: left, middle, right. */
const room: FaceSeen[][] = [[], [], []];
let turn = 0;

/** The finder shrinks what it is given to a small square, so somebody standing
 * behind the student is a few pixels to it, or not there at all. A wide picture
 * is therefore looked at twice: the middle, for the student, and closer up, a
 * third of the room at a time, for anybody else. */
async function everybody(using: Finders, picture: HTMLCanvasElement): Promise<FaceSeen[]> {
  const { width, height } = picture;
  const lookAt = async (finder: Finder, part: Part) =>
    (await facesIn(finder, picture, part)).map((points) => ({
      ...seenFace(points, width, height),
      eyesHidden: eyesHidden(picture, points),
    }));
  if (width <= height) return lookAt(using.student, { left: 0, width, height });
  const student = await lookAt(using.student, middleOf(width, height));
  if (using.room) {
    const across = Math.round(height * CLOSE);
    room[turn] = await lookAt(using.room, { left: Math.round(((width - across) * turn) / 2), width: across, height: across });
    turn = (turn + 1) % room.length;
  }
  return distinct([...student, ...room.flat()]);
}

export async function findFaces(picture: HTMLCanvasElement): Promise<FaceSeen[] | null> {
  if (!finders) {
    void readyFaceFinder();
    return null;
  }
  if (busy) return null;
  busy = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const looking = everybody(finders, picture).catch(() => null);
  void looking.finally(() => {
    busy = false;
  });
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), GIVE_UP_MS);
  });
  const faces = await Promise.race([looking, late]);
  clearTimeout(timer);
  return faces;
}
