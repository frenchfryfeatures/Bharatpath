// The live checks and the photo timer of a video interview (2026-12-23) exist twice, here and
// on the student website. The two must stay the same file: a rule changed in one place only
// would show a student a different interview on their phone than on their laptop.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const APP = path.join(__dirname, '../utils');
const WEB = path.join(__dirname, '../../frontend/features/student/interview');
const WEB_EMPLOYER = path.join(__dirname, '../../frontend/features/student/ai-interviews');
// Each side names its files its own way, so the one import between them differs.
const read = (file) => fs.readFileSync(file, 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/'\.\/(cameraChecks|camera-checks)'/g, "'./checks'");

for (const [app, web] of [['interviewPrivacy.ts', 'privacy.ts'], ['cameraChecks.ts', 'camera-checks.ts'], ['photoLoop.ts', 'photo-loop.ts'], ['interviewLanguages.ts', 'languages.ts']]) {
  test(`the web and app copies of ${app} are the same`, () => {
    assert.equal(read(path.join(APP, app)), read(path.join(WEB, web)));
  });
}

// An employer's interview (2026-12-24): one rule for never losing an answer, and one
// set of words, whichever device it is taken on.
for (const [app, web] of [['interviewRun.ts', 'interview-run.ts'], ['interviewWords.ts', 'interview-words.ts']]) {
  test(`the web and app copies of ${app} are the same`, () => {
    assert.equal(read(path.join(APP, app)), read(path.join(WEB_EMPLOYER, web)));
  });
}

test('the languages offered are the ones the server takes', () => {
  const server = read(path.join(__dirname, '../../backend/app/modules/interview/domain.py'));
  const [, listed] = /INTERVIEW_LANGUAGES: Final = \(([^)]+)\)/.exec(server);
  const codes = [...read(path.join(APP, 'interviewLanguages.ts')).matchAll(/code: '([^']+)'/g)].map(([, code]) => code);
  assert.deepEqual(codes, [...listed.matchAll(/"([^"]+)"/g)].map(([, code]) => code));
});

test('the wording named here is the wording the server saves', () => {
  const server = read(path.join(__dirname, '../../backend/app/modules/interview/service.py'));
  const words = read(path.join(APP, 'interviewPrivacy.ts'));
  const named = [...words.matchAll(/(AUDIO_PRIVACY|VIDEO_PRIVACY|SCORE_NOTICE): '([^']+)'/g)];
  assert.equal(named.length, 3);
  for (const [, kind, version] of named) assert.ok(server.includes(`"${kind}": "${version}"`), kind);
});

// The client, 2026-12-24: a student is told they are recorded, never that photos
// or frames are taken, and that the camera recording is deleted.
test('the privacy page speaks of a recording, and says the camera recording is deleted', () => {
  const code = ts.transpileModule(read(path.join(APP, 'interviewPrivacy.ts')), { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const loaded = { exports: {} };
  new Function('exports', 'module', code.outputText)(loaded.exports, loaded);
  const { interviewPrivacy, privacySummary } = loaded.exports;
  const said = (video) => [...privacySummary(video), ...interviewPrivacy(video, 'help@example.test').flat()].join('\n');
  for (const video of [true, false]) assert.doesNotMatch(said(video), /frame|photo|image|picture|snapshot|every five/i);
  assert.match(said(true), /contact help@example\.test\./);
  assert.match(privacySummary(true).join(' '), /camera recording is deleted after processing/);
  // The answers' sound is kept for the student to replay, so nothing may say it is deleted.
  assert.match(said(true), /saved audio, transcripts and feedback appear in interview history/);
  assert.doesNotMatch(said(false), /deleted/);
});
