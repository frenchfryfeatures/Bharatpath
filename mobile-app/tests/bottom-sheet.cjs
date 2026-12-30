/* global __dirname */
// What comes up from the bottom slides up, and slides down again before it goes (2026-12-29).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');
const sheetNow = require('./support/sheet.cjs');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const real = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout };
test.afterEach(() => Object.assign(global, real));

/** The sheet with a clock and an animation the test can read. */
async function open({ visible = true, still = false, typing = false } = {}) {
  const given = { visible };
  const log = { moves: [], closed: 0, keyboard: 0, timers: new Map() };
  let id = 0;
  class Value { constructor(at) { this.at = at; } setValue(at) { this.at = at; } }
  const Animated = {
    Value, View: 'Animated.View',
    timing: (value, to) => ({ value, to }),
    parallel: (parts) => ({ start: () => { log.moves.push(parts.map(({ to }) => to)); parts.forEach(({ value, to }) => { value.at = to.toValue; }); }, stop() {} }),
  };
  const native = new Proxy({}, { get: (_, name) => ({ Animated, Easing: { in: () => 0, out: () => 0, cubic: 0 }, Keyboard: { dismiss: () => { log.keyboard++; } } })[name] ?? reactNative[name] });
  const page = screen(() => view.BottomSheet({ visible: given.visible, typing, onClose() {}, onClosed: () => { log.closed++; }, children: 'inside' }));
  global.setTimeout = (run, ms) => { log.timers.set(++id, { run, ms }); return id; };
  global.clearTimeout = (each) => { log.timers.delete(each); };
  const view = load('components/layout/BottomSheet.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': native,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 30, bottom: 24 }) },
    '@/hooks/useReducedMotion': { useReducedMotion: () => still },
    'react-native-keyboard-controller': { KeyboardProvider: 'KeyboardProvider', KeyboardAvoidingView: 'KeyboardAvoidingView' },
  });
  await page.settle();
  const modal = () => page.all().find((node) => node.type === 'AppModal');
  const panel = () => page.all().find((node) => node.props.onLayout);
  return {
    page, log, modal, panel,
    async sized(height) { panel().props.onLayout({ nativeEvent: { layout: { height } } }); await page.settle(); },
    async set(next) { given.visible = next; await page.settle(); },
    async drawn(height = 400) { panel().props.onLayout({ nativeEvent: { layout: { height } } }); modal().props.onShow(); await page.settle(); },
    async wait() { for (const [key, timer] of [...log.timers]) { log.timers.delete(key); timer.run(); } await page.settle(); },
  };
}
const last = (log) => log.moves.at(-1);

test('it slides up by its own height, once it is measured and on the screen', async () => {
  const sheet = await open();
  assert.equal(sheet.modal().props.animationType, 'none', 'the phone moves the dimming with the sheet; we do not');
  sheet.panel().props.onLayout({ nativeEvent: { layout: { height: 400 } } });
  assert.equal(sheet.log.moves.length, 0, 'not before the window is up, or its start is never seen');
  sheet.modal().props.onShow();
  assert.deepEqual(last(sheet.log).map((move) => move.toValue), [0, 1]);
  assert.ok(last(sheet.log).every((move) => move.useNativeDriver && move.duration >= 250));
});

test('it slides down before it goes, and says so once', async () => {
  const sheet = await open();
  await sheet.drawn(400);
  await sheet.set(false);
  assert.equal(sheet.modal().props.visible, true, 'still there while it moves');
  assert.deepEqual(last(sheet.log).map((move) => move.toValue), [400, 0]);
  assert.equal(sheet.log.keyboard, 1);
  assert.equal(sheet.log.closed, 0);
  await sheet.wait();
  assert.equal(sheet.modal().props.visible, false);
  assert.equal(sheet.log.closed, 1);
  await sheet.wait();
  assert.equal(sheet.log.closed, 1);
});

test('closed with the keyboard up, it leaves by more than what the keyboard had left of it', async () => {
  const sheet = await open({ typing: true });
  await sheet.drawn(580);
  await sheet.sized(350); // It grows back as the keyboard goes.
  await sheet.set(false);
  assert.ok(last(sheet.log)[0].toValue >= 580, String(last(sheet.log)[0].toValue));
});

test('while someone types, the room for the phone\'s bar is behind the keyboard and not above it', async () => {
  const { page } = await open({ typing: true });
  const lifted = page.all().find((node) => node.type === 'KeyboardAvoidingView');
  assert.equal(lifted.props.keyboardVerticalOffset, 12 - 24);
});

test('opened again while it is leaving, it comes back and is not closed', async () => {
  const sheet = await open();
  await sheet.drawn();
  await sheet.set(false);
  await sheet.set(true);
  assert.deepEqual(last(sheet.log).map((move) => move.toValue), [0, 1]);
  await sheet.wait();
  assert.equal(sheet.modal().props.visible, true);
  assert.equal(sheet.log.closed, 0);
});

test('a phone asked for less motion only fades', async () => {
  const sheet = await open({ still: true });
  await sheet.drawn();
  assert.equal(last(sheet.log).length, 1);
});

test('every panel that comes from the bottom is this one', () => {
  for (const file of ['components/inputs/DropdownSelect.tsx', 'components/inputs/IndianCityDropdown.tsx', 'components/inputs/PhoneNumberInput.tsx',
    'screens/jobs/JobFiltersSheet.tsx', 'screens/board/ApplicationBoardScreen.tsx', 'screens/courses/CoursesListScreen.tsx',
    'screens/subscription/PaymentSheet.tsx', 'screens/profile/ChangePasswordModal.tsx']) assert.match(read(file), /<BottomSheet\b/, file);
  const others = ['app', 'screens', 'components'].flatMap((folder) => fs.readdirSync(path.join(root, folder), { recursive: true })
    .map((file) => path.join(folder, file)).filter((file) => file.endsWith('.tsx') && !file.endsWith('AppModal.tsx')))
    .filter((file) => (read(file).match(/<(App)?Modal\b[^>]*>/g) ?? []).some((tag) => /\btransparent\b/.test(tag) && /"slide"/.test(tag)));
  assert.deepEqual(others, [], 'a see-through window that slides carries the dimming with it');
});

test('a payment whose words are taller than the phone can be scrolled to its button', () => {
  const sheet = read('screens/subscription/PaymentSheet.tsx');
  assert.match(sheet.slice(sheet.indexOf('<BottomSheet')), /^<BottomSheet[^]*?>\s*<ScrollView\b/);
});

// ---- The filters -------------------------------------------------------------

test('the three filters are one design', () => {
  for (const file of ['screens/jobs/JobFiltersSheet.tsx', 'screens/board/ApplicationBoardScreen.tsx', 'screens/courses/CoursesListScreen.tsx']) {
    assert.match(read(file), /<FilterPanel\b/, file);
    assert.match(read(file), /<FilterChips\b/, file);
  }
});

const waitFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The jobs filter, with a count and a skill list the test answers. */
async function jobFilters({ count, skills }) {
  const { DEFAULT_JOB_FILTERS } = load('types/job.ts');
  const page = screen(() => view.JobFiltersSheet({ visible: true, currentFilters: DEFAULT_JOB_FILTERS, onApply() {}, onClose() {} }));
  const shared = {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }), '@/types/job': load('types/job.ts'),
    '@/components/layout/BottomSheet': sheetNow(page),
    '@/hooks/useJobCount': { useJobCount: () => count },
    '@/services/api/jobs': { getBoardSkills: skills },
  };
  shared['@/components/filters/FilterPanel'] = load('components/filters/FilterPanel.tsx', shared);
  const view = load('screens/jobs/JobFiltersSheet.tsx', shared);
  await page.settle();
  const type = async (text) => { page.all().find((node) => node.type === 'TextInput').props.onChangeText(text); await page.settle(); };
  return { page, type };
}

test('no matches stays said while the next choice is counted', async () => {
  const count = { count: 0, loading: false, error: false };
  const { page } = await jobFilters({ count, skills: async () => [] });
  const button = () => page.all().find((node) => node.type === 'Pressable' && page.textOf(node) === 'No jobs to show');
  assert.equal(button().props.disabled, true);
  const look = () => JSON.stringify([button().props.style({})].flat());
  const before = look();
  count.loading = true;
  await page.press('Remote');
  assert.equal(look(), before, 'the button does not blink');
  assert.equal(button().props.disabled, false, 'but the new choice can be used before it is counted');
  assert.ok(page.shows('No jobs match these filters') && !page.shows('0 jobs'));
});

test('the wait for a count moves nothing beside the words', async () => {
  const { page } = await jobFilters({ count: { count: 31, loading: true, error: false }, skills: async () => [] });
  const button = page.all().find((node) => node.type === 'Pressable' && page.textOf(node) === 'Show 31 jobs');
  const spinner = [].concat(button.props.children).flat().find((node) => node?.type === 'ActivityIndicator');
  assert.equal(Object.assign({}, ...[spinner.props.style].flat()).position, 'absolute');
});

test('what was last said about skills stays while the next letter is looked up', async () => {
  let answer = async () => [];
  const { page, type } = await jobFilters({ count: { count: 3, loading: false, error: false }, skills: () => answer() });
  await waitFor(300); await page.settle();
  const none = 'No live job asks for that skill yet.';
  assert.ok(page.shows(none), page.text());
  answer = () => new Promise(() => {});
  await type('weld');
  assert.ok(page.shows(none), 'and not a spinner in its place');
  answer = async () => { throw new Error('offline'); };
  await type('weldi'); await waitFor(300); await page.settle();
  assert.ok(page.shows('Could not load skills'));
  answer = () => new Promise(() => {});
  await type('weldin');
  assert.ok(page.shows('Could not load skills'), 'nor is a failure taken back before the next answer');
});

// ---- Your applications -------------------------------------------------------

test('your applications keep their place while another search loads', async (t) => {
  const clock = global.setInterval; // The page's own half-minute clock would keep the test open.
  global.setInterval = () => 0;
  t.after(() => { global.setInterval = clock; });
  const row = { id: 'a1', job_title: 'Welder', employer_name: 'Tata', stage: 'SUBMITTED', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' };
  const full = { items: [row], counts: { ACTIVE: 1, ACTION: 0, HIRED: 0, CLOSED: 0, ALL: 1 }, companies: ['Tata'], total: 1, next_cursor: null };
  let answer = async () => full;
  const page = screen(() => view.ApplicationBoardScreen({}));
  const shared = {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/components/AppText': { Text: 'Text' },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@react-navigation/native': { useFocusEffect: (run) => page.react.useEffect(run, [run]) },
    '@/components/layout/BottomSheet': sheetNow(page),
    '@/services/api/client': { apiRequest: (url) => answer(url) },
    '@/utils/helpers': { getInitials: () => 'T' },
    './board-filters': load('screens/board/board-filters.ts'),
  };
  shared['@/components/filters/FilterPanel'] = load('components/filters/FilterPanel.tsx', shared);
  const view = load('screens/board/ApplicationBoardScreen.tsx', shared);
  await page.settle();
  const list = () => page.all().find((node) => node.type === 'FlatList').props;
  assert.equal(list().data.length, 1);
  assert.ok(!/Recently updated|1 application/.test(page.text()), page.text());

  answer = async () => ({ ...full, items: [], total: 0 });
  await page.press('Closed');
  const empty = () => page.textOf(list().ListEmptyComponent);
  assert.match(empty(), /No applications in this tab/);
  answer = () => new Promise(() => {});
  await page.press('Active');
  assert.doesNotMatch(empty(), /No applications in this tab/, 'an empty tab does not speak for the next one');
  answer = async () => full;
  await page.press('Hired'); await page.press('Active');

  let fails;
  answer = () => new Promise((_, no) => { fails = no; });
  await page.press('Closed');
  assert.equal(list().data.length, 1, 'the list is not emptied');
  assert.equal(list().refreshing, false, 'and does not look pulled');
  fails(new Error('offline'));
  await page.settle();
  assert.equal(list().data.length, 0, 'but the old tab is not passed off as the new one');

  answer = async () => full;
  await page.press('Active');
  assert.equal(list().data.length, 1);
  page.all().find((node) => node.props.accessibilityLabel === 'Filters and sort').props.onPress();
  await page.settle();
  const words = page.text();
  assert.ok(words.indexOf('Any date') < words.indexOf('Last 7 days'), 'no limit comes first, as in every other group');
});
