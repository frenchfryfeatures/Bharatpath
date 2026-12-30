// The app's resume screens answer the same questions the website's do: which
// resume is current, when the draft reminder shows, what the score button says
// while the wait between scores runs, how an older resume is brought back, and
// Refill really refilling.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relative, dependencies = {}) {
  const filename = path.resolve(__dirname, '..', relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.require = (name) => dependencies[name] ?? require(name);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

const NOW = new Date('2026-12-11T10:35:00Z');
const waiting = { interval_days: 15, last_confirmed_at: '2026-12-05T10:35:00Z', next_scoring_at: '2026-12-20T10:35:00Z', can_confirm_now: false };
const open = { interval_days: 15, last_confirmed_at: null, next_scoring_at: null, can_confirm_now: true };

test('the current resume is the one the server says is current', () => {
  const { pickCurrentVersion } = load('services/profile/resumeStatus.ts');
  // After a builder push two versions can be confirmed and not superseded.
  assert.equal(pickCurrentVersion([
    { resume_version_id: 'other', confirmed: true, superseded: false, current: false },
    { resume_version_id: 'scored', confirmed: true, superseded: false, current: true },
  ]).resume_version_id, 'scored');
  // Nothing scored yet: the newest.
  assert.equal(pickCurrentVersion([{ resume_version_id: 'newest' }, { resume_version_id: 'older' }]).resume_version_id, 'newest');
  assert.equal(pickCurrentVersion([]), undefined);
});

test('the draft reminder shows only for a saved draft that is not on the profile yet', () => {
  const { hasDraftWaiting } = load('services/profile/resumeStatus.ts');
  assert.equal(hasDraftWaiting({ saved: true, pushed_is_current: false }), true);
  // With nothing saved the server still sends a draft filled from the CV.
  assert.equal(hasDraftWaiting({ saved: false, pushed_is_current: false }), false);
  assert.equal(hasDraftWaiting({ saved: true, pushed_is_current: true }), false);
  assert.equal(hasDraftWaiting(null), false);
});

test('the wait between scores is read from the scoring window', () => {
  const { scoringState } = load('services/profile/resumeStatus.ts');
  assert.deepEqual(scoringState(waiting), { known: true, cooldown: true, nextScoringAt: '2026-12-20T10:35:00Z' });
  assert.deepEqual(scoringState(open), { known: true, cooldown: false, nextScoringAt: null });
  // An interval of nought means there is no wait at all.
  assert.equal(scoringState({ ...waiting, interval_days: 0 }).cooldown, false);
  assert.deepEqual(scoringState(null), { known: false, cooldown: false, nextScoringAt: null });
});

test('times are shown in India time, whatever the phone is set to', () => {
  const { formatIst, formatWhen, availabilityLabel } = load('services/profile/resumeStatus.ts');
  assert.equal(formatIst('2026-12-20T10:35:00Z'), '20 Dec 2026, 4:05 pm IST');
  assert.equal(formatWhen('2026-12-20T10:35:00Z'), '20 Dec 2026, 4:05 pm');
  assert.equal(formatWhen(''), '');
  assert.equal(formatIst('2026-12-31T20:00:00Z'), '1 Jan 2027, 1:30 am IST');
  assert.equal(formatIst('not a date'), 'not a date');
  assert.equal(availabilityLabel('2026-12-20T10:35:00Z', NOW), '20 Dec 2026, 4:05 pm IST (in 9 days)');
  assert.equal(availabilityLabel('2026-12-12T09:00:00Z', NOW), '12 Dec 2026, 2:30 pm IST (in 1 day)');
  assert.equal(availabilityLabel('2026-12-11T10:00:00Z', NOW), '11 Dec 2026, 3:30 pm IST (today)');
});

test('the main button says why it cannot update the score', () => {
  const { scoringState, confirmButton } = load('services/profile/resumeStatus.ts');
  assert.deepEqual(confirmButton(scoringState(null), true), { label: 'Checking Bharatpath Score availability', disabled: true });
  assert.deepEqual(confirmButton(scoringState(waiting), true), { label: 'Bharatpath Score update unavailable', disabled: true });
  assert.deepEqual(confirmButton(scoringState(open), true), { label: 'Update Bharatpath Score', disabled: false });
  assert.deepEqual(confirmButton(scoringState(open), false), { label: 'Already confirmed', disabled: true });
});

test('the notices match the website, word for word', () => {
  const { scoringState, reviewScoreNotice, builderScoreNotice, currentScoreText } = load('services/profile/resumeStatus.ts');
  assert.equal(reviewScoreNotice(scoringState(null), false, NOW), 'Checking whether this resume can update your Bharatpath Score. You can still save your resume.');
  assert.equal(reviewScoreNotice(scoringState(null), true, NOW), 'We could not check Bharatpath Score availability. You can save your resume, but its Bharatpath Score will not be updated.');
  assert.equal(reviewScoreNotice(scoringState(waiting), false, NOW), 'Your next resume can be scored on 20 Dec 2026, 4:05 pm IST (in 9 days).');
  assert.equal(reviewScoreNotice(scoringState(open), false, NOW), undefined);

  assert.equal(builderScoreNotice(scoringState(null), NOW), 'Bharatpath Score availability is checked when you apply this resume.');
  assert.equal(builderScoreNotice(scoringState(waiting), NOW), 'You can apply this resume on 20 Dec 2026, 4:05 pm IST (in 9 days).');
  assert.equal(builderScoreNotice(scoringState(open), NOW), undefined);

  assert.equal(currentScoreText(open, NOW), 'Your Bharatpath Score is calculated from this resume. You can refresh it now by confirming an updated resume.');
  assert.equal(currentScoreText(waiting, NOW), 'Your Bharatpath Score is calculated from this resume. You can refresh it again on 20 Dec 2026, 4:05 pm IST (9 days remaining).');
  assert.equal(currentScoreText({ ...waiting, next_scoring_at: '2026-12-12T12:35:00Z' }, NOW), 'Your Bharatpath Score is calculated from this resume. You can refresh it again on 12 Dec 2026, 6:05 pm IST (1 day and 2 hours remaining).');
  assert.equal(currentScoreText(null, NOW), undefined);
});

test('the time left is never written as "24 hours" or "1 hours"', () => {
  const { currentScoreText } = load('services/profile/resumeStatus.ts');
  const left = (nextScoringAt) => /\(([^()]*)\)\.$/.exec(currentScoreText({ ...waiting, next_scoring_at: nextScoringAt }, NOW))[1];
  // Ten minutes short of 15 days used to read "14 days and 24 hours remaining".
  assert.equal(left('2026-12-26T10:25:00Z'), '15 days remaining');
  assert.equal(left('2026-12-12T10:25:00Z'), '1 day remaining');
  assert.equal(left('2026-12-11T10:45:00Z'), '1 hour remaining');
  assert.equal(left('2026-12-11T10:35:00Z'), '1 hour remaining');
});

test('an older resume is brought back as a new copy', () => {
  const { restoreRequest } = load('services/profile/resumeStatus.ts');
  const document = { full_name: 'Priya' };
  assert.deepEqual(restoreRequest({ source: 'BUILDER', parsed: {} }, document), { document });
  assert.deepEqual(restoreRequest({ source: 'UPLOAD', parsed: {} }, document), { edit: { structured_resume: document } });
  assert.deepEqual(restoreRequest({ source: 'UPLOAD', parsed: { raw_text: 'Priya Sharma, analyst' } }, null), { edit: { text: 'Priya Sharma, analyst' } });
  assert.equal(restoreRequest({ source: 'UPLOAD', parsed: {} }, null), null);
});

test('an older resume can be saved while the score has to wait, scored before or not', () => {
  const { scoringState, restoreActions } = load('services/profile/resumeStatus.ts');
  // The banner says "Save this resume", so the button is there for any older resume.
  assert.deepEqual(restoreActions(true, true, null, scoringState(waiting)), { needsCopy: true, saveOnly: true });
  assert.deepEqual(restoreActions(true, false, null, scoringState(waiting)), { needsCopy: false, saveOnly: true });
  assert.deepEqual(restoreActions(true, false, null, scoringState(null)), { needsCopy: false, saveOnly: true });
  // With the score open, the main button saves and scores in one go. One scored
  // before comes back as a copy; one never scored is confirmed as it is, so the
  // text it was read from is what gets scored.
  assert.deepEqual(restoreActions(true, true, null, scoringState(open)), { needsCopy: true, saveOnly: false });
  assert.deepEqual(restoreActions(true, false, null, scoringState(open)), { needsCopy: false, saveOnly: false });
  // Saved already, or not looking at an older resume.
  assert.deepEqual(restoreActions(true, true, 'copy-1', scoringState(waiting)), { needsCopy: false, saveOnly: false });
  assert.deepEqual(restoreActions(false, true, null, scoringState(waiting)), { needsCopy: false, saveOnly: false });
});

test('a failed upload offers the same ways out as the website', () => {
  const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
  const screen = read('screens/onboarding/ParsingScreen.tsx');
  for (const label of ['Try another file', 'Paste text instead', 'Cancel and return to previous resume']) {
    assert.ok(screen.includes(label), `the upload screen offers "${label}"`);
  }
  // Wired from the resume page, and each new choice starts a fresh read.
  const route = read('app/resume-details.tsx');
  assert.match(route, /<ParsingScreen\s+key=\{parsingAttempt\}[\s\S]*?onTryAnother=[\s\S]*?onPasteInstead=[\s\S]*?onCancel=/);
  assert.match(route, /<PasteTextModal\s+visible=\{pasteOpen\}/);
});

test('resume history and the scoring window come from the server', async () => {
  const replies = {
    '/candidate/resume/files': [
      { resume_file_id: 'f2', filename: 'Priya.pdf', uploaded_at: '2026-12-10T08:00:00Z', latest_version_id: 'v2', current: true },
      { resume_file_id: 'f1', filename: null, uploaded_at: '2026-12-01T08:00:00Z', latest_version_id: null, current: false },
      null,
    ],
    '/candidate/resume/scoring-window': waiting,
  };
  const api = load('services/api/resume.ts', {
    'react-native': { Platform: { OS: 'web' } },
    'expo-file-system/legacy': {},
    'expo-sharing': {},
    '@/services/files/saveToDevice': {},
    './client': { apiRequest: async (url) => replies[url] },
    '@/utils/logger': { logger: { warn: () => {} } },
  });
  assert.deepEqual(await api.listResumeFiles(), [
    { resume_file_id: 'f2', name: 'Priya.pdf', uploaded_at: '2026-12-10T08:00:00Z', latest_version_id: 'v2', current: true },
    { resume_file_id: 'f1', name: 'Resume', uploaded_at: '2026-12-01T08:00:00Z', latest_version_id: null, current: false },
  ]);
  assert.deepEqual(await api.getResumeScoringWindow(), waiting);
});

test('language proficiency is picked from the same list as the website', () => {
  const model = load('screens/onboarding/resume-builder/model.ts', {
    '@/utils/resumeDate': load('utils/resumeDate.ts'),
    '@/utils/indianMobile': load('utils/indianMobile.ts'),
  });
  assert.equal(model.sections.languages.fields.find((field) => field.key === 'proficiency').kind, 'select');
  assert.deepEqual(model.proficiencyOptions(''), ['Native', 'Fluent', 'Advanced', 'Intermediate', 'Basic', 'Beginner']);
  // A level read from a CV that is not in the list stays choosable.
  assert.equal(model.proficiencyOptions('Working knowledge')[0], 'Working knowledge');
  // Cities are suggested wherever the website suggests them.
  assert.equal(model.sections.experience.fields.find((field) => field.key === 'location').kind, 'city');
  assert.equal(model.sections.education.fields.find((field) => field.key === 'location').kind, 'city');
});

test('Refill replaces what the builder was opened with, and nothing saves the old text back', async () => {
  // Enough of React to run the hook once: state and refs in slots, effects by hand.
  const slots = [];
  const effects = [];
  let cursor = 0;
  const react = {
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (value) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
    useRef: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback: (fn) => fn,
    useEffect: (fn) => { effects.push(fn); },
  };
  const { useResumeBuilderDraft } = load('screens/onboarding/resume-builder/useResumeBuilderDraft.ts', {
    react,
    'react-native': { AppState: { addEventListener: () => ({ remove: () => {} }) } },
    '@/components/feedback/AppToast': { AppToast: { error: () => {} } },
    '@/utils/indianMobile': load('utils/indianMobile.ts'),
    '@/utils/quickResume': load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': load('utils/entryFields.ts') }),
    '@react-native-async-storage/async-storage': { default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
    '@/context/AuthContext': { useAuthContext: () => ({ session: { userId: 'candidate-1' } }) },
    '@/services/api/client': { getBaseUrl: () => 'test' },
    '@/services/api/resumeBuilder': { DEFAULT_RESUME_STYLE: { font: null, accent: null, show_photo: false } },
    '@/services/storage/resumeDraftQueue': load('services/storage/resumeDraftQueue.ts'),
  });
  let server = { full_name: 'Saved draft' };
  const api = {
    getResumeDraft: async () => ({ template_key: 'classic', content: server, saved: true, pushed_is_current: false }),
    getResumeTemplates: async () => ({ templates: [{ key: 'classic', name: 'Classic' }], version: '1' }),
    saveResumeDraft: async (_template, content) => { server = content; },
    resetResumeDraft: async () => { server = { full_name: 'Name from the CV' }; },
  };
  const builder = useResumeBuilderDraft(api, { full_name: 'What the screen was showing' });
  const cleanups = effects.map((effect) => effect());
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(builder.getLatest().content.full_name, 'What the screen was showing');

  await builder.refill();

  assert.equal(builder.getLatest().content.full_name, 'Name from the CV');
  await builder.flush();
  assert.equal(server.full_name, 'Name from the CV');
  cleanups.forEach((cleanup) => cleanup?.());
});
