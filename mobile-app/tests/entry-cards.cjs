// A job, internship, project or degree is a white card that opens to its boxes (2026-12-28): its edges are
// the page's own, and the arrow stands at the end of the row, towards the words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const flat = (style) => Object.assign({}, ...[style].flat(9).filter(Boolean));
async function entry(props = {}) {
  const seen = { open: false, presses: 0, ...props };
  let view;
  const page = screen(() => ({ type: view.Toggle, props: { title: 'HDFC Bank', detail: 'Jan 2024 – Present', ...seen, onPress: () => { seen.presses++; seen.open = !seen.open; }, children: { type: 'TextInput', props: {} } } }));
  view = load('screens/onboarding/quick/QuickParts.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative, '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  });
  await page.settle();
  const row = () => page.all().find((node) => node.type === 'Pressable');
  const arrow = () => page.all().find((node) => /^Caret/.test(String(node.type)));
  return { page, seen, row, arrow, card: () => flat(page.all()[0].props.style), styles: view.styles };
}

test('the words come first and the arrow ends the row, pointing at them until it opens', async () => {
  const { page, row, arrow } = await entry();
  const [words, last] = row().props.children;
  assert.equal(last.type, 'CaretLeft', 'at the end, towards the words');
  assert.equal(flat(words.props.style).flex, 1, 'the words take the room, so the arrow is at the edge');
  assert.equal(row().props.accessibilityState.expanded, false);
  await page.press('HDFC Bank');
  assert.equal(arrow().type, 'CaretDown', 'down to the boxes');
  assert.equal(row().props.accessibilityState.expanded, true);
  assert.ok(page.all().some((node) => node.type === 'TextInput'));
});

test('it is as wide as the tabs and the button around it, with the same slim space on every side', async () => {
  const { card, row, page, styles } = await entry({ open: true });
  const { backgroundColor, borderRadius, ...edges } = card();
  assert.equal(backgroundColor, '#FFFFFF');
  assert.ok(borderRadius >= 12, 'rounder than the boxes in it');
  for (const side of ['margin', 'marginHorizontal', 'marginLeft', 'marginRight', 'paddingHorizontal']) assert.equal(edges[side] ?? 0, 0, side);
  const words = flat(row().props.style({ pressed: false }));
  const boxes = flat(page.all().find((node) => node.type === 'View' && [node.props.children].flat().some((child) => child?.type === 'TextInput')).props.style);
  assert.equal(words.paddingHorizontal, boxes.padding, 'the title starts where the labels do');
  assert.ok(boxes.padding >= 10 && boxes.padding <= 14, `slim, and never tight: ${boxes.padding}`);
  assert.deepEqual([boxes.paddingTop, boxes.paddingBottom, boxes.paddingHorizontal], [undefined, undefined, undefined], 'one number for all four sides');
  // Its words are 21 tall in a row of 44 to press, so the row gives back what it adds above and below them.
  const { minHeight, marginVertical } = flat([styles.add, styles.remove]);
  assert.ok(minHeight >= 44 && marginVertical < 0 && Math.abs((minHeight - 21) / 2 + marginVertical) <= 4, 'no empty strip under "Remove"');
});
