// The mock interview's payment step (2026-12-18): a one-line checkbox for the
// score cap, a reason on screen when payment does not start, a Proceed button
// that stays put, and the payment itself in a sheet from the bottom.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
const anything = () => new Proxy(function stub() {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : anything()) });

const offerAtCap = {
  on_sale: true,
  requires_acknowledgement: true,
  will_increase_score: false,
  device_check_passed: true,
  device_check_valid_until: '2999-01-01T00:00:00Z',
  sessions_available: 0,
  open_session_id: null,
  price_minor: 19900,
  agreements: {},
};

async function openScreen({ offer = offerAtCap, checkout, start, keep, os = 'android', choose = null } = {}) {
  const cells = [];
  const calls = { checkout: [], scrolledTo: [], pushed: [], started: [], kept: [] };
  let cursor = 0;
  let effects = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: 'fragment',
    useState(initial) {
      const i = cursor++;
      if (!(i in cells)) cells[i] = initial;
      return [cells[i], (next) => { cells[i] = typeof next === 'function' ? next(cells[i]) : next; }];
    },
    useRef(initial) { const i = cursor++; if (!(i in cells)) cells[i] = { current: initial }; return cells[i]; },
    useCallback(fn) { cursor++; return fn; },
    useEffect(fn) { const i = cursor++; if (!(i in cells)) { cells[i] = true; effects.push(fn); } },
  };
  class ApiError extends Error {}
  const imports = {
    react: { __esModule: true, default: React, ...React },
    'react-native': {
      ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', Switch: 'Switch', Text: 'Text', View: 'View',
      StyleSheet: { create: (styles) => styles }, Platform: { OS: os },
    },
    '@/utils/interviewPrivacy': { allowInterviewEntry() {}, AGREEMENT_WORDS: { AUDIO_PRIVACY: 'privacy-1', VIDEO_PRIVACY: 'privacy-2', SCORE_NOTICE: 'score-1' } },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (...args) => { calls.alert = args; } } },
    '@/components/interview/PrivacyStep': { PrivacyStep: 'PrivacyStep' },
    '@/components/interview/ModePicker': { ModePicker: 'ModePicker' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 24 }) },
    'expo-router': { useRouter: () => ({ push(to) { calls.pushed.push(to); }, back() {}, replace() {}, canGoBack: () => true }) },
    'phosphor-react-native': new Proxy({}, { get: (_, name) => name }),
    '@/theme/tokens': { Colors: anything(), Radii: anything(), Spacing: anything() },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/services/api/interview': {
      finishInterviewEarly: async (id, saved) => { calls.ended = [id, saved]; },
      completeInterviewSession: async (id) => { calls.completed = id; },
      getInterviewOffer: async () => offer,
      agreeToInterview: async (...said) => { calls.kept.push(said); if (keep) keep(); },
      checkoutInterviewSession: async (acknowledged) => {
        calls.checkout.push(acknowledged);
        return checkout ? checkout() : { payment_id: 'p1' };
      },
      startInterviewSession: async (choice) => { calls.started.push(choice); return start ? start() : { id: 's1' }; },
      interviewErrorMessage: (error, fallback) => error?.message || fallback,
      resetInterviewDeviceScope() {},
    },
    '@/services/api/courses': { isSubscriptionRequiredError: () => false },
    '@/services/api/subscription': { formatMinor: (minor) => `₹${minor / 100}` },
    '@/services/api/client': { ApiError },
    '@/screens/subscription/PaymentSheet': { PaymentSheet: 'PaymentSheet' },
    '@/components/interview/LanguagePicker': { LanguagePicker: 'LanguagePicker' },
  };
  const code = ts.transpileModule(read('screens/interview/MockInterviewIntroScreen.tsx'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => { if (!(name in imports)) throw new Error(`no stub for ${name}`); return imports[name]; } });

  const screen = {
    calls,
    tree: null,
    render() { cursor = 0; screen.tree = exports.MockInterviewIntroScreen({}); return screen.tree; },
    async settle() { await new Promise((done) => setImmediate(done)); screen.render(); },
  };
  screen.render();
  effects.forEach((run) => run());
  effects = [];
  await screen.settle();
  if (choose) await pick(screen, choose);
  const scroll = find(screen.tree, (node) => node.type === 'ScrollView');
  if (scroll.props.ref) scroll.props.ref.current = { scrollTo: (to) => calls.scrolledTo.push(to) };
  return screen;
}

function all(node, matches, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (Array.isArray(node)) { node.forEach((child) => all(child, matches, found)); return found; }
  if (matches(node)) found.push(node);
  all(node.props?.children, matches, found);
  return found;
}
const find = (node, matches) => all(node, matches)[0];
function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return node && typeof node === 'object' ? textOf(node.props?.children) : '';
}
const button = (screen, label) => find(screen.tree, (node) => node.type === 'Pressable' && textOf(node).includes(label));
const checkbox = (screen) => find(screen.tree, (node) => node.props.accessibilityRole === 'checkbox');
const scrolled = (screen) => find(screen.tree, (node) => node.type === 'ScrollView');
const press = async (screen, node) => { await node.props.onPress(); await screen.settle(); };
const openAudio = (options) => openScreen({ ...options, choose: 'AUDIO' });

test('the score cap is confirmed with a checkbox, not a switch', async () => {
  const screen = await openAudio();
  assert.equal(all(screen.tree, (node) => node.type === 'Switch').length, 0);
  assert.equal(checkbox(screen).props.accessibilityState.checked, false);
  await press(screen, checkbox(screen));
  assert.equal(checkbox(screen).props.accessibilityState.checked, true);
});

test('an audio interview starts in the language chosen', async () => {
  const screen = await openAudio({ offer: { ...offerAtCap, sessions_available: 1, language: 'hi' } });
  const picker = () => find(screen.tree, (node) => node.type === 'LanguagePicker');
  assert.equal(picker().props.value, 'hi', 'their last choice is selected first');
  picker().props.onChange('hi-Latn');
  screen.render();
  await press(screen, button(screen, 'Start Interview'));
  assert.deepEqual(JSON.parse(JSON.stringify(screen.calls.started)), [{ mode: 'AUDIO', language: 'hi-Latn' }]);
});

const PROMISE = 'I understand this session won’t change my Bharatpath Score.';
// The box that holds the page's title, which is the dark one at the top.
const hero = (screen) => find(screen.tree, (node) => node.type === 'View'
  && [node.props.children].flat(2).some((child) => child?.type === 'Text' && textOf(child) === 'Practise Before It Counts'));
const sheet = (screen) => find(screen.tree, (node) => node.type === 'PaymentSheet');

test('the checkbox is one sentence with no heading over it', async () => {
  const screen = await openAudio();
  assert.equal(textOf(checkbox(screen)), PROMISE);
});

test('the price is one line in the dark box, and there is no pricing card', async () => {
  const screen = await openAudio();
  assert.ok(textOf(hero(screen)).includes('₹199 per practice session'));
  assert.ok(!textOf(screen.tree).includes('Single Practice Session'));
  assert.equal(textOf(screen.tree).split('₹199').length - 1, 1, 'the price is said once');

  const unknown = await openAudio({ offer: { ...offerAtCap, price_minor: null } });
  assert.ok(!textOf(unknown.tree).includes('per practice session'), 'never a made-up price');
});

test('Proceed opens the payment in the sheet', async () => {
  const screen = await openAudio({ offer: { ...offerAtCap, requires_acknowledgement: false } });
  assert.equal(sheet(screen), undefined);
  await press(screen, button(screen, 'Proceed'));
  assert.equal(sheet(screen).props.planLabel, 'Single practice session');
  assert.equal(sheet(screen).props.kind, 'interview', 'so it does not talk about a membership');
});

test('the payment sheet comes up from the bottom and knows what is being bought', () => {
  const source = read('screens/subscription/PaymentSheet.tsx');
  assert.match(source, /<Modal transparent animationType="slide"/);
  const interview = source.slice(source.indexOf('  interview: {'), source.indexOf('} as const'));
  assert.ok(interview.includes('Full AI evaluation and diagnostic'));
  assert.ok(!interview.includes('membership'));
});

test('paying without the tick says why, shows the box, and takes no money', async () => {
  const screen = await openAudio();
  assert.ok(!textOf(screen.tree).includes('Tick this box'), 'no error before anyone has tried');
  checkbox(screen).props.onLayout?.({ nativeEvent: { layout: { y: 600 } } });

  await press(screen, button(screen, 'Proceed'));
  assert.deepEqual(screen.calls.checkout, []);
  assert.match(textOf(checkbox(screen)), /Tick this box to proceed/, 'the reason is at the box');
  assert.equal(screen.calls.scrolledTo.length, 1, 'and the box is brought into view');
  assert.ok(screen.calls.scrolledTo[0].y > 0 && screen.calls.scrolledTo[0].y <= 600);

  await press(screen, checkbox(screen));
  assert.ok(!textOf(screen.tree).includes('Tick this box'), 'ticking clears it');
  await press(screen, button(screen, 'Proceed'));
  assert.deepEqual(screen.calls.checkout, [true]);
});

test('the payment button is fixed under the page, not scrolled with it', async () => {
  const screen = await openAudio();
  assert.ok(button(screen, 'Proceed'), 'the button is there');
  assert.ok(!textOf(scrolled(screen)).includes('Proceed'), 'and not inside the scroll view');
});

test('a checkout the server refuses says so beside the button', async () => {
  const screen = await openAudio({
    offer: { ...offerAtCap, requires_acknowledgement: false },
    checkout: () => { throw new Error('Payments are not available right now.'); },
  });
  await press(screen, button(screen, 'Proceed'));
  assert.ok(textOf(screen.tree).includes('Payments are not available right now.'));
  assert.ok(!textOf(scrolled(screen)).includes('Payments are not available'), 'outside the scroll view');
});

test('an interview that will not start says so', async () => {
  const screen = await openAudio({
    offer: { ...offerAtCap, sessions_available: 1 },
    start: () => { throw new Error('Could not write your first question.'); },
  });
  await press(screen, button(screen, 'Start Interview'));
  assert.ok(textOf(screen.tree).includes('Could not write your first question.'));
});

// --- Audio or video (2026-12-23) -------------------------------------------
const withVideo = { ...offerAtCap, requires_acknowledgement: false, video: { price_minor: 49900 }, video_sessions_available: 0 };
const picker = (screen) => find(screen.tree, (node) => node.type === 'ModePicker');
const plain = (value) => JSON.parse(JSON.stringify(value));
const privacy = (screen) => find(screen.tree, (node) => node.type === 'PrivacyStep');
const pick = async (screen, mode) => {
  picker(screen).props.onChange(mode);
  await screen.settle();
  if (privacy(screen)) {
    assert.equal(button(screen, 'Check device'), undefined);
    assert.equal(button(screen, 'Proceed'), undefined);
    assert.equal(privacy(screen).props.video, mode === 'VIDEO');
    await privacy(screen).props.onContinue();
    await screen.settle();
  }
};

test('an unavailable video option stays visible and disabled, including on Expo web', async () => {
  for (const options of [{}, { offer: { ...offerAtCap, video: null } }, { offer: withVideo, os: 'web' }]) {
    const screen = await openScreen(options);
    assert.equal(picker(screen).props.choices[1].disabled, true);
    await pick(screen, 'VIDEO');
    assert.equal(button(screen, 'Proceed'), undefined);
    assert.equal(button(screen, 'Set up video'), undefined);
  }
});

test('both prices appear with no default choice, checks or payment', async () => {
  const screen = await openScreen({ offer: withVideo });
  assert.deepEqual(plain(picker(screen).props.choices), [{ mode: 'AUDIO', price: '₹199', disabled: false }, { mode: 'VIDEO', price: '₹499', disabled: false }]);
  assert.equal(picker(screen).props.value, null);
  assert.equal(hero(screen), undefined);
  assert.equal(button(screen, 'Proceed'), undefined);
  await pick(screen, 'AUDIO');
  assert.ok(textOf(hero(screen)).includes('₹199 per practice session'));
});

// The client, 2026-12-24: the room comes straight after privacy, and a box ticked
// once is not shown again.
test('the room comes straight after privacy, and takes no money here', async () => {
  for (const device_check_passed of [true, false]) {
    const screen = await openScreen({ offer: { ...withVideo, device_check_passed, requires_acknowledgement: true } });
    await pick(screen, 'VIDEO');
    assert.deepEqual(plain(screen.calls.kept), [['VIDEO_PRIVACY', 'privacy-2']]);
    assert.deepEqual(screen.calls.pushed, ['/video-setup']);
    assert.deepEqual(screen.calls.checkout, []);
    assert.ok(picker(screen), 'and going back leads to the choice, not to privacy again');
  }
});

test('privacy agreed to once is not shown again', async () => {
  const video = await openScreen({ offer: { ...withVideo, agreements: { VIDEO_PRIVACY: 'privacy-2' } } });
  await pick(video, 'VIDEO');
  assert.deepEqual([video.calls.pushed, video.calls.kept], [['/video-setup'], []]);

  const audio = await openScreen({ offer: { ...withVideo, sessions_available: 1, agreements: { AUDIO_PRIVACY: 'privacy-1' } } });
  await pick(audio, 'AUDIO');
  assert.deepEqual(audio.calls.kept, []);
  assert.ok(button(audio, 'Start Interview'));

  const other = await openScreen({ offer: { ...withVideo, agreements: { AUDIO_PRIVACY: 'privacy-1' } } });
  picker(other).props.onChange('VIDEO');
  await other.settle();
  assert.ok(privacy(other), 'agreeing to audio is not agreeing to the camera');
});

test('nobody goes on until the tick is saved', async () => {
  let lost = true;
  const screen = await openScreen({ offer: withVideo, keep: () => { if (lost) throw new Error('Cannot reach BharatPath.'); } });
  await pick(screen, 'VIDEO');
  assert.deepEqual(screen.calls.pushed, []);
  assert.equal(privacy(screen).props.error, 'Cannot reach BharatPath.');
  lost = false;
  await privacy(screen).props.onContinue();
  assert.deepEqual(screen.calls.pushed, ['/video-setup']);
});

test('the score box is ticked once, and after that it is only said', async () => {
  const first = await openAudio();
  await press(first, checkbox(first));
  assert.equal(first.calls.kept.some(([kind]) => kind === 'SCORE_NOTICE'), false, 'ticking alone is not going ahead');
  await press(first, button(first, 'Proceed'));
  assert.deepEqual(plain(first.calls.kept.at(-1)), ['SCORE_NOTICE', 'score-1']);

  const again = await openAudio({ offer: { ...offerAtCap, agreements: { AUDIO_PRIVACY: 'privacy-1', SCORE_NOTICE: 'score-1' } } });
  assert.equal(checkbox(again), undefined);
  assert.match(textOf(again.tree), /This session won’t change your Bharatpath Score\./);
  await press(again, button(again, 'Proceed'));
  assert.deepEqual([again.calls.checkout, again.calls.kept], [[true], []]);
});

test('paid rows show counts by format and open privacy without starting checkout', async () => {
  const unpaid = await openScreen({ offer: withVideo });
  assert.doesNotMatch(textOf(unpaid.tree), /Payment confirmed/);
  const offer = { ...withVideo, sessions_available: 2, video_sessions_available: 1 };
  for (const video of [true, false]) {
    const screen = await openScreen({ offer });
    assert.match(textOf(screen.tree), /2 sessions · Not started/);
    assert.match(textOf(screen.tree), /1 session · Not started/);
    await press(screen, button(screen, video ? 'Set up video' : 'Set up audio'));
    assert.equal(privacy(screen).props.video, video);
    await privacy(screen).props.onContinue();
    await screen.settle();
    if (!video) await press(screen, button(screen, 'Start Interview'));
    assert.deepEqual(screen.calls.checkout, []);
    assert.equal(screen.calls.pushed.length, 1);
  }
  const active = await openScreen({ offer: { ...offer, open_session_id: 'open', open_session_mode: 'VIDEO' } });
  assert.match(textOf(active.tree), /Available after your current interview/);
  assert.equal(button(active, 'Set up audio'), undefined);
  assert.ok(button(active, 'Continue interview'));
});

test('a paid video interview still requires a choice, then opens the guidelines', async () => {
  const screen = await openScreen({ offer: { ...withVideo, video_sessions_available: 1 } });
  assert.equal(picker(screen).props.value, null);
  assert.equal(button(screen, 'Start Interview'), undefined);
  await pick(screen, 'VIDEO');
  assert.deepEqual(plain(screen.calls.pushed), ['/video-setup']);
  assert.equal(screen.calls.started.length, 0);
});

test('a paid video interview still counts while video is switched off', async () => {
  const screen = await openAudio({ offer: { ...withVideo, video: null, video_sessions_available: 1 } });
  assert.match(textOf(screen.tree), /will use one paid video session/);
  await press(screen, button(screen, 'Start Interview'));
  assert.deepEqual(plain(screen.calls.started), [{ mode: 'AUDIO', useVideoPurchase: true }]);
});

test('an audio interview starts exactly as before', async () => {
  const screen = await openAudio({ offer: { ...offerAtCap, sessions_available: 1 } });
  await press(screen, button(screen, 'Start Interview'));
  assert.deepEqual(screen.calls.started, [undefined]);
});

test('device checks follow a choice and keep it when returning', async () => {
  const offer = { ...withVideo, device_check_passed: false };
  const screen = await openScreen({ offer });
  assert.equal(button(screen, 'Check device'), undefined);
  await pick(screen, 'AUDIO');
  await press(screen, button(screen, 'Check device'));
  assert.deepEqual(screen.calls.pushed, ['/device-check']);
  offer.device_check_passed = true;
  screen.render();
  assert.equal(picker(screen).props.value, 'AUDIO');
  assert.ok(button(screen, 'Proceed'));
  assert.deepEqual(screen.calls.checkout, []);
});

test('an unfinished interview resumes without a new choice', async () => {
  const screen = await openScreen({ offer: { ...withVideo, open_session_id: 'existing' } });
  assert.equal(picker(screen), undefined);
  await press(screen, button(screen, 'Continue interview'));
  assert.deepEqual(screen.calls.pushed, []);
  await privacy(screen).props.onContinue();
  const opened = [{ pathname: '/interview-session', params: { sessionId: 'existing' } }];
  assert.deepEqual(plain(screen.calls.pushed), opened);

  const agreed = await openScreen({ offer: { ...withVideo, open_session_id: 'existing', open_session_mode: 'VIDEO', agreements: { VIDEO_PRIVACY: 'privacy-2' } } });
  await press(agreed, button(agreed, 'Continue interview'));
  assert.deepEqual(plain(agreed.calls.pushed), opened);
});

test('ending a partial attempt requires confirmation of the actual saved count', async () => {
  const screen = await openScreen({ offer: { ...withVideo, open_session_id: 'open', answers_saved: 2, questions_total: 6 } });
  assert.match(textOf(screen.tree), /2 of 6 questions answered/);
  await press(screen, button(screen, 'Finish interview'));
  assert.equal(screen.calls.ended, undefined);
  screen.calls.alert[2][1].onPress();
  await screen.settle();
  assert.deepEqual(screen.calls.ended, ['open', 2]);
});
