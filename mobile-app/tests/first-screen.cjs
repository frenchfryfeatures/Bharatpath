/* global __dirname */
// The first page a new student sees (2026-12-28): moving slides on top, the
// first with the same picture and words as before (their own rules are in
// welcome-slides.cjs), and a white panel below with one button, a way in for
// somebody who has an account, and what they agree to.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

async function open({ homeBar = 0, width = 360, height = 800 } = {}) {
  const went = [];
  const page = screen(() => view.IntroScreen({ onGetStarted: () => went.push('sign up'), onAlreadyHaveAccount: () => went.push('sign in') }));
  class Value { setValue() {} stopAnimation() {} interpolate() { return this; } }
  const native = new Proxy(reactNative, { get: (all, name) => ({
    useWindowDimensions: () => ({ width, height, scale: 2, fontScale: 1 }),
    Animated: { Value, View: 'View', timing: () => ({ start() {} }), add: (a) => a, modulo: (a) => a },
    Easing: { linear: 0, out: () => 0, cubic: 0 },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    AccessibilityInfo: { isScreenReaderEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
  }[name] ?? all[name]) });
  const slides = load('screens/onboarding/WelcomeSlides.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': native,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '../../assets/icons/intro-hero.png': 'intro-hero.png',
  });
  const view = load('screens/onboarding/IntroScreen.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': native,
    './WelcomeSlides': slides,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: homeBar, left: 0 }) },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }) },
    '@/hooks/useUnderSystemNavigation': { useUnderSystemNavigation: () => homeBar },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  });
  await page.settle();
  const role = (name, words) => page.all().find((node) => node.props.accessibilityRole === name && JSON.stringify(node.props).includes(words));
  return { page, went, role };
}
const flat = (style) => Object.assign({}, ...[typeof style === 'function' ? style({ pressed: false }) : style].flat(Infinity).filter(Boolean));

test('it keeps the picture, the title and the words under it', async () => {
  const { page } = await open();
  assert.equal(page.all().find((node) => node.type === 'Image').props.source, 'intro-hero.png');
  assert.ok(page.shows('Build your career profile'));
  assert.ok(page.shows('Add your resume/CV. Scoring starts once you have a plan or a college seat.'));
});

test('"Create Account" starts sign-up, and "Sign In" is for somebody who has one', async () => {
  const { page, went, role } = await open();
  role('button', 'Create Account').props.onPress();
  role('button', 'Sign In').props.onPress();
  assert.deepEqual(went, ['sign up', 'sign in']);
  assert.match(page.text(), /Have an account\? Sign In/);
  assert.doesNotMatch(page.text(), /Get started|I already have an account/);
});

test('it offers no way in that does not exist', async () => {
  const { page } = await open();
  assert.doesNotMatch(page.text(), /Apple|Google/);
});

test('the terms and the privacy policy open from the line that names them', async () => {
  const { page, went, role } = await open();
  assert.match(page.text(), /By continuing, you agree to our Terms and Privacy\u00a0Policy\s?\./);
  role('link', 'Terms').props.onPress();
  role('link', 'Privacy\u00a0Policy').props.onPress();
  assert.deepEqual(went, ['/terms', '/privacy-policy']);
  for (const route of went) assert.ok(fs.existsSync(path.join(__dirname, '..', `app${route}.tsx`)), route);
});

test('both choices are big enough to touch and stay clear of the bar at the bottom of the phone', async () => {
  const plain = await open();
  const barred = await open({ homeBar: 34 });
  for (const words of ['Create Account', 'Sign In']) {
    const style = flat(plain.role('button', words).props.style);
    assert.ok((style.minHeight ?? 0) >= 44, `${words}: ${JSON.stringify(style)}`);
  }
  const below = ({ page }) => flat(page.all().find((node) => node.props.testID === 'first-screen-panel').props.style).paddingBottom;
  assert.ok(below(plain) >= 16);
  assert.ok(below(barred) >= 34);
});

test('the picture gives way on a small phone, and never leaves a gap above the title', async () => {
  const box = async (size) => flat((await open(size)).page.all().find((node) => node.props.testID === 'slide-picture').props.style);
  const small = await box({ width: 320, height: 568 });
  assert.ok(small.height <= 125, `${small.height}`);
  // The picture is 3 wide by 2 high: any other box would be empty above and below it, or run off the page.
  for (const [width, height] of [[320, 568], [360, 800], [430, 932]]) {
    const style = await box({ width, height });
    assert.ok(Math.abs(style.width - style.height * 1.5) < 1 && style.width <= width - 48, `${width}`);
  }
});

test('on a small phone, or with large text, the words scroll and the buttons stay', async () => {
  const { page } = await open();
  const scroll = page.all().find((node) => node.type === 'ScrollView');
  const inside = JSON.stringify(scroll.props.children);
  assert.ok(inside.includes('Build your career profile'));
  assert.ok(!inside.includes('Create Account'));
});
