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

// ---- Signing up --------------------------------------------------------------

const TYPED = { fullName: 'Meena Kulkarni', email: EMAIL, phone: '+919820011223', password: 'Secret123' };

/** Up to the page that asks for the code sent to their email. */
async function signUpTo(phone, typed = TYPED) {
  const app = await openApp(phone);
  await app.tells('IntroScreen', 'onGetStarted');
  await app.tells('SignUpScreen', 'onSubmit', typed, true);
  assert.ok(app.find('EmailVerificationScreen'), app.page.text());
  return app;
}

test('signing up: the name and phone are saved, then "Your resume"', async () => {
  const phone = newPhone();
  const app = await signUpTo(phone);
  await app.tells('EmailVerificationScreen', 'onVerify', '123456');
  assert.equal(phone.server.name, 'Meena Kulkarni');
  assert.equal(phone.server.saves.length, 1);
  assert.equal(phone.server.saves[0].details.phone, '+919820011223');
  assert.equal(phone.server.saves[0].complete, false, 'signing up never says the profile is finished');
  assert.ok(app.find('ResumeUploadRequiredScreen'), app.page.text());
  await openApp(phone);
  assert.equal(phone.server.saves.length, 1, 'and nothing is saved twice');
});

test('signing up: a college code is asked about right after the account, before the resume', async () => {
  const phone = newPhone();
  const app = await signUpTo(phone, { ...TYPED, referralCode: 'PUNE24' });
  await app.tells('EmailVerificationScreen', 'onVerify', '123456');
  assert.equal(app.find('CollegeReferralConsentScreen').props.code, 'PUNE24');
  // Closed on that page, it is asked again: their college may be paying.
  const reopened = await openApp(phone);
  assert.equal(reopened.find('CollegeReferralConsentScreen').props.code, 'PUNE24');
  await reopened.tells('CollegeReferralConsentScreen', 'onDone');
  assert.ok(reopened.find('ResumeUploadRequiredScreen'), reopened.page.text());
  assert.ok((await openApp(phone)).find('ResumeUploadRequiredScreen'), 'agreed or skipped, once');
});

test('signing up: closing the app before the email code loses nothing', async () => {
  const phone = newPhone();
  await signUpTo(phone, { ...TYPED, referralCode: 'PUNE24' });
  const reopened = await openApp(phone);
  assert.equal(reopened.find('LoginScreen').props.initialEmail, EMAIL);
  await reopened.tells('LoginScreen', 'onSubmit', { session: { userId: 'u1', email: EMAIL }, profile: null });
  assert.deepEqual([phone.server.name, phone.server.saves[0].details.phone], ['Meena Kulkarni', '+919820011223']);
  assert.equal(reopened.find('CollegeReferralConsentScreen').props.code, 'PUNE24');
});

test('signing up: what one person typed never reaches the next person on that phone', async () => {
  const phone = newPhone();
  await signUpTo(phone, { ...TYPED, referralCode: 'PUNE24' });
  const reopened = await openApp(phone);
  await reopened.tells('LoginScreen', 'onSubmit', { session: { userId: 'u2', email: 'ravi@example.test' }, profile: null });
  assert.deepEqual([phone.server.name, phone.server.saves], [null, []]);
  assert.ok(reopened.find('ResumeUploadRequiredScreen'), reopened.page.text());
  assert.equal(await phone.storage.getSignUp(), null, 'and it is deleted');
});

test('signing up: a phone number that could not be saved is saved the next time', async () => {
  const phone = newPhone();
  const app = await signUpTo(phone);
  phone.server.failure = LOST;
  await app.tells('EmailVerificationScreen', 'onVerify', '123456');
  assert.equal(phone.alerts.length, 1);
  phone.server.failure = null;
  phone.server.saves.length = 0;
  phone.alerts[0].buttons[0].onPress();
  await app.page.settle();
  assert.equal(phone.server.saves[0].details.phone, '+919820011223');
  assert.ok(app.find('ResumeUploadRequiredScreen'), app.page.text());
});

test('logging in: a phone number the account already has is left alone', async () => {
  const phone = newPhone();
  phone.server.details = { phone: '+919999900000', current_city: 'Pune' };
  await signUpTo(phone);
  const reopened = await openApp(phone);
  await reopened.tells('LoginScreen', 'onSubmit', { session: { userId: 'u1', email: EMAIL }, profile: null });
  assert.deepEqual(phone.server.saves, []);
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
