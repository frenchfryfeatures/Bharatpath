// Recording an answer for an employer's interview (2026-12-24). It is recorded
// once and cannot be made again, so what is tested here is that an answer is
// never lost, never sent when it is not one, and never left behind on the phone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, mount, plain, settle } = require('./support/screens.cjs');

/** Time that moves only when a test moves it. */
function clock() {
  let now = 0;
  let id = 0;
  const timers = new Map();
  return {
    performance: { now: () => now },
    setTimeout: (fn, ms = 0) => { id += 1; timers.set(id, { at: now + ms, fn }); return id; },
    setInterval: (fn, every) => { id += 1; timers.set(id, { at: now + every, fn, every }); return id; },
    clearTimeout: (which) => timers.delete(which),
    clearInterval: (which) => timers.delete(which),
    async pass(ms) {
      const until = now + ms;
      for (;;) {
        await settle();
        const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [which, timer] = due;
        now = Math.max(now, timer.at);
        if (timer.every) timer.at += timer.every; else timers.delete(which);
        timer.fn();
      }
      now = until;
      await settle();
    },
  };
}

function takes(time, os = 'android') {
  const deleted = [];
  const modes = [];
  const made = load('utils/interviewTake.ts', {
    'react-native': { Platform: { OS: os } },
    'expo-audio': { setAudioModeAsync: async (mode) => { modes.push(plain(mode)); } },
    'expo-file-system/legacy': { deleteAsync: async (uri) => { deleted.push(uri); } },
    '@/screens/interview/voiceRecording': { VOICE_RECORDING: { bitRate: 32000 } },
  }, time);
  return { ...made, deleted, modes };
}
function heard() {
  const log = [];
  return { log, on: { done: (uri, ms) => log.push([uri, ms]), failed: () => log.push('failed') } };
}
function camera() {
  const calls = [];
  let settleRecording;
  return {
    calls,
    end: (file) => settleRecording.resolve(file),
    fail: () => settleRecording.reject(new Error('camera')),
    recordAsync: (options) => { calls.push(plain(options)); return new Promise((resolve, reject) => { settleRecording = { resolve, reject }; }); },
    stopRecording: () => calls.push('stop'),
  };
}
function microphone() {
  const mic = {
    calls: [], uri: null, recording: false,
    prepareToRecordAsync: async () => { mic.calls.push('prepare'); mic.uri = 'file:///a.m4a'; },
    record: () => { mic.calls.push('record'); mic.recording = true; },
    stop: async () => { mic.calls.push('stop'); mic.recording = false; },
    getStatus: () => ({ isRecording: mic.recording, url: null }),
  };
  return mic;
}

test('a video answer is handed over with how long it was', async () => {
  const time = clock();
  const { cameraTake, deleted } = takes(time);
  const cam = camera();
  const { log, on } = heard();
  const take = await cameraTake(cam, 120_000, on);
  await time.pass(42_000);
  take.finish();
  assert.deepEqual(log, [], 'not before the camera has written it');
  cam.end({ uri: 'file:///a.mp4' });
  await settle();
  assert.deepEqual(log, [['file:///a.mp4', 42_000]]);
  assert.deepEqual(deleted, []);
});

test('an iPhone records video that every browser can play', async () => {
  const time = clock();
  for (const [os, codec] of [['ios', 'avc1'], ['android', undefined]]) {
    const cam = camera();
    await takes(time, os).cameraTake(cam, 120_000, heard().on);
    assert.equal(cam.calls[0].codec, codec);
    assert.ok(cam.calls[0].maxDuration > 120, 'our own clock ends it, not the camera');
  }
});

test('a video that stops by itself is not an answer, and is deleted', async () => {
  const time = clock();
  const { cameraTake, deleted } = takes(time);
  const cam = camera();
  const { log, on } = heard();
  await cameraTake(cam, 120_000, on);
  await time.pass(20_000);
  cam.end({ uri: 'file:///part.mp4' });
  await settle();
  assert.deepEqual(log, ['failed']);
  assert.deepEqual(deleted, ['file:///part.mp4']);

  const again = heard();
  const broken = camera();
  await cameraTake(broken, 120_000, again.on);
  broken.fail();
  await settle();
  assert.deepEqual(again.log, ['failed']);
});

test('a video that ran its whole time is an answer, whoever stopped it', async () => {
  const time = clock();
  const { cameraTake } = takes(time);
  const cam = camera();
  const { log, on } = heard();
  await cameraTake(cam, 120_000, on);
  await time.pass(123_000);
  cam.end({ uri: 'file:///a.mp4' });
  await settle();
  assert.deepEqual(log, [['file:///a.mp4', 120_000]]);
});

test('a camera that never gives the video back does not freeze the interview', async () => {
  const time = clock();
  const { cameraTake, deleted } = takes(time);
  const cam = camera();
  const { log, on } = heard();
  const take = await cameraTake(cam, 120_000, on);
  await time.pass(10_000);
  take.finish();
  await time.pass(30_000);
  assert.deepEqual(log, ['failed']);
  cam.end({ uri: 'file:///late.mp4' });
  await settle();
  assert.deepEqual(log, ['failed'], 'told once');
  assert.deepEqual(deleted, ['file:///late.mp4']);
});

test('leaving stops the camera, keeps nothing and tells nobody', async () => {
  const time = clock();
  const { cameraTake, deleted } = takes(time);
  const cam = camera();
  const { log, on } = heard();
  const take = await cameraTake(cam, 120_000, on);
  await time.pass(5_000);
  take.discard();
  assert.equal(cam.calls.at(-1), 'stop');
  cam.end({ uri: 'file:///a.mp4' });
  await settle();
  assert.deepEqual([log, deleted], [[], ['file:///a.mp4']]);
});

test('a spoken answer is recorded with the microphone open, and handed over', async () => {
  const time = clock();
  const { voiceTake, modes } = takes(time);
  const mic = microphone();
  const { log, on } = heard();
  const take = await voiceTake(mic, 120_000, on);
  assert.equal(modes[0].allowsRecording, true);
  assert.deepEqual(mic.calls, ['prepare', 'record']);
  await time.pass(9_000);
  take.finish();
  await settle();
  assert.deepEqual(log, [['file:///a.m4a', 9_000]]);
});

test('a phone call that stops the microphone is noticed', async () => {
  const time = clock();
  const { voiceTake, deleted } = takes(time);
  const mic = microphone();
  const { log, on } = heard();
  await voiceTake(mic, 120_000, on);
  await time.pass(9_000);
  assert.deepEqual(log, []);
  mic.recording = false;
  await time.pass(1_000);
  assert.deepEqual([log, deleted], [['failed'], ['file:///a.m4a']]);
  await time.pass(5_000);
  assert.deepEqual(log, ['failed'], 'told once');
});

test('a microphone that will not start says so at once', async () => {
  const time = clock();
  const { voiceTake } = takes(time);
  const mic = microphone();
  mic.prepareToRecordAsync = async () => { throw new Error('busy'); };
  await assert.rejects(() => voiceTake(mic, 120_000, heard().on));
});

const NOW = { questions_total: 6, read_seconds: 30, answer_seconds: 120 };
const asked = (index, state = 'ASKED') => ({ index, prompt: `Question ${index}`, state });
const refusal = (code) => Object.assign(new Error(code), { code });

async function openRun({ questions = [asked(0)], server = {}, ready = true, start } = {}) {
  const time = clock();
  const log = [];
  const phone = { deleted: [], started: 0, discarded: 0, awake: false, over: 0 };
  const options = {
    interview: { id: 'i', ...NOW, questions },
    ready,
    async take(wholeMs, on) {
      if (start) await start();
      phone.started += 1;
      phone.wholeMs = wholeMs;
      phone.on = on;
      return { finish: () => on.done(`file:///${phone.started}.mp4`, time.performance.now() - phone.began), discard: () => { phone.discarded += 1; } };
    },
    onOver: () => { phone.over += 1; },
  };
  let rows = questions;
  let hook;
  const app = mount(() => hook(options));
  hook = load('hooks/useAiInterviewRun.ts', {
    react: app.React,
    'react-native': { AppState: { addEventListener: (_, cb) => { phone.goes = cb; return { remove() {} }; } } },
    'expo-router': { useFocusEffect: (cb) => { phone.focus = cb; } },
    'expo-audio': { setAudioModeAsync: async () => {} },
    'expo-keep-awake': { activateKeepAwakeAsync: async () => { phone.awake = true; }, deactivateKeepAwake: async () => { phone.awake = false; } },
    '@/utils/interviewRun': load('utils/interviewRun.ts', {}, time),
    '@/utils/interviewTake': { deleteRecording: (uri) => phone.deleted.push(uri) },
    '@/services/api/aiInterviews': {
      beginAnswer: async (_, index) => { log.push(`begin ${index}`); phone.began = time.performance.now(); },
      endAnswer: async (_, index) => { log.push(`recorded ${index}`); },
      nextQuestion: async () => { rows = [...rows, asked(rows.length)]; log.push(`next ${rows.length - 1}`); return { questions: rows }; },
      sendAnswer: async (_, { index, uri, durationMs }) => {
        log.push(`send ${index} ${uri}`);
        await server.send?.(index, durationMs);
        rows = rows.map((row) => (row.index === index ? asked(index, 'STORED') : row));
      },
      whyItFailed: (error) => load('utils/interviewWords.ts', {}).whyFailed({ data: { code: error?.code } }),
    },
  }, time).useAiInterviewRun;
  const pass = async (ms) => { app.draw(); await time.pass(ms); app.draw(); await settle(); app.draw(); };
  app.draw();
  await pass(0);
  return { app, log, phone, pass, options };
}

test('recording starts by itself when the reading time is up, and stops at two minutes', async () => {
  const { app, log, phone, pass } = await openRun();
  assert.equal(app.out.view.phase, 'reading');
  assert.equal(app.out.speaking, true);
  await pass(29_000);
  assert.equal(phone.started, 0);
  await pass(1_500);
  assert.equal(app.out.view.phase, 'answering');
  assert.equal(app.out.speaking, false);
  assert.equal(phone.wholeMs, 120_000);
  assert.deepEqual(log, ['begin 0']);
  await pass(120_000);
  assert.ok(log.includes('recorded 0') && log.includes('send 0 file:///1.mp4'), log.join(', '));
});

test('the next question comes without waiting for a slow upload', async () => {
  let arrived;
  const { app, log, pass } = await openRun({ server: { send: () => new Promise((done) => { arrived = done; }) } });
  await app.out.startNow();
  await pass(5_000);
  app.out.finish();
  await pass(9_000);
  assert.ok(log.includes('next 1'));
  assert.equal(app.out.view.question.index, 1);
  assert.deepEqual(plain(app.out.view.unsent), [0]);
  arrived();
  await pass(0);
  assert.deepEqual(plain(app.out.view.unsent), []);
});

test('an answer is kept through lost internet, and leaves the phone once it has arrived', async () => {
  let online = false;
  const { app, phone, pass } = await openRun({ server: { send: async () => { if (!online) throw new Error('offline'); } } });
  await app.out.startNow();
  await pass(5_000);
  app.out.finish();
  await pass(60_000);
  assert.deepEqual(plain(app.out.view.unsent), [0]);
  assert.equal(app.out.view.waiting, true);
  assert.deepEqual(phone.deleted, []);
  online = true;
  phone.goes('active');
  await pass(0);
  assert.deepEqual(plain(app.out.view.unsent), []);
  assert.deepEqual(phone.deleted, ['file:///1.mp4']);
});

test('a recording the server cannot use is deleted, and its question comes back', async () => {
  const { app, phone, pass } = await openRun({
    questions: [0, 1, 2, 3, 4].map((index) => asked(index, 'STORED')).concat(asked(5)),
    server: { send: async () => { throw refusal('answer_too_small'); } },
  });
  await app.out.startNow();
  await pass(5_000);
  app.out.finish();
  await pass(0);
  assert.equal(app.out.view.question.index, 5);
  assert.equal(app.out.view.redo, true);
  assert.deepEqual(phone.deleted, ['file:///1.mp4']);
});

test('leaving the app ends that answer, and the question is asked again with its full time', async () => {
  const { app, phone, pass } = await openRun();
  await app.out.startNow();
  await pass(60_000);
  phone.goes('inactive');
  await pass(0);
  assert.equal(phone.discarded, 0, 'a notification pulled down is not leaving');
  phone.goes('background');
  await pass(120_000);
  assert.equal(phone.discarded, 1);
  assert.equal(app.out.view.phase, 'reading');
  assert.equal(phone.started, 1, 'nothing is recorded while they are away');
  assert.match(app.out.notice, /You left/);
  phone.goes('active');
  await pass(29_000);
  assert.equal(phone.started, 1);
  await pass(1_500);
  assert.equal(phone.started, 2);
  assert.equal(app.out.notice, null);
});

test('another screen opening on top is the same as leaving', async () => {
  const { app, phone, pass } = await openRun();
  const leaves = phone.focus();
  await app.out.startNow();
  await pass(60_000);
  leaves();
  await pass(60_000);
  assert.equal(phone.discarded, 1);
  assert.equal(app.out.view.phase, 'reading');
  assert.equal(phone.started, 1);
  phone.focus();
  await pass(30_500);
  assert.equal(phone.started, 2);
});

test('leaving the app while recording is starting leaves nothing recording', async () => {
  let open;
  const { app, phone, pass } = await openRun({ start: () => new Promise((done) => { open = done; }) });
  const starting = app.out.startNow();
  await pass(0);
  assert.equal(app.out.speaking, false, 'the voice is quiet before the microphone opens');
  phone.goes('background');
  open();
  await starting;
  await pass(0);
  assert.equal(phone.discarded, 1);
  assert.equal(app.out.view.phase, 'reading');
});

test('a recording that stopped by itself is said, and the question comes back', async () => {
  const { app, phone, pass } = await openRun();
  await app.out.startNow();
  await pass(5_000);
  phone.on.failed();
  await pass(0);
  assert.equal(app.out.view.phase, 'reading');
  assert.match(app.out.notice, /stopped/);
});

test('a microphone that will not open can be tried again', async () => {
  let works = false;
  const { app, phone, pass } = await openRun({ start: async () => { if (!works) throw new Error('busy'); } });
  await app.out.startNow();
  await pass(0);
  assert.equal(app.out.view.phase, 'reading');
  assert.match(app.out.notice, /did not start/);
  works = true;
  await app.out.startNow();
  await pass(0);
  assert.equal(app.out.view.phase, 'answering');
  assert.equal(phone.started, 1);
});

test('reading waits for the camera, and pressing twice does not end an answer', async () => {
  const { app, phone, pass, options } = await openRun({ ready: false });
  await pass(60_000);
  assert.equal(phone.started, 0);
  assert.equal(app.out.leftMs, 30_000);
  options.ready = true;
  await pass(1_000);
  await app.out.startNow();
  await pass(500);
  assert.equal(app.out.canFinish, false);
  app.out.finish();
  await pass(0);
  assert.equal(app.out.view.phase, 'answering');
  await pass(2_000);
  assert.equal(app.out.canFinish, true);
});

test('the screen stays on until the interview is over, and it is said once', async () => {
  const { app, phone, pass } = await openRun({ questions: [0, 1, 2, 3, 4].map((index) => asked(index, 'STORED')).concat(asked(5)) });
  assert.equal(phone.awake, true);
  await app.out.startNow();
  await pass(5_000);
  app.out.finish();
  await pass(1_000);
  assert.equal(app.out.view.phase, 'sent');
  assert.equal(phone.over, 1);
  assert.equal(phone.awake, false);
});

test('closing the screen discards what is being recorded and what was never sent', async () => {
  const { app, phone, pass } = await openRun({ server: { send: async () => { throw new Error('offline'); } } });
  await app.out.startNow();
  await pass(5_000);
  app.out.finish();
  await pass(10_000);
  await app.out.startNow();
  await pass(5_000);
  app.close();
  await settle();
  assert.equal(phone.discarded, 1);
  assert.deepEqual(phone.deleted, ['file:///1.mp4']);
  assert.equal(phone.awake, false);
});

test('an answer that lands after the screen has closed is deleted, not left behind', async () => {
  const { app, phone, pass } = await openRun();
  await app.out.startNow();
  await pass(5_000);
  app.close();
  phone.on.done('file:///late.m4a', 5_000);
  await settle();
  assert.deepEqual(phone.deleted, ['file:///late.m4a']);
});
