const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

test('reporting a single AI reply requires a reason and sends an OTHER dispute', async () => {
  const sent = [];
  const support = load('services/api/support.ts', {
    './client': { apiRequest: async (path, request) => sent.push({ path, ...request }) },
  });
  const source = { type: 'ai', body: 'An unsafe reply', history: ['unrelated question'] };
  const page = screen(() => view.ReportMessage({ source }));
  const view = load('components/support/ReportMessage.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/services/api/support': support,
    '@/services/api/messageReport': load('services/api/messageReport.ts'),
  });
  await page.settle();
  await page.press('Report AI reply');
  await page.press('Cancel');
  assert.equal(sent.length, 0);
  await page.press('Report AI reply');
  const submit = () => page.all().find((n) => n.props.onPress && page.textOf(n) === 'Send report');
  assert.ok(submit().props.disabled);
  await page.press('Spam or scam');
  assert.equal(submit().props.disabled, false);
  await page.press('Send report');
  assert.ok(page.shows('Report sent'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].path, '/disputes');
  assert.equal(sent[0].method, 'POST');
  assert.equal(sent[0].body.kind, 'OTHER');
  assert.match(sent[0].body.description, /^AI reply report\nReason: Spam or scam\nReported text:\nAn unsafe reply$/);
});
