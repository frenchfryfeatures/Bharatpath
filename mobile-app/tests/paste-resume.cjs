// The paste box says how long a resume may be before it is sent, and never
// shortens one itself (2026-12-24). The limit is the server's.
/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

const LIMIT = 30_000;

async function pasteBox() {
  const sent = [];
  const page = screen(() => view.PasteTextModal({ visible: true, onClose() {}, onSubmit: (text) => sent.push(text) }));
  const view = load('screens/onboarding/PasteTextModal.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/helpers': load('utils/helpers.ts'),
  });
  await page.settle();
  const box = () => page.all().find((node) => node.type === 'TextInput');
  const button = () => page.all().find((node) => node.type === 'Pressable' && 'disabled' in node.props);
  return { page, sent, box, button, async paste(text) { box().props.onChangeText(text); await page.settle(); } };
}

test('the limit is the one the server keeps', () => {
  const server = fs.readFileSync(path.join(__dirname, '../../backend/app/modules/resume/parser.py'), 'utf8');
  assert.match(server, /MAX_TEXT_CHARS: Final = 30_000/);
});

test('it is said before anything is pasted', async () => {
  const { page } = await pasteBox();
  assert.ok(page.shows('50 to 30,000 characters'), page.text());
});

test('an ordinary resume is ready, and the last 2,000 characters are counted down', async () => {
  const { page, sent, button, paste } = await pasteBox();
  await paste('a'.repeat(4_000));
  assert.ok(page.shows('4,000 of up to 30,000 characters'), page.text());
  assert.ok(page.shows('Ready to continue'));

  await paste('a'.repeat(LIMIT - 1_500));
  assert.ok(page.shows('1,500 characters left'), page.text());
  await paste('a'.repeat(LIMIT - 1));
  assert.ok(page.shows('1 character left'), page.text());

  await paste('a'.repeat(LIMIT));
  assert.ok(page.shows('0 characters left'));
  assert.ok(!button().props.disabled);
  await page.press('Continue');
  assert.equal(sent[0].length, LIMIT);
});

test('a longer one stays whole in the box, with how much to take out', async () => {
  const { page, sent, box, button, paste } = await pasteBox();
  await paste('a'.repeat(LIMIT + 1_250));
  assert.ok(page.shows('1,250 characters over. Shorten it to continue.'), page.text());
  assert.equal(box().props.value.length, LIMIT + 1_250);
  assert.equal(box().props.maxLength, undefined, 'the phone does not cut it either');
  assert.ok(button().props.disabled);
  await page.press('Continue');
  assert.deepEqual(sent, []);
  await paste('a'.repeat(LIMIT - 5_000));
  assert.ok(!button().props.disabled);
});
