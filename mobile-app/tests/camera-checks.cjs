// The live checks and tips of a video interview (2026-12-23). The checklist
// updates with every photo; a tip comes every minute or two (2026-12-25).
/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../utils/cameraChecks.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const checks = {};
vm.runInNewContext(code, { exports: checks, Math });
const { readChecks, nextTip, stillTrue, measureLight, eyesCovered, NO_TIPS_YET, TIP_TEXT, COACHING } = checks;

const face = (over = {}) => ({ x: 0.3, y: 0.3, width: 0.4, height: 0.25, yaw: 0, roll: 0, ...over });
const reading = (over = {}) => ({
  picture: 'ok', faces: [face()], light: { picture: 130, face: 130 }, facingDown: false, ...over,
});
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const states = (view) => Object.fromEntries(view.checks.map((check) => [check.code, check.state]));
const plain = (value) => JSON.parse(JSON.stringify(value));

test('someone sitting well has four green checks and no problems', () => {
  const view = readChecks(times(4, () => reading()));
  assert.deepEqual(states(view), { IN_FRAME: 'ok', FACING: 'ok', LIGHT: 'ok', ALONE: 'ok' });
  assert.deepEqual(plain(view.problems), []);
  assert.equal(view.camera, 'on');
});

test('before the first picture nothing is claimed', () => {
  const view = readChecks([]);
  assert.deepEqual([...new Set(Object.values(states(view)))], ['waiting']);
  assert.deepEqual(plain(view.problems), []);
});

test('one odd picture is not a problem, two in a row are', () => {
  const gone = reading({ faces: [] });
  assert.deepEqual(plain(readChecks([reading(), gone]).problems), []);
  const view = readChecks([reading(), gone, gone]);
  assert.deepEqual(plain(view.problems), ['NOBODY']);
  assert.equal(states(view).IN_FRAME, 'fix');
  assert.equal(states(view).FACING, 'waiting', 'a face nobody can see is not judged');
});

// 2026-12-24: a student who had left kept the ticks for "In frame", "Facing
// camera" and "Just you".
test('the moment nobody is there, nothing keeps its tick', () => {
  const gone = reading({ faces: [], light: { picture: 130, face: null } });
  const first = readChecks([reading(), reading(), gone]);
  assert.deepEqual(states(first), { IN_FRAME: 'waiting', FACING: 'waiting', LIGHT: 'waiting', ALONE: 'waiting' });
  assert.deepEqual(plain(first.problems), [], 'one picture is not yet a problem');
  const second = readChecks([reading(), reading(), gone, gone]);
  assert.deepEqual(states(second), { IN_FRAME: 'fix', FACING: 'waiting', LIGHT: 'waiting', ALONE: 'waiting' });
  assert.equal(second.checks[0].label, 'Not in frame');
});

test('eyes off the screen are told from a turned head, and a glance is neither', () => {
  const eyes = (eyesAway, over = {}) => reading({ faces: [face({ eyesAway, ...over })] });
  const glance = [...times(5, () => eyes(false)), ...times(3, () => eyes(true))];
  assert.deepEqual(plain(readChecks(glance).problems), []);
  const elsewhere = [...times(3, () => eyes(false)), ...times(5, () => eyes(true))];
  const view = readChecks(elsewhere);
  assert.deepEqual(plain(view.problems), ['EYES_AWAY']);
  assert.equal(view.checks.find((check) => check.code === 'FACING').label, 'Eyes away');
  // A second screen: the head turns with the eyes, and the eyes are what is said.
  assert.deepEqual(plain(readChecks(times(8, () => eyes(true, { yaw: 40 }))).problems), ['EYES_AWAY']);
  // A device that cannot see eyes says nothing about them.
  assert.deepEqual(plain(readChecks(times(8, () => eyes(null))).problems), []);
});

test('the student is told how looking away may seem', () => {
  assert.match(TIP_TEXT.EYES_AWAY, /interviewer may think you are cheating/);
  assert.equal(tip(NO_TIPS_YET, ['LIGHT_DIM', 'EYES_AWAY'], at()), 'EYES_AWAY');
});

// The client covered their eyes with a hand and every tick stayed (2026-12-25).
test('eyes that cannot be seen are said, and nothing is claimed about where they look', () => {
  const hidden = (over = {}) => reading({ faces: [face({ eyesHidden: true, ...over })] });
  assert.deepEqual(plain(readChecks([reading(), hidden(), hidden()]).problems), [], 'two blinks');
  const view = readChecks([hidden(), reading(), hidden(), hidden()]);
  assert.deepEqual(plain(view.problems), ['EYES_HIDDEN']);
  assert.equal(view.checks.find((check) => check.code === 'FACING').label, 'Eyes hidden');
  assert.deepEqual(plain(readChecks(times(8, () => hidden({ eyesAway: true }))).problems), ['EYES_HIDDEN']);
  assert.deepEqual(plain(readChecks(times(8, () => hidden({ eyesHidden: null }))).problems), [], 'not known');
});

/** One picture: skin, and two eyes with a dark middle and light corners. */
const eyePicture = ({ skin, iris, white, cover = null }) => {
  const [width, height] = [200, 80];
  const data = new Uint8Array(width * height * 4);
  const paint = (x, y, value) => data.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const eye = [60, 140].find((cx) => ((x - cx) / 20) ** 2 + ((y - 40) / 9) ** 2 <= 1);
      const inIris = eye !== undefined && Math.hypot(x - eye, y - 40) <= 8;
      paint(x, y, cover ? cover(x, y) : inIris ? iris : eye !== undefined ? white : skin);
    }
  }
  return { data, width, height };
};
const spots = [60, 140].map((x) => ({ x, y: 40, acrossX: 40, acrossY: 0 }));

test('an eye has a dark middle, whatever the skin or the light, and a hand has not', () => {
  assert.equal(eyesCovered(eyePicture({ skin: 170, iris: 65, white: 160 }), spots), false);
  assert.equal(eyesCovered(eyePicture({ skin: 60, iris: 30, white: 120 }), spots), false, 'dark skin');
  assert.equal(eyesCovered(eyePicture({ skin: 62, iris: 41, white: 60 }), spots), false, 'a dim room');
  const grain = (value) => (x, y) => value + (((x * 7 + y * 13) % 11) - 5) * 2;
  assert.equal(eyesCovered(eyePicture({ cover: grain(50) }), spots), true, 'a grainy picture of a hand');
  for (const brightness of [170, 60, 25]) {
    const picture = eyePicture({ cover: (x) => brightness + (x % 7) });
    assert.equal(eyesCovered(picture, spots), true, `a hand this bright: ${brightness}`);
  }
  // The dark line between two fingers, away from the middle of the eye.
  assert.equal(eyesCovered(eyePicture({ cover: (x, y) => (y > 46 && y < 49 ? 90 : 150) }), spots), true);
});

test('eyes too small to judge are not judged', () => {
  const far = spots.map((spot) => ({ ...spot, acrossX: 9 }));
  assert.equal(eyesCovered(eyePicture({ cover: () => 100 }), far), null);
  assert.equal(eyesCovered(eyePicture({ cover: () => 100 }), []), null);
});

// The client's own picture: a face 64% of the middle square, and "In frame".
test('too close is said before the face fills the picture', () => {
  const sized = (width) => plain(readChecks(times(2, () => reading({ faces: [face({ x: (1 - width) / 2, y: 0.24, width, height: 0.7 })] }))).problems);
  assert.deepEqual(sized(0.64), ['FRAMING_CLOSE']);
  assert.deepEqual(sized(0.58), ['FRAMING_CLOSE']);
  assert.deepEqual(sized(0.5), []);
});

test('framing says which way to move', () => {
  const twice = (f) => plain(readChecks(times(2, () => reading({ faces: [face(f)] }))).problems);
  assert.deepEqual(twice({ x: 0.42, y: 0.4, width: 0.12, height: 0.08 }), ['FRAMING_FAR']);
  assert.deepEqual(twice({ x: 0.05, y: 0.1, width: 0.85, height: 0.7 }), ['FRAMING_CLOSE']);
  assert.deepEqual(twice({ x: -0.05 }), ['FRAMING_OFF']);
  assert.deepEqual(twice({ x: 0.3, y: 0.3 }), []);
});

test('looking away is a habit, not a glance', () => {
  const away = reading({ faces: [face({ yaw: -34 })] });
  assert.deepEqual(plain(readChecks([away, reading(), away, reading()]).problems), []);
  assert.deepEqual(plain(readChecks([away, reading(), away, away]).problems), ['FACING']);
});

test('light is judged on the face, and a bright background is told apart from a dark room', () => {
  const twice = (light) => plain(readChecks(times(2, () => reading({ light }))).problems);
  assert.deepEqual(twice({ picture: 40, face: 38 }), ['LIGHT_DIM']);
  assert.deepEqual(twice({ picture: 170, face: 70 }), ['LIGHT_BEHIND']);
  assert.deepEqual(twice({ picture: 90, face: 80 }), []);
  assert.deepEqual(plain(readChecks(times(2, () => reading({ light: null }))).problems), []);
});

// The client's own picture: somebody standing behind them, and "Just you".
test('a second person is said at once, standing still or a long way back', () => {
  const problems = (n, other, main = face()) => plain(readChecks(times(n, (i) => reading({ faces: [main, other(i)] }))).problems);
  const behind = (i) => face({ x: 0.55 + (i % 2) * 0.012, y: 0.4, width: 0.11, height: 0.13 });
  assert.deepEqual(problems(1, behind), [], 'one odd picture');
  assert.deepEqual(problems(2, behind), ['SOMEONE_ELSE']);
  assert.deepEqual(problems(10, behind), ['SOMEONE_ELSE'], 'and goes on being said while they are there');
  const close = face({ x: 0.2, y: 0.15, width: 0.5, height: 0.7 });
  assert.deepEqual(problems(3, behind, close), ['SOMEONE_ELSE'], 'however near the student is');
  const across = (i) => face({ x: -0.3 + i * 0.05, y: 0.2, width: 0.25, height: 0.2 });
  assert.deepEqual(problems(3, across), ['SOMEONE_ELSE'], 'at the edge of a wide picture');
});

// Measured on a real picture, 2026-12-25: the finder let go of somebody behind
// the student for up to five looks, and the tip about them was gone in two seconds.
test('one good look does not clear a problem, and somebody else stays until they have been gone a while', () => {
  const alone = reading();
  const close = reading({ faces: [face({ x: 0.2, width: 0.6 })] });
  const problems = (...readings) => plain(readChecks(readings).problems);
  assert.deepEqual(problems(close, close, alone), ['FRAMING_CLOSE']);
  assert.deepEqual(problems(close, close, alone, alone), []);
  assert.deepEqual(problems(close, close, alone, close), ['FRAMING_CLOSE']);

  const two = (i) => reading({ faces: [face(), face({ x: 0.75 + i * 0.01, y: 0.3 + i * 0.01, width: 0.08, height: 0.1 })] });
  const lost = (n) => problems(two(0), two(1), ...times(n, () => alone));
  assert.deepEqual(lost(3), ['SOMEONE_ELSE']);
  assert.deepEqual(lost(4), []);
  assert.deepEqual(problems(two(0), alone, two(1), alone), [], 'one look at a time is still nobody');
  assert.equal(states(readChecks([two(0), two(1), reading({ faces: [] })])).ALONE, 'waiting', 'with nobody there, nothing is claimed');
});

test('a face on a wall never moves, so it is let go of', () => {
  const poster = (i) => face({ x: 0.7 + (i % 2) * 0.002, y: 0.1, width: 0.25, height: 0.2 });
  assert.deepEqual(plain(readChecks(times(5, (i) => reading({ faces: [face(), poster(i)] }))).problems), []);
  assert.deepEqual(plain(readChecks(times(10, (i) => reading({ faces: [face(), poster(i)] }))).problems), []);
  // The website looks at a third of the room at a time, so it repeats what it last saw there.
  const seenEveryThird = (i) => face({ x: 0.7 + Math.floor(i / 3) * 0.001, y: 0.1, width: 0.12, height: 0.14 });
  const room = (n) => plain(readChecks(times(n, (i) => reading({ faces: [face(), seenEveryThird(i)] }))).problems);
  assert.deepEqual(room(9), ['SOMEONE_ELSE'], 'three sightings say nothing about standing still');
  assert.deepEqual(room(12), []);
  const tiny = (i) => face({ x: 0.7 + i * 0.05, y: 0.1, width: 0.05, height: 0.05 });
  assert.deepEqual(plain(readChecks(times(4, (i) => reading({ faces: [face(), tiny(i)] }))).problems), []);
});

test('lying down needs three pictures, from the tilt or from the face', () => {
  const tilted = reading({ facingDown: true });
  assert.deepEqual(plain(readChecks(times(2, () => tilted)).problems), []);
  assert.deepEqual(plain(readChecks(times(3, () => tilted)).problems), ['LYING_DOWN']);
  const sideways = reading({ faces: [face({ roll: 80 })] });
  assert.deepEqual(plain(readChecks(times(3, () => sideways)).problems), ['LYING_DOWN']);
});

test('a phone that cannot find faces says so instead of guessing', () => {
  const view = readChecks(times(3, () => reading({ faces: null, light: { picture: 120, face: null } })));
  assert.equal(view.faceChecksUnavailable, true);
  assert.deepEqual(states(view), { IN_FRAME: 'waiting', FACING: 'waiting', LIGHT: 'ok', ALONE: 'waiting' });
  assert.deepEqual(plain(view.problems), []);
});

test('a covered or missing camera is a status, not a tip', () => {
  assert.equal(readChecks([reading({ picture: 'covered', faces: [] })]).camera, 'covered');
  const view = readChecks([reading(), reading({ picture: 'missing', faces: null, light: null })]);
  assert.equal(view.camera, 'off');
  assert.deepEqual(plain(view.problems), []);
});

const at = (over = {}) => ({ now: 1_000_000, answerMs: 20_000, on: true, ...over });
const tip = (...args) => nextTip(...args)?.code ?? null;
const said = (code, secondsAgo) => ({ code, at: 1_000_000 - secondsAgo * 1000 });

test('a tip can help on short answers', () => {
  assert.equal(tip(NO_TIPS_YET, ['LIGHT_DIM'], at({ answerMs: 1_000 })), null);
  assert.equal(tip(NO_TIPS_YET, ['LIGHT_DIM'], at({ answerMs: 2_000 })), 'LIGHT_DIM');
  assert.equal(nextTip(NO_TIPS_YET, ['LIGHT_DIM'], at()).text, TIP_TEXT.LIGHT_DIM);
});

test('switched off means no tips at all', () => {
  assert.equal(tip(NO_TIPS_YET, ['NOBODY'], at({ on: false, answerMs: 100_000 })), null);
});

test('a problem is said at most once a minute, and again while it lasts', () => {
  assert.equal(tip([said('LIGHT_DIM', 59)], ['FACING'], at()), null);
  assert.equal(tip([said('LIGHT_DIM', 60)], ['FACING'], at()), 'FACING');
  assert.equal(tip([said('LIGHT_DIM', 60)], ['LIGHT_BEHIND', 'FACING'], at()), 'FACING', 'something new first');
  assert.equal(tip([said('LIGHT_DIM', 60)], ['LIGHT_BEHIND'], at()), 'LIGHT_BEHIND');
});

test('a serious one goes first, and does not wait a minute the first time', () => {
  assert.equal(tip(NO_TIPS_YET, ['LIGHT_DIM', 'NOBODY'], at()), 'NOBODY');
  assert.equal(tip([said('LIGHT_DIM', 14)], ['SOMEONE_ELSE'], at()), null, 'never two at once');
  assert.equal(tip([said('LIGHT_DIM', 15)], ['SOMEONE_ELSE'], at()), 'SOMEONE_ELSE');
  assert.equal(tip([said('SOMEONE_ELSE', 15)], ['SOMEONE_ELSE'], at()), null);
  assert.equal(tip([said('SOMEONE_ELSE', 60)], ['SOMEONE_ELSE'], at()), 'SOMEONE_ELSE');
  assert.equal(tip([said('LIGHT_DIM', 20)], ['EYES_HIDDEN'], at()), 'EYES_HIDDEN');
});

test('what the review saw in earlier answers is said once, after what is wrong now', () => {
  const reviewed = [{ code: 'SLOUCHING', text: 'Sit up.' }, { code: 'BACKGROUND_BUSY', text: 'Clear it.' }];
  assert.equal(tip(NO_TIPS_YET, ['FACING'], at({ reviewed })), 'FACING');
  assert.deepEqual(plain(nextTip(NO_TIPS_YET, [], at({ reviewed }))), reviewed[0]);
  assert.equal(tip([said('SLOUCHING', 60)], [], at({ reviewed })), 'BACKGROUND_BUSY');
  assert.equal(tip([said('SLOUCHING', 30)], [], at({ reviewed })), null);
  assert.equal(tip([said('BACKGROUND_BUSY', 130), said('SLOUCHING', 65)], [], at({ reviewed })), null);
});

test('with nothing wrong there is still a tip every minute and a half, never the same twice', () => {
  assert.equal(tip(NO_TIPS_YET, [], at({ answerMs: 29_000 })), null, 'let them begin');
  const shown = [];
  for (let now = 0, answerMs = 0; now < 12 * 60_000; now += 1_000, answerMs = (answerMs + 1_000) % 120_000) {
    const next = nextTip(shown, [], { now, answerMs, on: true });
    if (next) shown.push({ code: next.code, at: now });
  }
  assert.equal(shown.length, COACHING.length);
  assert.equal(new Set(shown.map((one) => one.code)).size, shown.length);
  const gaps = shown.slice(1).map((one, i) => (one.at - shown[i].at) / 1000);
  assert.ok(gaps.every((gap) => gap >= 90 && gap <= 120), String(gaps));
});

test('every tip and check has words', () => {
  const all = [...Object.values(TIP_TEXT), ...COACHING.map((one) => one.text)];
  for (const words of all) assert.ok(words.length > 10 && words.length <= 80, words);
  assert.equal(Object.keys(TIP_TEXT).length, 11);
});

test('light is measured over the face and over the whole picture', () => {
  // 4 x 4, dark in the middle, bright around it.
  const data = new Uint8Array(4 * 4 * 4).fill(200);
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) data.fill(40, (y * 4 + x) * 4, (y * 4 + x) * 4 + 3);
  const light = measureLight({ data, width: 4, height: 4 }, face({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }));
  assert.equal(Math.round(light.face), 40);
  assert.equal(Math.round(light.picture), 160);
  assert.equal(measureLight({ data, width: 4, height: 4 }, null).face, null);
});

// A tip about now goes when it is put right. One about an earlier answer can have
// the same code, and nothing the student does now makes it go.
test('a tip about now lasts as long as its problem, one about earlier does not depend on it', () => {
  const now = nextTip([], ['EYES_HIDDEN'], { now: 1e6, answerMs: 5_000, on: true });
  assert.equal(stillTrue(now, ['EYES_HIDDEN']), true);
  assert.equal(stillTrue(now, []), false);
  const earlier = { code: 'EYES_HIDDEN', text: 'Your hand was over your eyes earlier.' };
  assert.equal(stillTrue(earlier, []), true);
  assert.equal(stillTrue(COACHING[0], []), true);
});
