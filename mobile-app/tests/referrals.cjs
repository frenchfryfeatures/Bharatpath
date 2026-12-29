const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

const under = (node) => (Array.isArray(node) ? node.flatMap(under)
  : node && typeof node === 'object' && node.props ? [node, ...under(node.props.children)] : []);

test('profile invite actions share one link and Rewards shows the same points', async () => {
  const result = {
    code: 'BP-1234-5678-ABCD', link: 'https://example.org/signup/student/?ref=BP-1234-5678-ABCD',
    points: 75, points_per_payment: 25, paid: 3, registrations: 4, pending: 1, eligible: 3,
    history: [{ reference: 'abc', registered_at: '2026-12-23', status: 'PAID', points: 25 }],
  };
  let rewards = false;
  let copied;
  let shared;
  const toasts = [];
  const page = screen(() => view.ReferralScreen({ rewards }));
  const view = load('screens/profile/ReferralScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx,
    'react-native': new Proxy(reactNative, {
      get: (target, name) => name === 'Share' ? { share: async ({ message }) => { shared = message; } } : target[name],
    }),
    'expo-router': { useFocusEffect: (effect) => page.react.useEffect(effect, [effect]) },
    'expo-clipboard': { setStringAsync: async (text) => { copied = text; } },
    '@/components/feedback/AppToast': { AppToast: { success: (text) => toasts.push(text), error: (text) => toasts.push(text) } },
    'react-native-qrcode-svg': 'QRCode',
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/referrals': { referrals: async () => result },
  });
  await page.settle();
  assert.ok(page.shows('Paid · +25 points'));
  // The strip above the phone's own bar is kept once, by the frame around every screen.
  assert.deepEqual(page.all().find(node => node.type === 'SafeAreaView').props.edges, ['top', 'left', 'right']);
  const named = (label) => page.all().filter(node => node.props.accessibilityLabel === label);
  const words = (label) => page.all().find(node => node.type === 'Text' && [node.props.children].flat(9).join('').trim() === label);
  // Android 15 draws words a little wider than it is told they are: without room the last one is lost.
  for (const label of ['Copy Code', 'QR Code', 'Share Link']) {
    assert.match([words(label).props.children].flat(9).join(''), / $/, `${label} has room for its last word`);
  }
  const buttons = ['QR Code', 'Share Link'].map((label) => Object.assign({}, ...[page.all()
    .find(node => node.type === 'Pressable' && under(node).includes(words(label))).props.style({ pressed: false })].flat(9)));
  for (const size of ['flex', 'minHeight', 'paddingHorizontal', 'borderWidth']) {
    assert.ok(buttons[0][size]);
    assert.equal(buttons[0][size], buttons[1][size], `both buttons have the same ${size}`);
  }

  await page.press('Copy Code');
  assert.equal(copied, result.code);
  assert.deepEqual(toasts, ['Code copied']);
  assert.ok(!page.shows('copied'), 'only the toast says so');
  await page.press('Share Link');
  assert.ok(shared.includes(result.link));

  copied = undefined;
  assert.equal(named('Copy Code').length, 1);
  await page.press('QR Code');
  assert.equal(page.all().find(node => node.type === 'QRCode').props.value, result.link);
  assert.ok(!page.shows('http'), 'the address is in the QR code, not on the screen');
  // A text that can be selected is drawn on grey once Android puts the focus on it.
  assert.ok(!page.all().some(node => node.type === 'Text' && node.props.selectable));
  named('Copy Code')[1].props.onPress();
  await page.settle();
  assert.equal(copied, result.code);
  assert.deepEqual(toasts, ['Code copied', 'Code copied']);
  assert.ok(!page.shows('copied'));
  await page.press('Done');
  assert.ok(!page.all().some(node => node.type === 'QRCode'));
  rewards = true;
  await page.settle();
  assert.ok(page.shows('Rewards Coming Soon'));
  assert.ok(page.shows('75'));
  assert.ok(page.shows('Earn 25 points'));
});

test('the profile menu opens a separate referral screen', async () => {
  const routes = [];
  let phoneBar = 0;
  const page = screen(() => view.ProfileScreen({ name: 'Asha' }));
  const view = load('screens/profile/ProfileScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: phoneBar }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    'expo-router': { router: { push: route => routes.push(route) } },
  });
  await page.settle();
  assert.ok(page.shows('Bharatpath Builder'));
  assert.ok(!page.all().some(node => node.type === 'ReferralScreen'));
  await page.press('Refer & Earn');
  assert.deepEqual(routes, ['/refer-earn']);

  // One colour for the menu's icons; only Logout is red.
  const { Colors } = load('theme/tokens.ts', { 'react-native': reactNative });
  const items = page.all().filter(node => node.type === 'Pressable' && under(node).some(each => each.type === 'CaretRight' && each.props.size === 16));
  assert.ok(items.length >= 11, String(items.length));
  for (const item of items) {
    const [icon] = under(item).filter(each => each.props.size === 20);
    const name = under(item).find(each => each.type === 'Text').props.children;
    assert.equal(icon.props.color, name === 'Logout' ? '#D9383A' : Colors.navy, `${name}: ${icon.type}`);
  }
  // The floating bar takes 78 from the bottom; Logout ends a little above it.
  const list = page.all().find(node => node.type === 'ScrollView');
  const { paddingBottom } = Object.assign({}, ...[list.props.contentContainerStyle].flat(9));
  assert.ok(paddingBottom >= 90 && paddingBottom <= 102, String(paddingBottom));
  // Where the page goes on behind the phone's own bar, the floating one is that much higher.
  phoneBar = 34;
  await page.press('Refer & Earn');
  const higher = Object.assign({}, ...[page.all().find(node => node.type === 'ScrollView').props.contentContainerStyle].flat(9)).paddingBottom;
  assert.ok(higher >= 108 + 4 && higher <= 108 + 24, String(higher));
});

test('an invite that could not be shared or copied says so in a toast, and nowhere else', async () => {
  const toasts = [];
  const refuse = async () => { throw new Error('refused'); };
  const page = screen(() => view.ReferralScreen({}));
  const view = load('screens/profile/ReferralScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx,
    'react-native': new Proxy(reactNative, { get: (target, name) => name === 'Share' ? { share: refuse } : target[name] }),
    'expo-router': { useFocusEffect: (effect) => page.react.useEffect(effect, [effect]) },
    'expo-clipboard': { setStringAsync: refuse },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/components/feedback/AppToast': { AppToast: { success: (text) => toasts.push(`good: ${text}`), error: (text) => toasts.push(text) } },
    '@/services/api/referrals': { referrals: async () => ({ code: 'BP-1', link: 'https://example.org', points: 0, points_per_payment: 100, paid: 0, registrations: 0, pending: 0, eligible: 0, history: [] }) },
  });
  await page.settle();
  const before = page.text();
  await page.press('Copy Code');
  await page.press('Share Link');
  assert.deepEqual(toasts, ['Couldn’t copy your code. Please try again.', 'Couldn’t share your link. Please try again.']);
  assert.equal(page.text(), before);
});

test('an invite opened from web keeps the click and follows only the signup email', async () => {
  const store = new Map();
  const calls = [];
  const journey = '8b0fbc3a-0000-0000-0000-90fac9f07be9';
  const code = 'BP-0000-1234-ABCD';
  const app = () => load('services/api/referrals.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => store.get(key),
      setItem: async (key, value) => store.set(key, value),
      removeItem: async (key) => store.delete(key),
    },
    './client': { apiRequest: async (path, options) => {
      calls.push({ path, ...options });
      return { journey_id: journey };
    } },
  });
  const phone = app();
  phone.captureInvite(code, journey, {});
  await phone.beginInvite(code, 'Asha@example.org');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { code, event: 'start', journey_id: journey });
  const reopened = app();
  await reopened.resolveIdentity('other', 'other@example.org');
  assert.equal(calls[1].path, '/auth/me');
  await reopened.resolveIdentity('token', 'asha@example.org');
  assert.equal(calls[2].path, '/auth/referrals/complete');
  assert.equal(calls[2].body.journey_id, journey);
  assert.equal(await reopened.readInvite(), undefined);
});
