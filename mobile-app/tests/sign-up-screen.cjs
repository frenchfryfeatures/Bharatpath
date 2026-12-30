// "Create your account" as the user asked for it on 2026-12-28, and the strip
// React Native leaves under a form once Android's keyboard has closed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
async function open(signUpWithEmail) {
  const page = screen(() => view.SignUpScreen({}));
  const view = load('screens/auth/SignUpScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    'expo-router': { useLocalSearchParams: () => ({}) },
    '@/services/api/referrals': { readInvite: async () => undefined, beginInvite: async () => {} },
    '@/services/api/auth': { signUpWithEmail },
    '@/context/AuthContext': { useAuthContext: () => ({ rememberCandidate() {} }) },
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
  });
  await page.settle();
  const type = async (label, words) => { page.all().find((node) => node.props.accessibilityLabel === label).props.onChangeText(words); await page.settle(); };
  return { page, type };
}

test('it opens with a good word, and the password has no heading and no rules until it is typed', async () => {
  const { page, type } = await open();
  assert.ok(page.shows('Take your first step towards the career you want.'), page.text());
  assert.doesNotMatch(page.text(), /resume comes next|takes a minute|Account security|8\+ characters/i);
  assert.doesNotMatch(page.text(), /An uppercase letter/);
  await type('Password', 'secret');
  for (const rule of ['At least 8 characters', 'An uppercase letter', 'A lowercase letter', 'A number']) assert.ok(page.shows(rule), rule);
});

test('a password left empty still says what it needs', async () => {
  const { page, type } = await open();
  await type('Full Name', 'Meena Kulkarni');
  await type('Email Address', 'meena@example.test');
  page.all().find((node) => node.type === 'PhoneNumberInput').props.onChange('+919820011223');
  await page.settle();
  await page.press('Create Account');
  assert.ok(page.shows('Password must be at least 8 characters long.'), page.text());
});

test('the page ends just under its last line', async () => {
  const { page } = await open();
  const form = page.all().find((node) => node.type === 'ScrollView');
  assert.ok(flat(form.props.contentContainerStyle).paddingBottom <= 16);
  const last = page.all().filter((node) => node.type === 'Text').at(-1);
  assert.match(JSON.stringify(last.props.children), /Sign In/);
});

test('no account without the box: it starts empty, and says so when pressed past', async () => {
  const { page, type } = await open();
  const box = () => page.all().find((node) => node.props.accessibilityRole === 'checkbox');
  await type('Full Name', 'Meena Kulkarni');
  await type('Email Address', 'meena@example.test');
  page.all().find((node) => node.type === 'PhoneNumberInput').props.onChange('+919820011223');
  await page.settle();
  await type('Password', 'Secret123');
  await type('Confirm Password', 'Secret123');
  assert.equal(box().props.accessibilityState.checked, false);
  await page.press('Create Account');
  assert.ok(page.shows('Tick the box to create your account.'), page.text());
  box().props.onPress();
  await page.settle();
  assert.equal(box().props.accessibilityState.checked, true);
  assert.ok(!page.shows('Tick the box to create your account.'), page.text());
});

/** The frame around a form, on a phone whose keyboard the test opens and closes. */
async function frame(os) {
  const heard = {};
  const page = screen(() => view.KeyboardFrame({ style: { flex: 1 }, children: 'form' }));
  const native = new Proxy(reactNative, { get: (all, name) => ({
    Platform: { OS: os },
    Keyboard: { addListener: (event, run) => { heard[event] = run; return { remove: () => { delete heard[event]; } }; } },
  }[name] ?? all[name]) });
  const view = load('components/layout/KeyboardFrame.tsx', { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': native });
  await page.settle();
  const makesRoom = () => page.all().find((node) => node.type === 'KeyboardAvoidingView').props.enabled;
  return { page, heard, makesRoom, hear: async (event) => { heard[event]?.(); await page.settle(); } };
}

test('on Android a form makes room for the keyboard only while it is open', async () => {
  // React Native leaves a strip as tall as the status bar after the keyboard closes.
  const { page, makesRoom, hear } = await frame('android');
  assert.equal(page.all()[0].props.behavior, 'padding');
  assert.equal(makesRoom(), false);
  await hear('keyboardDidShow');
  assert.equal(makesRoom(), true);
  await hear('keyboardDidHide');
  assert.equal(makesRoom(), false);
});

test('an iPhone keeps React Native’s own timing', async () => {
  const { makesRoom, heard } = await frame('ios');
  assert.equal(makesRoom(), true);
  assert.deepEqual(heard, {});
});

test('every page of a new student’s way in uses that frame', () => {
  for (const file of ['auth/SignUpScreen', 'auth/EmailVerificationScreen', 'auth/LoginScreen', 'auth/ForgotPasswordScreen', 'onboarding/quick/QuickParts', 'subscription/SubscribeScreen']) {
    const words = fs.readFileSync(path.join(__dirname, `../screens/${file}.tsx`), 'utf8');
    assert.match(words, /<KeyboardFrame\b/, file);
    assert.doesNotMatch(words, /KeyboardAvoidingView/, file);
  }
});

test('the tick goes with the new account, to be recorded once it is signed in', async () => {
  const made = [];
  const { page, type } = await open(async (params) => { made.push(params); return { unconfirmed: true, email: params.email }; });
  await type('Full Name', 'Meena Kulkarni');
  await type('Email Address', 'meena@example.test');
  page.all().find((node) => node.type === 'PhoneNumberInput').props.onChange('+919820011223');
  await page.settle();
  await type('Password', 'Secret123');
  await type('Confirm Password', 'Secret123');
  page.all().find((node) => node.props.accessibilityRole === 'checkbox').props.onPress();
  await page.settle();
  await page.press('Create Account');
  assert.equal(made.length, 1, page.text());
  assert.equal(made[0].agreed, true);
});
