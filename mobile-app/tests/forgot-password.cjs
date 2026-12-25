/* global __dirname */
// The forgotten-password screen takes the password sign-up takes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

/** The screen with its code sent, ready for a new password. */
async function reset(everyDeviceOut = true, refusal) {
  const sent = [];
  const page = screen(() => view.ForgotPasswordScreen({ initialEmail: 'asha@example.com' }));
  const view = load('screens/auth/ForgotPasswordScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/api/client': { ApiError: class extends Error {} },
    '@/services/api/auth': {
      forgotPassword: async () => true,
      confirmForgotPassword: async (...given) => { sent.push(given); if (refusal) throw new Error(refusal); return everyDeviceOut; },
    },
    './SupportLink': load('screens/auth/SupportLink.tsx', {
      react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
      '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
      '@/utils/contact': load('utils/contact.ts'),
    }),
  });
  await page.settle();
  await page.press('Send Reset Code');
  const box = (label) => page.all().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);
  const submit = async (password) => {
    box('Verification Code').props.onChangeText('123456');
    box('New Password').props.onChangeText(password);
    box('Confirm New Password').props.onChangeText(password);
    await page.settle();
    await page.press('Reset Password');
  };
  return { page, sent, submit, box };
}

test('a password with no symbol resets the account, as it opens one', async () => {
  const { page, sent, submit } = await reset();
  assert.match(page.text(), /at least 8 characters with uppercase, lowercase,? and a number\. Symbols are optional/i);
  await submit('Monsoon2026');
  assert.deepEqual(sent, [['asha@example.com', '123456', 'Monsoon2026']]);
  assert.ok(page.shows('Password Reset!'));
});

test('what sign-up refuses is refused here, in the same words, and stays in the box', async () => {
  const signUp = fs.readFileSync(path.join(__dirname, '../screens/auth/SignUpScreen.tsx'), 'utf8');
  const { page, sent, submit, box } = await reset();
  for (const [password, words] of [
    ['Rain2026'.slice(0, 7), 'Password must be at least 8 characters long.'],
    ['monsoon2026', 'Password must include uppercase, lowercase and a number. Symbols are optional.'],
    ['MONSOON2026', 'Password must include uppercase, lowercase and a number. Symbols are optional.'],
    ['Monsoon-season', 'Password must include uppercase, lowercase and a number. Symbols are optional.'],
  ]) {
    await submit(password);
    assert.ok(page.shows(words), password);
    assert.ok(signUp.includes(`'${words}'`), words);
    assert.equal(box('New Password').props.value, password);
  }
  assert.deepEqual(sent, []);
});

test('a reset that only Support can help with shows where to write', async () => {
  const { CONTACT_EMAIL } = load('utils/contact.ts');
  for (const [refusal, shown] of [
    ['The password for this account cannot be reset right now. Please contact Support.', true],
    ['Invalid verification code. Please check your email and try again.', false],
  ]) {
    const { page, submit } = await reset(true, refusal);
    assert.ok(!page.shows(CONTACT_EMAIL));
    await submit('Monsoon2026');
    assert.ok(page.shows(refusal));
    assert.equal(page.shows(CONTACT_EMAIL), shown);
  }
});

test('the last page says where the other devices stand', async () => {
  const out = await reset();
  await out.submit('Monsoon2026');
  assert.match(out.page.text(), /other devices will be signed out within an hour/i);

  const stay = await reset(false);
  await stay.submit('Monsoon2026');
  assert.match(stay.page.text(), /password has been reset.*could not sign out your other devices.*change your password/i);
});
