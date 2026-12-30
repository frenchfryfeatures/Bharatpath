// What is left to do, on Home (2026-12-28): the card under the streak, the score
// that starts after paying, and its first reveal.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const MEMBER = { next_step: 'HOME', resume_state: 'SAVED', profile_percent: 72, score_due: false, missing_fields: [
  { key: 'gender', label: 'Gender', held_by: 'DETAILS' }, { key: 'course_type', label: 'Course type', held_by: 'DETAILS' }, { key: 'starting_year', label: 'Starting year', held_by: 'RESUME' },
] };
const PENDING = { kind: 'pending' };

/** The card and the hook behind it, on the phone of one member. */
async function home({ state = {}, score, missing = null, kept = {}, finish } = {}) {
  const server = { state: { ...MEMBER, ...state }, asked: 0, finished: 0, refreshed: 0 };
  const props = { score, missing };
  const went = [];
  const timers = [];
  const focused = new Set();
  const page = screen(() => {
    const setup = hook.useHomeSetup({ userId: 'u1', score: props.score, missingScore: props.missing, refreshScore: () => { server.refreshed += 1; }, openScore: () => went.push('/score') });
    return [page.jsx.jsx(card.CompleteProfileCard, { state: setup.state, onResume: () => went.push('/?step=resume'), onDetails: (field) => went.push(`/profile-details?field=${field}`) }), page.jsx.jsx('Pressable', { onPress: setup.pressScore, children: 'Score' })];
  });
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative };
  shared['@/theme/tokens'] = load('theme/tokens.ts', shared);
  shared['@/components/ui/MissingChips'] = load('components/ui/MissingChips.tsx', shared);
  const card = load('components/cards/CompleteProfileCard.tsx', shared);
  const storage = { getItem: async (key) => kept[key] ?? null, setItem: async (key, value) => { kept[key] = value; } };
  const hook = load('hooks/useHomeSetup.ts', {
    ...shared,
    'expo-router': { useRouter: () => router, useFocusEffect: (run) => page.react.useEffect(() => { focused.add(run); const stop = run(); return () => { focused.delete(run); stop?.(); }; }, [run]) },
    '@/services/storage/scoreReveal': load('services/storage/scoreReveal.ts', { '@react-native-async-storage/async-storage': { __esModule: true, default: storage } }),
    '@/services/api/onboardingState': {
      getOnboardingState: async () => { server.asked += 1; if (server.down) throw server.down; return server.state; },
      finishOnboarding: async () => { server.finished += 1; if (finish) throw finish; server.state = { ...server.state, score_due: false }; return server.state; },
    },
  });
  const router = { push: (to) => went.push(to) };
  const real = [global.setInterval, global.clearInterval];
  global.setInterval = (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer; };
  global.clearInterval = (timer) => { timers.splice(timers.indexOf(timer), 1); };
  test.after(() => { [global.setInterval, global.clearInterval] = real; });
  await page.settle();
  return { page, server, went, kept, timers, async comeBack() { [...focused].forEach((run) => run()); await page.settle(); }, async now(next) { Object.assign(props, next); page.render?.(); await page.settle(); } };
}

test('the card names what is left, says it is not the score, and opens the first of them', async () => {
  const { page, went } = await home();
  const words = page.text();
  for (const said of ['Complete your profile', '72%', '3 details left', 'Gender', 'Course type', 'Starting year', 'Not part of your Bharatpath Score.']) assert.ok(words.includes(said), words);
  const bar = page.all().find((node) => node.props.accessibilityRole === 'progressbar');
  assert.deepEqual(bar.props.accessibilityValue, { min: 0, max: 100, now: 72 });
  await page.press('Finish profile');
  assert.deepEqual(went, ['/profile-details?field=gender']);
});

test('each detail that is left opens the form at that detail', async () => {
  const { page, went } = await home();
  page.all().find((node) => node.props.accessibilityLabel === 'Add course type').props.onPress();
  assert.deepEqual(went, ['/profile-details?field=course_type']);
});

test('many left: the first three, and how many more', async () => {
  const more = [...MEMBER.missing_fields, { key: 'notice_period', label: 'Notice Period' }, { key: 'institution', label: 'University / Institute' }];
  const { page } = await home({ state: { missing_fields: more } });
  assert.match(page.text(), /5 details left/);
  assert.match(page.text(), /Gender.*Course type.*Starting year.*2 more/s);
  assert.doesNotMatch(page.text(), /Notice Period|University/);
  const one = await home({ state: { missing_fields: [more[0]] } });
  assert.match(one.page.text(), /1 detail left/);
  assert.match(one.page.text(), /Gender/);
  assert.doesNotMatch(one.page.text(), /more/);
});

test('nothing left, nothing shown; and nothing is made up when the server cannot be reached', async () => {
  const done = await home({ state: { profile_percent: 100, missing_fields: [] } });
  assert.doesNotMatch(done.page.text(), /profile|resume/i);
  const { page, server, comeBack } = await home();
  server.down = new Error('lost');
  await comeBack();
  assert.match(page.text(), /72%/, 'what was read before stays');
});

test('a member with no resume is asked for it first, even at 100%', async () => {
  for (const [resume_state, title] of [['NONE', 'Add your resume'], ['WAITING', 'Check your resume']]) {
    const { page, went } = await home({ state: { resume_state, profile_percent: 100, missing_fields: [] } });
    await page.press(title);
    assert.deepEqual(went, ['/?step=resume']);
    assert.doesNotMatch(page.text(), /Complete your profile/);
  }
});

test('they paid and the app closed: Home asks for the score once, and shows it when it is ready', async () => {
  const { page, server, kept, timers, comeBack, now, went } = await home({ state: { score_due: true }, missing: { kind: 'ask' } });
  assert.deepEqual([server.finished, server.refreshed], [1, 1]);
  await comeBack();
  assert.equal(server.finished, 1);
  await now({ missing: PENDING });
  assert.equal(timers.length, 1);
  timers[0].run();
  assert.equal(server.refreshed, 2);
  await now({ missing: null, score: 812 });
  assert.equal(timers.length, 0, 'it stops asking once there is a score');
  await page.press('Score');
  assert.deepEqual(went, ['/?step=score'], 'the first one is revealed');
  kept['@bharatpath:score_reveal:u1'] = 'seen';
  await comeBack();
  await page.press('Score');
  assert.deepEqual(went, ['/?step=score', '/score']);
});

test('asking for the score failed: it is asked for again the next time', async () => {
  const { server, comeBack, page } = await home({ state: { score_due: true }, finish: new Error('lost') });
  assert.equal(server.finished, 1);
  assert.match(page.text(), /72%/);
  await comeBack();
  assert.equal(server.finished, 2);
});

test('somebody who already had a score is not shown a reveal by an update', async () => {
  const { page, went, kept } = await home({ score: 790 });
  await page.press('Score');
  assert.deepEqual(went, ['/score']);
  assert.equal(kept['@bharatpath:score_reveal:u1'], 'seen');
  const offline = await home({ missing: { kind: 'unavailable' } });
  assert.deepEqual(offline.kept, {}, 'not being able to read it decides nothing');
});
