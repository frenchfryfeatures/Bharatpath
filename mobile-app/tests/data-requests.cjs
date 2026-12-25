// "Your data": asking for a copy, asking for deletion, and what is waiting
// (2026-12-24). A list that could not be loaded read "You have not requested an
// export or a deletion yet" to someone whose 24 hours were running out.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const { codeErrorMessage } = load('services/api/errorMessages.ts');
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const ALREADY_OPEN = new ApiError(409, 'dsr_request_already_open', codeErrorMessage('dsr_request_already_open'));

const deletion = { id: 'd1', type: 'DELETE', state: 'RECEIVED', created_at: '2026-12-24T10:45:00Z', erasable_at: '2026-12-25T10:45:00Z', download_available: false };
const copy = { id: 'e1', type: 'EXPORT', state: 'RECEIVED', created_at: '2026-12-24T09:00:00Z', erasable_at: null, download_available: false };

const under = (node) => (Array.isArray(node) ? node.flatMap(under) : node?.props ? [node, ...under(node.props.children)] : []);
const words = (node) => (Array.isArray(node) ? node.map(words).join('') : node?.props ? words(node.props.children) : ['string', 'number'].includes(typeof node) ? String(node) : '');

/** The part of the page on a server that holds `held`. `server.fails` names what it cannot do, and how. */
async function open(held = [], fails = {}) {
  const server = { held, fails, slow: false };
  const said = [];
  const answer = {
    'GET /privacy/requests': () => ({ items: [...server.held] }),
    'POST /privacy/requests/export': () => { server.held = [copy, ...server.held]; return copy; },
    'POST /privacy/requests/deletion': () => { server.held = [deletion, ...server.held]; return deletion; },
    'POST /privacy/requests/d1/withdraw': () => {
      const withdrawn = { ...deletion, state: 'REJECTED' };
      server.held = server.held.map((one) => (one.id === 'd1' ? withdrawn : one));
      return withdrawn;
    },
  };
  const apiRequest = async (path, { method = 'GET' } = {}) => {
    const route = `${method} ${path}`;
    if (server.slow) await new Promise(() => {});
    if (server.fails[route]) throw server.fails[route];
    return answer[route]();
  };
  const page = screen(() => view.DataRightsSection());
  const view = load('screens/profile/DataRightsSection.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title) => said.push(title) } },
    '@/services/api/privacy': load('services/api/privacy.ts', { './client': { apiRequest } }),
  });
  await page.settle();
  const asked = () => page.all().find((node) => node.type === 'AppModal');
  return {
    page, server, said,
    asking: () => asked().props.visible,
    inWindow: () => under(asked()).filter((node) => node.type === 'Text').map(words).join(' '),
    behind: () => { const inside = new Set(under(asked())); return page.all().filter((node) => node.type === 'Text' && !inside.has(node)).map(words).join(' '); },
    /** "Request deletion" in the window that asks if they are sure. */
    async confirm() {
      under(asked()).find((node) => node.type === 'Pressable' && words(node) === 'Request deletion').props.onPress();
      await page.settle();
    },
  };
}
const READ = 'GET /privacy/requests';
const NONE = /have not requested/;
const UNKNOWN = 'We could not load your requests.';

test('a list that could not be loaded says so, and the waiting deletion is one tap away', async () => {
  const { page, server } = await open([deletion], { [READ]: LOST });
  assert.doesNotMatch(page.text(), NONE);
  assert.ok(page.shows(UNKNOWN), page.text());
  server.fails = {};
  await page.press('Try again');
  assert.ok(page.shows('Withdraw deletion request'), page.text());
  assert.ok(!page.shows(UNKNOWN));
});

test('while it is read again, nobody is told there is nothing', async () => {
  const { page, server } = await open([deletion], { [READ]: LOST });
  server.slow = true;
  await page.press('Try again');
  assert.doesNotMatch(page.text(), NONE);
  assert.ok(page.all().some((node) => node.type === 'ActivityIndicator'));
});

test('someone who has asked for nothing is still told so', async () => {
  const { page } = await open();
  assert.match(page.text(), NONE);
  assert.ok(!page.shows('Try again'));
});

test('a list on screen stays when it cannot be read again', async () => {
  const { page, server } = await open([deletion]);
  server.fails = { [READ]: LOST, 'POST /privacy/requests/export': LOST };
  await page.press('Request export');
  assert.ok(page.shows('Withdraw deletion request'), page.text());
  assert.ok(page.shows(LOST.message));
});

test('a copy asked for while the list is unknown does not hide a waiting deletion', async () => {
  const { page } = await open([deletion], { [READ]: LOST });
  await page.press('Request export');
  assert.ok(page.shows(UNKNOWN), 'one request alone would look like all of them');

  const back = await open([deletion], { [READ]: LOST });
  back.server.fails = {};
  await back.page.press('Request export');
  assert.ok(back.page.shows('Data export') && back.page.shows('Withdraw deletion request'), back.page.text());
});

test('a new request is on screen at once, whatever happens to the connection next', async () => {
  const { page, server, confirm, asking } = await open([copy]);
  server.fails = { [READ]: LOST };
  await page.press('Request deletion');
  await confirm();
  assert.equal(asking(), false);
  assert.ok(page.shows('Withdraw deletion request') && page.shows('Data export'), page.text());
});

test('a deletion that was withdrawn stops waiting, even when the list cannot be read again', async () => {
  const { page, server, said } = await open([copy, deletion]);
  server.fails = { [READ]: LOST };
  await page.press('Withdraw deletion request');
  assert.deepEqual(said, ['Request Withdrawn']);
  assert.ok(!page.shows('Withdraw deletion request'), page.text());
  assert.ok(page.shows('Data export') && page.shows('Account deletion'), 'and the rest of the list is still there');
});

test('a deletion that could not be asked for says so in the window, beside its button', async () => {
  const { page, server, confirm, asking, inWindow, behind } = await open([], { 'POST /privacy/requests/deletion': LOST });
  await page.press('Request deletion');
  await confirm();
  assert.equal(asking(), true);
  assert.match(inWindow(), /Check your connection and try again\./);
  assert.doesNotMatch(behind(), /Check your connection/);

  server.fails = {};
  await confirm();
  assert.equal(asking(), false);
  assert.doesNotMatch(page.text(), /Check your connection/);
  assert.ok(page.shows('Withdraw deletion request'));
});

for (const [what, route, held] of [
  ['a copy', 'POST /privacy/requests/export', copy],
  ['deletion', 'POST /privacy/requests/deletion', deletion],
]) {
  test(`asking for ${what} twice says one is open, and shows it`, async () => {
    // The first was asked for on the website, after this page was opened.
    const { page, server, confirm, asking, behind } = await open([], { [route]: ALREADY_OPEN });
    server.held = [held];
    await page.press(what === 'deletion' ? 'Request deletion' : 'Request export');
    if (what === 'deletion') await confirm();
    assert.equal(asking(), false, 'the question does not stay in front of it');
    assert.ok(behind().includes('You already have a request open. See it below.'), behind());
    assert.ok(behind().includes(what === 'deletion' ? 'Account deletion' : 'Data export'), behind());

    // Nor is an empty list believed when it cannot be read again.
    server.held = [];
    const offline = await open([], { [route]: ALREADY_OPEN });
    offline.server.fails[READ] = LOST;
    await offline.page.press(what === 'deletion' ? 'Request deletion' : 'Request export');
    if (what === 'deletion') await offline.confirm();
    assert.doesNotMatch(offline.page.text(), NONE);
    assert.ok(offline.page.shows(UNKNOWN), offline.page.text());
  });
}

test('a request that is no longer open is not said to be', async () => {
  const { page, confirm } = await open([deletion], { 'POST /privacy/requests/deletion': ALREADY_OPEN });
  await page.press('Request deletion');
  await confirm();
  assert.ok(page.shows('already have a request open'));
  await page.press('Withdraw deletion request');
  assert.ok(!page.shows('already have a request open'), page.text());
});

test('the earliest erasure has its hour, as on the website', async () => {
  const website = load('../frontend/features/student/formatters.ts');
  const { page } = await open([deletion]);
  assert.ok(page.shows(`Earliest erasure: ${website.formatDateTime(deletion.erasable_at)}`), page.text());
});

test('a deletion that was withdrawn is not called declined, and has no date to come', async () => {
  const { page } = await open([{ ...deletion, state: 'REJECTED' }, { ...copy, state: 'COMPLETED' }]);
  assert.ok(page.shows('WITHDRAWN') && !page.shows('DECLINED'), page.text());
  assert.ok(!page.shows('Earliest erasure'), page.text());
});

test('"Your data is ready" opens the place the copy is downloaded from', () => {
  const { routeForInboxItem } = load('services/notifications/destination.ts');
  const route = routeForInboxItem({ template_code: 'IN_APP_EXPORT_READY', destination: { kind: 'PRIVACY' } });
  assert.deepEqual(route, { pathname: '/privacy-policy', params: { section: 'your-data' } });
  // And that page goes straight to it.
  const { jsx } = screen(() => null);
  const page = load('app/privacy-policy.tsx', {
    'react/jsx-runtime': jsx, 'expo-router': { useLocalSearchParams: () => route.params, useRouter: () => ({}) },
  }).default();
  assert.deepEqual([page.type, page.props.showData], ['PrivacyPolicyScreen', true]);
});
