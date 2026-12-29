// What a student reads when the server refuses their sign-in: the reason, and
// what to do about it (2026-12-24).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const messages = load('services/api/errorMessages.ts');
const { CONTACT_EMAIL } = load('utils/contact.ts');

/** What both screens stand on, over a server that refuses with this code. */
const refusing = (page, status, code) => {
  const refuse = async () => { throw new ApiError(status, code, messages.refusalMessage(code, '', status)); };
  return {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/context/AuthContext': { useAuthContext: () => ({ rememberCandidate() {} }) },
    '@/services/api/client': { ApiError },
    '@/services/api/errorMessages': messages,
    '@/services/api/auth': { signInWithEmail: refuse, signUpWithEmail: refuse },
    './SupportLink': supportLink(page),
  };
};
const opened = [];
/** The real address line, on a phone that only notes what it was asked to open. */
const supportLink = (page) => load('screens/auth/SupportLink.tsx', {
  react: page.react,
  'react/jsx-runtime': page.jsx,
  'react-native': new Proxy({}, { get: (_, name) => (name === 'Linking' ? { openURL: async (url) => { opened.push(url); } } : reactNative[name]) }),
  '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  '@/utils/contact': load('utils/contact.ts'),
});

/** The real sign-in screen. */
async function refusedWith(status, code) {
  const page = screen(() => view.LoginScreen({ initialEmail: 'asha@example.com' }));
  const view = load('screens/auth/LoginScreen.tsx', refusing(page, status, code));
  await page.settle();
  page.all().find((node) => node.props.secureTextEntry).props.onChangeText('Kavya2026');
  await page.settle();
  await page.press('Sign In');
  return page;
}

test('an email that belongs to a business account says so, and asks for another', async () => {
  const page = await refusedWith(403, 'account_contact_in_use');
  assert.ok(page.shows('This email is already used for an employer or college account. Use a different email for your candidate account.'), page.text());
});

test('an unconfirmed email and a busy sign-in service have their own words', async () => {
  for (const [status, code] of [[403, 'account_email_unverified'], [503, 'sign_in_unavailable']]) {
    const said = messages.codeErrorMessage(code);
    assert.ok(said, `${code} has a sentence`);
    const page = await refusedWith(status, code);
    assert.ok(page.shows(said), page.text());
  }
});

test('a refusal that sends the person to Support shows where to write, and only that one does', async () => {
  for (const [status, code] of [[403, 'account_email_unverified'], [403, 'account_inactive']]) {
    const page = await refusedWith(status, code);
    assert.ok(page.shows(messages.codeErrorMessage(code)), page.text());
    assert.ok(page.shows(CONTACT_EMAIL), code);
    opened.length = 0;
    await page.press(CONTACT_EMAIL);
    assert.match(opened[0], new RegExp(`^mailto:${CONTACT_EMAIL}(\\?|$)`));
  }
  const wrong = await refusedWith(401, 'unauthenticated');
  assert.ok(wrong.shows('Invalid credentials'));
  assert.ok(!wrong.shows(CONTACT_EMAIL));
});

test('signing up: an email of a business account is not told to sign in, one of a student is', async () => {
  const answers = {};
  for (const [status, code] of [[403, 'account_contact_in_use'], [409, 'account_contact_in_use'], [409, 'profile_changed']]) {
    const page = screen(() => view.SignUpScreen({
      initialFullName: 'Asha Rao', initialEmail: 'asha@example.com', initialPhone: '+919876543210',
      initialCity: 'Pune', initialWorkStatus: 'FRESHER',
    }));
    const view = load('screens/auth/SignUpScreen.tsx', {
      ...refusing(page, status, code),
      'expo-router': { useLocalSearchParams: () => ({}) },
      '@/services/api/referrals': { readInvite: async () => undefined, beginInvite: async () => {} },
      '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    });
    await page.settle();
    for (const field of page.all().filter((node) => node.props.secureTextEntry)) field.props.onChangeText('Kavya2026');
    await page.settle();
    page.all().find((node) => node.props.accessibilityRole === 'checkbox').props.onPress();
    await page.settle();
    await page.press('Create Account');
    answers[`${status} ${code}`] = page.text();
  }
  assert.match(answers['403 account_contact_in_use'], /This email is already used for an employer or college account\. Use a different email for your candidate account\./);
  assert.match(answers['409 account_contact_in_use'], /An account with this email already exists\. Please sign in instead\./);
  assert.ok(answers['409 profile_changed'].includes(messages.codeErrorMessage('profile_changed')), 'only a taken email is told to sign in');
});
