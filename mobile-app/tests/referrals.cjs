const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, screen, reactNative } = require('./support/screen.cjs');

test('profile invite actions share one link and Rewards shows the same points', async () => {
  const result = {
    code: 'BP-1234-5678-ABCD', link: 'https://example.org/signup/student/?ref=BP-1234-5678-ABCD',
    points: 75, points_per_payment: 25, paid: 3, registrations: 4, pending: 1, eligible: 3,
    history: [{ reference: 'abc', registered_at: '2026-12-23', status: 'PAID', points: 25 }],
  };
  let rewards = false;
  let copied;
  let shared;
  const page = screen(() => view.ReferralScreen({ rewards }));
  const view = load('screens/profile/ReferralScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx,
    'react-native': new Proxy(reactNative, {
      get: (target, name) => name === 'Share' ? { share: async ({ message }) => { shared = message; } } : target[name],
    }),
    'expo-router': { useFocusEffect: (effect) => page.react.useEffect(effect, [effect]) },
    'expo-clipboard': { setStringAsync: async (text) => { copied = text; } },
    'react-native-qrcode-svg': 'QRCode',
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/referrals': { referrals: async () => result },
  });
  await page.settle();
  assert.ok(page.shows('Paid · +25 points'));
  await page.press('Copy Code');
  assert.equal(copied, result.code);
  await page.press('Share Link');
  assert.ok(shared.includes(result.link));
  await page.press('QR Code');
  assert.equal(page.all().find(node => node.type === 'QRCode').props.value, result.link);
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
  const page = screen(() => view.ProfileScreen({ name: 'Asha' }));
  const view = load('screens/profile/ProfileScreen.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    'expo-router': { router: { push: route => routes.push(route) } },
  });
  await page.settle();
  assert.ok(page.shows('Bharatpath Builder'));
  assert.ok(!page.all().some(node => node.type === 'ReferralScreen'));
  await page.press('Refer & Earn');
  assert.deepEqual(routes, ['/refer-earn']);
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
