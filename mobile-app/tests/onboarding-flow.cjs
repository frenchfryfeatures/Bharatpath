// Where a student goes next is the server's answer (2026-12-28), and one answer
// is followed everywhere: opening the app, signing up, the paywall, a tapped
// notification. Each place used to work it out again from "is the profile
// complete", and somebody who had never paid could open Home.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen } = require('./support/screen.cjs');
const { ApiError, LOST, EMAIL, NEW_STUDENT, TO_CHECK, TO_PAY, MEMBER, newPhone, openApp } = require('./support/sign-up.cjs');

global.setTimeout = (run, _ms, ...given) => setImmediate(run, ...given);
console.warn = () => {};

const signUp = load('services/profile/signUpProgress.ts');

test('the server says where each student goes', () => {
  assert.equal(signUp.stepFor(MEMBER), 'home');
  assert.equal(signUp.stepFor({ ...MEMBER, resume_state: 'NONE' }), 'home', 'paid, with no resume: Home asks for it');
  assert.equal(signUp.stepFor(TO_PAY), 'subscribe');
  assert.equal(signUp.stepFor(TO_CHECK), 'check-details');
  assert.equal(signUp.stepFor(NEW_STUDENT), 'your-resume');
  assert.equal(signUp.stepFor({ ...NEW_STUDENT, quick_step: 3 }), 'quick', 'they stopped half way through');
  // What a member's "Add your resume" and "Check your resume" open.
  assert.equal(signUp.resumeStep({ ...MEMBER, resume_state: 'NONE' }), 'your-resume');
  assert.equal(signUp.resumeStep({ ...MEMBER, resume_state: 'NONE', quick_step: 2 }), 'quick');
  assert.equal(signUp.resumeStep({ ...MEMBER, resume_state: 'WAITING' }), 'check-details');
});

for (const [who, answer, where] of [
  ['starting out', NEW_STUDENT, 'ResumeUploadRequiredScreen'],
  ['who approved a resume and has not paid', TO_PAY, 'SubscribeScreen'],
]) {
  test(`opening the app: a student ${who} carries on from there`, async () => {
    const app = await openApp(newPhone(answer).signIn());
    assert.ok(app.find(where), app.page.text());
  });
}

test('opening the app: a member goes home, whatever their resume is', async () => {
  for (const resume_state of ['NONE', 'WAITING', 'SAVED']) {
    const phone = newPhone({ ...MEMBER, resume_state }).signIn();
    await openApp(phone);
    assert.deepEqual(phone.went, ['/home'], resume_state);
  }
});

test('Home can send a member to their resume, and approving it goes back Home', async () => {
  const phone = newPhone({ ...MEMBER, resume_state: 'NONE' }).signIn();
  const app = await openApp(phone, { step: 'resume' });
  assert.ok(app.find('ResumeUploadRequiredScreen'), app.page.text());
  assert.deepEqual(phone.went, []);
  await app.tells('ResumeUploadRequiredScreen', 'onBack');
  assert.deepEqual(phone.went, ['/home'], 'Back is Home');

  const saved = newPhone(MEMBER).signIn();
  await openApp(saved, { step: 'resume' });
  assert.deepEqual(saved.went, ['/home'], 'nothing to do there once one is saved');
});

test('a check that failed moves nobody, and can be tried again', async () => {
  const phone = newPhone(TO_PAY).signIn();
  phone.server.failure = LOST;
  const app = await openApp(phone);
  assert.equal(phone.alerts.length, 1);
  assert.deepEqual(phone.alerts[0].buttons.map((button) => button.text), ['Try again', 'Log out']);
  for (const type of ['ResumeUploadRequiredScreen', 'SubscribeScreen', 'IntroScreen']) assert.equal(app.find(type), undefined, type);
  assert.deepEqual(phone.went, []);
  phone.server.failure = null;
  phone.alerts[0].buttons[0].onPress();
  await app.page.settle();
  assert.ok(app.find('SubscribeScreen'));
});

test('a login that has ended is asked to log in', async () => {
  const phone = newPhone(TO_PAY).signIn();
  phone.server.failure = new ApiError(401, 'unauthenticated', 'Your session has expired. Please sign in again.');
  const app = await openApp(phone);
  assert.ok(app.find('LoginScreen'), app.page.text());
  assert.equal(phone.alerts.length, 0);
});

test('paying opens Home with no other press, also when the score could not be asked for', async () => {
  for (const failure of [null, LOST]) {
    const phone = newPhone(TO_PAY).signIn();
    const app = await openApp(phone);
    phone.server.failure = failure;
    await app.tells('SubscribeScreen', 'onSubscribed');
    assert.equal(phone.server.finished, 1);
    assert.deepEqual(phone.went, ['/home']);
  }
});

test('the paywall is asked about each time it is shown', async () => {
  const phone = newPhone(TO_PAY).signIn();
  const app = await openApp(phone, { step: 'subscribe' });
  assert.ok(app.find('SubscribeScreen'));
  // A college gave them a seat while they were on another page.
  Object.assign(phone.server.onboarding, { next_step: 'HOME', has_access: true });
  await app.tells('SubscribeScreen', 'onBack');
  assert.equal(app.find('SubscribeScreen'), undefined, 'Back is the resume they approved');
  const again = await openApp(phone, { step: 'subscribe' });
  assert.equal(again.find('SubscribeScreen'), undefined);
  assert.deepEqual(phone.went, ['/home']);
});

/** The real check that stands in front of every page, at `pathname`. */
async function gateAt(pathname, { answer = TO_PAY, failure = null, session = { userId: 'u1', email: EMAIL } } = {}) {
  const went = [];
  const at = { pathname, session, asked: 0, answer, failure };
  const page = screen(() => view.OnboardingGate());
  const router = { replace: (to) => went.push(to) };
  const view = load('components/OnboardingGate.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'expo-router': { useRouter: () => router, usePathname: () => at.pathname },
    '@/context/AuthContext': { useAuthContext: () => ({ session: at.session, isLoading: false }) },
    '@/services/api/onboardingState': { getOnboardingState: async () => { at.asked += 1; if (at.failure) throw at.failure; return at.answer; } },
    '@/services/profile/signUpProgress': signUp,
    '@/utils/logger': { logger: { warn() {} } },
  });
  await page.settle();
  return { went, at, settle: page.settle };
}

test('nobody who has not paid gets past sign-up, by any link or notification', async () => {
  for (const path of ['/home', '/jobs', '/job-detail', '/courses', '/you', '/notifications', '/profile-details']) {
    assert.deepEqual((await gateAt(path)).went, ['/?step=continue'], path);
  }
  for (const answer of [NEW_STUDENT, TO_CHECK]) assert.deepEqual((await gateAt('/jobs', { answer })).went, ['/?step=continue']);
});

test('these pages stay open to them: signing up, a college invitation, help, the policies, the plans', async () => {
  for (const path of ['/', '/college', '/support', '/privacy-policy', '/terms', '/subscription']) {
    const { went, at } = await gateAt(path);
    assert.deepEqual([went, at.asked], [[], 0], path);
  }
});

test('a member is asked about once, and a failed check moves nobody', async () => {
  const member = await gateAt('/home', { answer: MEMBER });
  member.at.pathname = '/jobs';
  await member.settle();
  assert.deepEqual([member.went, member.at.asked], [[], 1]);
  // Somebody else signs in on the same phone.
  Object.assign(member.at, { session: { userId: 'u2', email: 'ravi@example.test' }, answer: TO_PAY });
  await member.settle();
  assert.deepEqual(member.went, ['/?step=continue']);

  const lost = await gateAt('/home', { failure: LOST });
  assert.deepEqual(lost.went, []);
  // It is asked again on the next page.
  Object.assign(lost.at, { failure: null, pathname: '/jobs' });
  await lost.settle();
  assert.deepEqual(lost.went, ['/?step=continue']);

  assert.equal((await gateAt('/home', { session: null })).at.asked, 0, 'nobody is signed in');
});
