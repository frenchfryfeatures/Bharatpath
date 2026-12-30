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

test('the job flag opens reporting and blocking in one sheet and cancel returns to the job', async () => {
  const sent = [];
  const page = screen(() => view.EmployerSafety({ flagOnly: true, jobId: 'job-34', name: 'Acme', content: 'Sales role' }));
  const common = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/services/api/support': { reportMessage: async (text) => sent.push(text) },
    '@/services/api/messageReport': load('services/api/messageReport.ts'),
  };
  const view = load('components/support/EmployerSafety.tsx', {
    ...common,
    'phosphor-react-native': { Flag: 'Flag', Prohibit: 'Prohibit', X: 'X' },
    '@/components/layout/BottomSheet': { BottomSheet: ({ visible, children }) => visible ? children : null },
    './ReportMessage': load('components/support/ReportMessage.tsx', common),
  });
  await page.settle();
  const open = async () => {
    const flag = page.all().find((node) => node.props.accessibilityLabel === 'Report employer or job');
    flag.props.onPress();
    await page.settle();
  };
  assert.ok(!page.shows('Block employer'));
  await open();
  assert.ok(page.shows('Block employer'));
  await page.press('Spam or scam');
  await page.press('Cancel');
  assert.ok(!page.shows('Send report'));
  assert.equal(sent.length, 0);
  await open();
  await page.press('Spam or scam');
  await page.press('Send report');
  assert.ok(page.shows('Report sent'));
  assert.equal(sent.length, 1);
  assert.match(sent[0], /job-34/);
  assert.match(sent[0], /Acme/);
  assert.match(sent[0], /Sales role/);
});

/** The block button, with what the student is asked and told. */
async function blocking({ flagOnly = false, server = async () => {} } = {}) {
  const asked = [];
  const told = [];
  const page = screen(() => view.EmployerSafety({ flagOnly, jobId: 'job-34', name: 'Acme', onChange: (blocked) => told.push(blocked) }));
  let sheet;
  const view = load('components/support/EmployerSafety.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/components/layout/BottomSheet': { BottomSheet: (props) => { sheet = props; return props.visible ? props.children : null; } },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, body, buttons) => asked.push({ title, body, buttons }) } },
    '@/components/feedback/AppToast': { AppToast: { success: (words) => told.push(words), error: (words) => told.push(words) } },
    '@/services/api/support': { employerBlocks: async () => [], changeEmployerBlock: server },
  });
  await page.settle();
  return { page, asked, told, sheet: () => sheet };
}

test('blocking says the applications go too, and where to undo it', async () => {
  const { page, asked, told } = await blocking();
  await page.press('Block employer');
  assert.equal(asked.length, 1);
  assert.match(asked[0].body, /your applications/);
  assert.match(asked[0].body, /unblock it in Support/);
  assert.doesNotMatch(asked[0].body, /stay on your board/);
  asked[0].buttons.find((button) => button.text === 'Block').onPress();
  await page.settle();
  // Said over the next screen, because the one they were on has gone.
  assert.deepEqual(told, ['Employer blocked. Unblock it any time in Support.', true]);
});

test('a block that failed says so and leaves the student where they were', async () => {
  const { page, asked, told } = await blocking({ server: async () => { throw new Error('offline'); } });
  await page.press('Block employer');
  asked[0].buttons.find((button) => button.text === 'Block').onPress();
  await page.settle();
  assert.deepEqual(told, ['Could not update this employer. Please try again.']);
});

test('from the job, the question waits until the sheet has gone', async () => {
  // iPhones refuse a popup over another one, and then show no popup at all.
  const { page, asked, sheet } = await blocking({ flagOnly: true });
  page.all().find((node) => node.props.accessibilityLabel === 'Report employer or job').props.onPress();
  await page.settle();
  await page.press('Block employer');
  assert.equal(sheet().visible, false);
  assert.equal(asked.length, 0);
  sheet().onClosed();
  await page.settle();
  assert.equal(asked.length, 1);
  sheet().onClosed();
  await page.settle();
  assert.equal(asked.length, 1, 'closing it another time asks nothing');
});
