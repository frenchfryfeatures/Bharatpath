// A new student whose CV could not be read was stuck (2026-12-24): "Retry" on a
// file nobody can open, Back to the form that creates an account, which they
// already had, and the same file again each time the app was opened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// The reader waits between steps so that they can be seen. Nobody is looking.
global.setTimeout = (run, _ms, ...given) => setImmediate(run, ...given);
console.warn = () => {};

const { ApiError, LOCKED, EMAIL, MEMBER, newPhone, openApp } = require('./support/sign-up.cjs');
const PASTED = 'Meena Kulkarni, Pune. B.Com, Savitribai Phule Pune University, 2024. Tally, GST, Excel.';

// The page that shows what was read, before it is approved.
const checks = (app) => app.find('CheckDetailsScreen');
const reading = (app) => app.page.shows('Reading your resume');

/** A signed-in student who chose `name` on "Your resume". */
async function upload(name, phone = newPhone()) {
  phone.signIn();
  const app = await openApp(phone, phone.server.onboarding.next_step === 'HOME' ? { step: 'resume' } : {});
  phone.choose(name);
  await app.tells('ResumeUploadRequiredScreen', 'onUpload');
  phone.first = await phone.kept();
  return { phone, app };
}

test('a CV that cannot be read: another file is kept as the first one was, and read', async () => {
  const { phone, app } = await upload('locked.pdf');
  assert.ok(app.page.shows(LOCKED), app.page.text());
  // Nothing was saved, and "parsing" is our word for it.
  assert.ok(app.page.shows('We could not read your resume'), app.page.text());
  assert.doesNotMatch(app.page.text(), /saved to your profile|pars(e|ing)/i);
  const { file, ...owner } = phone.first;
  assert.equal(file.fileName, 'locked.pdf');
  assert.deepEqual(owner, { email: EMAIL }, 'the file is its owner\'s');

  phone.choose('marks.pdf');
  await app.page.press('Try another file');
  assert.deepEqual(phone.server.read, ['locked.pdf', 'marks.pdf']);
  const second = await phone.kept();
  assert.equal(second.file.fileName, 'marks.pdf');
  assert.ok(second.versionId, 'and the reading of it is remembered');
  assert.equal(second.email, EMAIL);
  assert.equal(phone.copies(), 1, 'the unreadable copy is gone from the phone');

  await app.page.press('Review what we found');
  assert.ok(checks(app), app.page.text());
  assert.deepEqual(phone.server.opened, [second.versionId]);
  assert.deepEqual([await phone.kept(), phone.copies()], [null, 0], 'the server has it now');
});

test('a CV that cannot be read: its text can be pasted instead', async () => {
  const { phone, app } = await upload('locked.pdf');
  await app.page.press('Paste text instead');
  assert.equal(app.find('PasteTextModal').props.visible, true);
  await app.tells('PasteTextModal', 'onSubmit', PASTED);
  assert.equal(app.find('PasteTextModal').props.visible, false);
  assert.deepEqual(phone.server.read, ['locked.pdf', PASTED]);
  assert.equal(await phone.kept(), null, 'the file they gave up on does not come back');

  await app.page.press('Review what we found');
  assert.ok(checks(app), app.page.text());
});

for (const [what, leave] of [
  ['going on without a CV', (app) => app.page.press('Go on without a CV')],
  ['going back', (app) => app.back()],
]) {
  test(`a CV that cannot be read: ${what} opens "Your resume", and the file does not come back`, async () => {
    const { phone, app } = await upload('locked.pdf');
    await leave(app);
    assert.ok(app.find('ResumeUploadRequiredScreen'), app.page.text());
    assert.deepEqual([await phone.kept(), phone.copies()], [null, 0]);

    const reopened = await openApp(phone);
    assert.ok(reopened.find('ResumeUploadRequiredScreen'), reopened.page.text());
    assert.deepEqual(phone.server.read, ['locked.pdf'], 'nobody tries to read it again');
  });
}

test('a CV that cannot be read is still there to be dealt with after the app was closed', async () => {
  const { phone } = await upload('locked.pdf');
  const reopened = await openApp(phone);
  assert.ok(reopened.page.shows(LOCKED));
  phone.choose('marks.pdf');
  await reopened.page.press('Try another file');
  assert.equal((await phone.kept()).email, EMAIL);
  assert.ok(reopened.page.shows('Review what we found'));
});

test('a CV that is being read, or was read, looks as it did', async () => {
  for (const slow of [true, false]) {
    const phone = newPhone();
    phone.server.slow = slow;
    phone.choose('marks.pdf');
    const { app } = await upload('marks.pdf', phone);
    assert.ok(reading(app));
    assert.equal(app.page.shows('Review what we found'), !slow);
    assert.doesNotMatch(app.page.text(), /without a CV|another file|Paste text/);
  }
});

test('one that was read before the app was closed is checked, not read again', async () => {
  const { phone } = await upload('marks.pdf');
  const reopened = await openApp(phone);
  assert.ok(checks(reopened), reopened.page.text());
  assert.deepEqual([phone.server.read, await phone.kept()], [['marks.pdf'], null]);
});

test('a member with no resume adds one from Home, checks it and is back Home', async () => {
  const { phone, app } = await upload('marks.pdf', newPhone({ ...MEMBER, resume_state: 'NONE' }));
  await app.page.press('Review what we found');
  assert.ok(checks(app), app.page.text());
  assert.deepEqual(phone.went, []);
});

/** The real sign-up form. */
async function signUpForm() {
  const page = screen(() => view.SignUpScreen({ onSubmit: (data, unconfirmed) => sent.push([data, unconfirmed]) }));
  const sent = [];
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative };
  shared['@/theme/tokens'] = load('theme/tokens.ts', shared);
  const view = load('screens/auth/SignUpScreen.tsx', {
    ...shared,
    'expo-router': { useLocalSearchParams: () => ({}) },
    '@/services/api/referrals': { readInvite: async () => undefined, beginInvite: async () => undefined },
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/context/AuthContext': { useAuthContext: () => ({ rememberCandidate() {} }) },
    '@/services/api/client': { ApiError },
    '@/services/api/auth': { signUpWithEmail: async () => ({ unconfirmed: true }) },
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/utils/fullName': load('utils/fullName.ts'),
  });
  await page.settle();
  const box = (label) => page.all().find((node) => node.props.accessibilityLabel === label);
  return { page, sent, box };
}

test('the sign-up form asks for a name, an email, a phone and a password, and nothing else', async () => {
  const { page, sent, box } = await signUpForm();
  assert.doesNotMatch(page.text(), /city|fresher|experienced|upload|PDF|step \d of/i);
  // The resume is asked for once there is an account to save it to.
  assert.ok(!page.all().some((node) => node.type === 'IndianCityDropdown'));
  assert.equal(box('College referral code'), undefined, 'codes are behind their question');
  await page.press('Have a code?');
  assert.ok(box('Friend’s referral code'));
  box('Friend’s referral code').props.onChangeText('BP-1');
  await page.settle();
  box('Friend’s referral code').props.onChangeText('');
  await page.settle();
  assert.ok(box('Friend’s referral code'), 'clearing a code does not take its box away');
  for (const [label, value] of [
    ['Full Name', 'Meena Kulkarni'], ['Email Address', ' Meena@Example.test '], ['Password', 'Secret123'],
    ['Confirm Password', 'Secret123'], ['College referral code', 'pune24'],
  ]) { box(label).props.onChangeText(value); await page.settle(); }
  page.all().find((node) => node.type === 'PhoneNumberInput').props.onChange('+919820011223');
  await page.settle();
  await page.press('Create Account');
  assert.deepEqual(sent, [[{ fullName: 'Meena Kulkarni', email: 'meena@example.test', phone: '+919820011223', password: 'Secret123', referralCode: 'PUNE24' }, true]]);
});

test('under the button come the way to sign in and then the sentence about the terms', async () => {
  // Above the button until 2026-12-28, when the user moved it.
  const { page } = await signUpForm();
  const words = page.text();
  assert.ok(words.indexOf('Create Account') < words.indexOf('Already have an account'));
  assert.ok(words.indexOf('Already have an account') < words.indexOf('By creating an account'));
});
