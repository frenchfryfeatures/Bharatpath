/* global __dirname */
// One yes for offers and reminders (client, 2026-12-23). The Notification
// settings page is gone. What is part of the service has no switch in the app;
// what a student did not ask for waits for an empty box at sign-up, and one
// switch in the Privacy Policy, above Your data, takes the yes back. Apple's
// rule 4.5.4 asks for both.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const files = (dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((name) => `${dir}/${name}`.replace(/\\/g, '/')).filter((name) => /\.tsx?$/.test(name));

/** One screen, on a phone and a server the test decides about. */
async function open(file, name, {
  props = {}, options = {}, push = true, allowed = true, prompt = 'granted', phoneOff = false, registered = true, signedIn = true, lost = false,
} = {}) {
  // `lost`: the phone is offline. 'save': only saving fails. 'answer': it is
  // saved, and the answer never arrives.
  const state = { prefs: { push_enabled: push, options }, allowed, phoneOff, lost };
  const saved = [];
  const toasts = [];
  const asked = [];
  const view = screen(() => made[name](props));
  const shared = {
    react: view.react, 'react/jsx-runtime': view.jsx,
    'react-native': new Proxy(reactNative, { get: (names, key) => (key === 'AppState' ? { currentState: 'active', addEventListener: () => ({ remove() {} }) } : names[key]) }),
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  };
  const api = load('services/api/notifications.ts', {
    './client': {
      apiRequest: async (route, { method = 'GET', body } = {}) => {
        if (route !== '/notifications/preferences') return { items: [], unread: 0, next_cursor: null };
        if (state.lost === true || (state.lost === 'save' && method === 'PATCH')) throw new Error('offline');
        if (method === 'PATCH') {
          saved.push(body);
          state.prefs = { ...state.prefs, ...body, options: { ...state.prefs.options, ...body.options } };
          if (state.lost === 'answer') throw new Error('timeout');
        }
        return state.prefs;
      },
    },
  });
  const device = {
    isExpoGo: false,
    thisPhoneDisabled: async () => state.phoneOff,
    setPhoneDisabled: async (off) => { state.phoneOff = off; },
    getDeviceNotificationStatus: async () => (state.allowed ? { status: 'granted', remotePushAvailable: true } : { status: 'denied', canAskAgain: true }),
    // What `push-registration.cjs` proves about the real one: a yes turns this
    // phone and the account back on.
    enablePushNotifications: async () => {
      asked.push('phone');
      if (!state.allowed && prompt !== 'granted') return { status: 'denied', canAskAgain: true };
      Object.assign(state, { allowed: true, phoneOff: false, prefs: { ...state.prefs, push_enabled: true } });
      return { status: 'granted', remotePushAvailable: true, registered };
    },
  };
  const offers = load('utils/offers.ts');
  const parts = {
    ...shared, '@/utils/offers': offers, '@/services/api/notifications': api, '@/services/notifications/device': device,
    '@/components/feedback/AppToast': { AppToast: { error: (words) => toasts.push(words) } },
  };
  const made = load(file, {
    ...parts,
    'expo-router': { router: { push() {} }, useRouter: () => ({ push() {}, back() {}, canGoBack: () => true }), useFocusEffect: (run) => view.react.useEffect(run, [run]) },
    '@/context/AuthContext': { useAuthContext: () => ({ session: signedIn ? {} : null }) },
    '@/components/notifications/OffersCheckbox': load('components/notifications/OffersCheckbox.tsx', parts),
    '@/utils/contact': load('utils/contact.ts'),
    './OffersSwitch': load('screens/profile/OffersSwitch.tsx', parts),
  });
  await view.settle();
  const box = () => view.all().find((node) => node.props.accessibilityRole === 'checkbox');
  const toggle = () => view.all().find((node) => node.type === 'Switch');
  return {
    view, state, saved, toasts, asked, box, toggle,
    ticked: () => box().props.accessibilityState.checked,
    async tick() { box().props.onPress(); await view.settle(); },
    async flip(on) { toggle().props.onValueChange(on); await view.settle(); },
  };
}

const LABEL = 'Job suggestions, reminders and offers';
/** What a yes sends. The clock is the phone's own. */
const YES = [{ options: { marketing: true, consent_version: 'jobs-v2', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }];

// --- sign-up ------------------------------------------------------------------

const signUp = async (given = {}) => {
  const left = [];
  const props = { onAllow: () => left.push('allow'), onNotNow: () => left.push('not now') };
  return { ...await open('screens/onboarding/NotificationPermissionScreen.tsx', 'NotificationPermissionScreen', { ...given, props }), left };
};

// The tab is called what the tab bar calls it, and the row what the page calls it.
const TAB = read('components/navigation/BottomTabBar.tsx').match(/name: 'you', label: '([^']+)'/)[1];
const ROW = read('screens/profile/ProfileScreen.tsx').match(/onPress=\{onPrivacyPolicy[\s\S]*?menuItemTitle\}>([^<]+)</)[1];
const WHERE = `in the ${TAB} tab, under ${ROW}`;

test('sign-up asks about offers with an empty box that says how to stop them', async () => {
  const page = await signUp();
  assert.equal(page.ticked(), false);
  const words = page.view.text();
  assert.ok(words.includes(LABEL.toLowerCase()) || words.includes(LABEL), words);
  assert.match(words, /Optional/);
  assert.match(words, /two a day/);
  assert.ok(words.includes(`any time ${WHERE}`), words);
  assert.doesNotMatch(words, /[Nn]otification settings/);
});

test('allowing alerts is not a yes to offers', async () => {
  const page = await signUp({ allowed: false });
  await page.view.press('Allow notifications');
  assert.deepEqual(page.saved, []);
  assert.deepEqual(page.left, ['allow']);
});

test('the ticked box and Allow save the one yes', async () => {
  const page = await signUp({ allowed: false });
  await page.tick();
  assert.equal(page.ticked(), true);
  assert.deepEqual(page.saved, [], 'a tick alone saves nothing');
  await page.view.press('Allow notifications');
  assert.deepEqual(page.saved, YES);
  assert.deepEqual(page.left, ['allow']);
});

test('Not now is not a yes, whatever is ticked', async () => {
  const page = await signUp();
  await page.tick();
  await page.view.press('Not now');
  assert.deepEqual(page.saved, []);
  assert.equal(page.state.phoneOff, true, 'an older Android allows alerts without asking');
  assert.deepEqual(page.left, ['not now']);
});

test('a refused phone prompt saves nothing and does not silence the phone for good', async () => {
  // It was remembered as "off on this phone", so allowing alerts later in the
  // phone's own settings changed nothing.
  const page = await signUp({ allowed: false, prompt: 'denied' });
  await page.tick();
  await page.view.press('Allow notifications');
  assert.deepEqual(page.saved, []);
  assert.equal(page.state.phoneOff, false);
  assert.deepEqual(page.left, []);
  assert.ok(page.view.shows('Notifications were not allowed'));
  // The only way on from here, so it must not undo that.
  await page.view.press('Not now');
  assert.equal(page.state.phoneOff, false);
  assert.deepEqual([page.saved, page.left], [[], ['not now']]);
});

test('a yes that cannot be saved is said, and sign-up goes on', async () => {
  const page = await signUp({ lost: true });
  await page.tick();
  await page.view.press('Allow notifications');
  assert.deepEqual(page.left, ['allow']);
  assert.equal(page.toasts.length, 1);
  assert.ok(page.toasts[0].includes(WHERE), page.toasts[0]);
});

// --- the Notifications page -----------------------------------------------------

const inbox = (given) => open('screens/notifications/NotificationScreen.tsx', 'NotificationScreen', given);

test('alerts that are off for any reason can be turned on where they are missed', async () => {
  // A phone marked off, or an account an older version turned off, had no way
  // back: only the settings page could undo either.
  for (const [why, given] of Object.entries({ 'the phone refused': { allowed: false }, 'Not now at sign-up': { phoneOff: true }, 'the account is off': { push: false } })) {
    const page = await inbox(given);
    assert.ok(page.view.shows('Can we message you?'), why);
    await page.view.press('Allow notifications');
    assert.equal(page.view.shows('Can we message you?'), false, `${why}: still asking`);
    assert.deepEqual([page.state.phoneOff, page.state.prefs.push_enabled], [false, true], why);
    assert.deepEqual(page.saved, [], why);
  }
  assert.equal((await inbox()).view.shows('Can we message you?'), false);
});

test('the same empty box is asked there, once', async () => {
  const page = await inbox({ phoneOff: true });
  assert.equal(page.ticked(), false);
  await page.tick();
  await page.view.press('Allow notifications');
  assert.deepEqual(page.saved, YES);
  assert.equal((await inbox({ phoneOff: true, options: { marketing: true, consent_version: 'jobs-v2' } })).box(), undefined);
});

test('a phone that could not be set up says so instead of asking again', async () => {
  const page = await inbox({ phoneOff: true, registered: false });
  await page.view.press('Allow notifications');
  assert.ok(page.view.shows('could not set up delivery'));
  assert.equal(page.view.shows('Can we message you?'), false);
  await page.view.press('Retry connection');
  assert.equal(page.asked.length, 2);
  assert.deepEqual(page.saved, [], 'an empty box stays a no');
});

test('a ticked box is kept even when the phone could not be set up', async () => {
  // The question is gone the next time, so the yes was lost without a word.
  const page = await inbox({ phoneOff: true, registered: false });
  await page.tick();
  await page.view.press('Allow notifications');
  assert.deepEqual(page.saved, YES);
  await page.view.press('Retry connection');
  assert.deepEqual(page.saved, YES, 'said once');
});

test('nothing in the app offers a notification settings page', () => {
  assert.equal(fs.existsSync(path.join(root, 'screens/notifications/NotificationSettings.tsx')), false);
  const named = ['app', 'components', 'screens'].flatMap(files).filter((file) => /[Nn]otification settings/.test(read(file)));
  assert.deepEqual(named, []);
});

// --- the Privacy Policy -----------------------------------------------------------

const policy = (given) => open('screens/profile/PrivacyPolicyScreen.tsx', 'PrivacyPolicyScreen', given);

test('the clause and its switch come right before Your data', async () => {
  const page = await policy();
  const order = page.view.all();
  const at = (found) => order.findIndex(found);
  const clause = at((node) => node.type === 'Text' && node.props.children === 'Notifications and offers');
  const toggle = at((node) => node.type === 'Switch');
  const data = at((node) => node.type === 'DataRightsSection');
  assert.ok(clause > 0 && clause < toggle && toggle < data, [clause, toggle, data].join());
  assert.equal(order.slice(toggle, data).some((node) => node.props.accessibilityRole === 'header'), false, 'nothing stands between them');
  assert.equal(page.toggle().props.accessibilityLabel, LABEL);
  assert.ok(page.view.shows(LABEL));
});

test('the switch shows what was chosen, and one tap changes it', async () => {
  const page = await policy();
  assert.equal(page.toggle().props.value, false);
  await page.flip(true);
  assert.deepEqual(page.saved, YES);
  assert.equal(page.toggle().props.value, true);
  assert.deepEqual(page.asked, ['phone'], 'offers cannot arrive on a phone with alerts off');
  await page.flip(false);
  assert.deepEqual(page.saved.at(-1), { options: { marketing: false } });
  assert.equal(page.toggle().props.value, false);
  assert.deepEqual(page.asked, ['phone'], 'stopping offers asks for nothing');
  assert.equal(page.state.prefs.push_enabled, true, 'interviews still ring');

  const chosen = await policy({ options: { marketing: true, consent_version: 'jobs-v2' } });
  assert.equal(chosen.toggle().props.value, true);
});

test('a choice that was not saved is not shown as saved', async () => {
  const page = await policy({ options: { marketing: true, consent_version: 'jobs-v2' } });
  page.state.lost = 'save';
  await page.flip(false);
  assert.equal(page.toggle().props.value, true);
  assert.ok(page.view.shows('Could not save'));
  page.state.lost = false;
  await page.flip(false);
  assert.equal(page.toggle().props.value, false);
  assert.equal(page.view.shows('Could not save'), false);
});

test('a choice that was saved is shown, even when the answer was lost', async () => {
  // The switch went back to off, and offers came all the same.
  const page = await policy({ lost: 'answer' });
  await page.flip(true);
  assert.equal(page.toggle().props.value, true);
  assert.equal(page.view.shows('Could not save'), false);
  assert.deepEqual(page.asked, ['phone']);
});

test('a choice nobody can be sure of is not shown as made', async () => {
  const page = await policy();
  page.state.lost = true;
  await page.flip(true);
  assert.equal(page.toggle(), undefined);
  assert.ok(page.view.shows('may not be saved'));
  page.state.lost = false;
  await page.view.press('Try again');
  assert.equal(page.toggle().props.value, false);
  assert.equal(page.view.shows('may not be saved'), false);
});

test('the links beside the switch are big enough to tap', async () => {
  const unread = await policy({ lost: true });
  const blocked = await policy({ allowed: false, prompt: 'denied' });
  await blocked.flip(true);
  for (const [page, name] of [[unread, 'Try again'], [blocked, 'Open phone settings']]) {
    const link = page.view.all().find((node) => node.type === 'Pressable' && JSON.stringify(node.props.children).includes(name));
    assert.ok(link.props.style?.minHeight >= 48, name);
  }
});

test('a yes on a phone with alerts off says why nothing would arrive', async () => {
  const page = await policy({ allowed: false, prompt: 'denied' });
  await page.flip(true);
  assert.deepEqual(page.saved, YES);
  assert.ok(page.view.shows('phone settings'));
  await page.flip(false);
  assert.equal(page.view.all().some((node) => node.props.accessibilityRole === 'button' && /phone settings/.test(JSON.stringify(node.props.children))), false);
});

test('a switch that could not be read can be tried again', async () => {
  const page = await policy({ lost: true });
  assert.equal(page.toggle(), undefined, 'an unread choice is not shown as off');
  page.state.lost = false;
  await page.view.press('Try again');
  assert.equal(page.toggle().props.value, false);
});

test('someone reading it before signing in sees the clause and no switch', async () => {
  const page = await policy({ signedIn: false });
  assert.ok(page.view.shows('Notifications and offers'));
  assert.equal(page.toggle(), undefined);
});

test('the clause names every kind of message the yes covers, and what off stops', async () => {
  const words = (await policy()).view.text();
  for (const kind of ['job suggestions', 'career tips', 'course and interview practice reminders', 'offers', 'your profile or streak', 'Notifications list'])
    assert.ok(words.includes(kind), kind);
  assert.ok(load('utils/offers.ts').OFFERS_CONSENT.includes('career tips'), 'said beside the box too');
});

test('the website uses the same words for the same yes', () => {
  const site = load('../frontend/features/student/privacy/policy-content.ts', { '@/lib/site': { CONTACT_EMAIL: '' } });
  const { OFFERS_LABEL, OFFERS_CONSENT } = load('utils/offers.ts');
  assert.equal(OFFERS_LABEL, LABEL);
  assert.deepEqual([site.OFFERS_LABEL, site.OFFERS_CONSENT], [OFFERS_LABEL, OFFERS_CONSENT]);
});
