// "We have answered your dispute. Open it to read our reply." (2026-12-24)
// It opened Support, where no dispute and no reply could be found.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// The page also asks again every half minute: not here.
global.setInterval = () => 0;
global.clearInterval = () => {};
const native = new Proxy(reactNative, {
  get: (names, name) => (name === 'AppState' ? { currentState: 'active', addEventListener: () => ({ remove() {} }) } : names[name]),
});

class ApiError extends Error {
  constructor(status, code) { super(code); Object.assign(this, { status, code }); }
}
const DOWN = new ApiError(503, 'http_503');

const REPLY = 'We spoke to the employer and read your bank statement.\nThe payment was returned to your account on 21 December, and nothing more is owed on either side.';
const answered = {
  id: 'a', kind: 'PAYMENT', source: 'RAISED', application_id: null, description: 'I was charged twice for one course.',
  state: 'RESOLVED', resolution: REPLY, created_at: '2026-12-20T06:00:00Z', resolved_at: '2026-12-22T06:00:00Z',
};
const waiting = { ...answered, id: 'w', description: 'My plan ended early.', state: 'OPEN', resolution: null, resolved_at: null };
const ticket = {
  id: 't', ticket_number: 42, reference: 'BP-000042', subject: 'I cannot sign in', topic: 'ACCOUNT', state: 'OPEN',
  created_at: '2026-12-20T06:00:00Z', last_message_at: '2026-12-20T06:00:00Z', unread: false,
};
const DISPUTES = '/disputes';
const TICKETS = '/candidate/support/threads';

/** The first page of Support. `server.fails` names what cannot be read. */
async function open({ disputes = [], fails = [] }) {
  const server = { disputes, fails };
  const apiRequest = async (path) => {
    if (server.fails.includes(path)) throw DOWN;
    return { [DISPUTES]: server.disputes, [TICKETS]: { items: [ticket], unread_count: 0 } }[path];
  };
  const page = screen(() => view.SupportScreen({ onBack() {} }));
  const view = load('screens/support/SupportScreen.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': native,
    'expo-router': { useFocusEffect: (run) => page.react.useEffect(run, [run]) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/client': { ApiError },
    '@/services/api/support': load('services/api/support.ts', { './client': { apiRequest } }),
  });
  await page.settle();
  return { page, server };
}

test('our reply is read in full, under what it was about', async () => {
  for (const state of ['RESOLVED', 'REJECTED']) {
    const { page } = await open({ disputes: [{ ...answered, state }] });
    for (const line of ['Your disputes', 'About a payment', '20 Dec 2026', answered.description, 'Our reply', REPLY, '22 Dec 2026']) {
      const shown = page.all().find((node) => node.type === 'Text' && node.props.children === line);
      assert.ok(shown && !shown.props.numberOfLines, `"${line}", all of it, in: ${page.text()}`);
    }
    assert.ok(!page.shows('We are looking into it'));
    assert.ok(page.shows(ticket.subject), 'and the messages are still there');
  }
});

test('until then it says we are looking into it', async () => {
  for (const state of ['OPEN', 'IN_REVIEW']) {
    const { page } = await open({ disputes: [{ ...waiting, state }] });
    assert.ok(page.shows('We are looking into it. We will tell you when we have an answer.'), page.text());
    assert.ok(!page.shows('Our reply'));
  }
});

test('each says what it is about', async () => {
  const titles = { HIRE: 'About a hire', PAYMENT: 'About a payment', ACCOUNT: 'About your account', OTHER: 'Something else' };
  for (const [kind, title] of Object.entries(titles)) {
    const { page } = await open({ disputes: [{ ...waiting, kind }] });
    assert.ok(page.shows(title), `${title}, in: ${page.text()}`);
  }
});

test('a hire they said did not happen is told to them, not about them', async () => {
  const hire = { ...answered, kind: 'HIRE', source: 'HIRE_DISPUTE', application_id: 'p', description: 'The candidate says this hire did not happen.' };
  const { page } = await open({ disputes: [hire] });
  assert.ok(page.shows('You told us this hire did not happen.'), page.text());
  assert.ok(!page.shows('The candidate says'));
});

test('someone who never raised one sees nothing about disputes', async () => {
  const { page } = await open({});
  assert.doesNotMatch(page.text(), /dispute/i);
  assert.ok(page.shows(ticket.subject));
});

test('disputes that cannot be read leave the messages, and can be asked for again', async () => {
  const { page, server } = await open({ disputes: [answered], fails: [DISPUTES] });
  assert.ok(page.shows('We could not load your disputes.'), page.text());
  assert.ok(page.shows(ticket.subject));
  server.fails = [];
  await page.press('Try again');
  assert.ok(page.shows('Our reply'), page.text());
  assert.ok(!page.shows('We could not load your disputes.'));
});

test('messages that cannot be read leave the disputes', async () => {
  const { page } = await open({ disputes: [answered], fails: [TICKETS] });
  assert.ok(page.shows('Our reply') && page.shows('We could not load your tickets.'), page.text());
});

test('pulling to refresh brings a new reply, and a dropped connection does not take it away', async () => {
  const { page, server } = await open({ disputes: [waiting] });
  const pull = async () => {
    page.all().find((node) => node.props.refreshControl).props.refreshControl.props.onRefresh();
    await page.settle();
  };
  server.disputes = [{ ...answered, id: waiting.id }];
  await pull();
  assert.ok(page.shows('Our reply') && !page.shows('We are looking into it'), page.text());
  server.fails = [DISPUTES, TICKETS];
  await pull();
  assert.ok(page.shows('Our reply') && page.shows(ticket.subject), page.text());
  assert.ok(!page.shows('We could not load your disputes.'), 'they are on screen');
});

test('the notification opens that page', () => {
  const { routeForInboxItem } = load('services/notifications/destination.ts');
  const item = { template_code: 'IN_APP_DISPUTE_ANSWERED', destination: { kind: 'DISPUTES', id: answered.id } };
  assert.equal(routeForInboxItem(item), '/support');
  const { jsx } = screen(() => null);
  const page = load('app/support.tsx', {
    'react/jsx-runtime': jsx, 'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({}) },
  }).default();
  assert.deepEqual([page.type, page.props.initialTopic, page.props.initialThreadId], ['SupportScreen', undefined, undefined]);
});
