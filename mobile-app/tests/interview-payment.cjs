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
};

async function openScreen({ offer = offerAtCap, checkout, start } = {}) {
  const cells = [];
  const calls = { checkout: [], scrolledTo: [] };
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
      StyleSheet: { create: (styles) => styles },
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 24 }) },
    'expo-router': { useRouter: () => ({ push() {}, back() {}, replace() {}, canGoBack: () => true }) },
    'phosphor-react-native': new Proxy({}, { get: (_, name) => name }),
    '@/theme/tokens': { Colors: anything(), Radii: anything(), Spacing: anything() },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/services/api/interview': {
      getInterviewOffer: async () => offer,
      checkoutInterviewSession: async (acknowledged) => {
        calls.checkout.push(acknowledged);
        return checkout ? checkout() : { payment_id: 'p1' };
      },
      startInterviewSession: async () => (start ? start() : { id: 's1' }),
      interviewErrorMessage: (error, fallback) => error?.message || fallback,
      resetInterviewDeviceScope() {},
    },
    '@/services/api/courses': { isSubscriptionRequiredError: () => false },
    '@/services/api/subscription': { formatMinor: (minor) => `₹${minor / 100}` },
    '@/services/api/client': { ApiError },
    '@/screens/subscription/PaymentSheet': { PaymentSheet: 'PaymentSheet' },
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

test('the score cap is confirmed with a checkbox, not a switch', async () => {
  const screen = await openScreen();
  assert.equal(all(screen.tree, (node) => node.type === 'Switch').length, 0);
  assert.equal(checkbox(screen).props.accessibilityState.checked, false);
  await press(screen, checkbox(screen));
  assert.equal(checkbox(screen).props.accessibilityState.checked, true);
});

const PROMISE = 'I understand this session won’t change my Bharatpath Score.';
// The box that holds the page's title, which is the dark one at the top.
const hero = (screen) => find(screen.tree, (node) => node.type === 'View'
  && [node.props.children].flat(2).some((child) => child?.type === 'Text' && textOf(child) === 'Practise Before It Counts'));
const sheet = (screen) => find(screen.tree, (node) => node.type === 'PaymentSheet');

test('the checkbox is one sentence with no heading over it', async () => {
  const screen = await openScreen();
  assert.equal(textOf(checkbox(screen)), PROMISE);
});

test('the price is one line in the dark box, and there is no pricing card', async () => {
  const screen = await openScreen();
  assert.ok(textOf(hero(screen)).includes('₹199 per practice session'));
  assert.ok(!textOf(screen.tree).includes('Single Practice Session'));
  assert.equal(textOf(screen.tree).split('₹199').length - 1, 1, 'the price is said once');

  const unknown = await openScreen({ offer: { ...offerAtCap, price_minor: null } });
  assert.ok(!textOf(unknown.tree).includes('per practice session'), 'never a made-up price');
});

test('Proceed opens the payment in the sheet', async () => {
  const screen = await openScreen({ offer: { ...offerAtCap, requires_acknowledgement: false } });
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
  const screen = await openScreen();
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
  const screen = await openScreen();
  assert.ok(button(screen, 'Proceed'), 'the button is there');
  assert.ok(!textOf(scrolled(screen)).includes('Proceed'), 'and not inside the scroll view');
});

test('a checkout the server refuses says so beside the button', async () => {
  const screen = await openScreen({
    offer: { ...offerAtCap, requires_acknowledgement: false },
    checkout: () => { throw new Error('Payments are not available right now.'); },
  });
  await press(screen, button(screen, 'Proceed'));
  assert.ok(textOf(screen.tree).includes('Payments are not available right now.'));
  assert.ok(!textOf(scrolled(screen)).includes('Payments are not available'), 'outside the scroll view');
});

test('an interview that will not start says so', async () => {
  const screen = await openScreen({
    offer: { ...offerAtCap, sessions_available: 1 },
    start: () => { throw new Error('Could not write your first question.'); },
  });
  await press(screen, button(screen, 'Start Interview'));
  assert.ok(textOf(screen.tree).includes('Could not write your first question.'));
});
