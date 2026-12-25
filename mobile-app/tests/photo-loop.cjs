// The photos of a video interview: one every five seconds while an answer is
// recorded, kept on the phone until the answer is, and sent after the audio.
/* global __dirname */
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Math, Date, Promise, Set, Map, Array, Error,
    setTimeout: (...a) => setTimeout(...a), clearTimeout: (...a) => clearTimeout(...a),
    require: (name) => { if (!(name in imports)) throw new Error(`no stub for ${name}`); return imports[name]; },
    ...globals,
  });
  return exports;
}
const { createPhotoLoop } = load('utils/photoLoop.ts', {});
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

function setup({ maxPhotos = 36, slow = 0, picture = () => 'ok' } = {}) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const log = { taken: 0, dropped: [], readings: [] };
  const loop = createPhotoLoop({
    everyMs: 5000,
    maxPhotos,
    take: async () => {
      const n = (log.taken += 1);
      if (slow) await new Promise((done) => setTimeout(done, slow));
      return { reading: { picture: picture(n), faces: [], light: null, facingDown: null }, photo: { uri: `p${n}`, size: 40_000 } };
    },
    drop: (photo) => log.dropped.push(photo.uri),
    onReading: (reading, answerMs) => log.readings.push([reading.picture, answerMs]),
    now: () => Date.now(),
  });
  const pass = async (ms) => { for (let t = 0; t < ms; t += 250) { mock.timers.tick(250); await settle(); } };
  return { log, loop, pass };
}

test('a photo every five seconds, and 36 for a three-minute answer', async () => {
  const { log, loop, pass } = setup();
  loop.start(true);
  await pass(180_000);
  loop.stop();
  await pass(20_000);
  assert.equal(log.taken, 36);
  assert.deepEqual(log.readings.slice(0, 3).map(([, at]) => at), [1000, 6000, 11000]);
  const { photos, cameraOffSeconds } = await loop.handOver();
  assert.equal(photos.length, 36);
  assert.equal(cameraOffSeconds, 0);
  assert.equal((await loop.handOver()).photos.length, 0, 'handed over once');
});

test('never more than the server takes', async () => {
  const { log, loop, pass } = setup({ maxPhotos: 3 });
  loop.start(true);
  await pass(30_000);
  loop.stop();
  assert.equal((await loop.handOver()).photos.length, 3);
  assert.equal(log.dropped.length, log.taken - 3, 'the rest are deleted from the phone');
});

test('recording again throws the photos away, the one being taken included', async () => {
  const { log, loop, pass } = setup({ slow: 1000 });
  loop.start(true);
  await pass(11_250);
  loop.stop();
  loop.discard();
  await pass(2_000);
  assert.equal(log.taken, 3);
  assert.deepEqual(log.dropped.sort(), ['p1', 'p2', 'p3']);
  loop.start(true);
  await pass(3_000);
  loop.stop();
  assert.equal((await loop.handOver()).photos.length, 1, 'only the new take');
});

test('a take whose recording failed leaves nothing behind for the next one', async () => {
  const { log, loop, pass } = setup();
  loop.start(true);
  await pass(11_250);
  loop.stop();
  loop.start(true);
  await pass(3_000);
  loop.stop();
  assert.equal((await loop.handOver()).photos.map((photo) => photo.uri).join(), 'p4');
  assert.deepEqual(log.dropped, ['p1', 'p2', 'p3']);
});

test('photos handed over stay with their answer when the next one starts at once', async () => {
  const { log, loop, pass } = setup({ slow: 1000 });
  loop.start(true);
  await pass(6_250);
  loop.stop();
  const first = loop.handOver();
  loop.start(true);
  await pass(3_000);
  assert.equal((await first).photos.map((photo) => photo.uri).join(), 'p1,p2');
  loop.stop();
  assert.equal((await loop.handOver()).photos.map((photo) => photo.uri).join(), 'p3');
  assert.deepEqual(log.dropped, []);
});

test('a slow phone skips a photo instead of piling up, and is not blamed for it', async () => {
  const { log, loop, pass } = setup({ slow: 7000 });
  loop.start(true);
  await pass(30_000);
  loop.stop();
  await pass(8_000);
  assert.equal(log.taken, 3);
  assert.equal((await loop.handOver()).cameraOffSeconds, 0);
});

test('time without a picture is counted, and a covered lens is not sent', async () => {
  const { log, loop, pass } = setup({ picture: (n) => (n === 2 ? 'covered' : n === 3 ? 'missing' : 'ok') });
  loop.start(true);
  await pass(20_000);
  loop.stop();
  const { photos, cameraOffSeconds } = await loop.handOver();
  assert.equal(cameraOffSeconds, 10);
  assert.equal(photos.map((photo) => photo.uri).join(), 'p1,p4');
  assert.deepEqual(log.dropped, ['p2', 'p3']);
});

test('looking only, before the interview, keeps nothing', async () => {
  const { log, loop, pass } = setup();
  loop.start(false);
  await pass(12_000);
  loop.stop();
  assert.equal(log.dropped.length, log.taken);
  const { photos, cameraOffSeconds } = await loop.handOver();
  assert.equal(photos.length + cameraOffSeconds, 0);
});

// --- Sending ---------------------------------------------------------------
class ApiError extends Error { constructor(code) { super(code); this.code = code; } }

function sender({ put = async () => {}, issue, complete = async () => {} } = {}) {
  mock.timers.reset();
  const log = { put: [], sizes: [], completed: [], deleted: [], waits: [] };
  const api = load('services/api/interviewPhotos.ts', {
    'expo-file-system/legacy': { deleteAsync: async (uri) => { log.deleted.push(uri); } },
    './client': { ApiError },
    './interview': {
      issueAnswerPhotos: async (_s, _q, sizes) => {
        log.sizes.push([...sizes]);
        return issue ? issue(sizes) : { urls: sizes.map((_, i) => `u${i}`) };
      },
      putInterviewAudio: async (ticket, uri, mime) => { log.put.push([ticket.url, uri, mime]); await put(uri, log); },
      completeAnswerPhotos: async (_s, q, seconds) => { log.completed.push([q, seconds]); await complete(log); },
    },
  }, { setTimeout: (fn, ms) => { log.waits.push(ms); return setImmediate(fn); } });
  return { log, api };
}
const photos = (n) => Array.from({ length: n }, (_, i) => ({ uri: `p${i}`, size: 1000 + i }));

test('each photo goes to its own link as a JPEG, then the answer is marked done', async () => {
  const { log, api } = sender();
  await api.sendAnswerPhotos('s', 2, photos(5), 5);
  assert.deepEqual(log.sizes, [[1000, 1001, 1002, 1003, 1004]]);
  assert.deepEqual(log.put.map((row) => row.join()).sort(), photos(5).map((p, i) => `u${i},${p.uri},image/jpeg`));
  assert.deepEqual(log.completed, [[2, 5]]);
  assert.deepEqual(log.deleted.sort(), ['p0', 'p1', 'p2', 'p3', 'p4'], 'and nothing stays on the phone');
});

test('an answer with no photos still says how long the camera was off', async () => {
  const { log, api } = sender();
  await api.sendAnswerPhotos('s', 0, [], 90);
  assert.deepEqual([log.sizes, log.completed], [[], [[0, 90]]]);
});

test('a dropped connection sends only what is missing again', async () => {
  let failed = false;
  const { log, api } = sender({ put: async (uri) => { if (uri === 'p1' && !failed) { failed = true; throw new Error('offline'); } } });
  await api.sendAnswerPhotos('s', 0, photos(3), 0);
  assert.equal(log.put.filter(([, uri]) => uri === 'p1').length, 2);
  assert.equal(log.put.filter(([, uri]) => uri === 'p0').length, 1);
  assert.equal(log.completed.length, 1);
});

test('when it never works, what did arrive is used and the phone is cleared', async () => {
  const { log, api } = sender({ put: async (uri) => { if (uri === 'p1') throw new Error('refused'); } });
  await api.sendAnswerPhotos('s', 0, photos(2), 0);
  assert.equal(log.completed.length, 1);
  assert.deepEqual(log.deleted.sort(), ['p0', 'p1']);
});

test('a camera that was turned off stops the sending at once', async () => {
  const { log, api } = sender({ issue: () => { throw new ApiError('interview_camera_not_in_use'); } });
  await api.sendAnswerPhotos('s', 0, photos(2), 0);
  assert.deepEqual([log.sizes.length, log.put.length, log.completed.length, log.deleted.length], [1, 0, 0, 2]);

  const other = sender();
  other.api.stopSendingPhotos('s');
  await other.api.sendAnswerPhotos('s', 0, photos(2), 0);
  assert.deepEqual([other.log.sizes.length, other.log.completed.length, other.log.deleted.length], [0, 0, 2]);
});
