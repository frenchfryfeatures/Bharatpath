/**
 * The live checks of a video interview, and when one of them may interrupt.
 *
 * Every check runs on the student's own device, on pictures taken every few
 * seconds on a phone and every second on the website. The checklist changes quietly
 * with each one. A tip comes every minute or two (the client, 2026-12-25).
 *
 * Nothing here is sent anywhere or kept. What the report says comes from the
 * review of the photos, never from these.
 *
 * No imports, so the rules are tested on their own
 * (tests/camera-checks.cjs). The website has the same file
 * (frontend/features/student/interview/camera-checks.ts) and a test there
 * fails if the two differ.
 */

/** A face as fractions of the picture, 0 to 1. Angles in degrees. */
export interface FaceSeen {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Turned to the side. */
  yaw: number;
  /** Tilted onto a shoulder. */
  roll: number;
  /** The eyes, not the head, are on something other than the screen. null or
   * missing where the device cannot see that: ML Kit on a phone cannot. */
  eyesAway?: boolean | null;
  /** Something is over them, a hand for one (`eyesCovered`). null or missing
   * when that could not be looked at. */
  eyesHidden?: boolean | null;
}

/** What one picture told the device. */
export interface CameraReading {
  picture: 'ok' | 'covered' | 'missing';
  /** null when this device cannot look for faces: never "nobody is there". */
  faces: FaceSeen[] | null;
  /** 0 (black) to 255 (white). */
  light: { picture: number; face: number | null } | null;
  /** The screen faces the ground: a phone held above someone lying down. null
   * where there is no tilt sensor to ask. */
  facingDown: boolean | null;
}

export type CheckCode = 'IN_FRAME' | 'FACING' | 'LIGHT' | 'ALONE';
export type CheckState = 'ok' | 'fix' | 'waiting';

export interface LiveCheck {
  code: CheckCode;
  state: CheckState;
  label: string;
}

export type Tip =
  | 'NOBODY'
  | 'SOMEONE_ELSE'
  | 'LYING_DOWN'
  | 'FACING'
  | 'EYES_HIDDEN'
  | 'EYES_AWAY'
  | 'LIGHT_DIM'
  | 'LIGHT_BEHIND'
  | 'FRAMING_FAR'
  | 'FRAMING_CLOSE'
  | 'FRAMING_OFF';

export const TIP_TEXT: Record<Tip, string> = {
  NOBODY: 'We cannot see you. Sit back in the middle of the picture.',
  SOMEONE_ELSE: 'Is someone else in the picture? Ask them to step out for now.',
  LYING_DOWN: 'Sit upright, with the camera at eye level.',
  FACING: 'Face the camera. An interviewer may think you are reading from somewhere.',
  EYES_HIDDEN: 'We cannot see your eyes. Move your hand, or whatever is covering them.',
  EYES_AWAY: 'Your eyes are off the camera. An interviewer may think you are cheating.',
  LIGHT_DIM: 'Your face is hard to see. Turn towards a light.',
  LIGHT_BEHIND: 'The light is behind you. Turn around to face it.',
  FRAMING_FAR: 'Come a little closer, so your face and shoulders fill the picture.',
  FRAMING_CLOSE: 'Move back a little, so your shoulders are in the picture.',
  FRAMING_OFF: 'Move to the middle of the picture.',
};

const SERIOUS: readonly Tip[] = ['NOBODY', 'SOMEONE_ELSE', 'LYING_DOWN', 'EYES_HIDDEN', 'EYES_AWAY'];

/** Pictures in a row before a check changes, for better or worse: one odd
 * picture means nothing. */
const IN_A_ROW = 2;
const LYING_IN_A_ROW = 3;
/** Looking away is a habit: this many of the last few. */
const AWAY_OF_LAST = 4;
const AWAY_TIMES = 3;
/** Closed eyes look covered too, and everybody blinks. */
const HIDDEN_OF_LAST = 4;
const HIDDEN_TIMES = 3;
/** Everybody looks up to think, so eyes need longer than a head does. */
const EYES_OF_LAST = 8;
const EYES_TIMES = 5;

const MAX_YAW = 25;
const MIN_LYING_ROLL = 55;
const FACE_TOO_SMALL = 0.18;
/** Wider than this and the shoulders cannot be in the picture. */
const FACE_TOO_BIG = 0.55;
const MAX_OFF_CENTRE = 0.22;
const TOP_LIMIT = 0.2;
const BOTTOM_LIMIT = 0.75;
/** A second face this tall is somebody in the room, however near the student is. */
const SECOND_FACE = 0.07;
/** A face on a wall never moves. Nobody stands as still: over this many sightings
 * a person has moved by more than this share of their own face. Until then it is
 * taken for a person (2026-12-25: one who stood still was never said). */
const STILL_FOR = 4;
/** The finder lets go of somebody behind the student for a few looks at a time,
 * so they are gone only when this many in a row are without them. */
const GONE_FOR = 4;
const STILL_WITHIN = 0.04;
const DARK_FACE = 55;
const DARK_AGAINST_BACKGROUND = 65;

export interface LiveView {
  camera: 'on' | 'off' | 'covered';
  faceChecksUnavailable: boolean;
  checks: LiveCheck[];
  /** What could be said, whether or not anything will be. */
  problems: Tip[];
}

const mainFace = (faces: FaceSeen[]): FaceSeen =>
  faces.reduce((best, face) => (face.width * face.height > best.width * best.height ? face : best));

function framing(face: FaceSeen): Tip | null {
  if (face.width > FACE_TOO_BIG) return 'FRAMING_CLOSE';
  if (face.width < FACE_TOO_SMALL) return 'FRAMING_FAR';
  const x = face.x + face.width / 2;
  const y = face.y + face.height / 2;
  const cutOff = face.x < 0 || face.x + face.width > 1 || face.y < 0 || face.y + face.height > 1;
  return cutOff || Math.abs(x - 0.5) > MAX_OFF_CENTRE || y < TOP_LIMIT || y > BOTTOM_LIMIT ? 'FRAMING_OFF' : null;
}

function lighting(light: CameraReading['light']): Tip | null {
  if (!light) return null;
  const face = light.face ?? light.picture;
  if (light.face !== null && light.picture - light.face > DARK_AGAINST_BACKGROUND) return 'LIGHT_BEHIND';
  return face < DARK_FACE ? 'LIGHT_DIM' : null;
}

function secondFace(faces: FaceSeen[]): FaceSeen | null {
  if (faces.length < 2) return null;
  const main = mainFace(faces);
  const others = faces.filter((face) => face !== main);
  const next = mainFace(others);
  return next.height >= SECOND_FACE ? next : null;
}

function neverMoved(seen: FaceSeen[]): boolean {
  // The very same numbers are one sighting remembered, not a second one.
  const faces = seen.filter((face, i) => !i || face.x !== seen[i - 1].x || face.y !== seen[i - 1].y);
  if (faces.length < STILL_FOR) return false;
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  const size = (of: (face: FaceSeen) => number) => faces.reduce((sum, face) => sum + of(face), 0) / faces.length;
  return (
    spread(faces.map((face) => face.x + face.width / 2)) <= size((face) => face.width) * STILL_WITHIN &&
    spread(faces.map((face) => face.y + face.height / 2)) <= size((face) => face.height) * STILL_WITHIN
  );
}

/** The newest answer that `count` pictures in a row gave. It takes as many to
 * clear a problem as to find one, so a check does not flicker. */
function agreed(readings: CameraReading[], count: number, look: (reading: CameraReading) => Tip | null): Tip | null {
  const seen = readings.map(look);
  for (let end = seen.length; end >= count; end -= 1) {
    const run = seen.slice(end - count, end);
    if (run.every((tip) => tip === run[0])) return run[0];
  }
  return null;
}

const LABELS: Record<CheckCode, string> = {
  IN_FRAME: 'In frame',
  FACING: 'Facing camera',
  LIGHT: 'Good light',
  ALONE: 'Just you',
};

const FIX_LABELS: Record<Tip, string> = {
  NOBODY: 'Not in frame',
  SOMEONE_ELSE: 'Someone else?',
  LYING_DOWN: 'Sit upright',
  FACING: 'Turned away',
  EYES_HIDDEN: 'Eyes hidden',
  EYES_AWAY: 'Eyes away',
  LIGHT_DIM: 'Too dark',
  LIGHT_BEHIND: 'Light behind',
  FRAMING_FAR: 'Too far',
  FRAMING_CLOSE: 'Too close',
  FRAMING_OFF: 'Off centre',
};

/** `readings` oldest first. */
export function readChecks(readings: CameraReading[]): LiveView {
  const latest = readings[readings.length - 1];
  const camera = !latest || latest.picture === 'ok' ? 'on' : latest.picture === 'covered' ? 'covered' : 'off';
  const usable = camera === 'on' ? readings.filter((reading) => reading.picture === 'ok') : [];
  const last = usable[usable.length - 1];
  const facesKnown = Boolean(last?.faces);
  // No tick for somebody who is not there, from the first picture without them.
  const someone = Boolean(last?.faces?.length);

  const nobody = agreed(usable, IN_A_ROW, (r) => (r.faces && r.faces.length === 0 ? 'NOBODY' : null));
  const lying = agreed(usable, LYING_IN_A_ROW, (r) =>
    r.facingDown || (r.faces?.length && Math.abs(mainFace(r.faces).roll) > MIN_LYING_ROLL) ? 'LYING_DOWN' : null,
  );
  const framed = agreed(usable, IN_A_ROW, (r) => (r.faces?.length ? framing(mainFace(r.faces)) : null));
  const light = agreed(usable, IN_A_ROW, (r) => lighting(r.light));
  const often = (times: number, ofLast: number, is: (face: FaceSeen) => unknown) =>
    usable.slice(-ofLast).filter((r) => r.faces?.length && is(mainFace(r.faces))).length >= times;
  const away = often(AWAY_TIMES, AWAY_OF_LAST, (face) => Math.abs(face.yaw) > MAX_YAW);
  const eyesHidden = often(HIDDEN_TIMES, HIDDEN_OF_LAST, (face) => face.eyesHidden);
  const eyesAway = often(EYES_TIMES, EYES_OF_LAST, (face) => face.eyesAway);

  const seconds = usable.map((r) => (r.faces ? secondFace(r.faces) : null));
  const others = seconds.filter((other): other is FaceSeen => other !== null);
  const lately = seconds.slice(-(GONE_FOR + IN_A_ROW - 1));
  const together = lately.some((_, i) => i + IN_A_ROW <= lately.length && lately.slice(i, i + IN_A_ROW).every(Boolean));
  const someoneElse = someone && together && !neverMoved(others);

  const found: Record<CheckCode, Tip | null> = {
    IN_FRAME: nobody ?? lying ?? framed,
    // Eyes nobody can see are not said to look anywhere.
    FACING: !someone ? null : eyesHidden ? 'EYES_HIDDEN' : eyesAway ? 'EYES_AWAY' : away ? 'FACING' : null,
    LIGHT: light,
    ALONE: someoneElse ? 'SOMEONE_ELSE' : null,
  };
  const known: Record<CheckCode, boolean> = {
    IN_FRAME: someone,
    FACING: someone,
    LIGHT: Boolean(last?.light) && (someone || !facesKnown),
    ALONE: someone,
  };
  const codes: CheckCode[] = ['IN_FRAME', 'FACING', 'LIGHT', 'ALONE'];
  return {
    camera,
    faceChecksUnavailable: usable.length >= 2 && usable.slice(-2).every((r) => r.faces === null),
    checks: codes.map((code) => {
      const tip = found[code];
      return {
        code,
        state: tip ? 'fix' : known[code] ? 'ok' : 'waiting',
        label: tip ? FIX_LABELS[tip] : LABELS[code],
      };
    }),
    problems: codes.map((code) => found[code]).filter((tip): tip is Tip => tip !== null),
  };
}

// ---------------------------------------------------------------------------
// When a tip may interrupt
// ---------------------------------------------------------------------------
const QUIET_START_MS = 2_000;
const TIP_EVERY_MS = 60_000;
/** Somebody walking in is worth saying sooner, once. */
const SERIOUS_AFTER_MS = 15_000;
/** With nothing to put right there is still a tip, once they are under way. */
const COACHING_EVERY_MS = 90_000;
const COACHING_FROM_MS = 30_000;

/** What is shown: a problem above, something the review saw, or coaching. */
export interface LiveTip {
  code: string;
  text: string;
}

export interface TipShown {
  code: string;
  at: number;
}

/** Each given once in an interview, in this order. */
export const COACHING: readonly LiveTip[] = [
  { code: 'COACH_LENS', text: 'Say your main point to the camera, not to the screen.' },
  { code: 'COACH_EXAMPLE', text: 'Give one real example, and say what you did yourself.' },
  { code: 'COACH_PAUSE', text: 'Pause for a second between points. It sounds confident.' },
  { code: 'COACH_RESULT', text: 'End with the result, and a number if you have one.' },
  { code: 'COACH_VOICE', text: 'Speak a little slower than usual, so every word is clear.' },
  { code: 'COACH_LINK', text: 'Say how this would help you in the job you want.' },
];

export const NO_TIPS_YET: readonly TipShown[] = [];

/** FRAMING_FAR and FRAMING_OFF are one kind, as are the two about light and the
 * two about looking away. */
const kind = (code: string): string =>
  code === 'EYES_AWAY' ? 'FACING' : (/^(FRAMING|LIGHT)_/.exec(code)?.[1] ?? code);

/** The tip to show now, or null. `shown` is this interview's so far, `reviewed`
 * what the review saw in its earlier answers. */
export function nextTip(
  shown: readonly TipShown[],
  problems: readonly Tip[],
  { now, answerMs, on, reviewed = [] }: { now: number; answerMs: number; on: boolean; reviewed?: readonly LiveTip[] },
): LiveTip | null {
  if (!on || answerMs < QUIET_START_MS) return null;
  const since = now - (shown[shown.length - 1]?.at ?? -Infinity);
  const isNew = (code: string) => !shown.some((earlier) => kind(earlier.code) === kind(code));
  const say = (tip: Tip) => ({ code: tip, text: TIP_TEXT[tip] });

  const serious = problems.find((tip) => SERIOUS.includes(tip));
  if (serious && (since >= TIP_EVERY_MS || (since >= SERIOUS_AFTER_MS && isNew(serious)))) return say(serious);
  if (since < TIP_EVERY_MS) return null;
  // Something new first; a problem that lasts is said again.
  const fresh = problems.find(isNew);
  if (fresh) return say(fresh);
  const seen = reviewed.find((tip) => isNew(tip.code));
  if (seen) return seen;
  if (problems.length) return say(problems[0]);
  if (since < COACHING_EVERY_MS || answerMs < COACHING_FROM_MS) return null;
  return COACHING.find((tip) => isNew(tip.code)) ?? null;
}

/** A tip about now goes once it is put right. One about an earlier answer
 * may have the same code and is not made untrue by what they do now. */
export const stillTrue = (tip: LiveTip, problems: readonly Tip[]): boolean =>
  tip.text !== TIP_TEXT[tip.code as Tip] || problems.includes(tip.code as Tip);

// ---------------------------------------------------------------------------
// Light, and what is over the eyes
// ---------------------------------------------------------------------------
const brightness = (data: ArrayLike<number>, i: number) =>
  0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** An eye in the pixels of a picture: its middle, and the way from one corner
 * to the other. */
export interface EyeSpot {
  x: number;
  y: number;
  acrossX: number;
  acrossY: number;
}

/** An eye smaller than this is a few grey pixels. */
const SMALLEST_EYE = 12;
/** The darkest part of an eye against its lightest. On real pictures, made dim,
 * grainy, soft and small as well, eyes that could be seen measured 0.64 to 0.76
 * and covered ones 0.86 to 1. */
const FLAT = 0.86;
/** The parts compared, as shares of the eye's width: along it, and across. */
const DARK = { radius: 0.14, along: [-0.2, -0.1, 0, 0.1, 0.2], across: [0] };
const LIGHT = { radius: 0.12, along: [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4], across: [-0.1, 0, 0.1] };

/**
 * True when nothing that looks like eyes is where the eyes should be. A face
 * finder guesses where they are behind a hand and calls them open.
 *
 * An eye is measured against itself, never against the skin around it, so the
 * colour of the skin and of what covers it make no difference.
 */
export function eyesCovered(
  { data, width, height }: { data: ArrayLike<number>; width: number; height: number },
  eyes: readonly EyeSpot[],
): boolean | null {
  if (!eyes.length) return null;
  let flat = 0;
  for (const { x, y, acrossX, acrossY } of eyes) {
    const across = Math.hypot(acrossX, acrossY);
    if (across < SMALLEST_EYE) return null;
    const around = (cx: number, cy: number, radius: number): number => {
      let [sum, count] = [0, 0];
      for (let py = Math.max(0, Math.ceil(cy - radius)); py <= Math.min(height - 1, cy + radius); py += 1) {
        for (let px = Math.max(0, Math.ceil(cx - radius)); px <= Math.min(width - 1, cx + radius); px += 1) {
          if ((px - cx) ** 2 + (py - cy) ** 2 > radius ** 2) continue;
          sum += brightness(data, (py * width + px) * 4);
          count += 1;
        }
      }
      return sum / count;
    };
    const parts = ({ radius, along, across: down }: typeof DARK) =>
      along.flatMap((k) => down.map((j) => around(x + acrossX * k - acrossY * j, y + acrossY * k + acrossX * j, across * radius)));
    flat += Math.min(...parts(DARK)) / Math.max(...parts(LIGHT), 1) / eyes.length;
  }
  // An eye at the very edge of the picture has parts outside it.
  return Number.isNaN(flat) ? null : flat > FLAT;
}

/** Darker than this all over is a finger, a cover or a lens in a pocket. */
export const COVERED_BELOW = 12;

/** Mean brightness of the picture and of the face in it. */
export function measureLight(
  image: { data: ArrayLike<number>; width: number; height: number },
  face: FaceSeen | null,
): { picture: number; face: number | null } {
  const { data, width, height } = image;
  const mean = (left: number, top: number, right: number, bottom: number): number | null => {
    let sum = 0;
    let count = 0;
    for (let y = Math.max(0, Math.round(top)); y < Math.min(height, Math.round(bottom)); y += 1) {
      for (let x = Math.max(0, Math.round(left)); x < Math.min(width, Math.round(right)); x += 1) {
        sum += brightness(data, (y * width + x) * 4);
        count += 1;
      }
    }
    return count ? sum / count : null;
  };
  return {
    picture: mean(0, 0, width, height) ?? 0,
    face: face
      ? mean(face.x * width, face.y * height, (face.x + face.width) * width, (face.y + face.height) * height)
      : null,
  };
}
