// The tabs whose highlight slides to the one chosen (2026-12-28).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const OPTIONS = [{ key: 'job', label: 'Job', count: 2 }, { key: 'internship', label: 'Internship', count: 0 }, { key: 'project', label: 'Project' }];

async function tabs({ still = false, ...more } = {}) {
  const moves = [];
  const seen = { selected: 'job', chosen: [] };
  const native = new Proxy({}, { get: (_, name) => (name === 'Animated' ? {
    View: 'Animated.View',
    Value: class { constructor(value) { this.value = value; } interpolate({ outputRange }) { return { of: this, outputRange }; } },
    timing: (value, options) => ({ start() { moves.push(options); value.value = options.toValue; } }),
  } : name === 'Easing' ? { out: () => 'out', cubic: 'cubic' } : reactNative[name]) });
  let view;
  const page = screen(() => view.SlidingTabs({ label: 'What to add', options: OPTIONS, selected: seen.selected, onChange: (key) => { seen.chosen.push(key); seen.selected = key; }, ...more }));
  view = load('components/ui/SlidingTabs.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': native,
    '@/hooks/useReducedMotion': { useReducedMotion: () => still },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  });
  await page.settle();
  const flat = (style) => Object.assign({}, ...[style].flat(9).filter(Boolean));
  const tab = (label) => page.all().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel.startsWith(label));
  const measure = async (width) => { page.all().find((node) => node.props.onLayout).props.onLayout({ nativeEvent: { layout: { width } } }); await page.settle(); };
  return { page, seen, moves, flat, tab, measure, thumb: () => page.all().find((node) => node.type === 'Animated.View') };
}

test('the highlight slides to the tab pressed, on the phone’s own animation thread', async () => {
  const { page, seen, moves, flat, measure, thumb } = await tabs();
  await measure(300);
  assert.equal(flat(thumb().props.style).width, 100, 'a third of the row');
  assert.deepEqual(flat(thumb().props.style).transform[0].translateX.outputRange, [0, 100], 'one tab along for each step');
  assert.equal(moves.length, 0, 'it starts in place');
  await page.press('Project');
  assert.deepEqual(seen.chosen, ['project']);
  assert.equal(moves.length, 1, 'once, not again when the page answers');
  assert.equal(moves[0].toValue, 2);
  assert.ok(moves[0].duration >= 200 && moves[0].duration <= 350, `${moves[0].duration} ms`);
  assert.equal(moves[0].useNativeDriver, true);
  await page.press('Project');
  assert.deepEqual([seen.chosen.length, moves.length], [1, 1], 'the one they are on does nothing');
});

test('the page can move it too, and nothing slides for somebody who asked for less motion', async () => {
  const first = await tabs();
  first.seen.selected = 'internship';
  await first.page.settle();
  assert.equal(first.moves.at(-1).toValue, 1);
  const calm = await tabs({ still: true });
  await calm.page.press('Internship');
  assert.equal(calm.moves[0].duration, 0);
});

test('a screen reader hears which is chosen and how many are in each', async () => {
  const { tab, page, flat } = await tabs();
  assert.deepEqual(['Job', 'Internship', 'Project'].map((name) => [tab(name).props.accessibilityLabel, tab(name).props.accessibilityState.selected]),
    [['Job, 2 added', true], ['Internship', false], ['Project', false]]);
  assert.match(page.text(), /Job 2/);
  assert.doesNotMatch(page.text(), /0/);
  assert.ok(flat(tab('Job').props.style).backgroundColor, 'the first is marked before the row is measured');
  assert.equal(flat(tab('Project').props.style).backgroundColor, undefined);
});

test('a row of many keeps the room each word needs and moves sideways to the one chosen', async () => {
  const { page, seen, flat, tab, thumb, moves } = await tabs({ scrolls: true });
  const scroller = page.all().find((node) => node.type === 'ScrollView');
  assert.equal(scroller.props.horizontal, true);
  const went = [];
  if (scroller.props.ref) scroller.props.ref.current = { scrollTo: (to) => went.push(to) };
  scroller.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
  const at = [['Job', 0, 72], ['Internship', 72, 110], ['Project', 182, 90]];
  for (const [name, x, width] of at) tab(name).props.onLayout({ nativeEvent: { layout: { x, width } } });
  await page.settle();
  for (const [name] of at) {
    const style = flat(tab(name).props.style);
    assert.equal(style.flex, undefined, `${name}: a phone gives them all the same width when this is set`);
    assert.ok(style.paddingHorizontal >= 16, `${name} has room on both sides`);
  }
  const style = flat(thumb().props.style);
  assert.deepEqual([style.left.outputRange, style.width.outputRange], [[0, 72, 182], [72, 110, 90]], 'the highlight takes the size of the tab it is on');
  assert.deepEqual(went.at(-1), { x: 0, animated: false }, 'it starts in place');
  await page.press('Project');
  assert.equal(seen.selected, 'project');
  assert.deepEqual(went.at(-1), { x: 127, animated: true }, 'the one chosen is brought to the middle');
  assert.equal(moves.at(-1).useNativeDriver, false, 'a width cannot be moved on the other thread');
});
