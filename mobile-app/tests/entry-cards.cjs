// A job, internship, project or degree is a white card that opens to its boxes (2026-12-28): the words
// start where every label on the page starts, and the arrow stands at the end of the row, towards them.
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

test('it is a white card with slim sides, and nothing in it starts further in than the page’s own labels', async () => {
  const { card, row, page } = await entry({ open: true });
  const { backgroundColor, borderWidth, borderRadius, marginHorizontal } = card();
  assert.equal(backgroundColor, '#FFFFFF');
  assert.ok(borderRadius >= 14, 'rounder than the boxes in it');
  const pressed = flat(row().props.style({ pressed: false }));
  const boxes = flat(page.all().find((node) => node.type === 'View' && [node.props.children].flat().some((child) => child?.type === 'TextInput')).props.style);
  for (const [part, { paddingHorizontal }] of Object.entries({ words: pressed, boxes })) {
    assert.ok(paddingHorizontal <= 12, `${part}: ${paddingHorizontal}`);
    assert.equal(marginHorizontal + borderWidth + paddingHorizontal, 0, `${part} line up with the page`);
  }
  assert.ok(20 + marginHorizontal >= 8, 'the card stays off the edge of the phone');
});
