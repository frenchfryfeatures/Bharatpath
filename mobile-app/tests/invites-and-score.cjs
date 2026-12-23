// Web and app, kept the same (2026-12-15): the Board tab is Invites first; the
// invitation list follows the web Invites page's rules; the Profile's
// "Active applications" tile counts one page of ACTIVE applications exactly as
// the web does; the score pages and the privacy policy say what the website's
// do. Where the website's own source holds the words, the test reads it, so
// editing one side alone fails here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const web = path.resolve(root, '../frontend');

function load(relative, dependencies = {}, base = root) {
  const filename = path.resolve(base, relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.require = (name) => (name in dependencies ? dependencies[name] : require(name));
  loaded._compile(compiled, filename);
  return loaded.exports;
}

class ApiError extends Error {
  constructor(status) {
    super('api');
    this.status = status;
  }
}

function invite(over) {
  return {
    id: 'i1',
    job_id: 'j1',
    job_title: 'Data Analyst',
    employer_name: 'Acme',
    status: 'INVITED',
    application_id: null,
    created_at: '2026-12-01T10:00:00Z',
    answered_at: null,
    ...over,
  };
}

const filters = load('screens/board/invite-filters.ts');

test('the invitation list is searched, filtered and ordered as the web page does', () => {
  const items = [
    invite({ id: 'a', employer_name: 'Zeta', job_title: 'Designer', created_at: '2026-12-03T00:00:00Z' }),
    invite({ id: 'b', employer_name: 'Acme', job_title: 'Data Analyst', status: 'ACCEPTED', created_at: '2026-12-01T00:00:00Z' }),
    invite({ id: 'c', employer_name: 'Acme', job_title: null, status: 'DECLINED', created_at: '2026-12-02T00:00:00Z' }),
  ];
  assert.deepEqual(filters.inviteCompanies(items), ['Acme', 'Zeta']);

  // Search covers the role and the company; the company filter is exact.
  assert.deepEqual(filters.matchInvitations(items, 'analyst', '').map((i) => i.id), ['b']);
  assert.deepEqual(filters.matchInvitations(items, 'zet', '').map((i) => i.id), ['a']);
  assert.deepEqual(filters.matchInvitations(items, '', 'Acme').map((i) => i.id), ['b', 'c']);

  // Status counts ignore the status tab itself and respect search and company.
  const acme = filters.matchInvitations(items, '', 'Acme');
  assert.equal(filters.inviteCount(acme, 'all'), 2);
  assert.equal(filters.inviteCount(acme, 'ACCEPTED'), 1);
  assert.equal(filters.inviteCount(acme, 'INVITED'), 0);

  const everything = filters.matchInvitations(items, '', '');
  assert.deepEqual(filters.visibleInvitations([...everything], 'all', 'newest').map((i) => i.id), ['a', 'c', 'b']);
  assert.deepEqual(filters.visibleInvitations([...everything], 'all', 'oldest').map((i) => i.id), ['b', 'c', 'a']);
  assert.deepEqual(filters.visibleInvitations([...everything], 'all', 'company').map((i) => i.id), ['c', 'b', 'a']);
  assert.deepEqual(filters.visibleInvitations([...everything], 'DECLINED', 'newest').map((i) => i.id), ['c']);
});

test('an invitation to a job that left the board cannot be accepted', () => {
  assert.equal(filters.canAccept(invite({})), true);
  assert.equal(filters.canAccept(invite({ job_title: null })), false);
  assert.equal(filters.canAccept(invite({ status: 'ACCEPTED' })), false);
});

test('empty states and confirmations use the web page’s words', () => {
  assert.equal(filters.emptyInviteTitle(0, false, 'all'), 'No invitations yet');
  assert.equal(filters.emptyInviteTitle(3, true, 'all'), 'No matching invitations');
  assert.equal(filters.emptyInviteTitle(3, false, 'INVITED'), 'You’re all caught up');
  assert.equal(filters.emptyInviteTitle(3, false, 'DECLINED'), 'No declined invitations');
  const accept = filters.confirmInviteText(invite({}), true);
  assert.equal(accept.title, 'Accept invitation?');
  assert.match(accept.message, /Data Analyst · Acme\./);
  assert.match(filters.confirmInviteText(invite({}), false).message, /This is final\./);

  const webPage = fs.readFileSync(path.join(web, 'features/student/invites/invites-page.tsx'), 'utf8');
  for (const label of ['Awaiting response', 'Accepted', 'Declined', 'Cancelled']) {
    assert.ok(webPage.includes(label), `the web Invites page no longer says "${label}"`);
  }
});

test('accepting an invitation tells the application screens; declining does not', async () => {
  const published = [];
  const answers = {
    accept: invite({ status: 'ACCEPTED', application_id: 'app-1' }),
    decline: invite({ status: 'DECLINED', application_id: null }),
  };
  const calls = [];
  const invitations = load('services/api/invitations.ts', {
    './client': {
      ApiError,
      apiRequest: async (endpoint, options = {}) => {
        calls.push([options.method || 'GET', endpoint]);
        return answers[endpoint.split('/').pop()];
      },
    },
    '@/services/applicationEvents': { publishApplicationChange: (change) => published.push(change) },
  });
  await invitations.answerInvitation('i1', 'accept');
  assert.deepEqual(calls[0], ['POST', '/candidate/shortlist-invitations/i1/accept']);
  assert.deepEqual(published, [{ id: 'app-1', job_id: 'j1', stage: 'SHORTLISTED' }]);
  await invitations.answerInvitation('i1', 'decline');
  assert.equal(published.length, 1);

  assert.equal(invitations.inviteErrorMessage(new ApiError(409), 'x'), 'This invitation has already been answered or withdrawn.');
  assert.equal(invitations.inviteErrorMessage(new Error('boom'), 'fallback'), 'fallback');
});

test('listing invitations walks every page and drops repeats', async () => {
  const urls = [];
  const pages = {
    first: { items: [invite({ id: 'a' }), invite({ id: 'b' })], next_cursor: 'c2' },
    c2: { items: [invite({ id: 'b' }), invite({ id: 'c' })], next_cursor: null },
  };
  const invitations = load('services/api/invitations.ts', {
    './client': {
      ApiError,
      apiRequest: async (endpoint) => {
        urls.push(endpoint);
        return endpoint.includes('cursor=c2') ? pages.c2 : pages.first;
      },
    },
    '@/services/applicationEvents': { publishApplicationChange() {} },
  });
  const all = await invitations.listInvitations();
  assert.deepEqual(all.map((i) => i.id), ['a', 'b', 'c']);
  assert.equal(urls.length, 2);
  assert.ok(urls[0].includes('limit=100'));
});

test('the Active applications tile counts one page of ACTIVE applications, as the web does', async () => {
  const urls = [];
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  const applications = load('services/api/applications.ts', {
    './client': {
      ApiError,
      apiRequest: async (endpoint) => {
        urls.push(endpoint);
        return urls.length === 1 ? { items: items(7), next_cursor: null } : { items: items(100), next_cursor: 'more' };
      },
    },
    '@/services/applicationEvents': { publishApplicationChange() {} },
    '@/types/application': {},
  });
  const few = await applications.countActiveApplications();
  assert.deepEqual(few, { count: 7, hasMore: false });
  assert.equal(applications.formatActiveApplicationCount(few), '7');
  const many = await applications.countActiveApplications();
  assert.equal(applications.formatActiveApplicationCount(many), '100+');
  assert.ok(urls.every((u) => u.includes('status=ACTIVE') && u.includes('limit=100')));

  // The website asks for the same thing.
  const profile = fs.readFileSync(path.join(web, 'features/student/profile/student-profile.tsx'), 'utf8');
  assert.match(profile, /useGetStudentApplicationCountQuery\("ACTIVE"\)/);
  assert.ok(profile.includes('Active applications'));
  assert.ok(fs.readFileSync(path.join(root, 'screens/profile/ProfileScreen.tsx'), 'utf8').includes('Active applications'));
});

test('the Board tab is labeled Track, and application notices still open the applications view', () => {
  const tabs = fs.readFileSync(path.join(root, 'components/navigation/BottomTabBar.tsx'), 'utf8');
  assert.match(tabs, /name: 'board', label: 'Track'/);
  const destination = load('services/notifications/destination.ts');
  const applications = { pathname: '/board', params: { view: 'applications' } };
  assert.deepEqual(destination.routeForDestination({ kind: 'APPLICATIONS' }), applications);
  assert.deepEqual(destination.routeForDestination({ kind: 'APPLICATION' }), applications);
  assert.equal(destination.routeForDestination({ kind: 'APPLICATION', id: '0b0c1e0e-1a2b-4c3d-8e4f-0123456789ab' }).pathname, '/application-detail');
  // An invitation notice lands on the Invites view, the tab\u2019s own default.
  assert.equal(destination.routeForTemplate('IN_APP_SHORTLIST_INVITED'), '/board');
  const route = fs.readFileSync(path.join(root, 'app/board.tsx'), 'utf8');
  assert.match(route, /InvitesScreen/);
  assert.match(route, /ApplicationBoardScreen/);
});

// --- score pages ------------------------------------------------------------

const scoreView = load('screens/score/score-view.ts');
const scale = {
  lowest: 700,
  highest: 1000,
  bands: [
    { band: 'STRONG', lowest: 865, highest: 1000 },
    { band: 'ENTRY', lowest: 700, highest: 769 },
    { band: 'SOLID', lowest: 820, highest: 864 },
    { band: 'DEVELOPING', lowest: 770, highest: 819 },
  ],
};

test('the band strip fills up to the candidate’s band and says nothing about the next one', () => {
  const at = (band, value) => scoreView.bandSegments(scale, band, value).map((s) => `${s.band}:${s.reached ? 1 : 0}`);
  assert.deepEqual(at('SOLID', 830), ['ENTRY:1', 'DEVELOPING:1', 'SOLID:1', 'STRONG:0']);
  // No band code: the value places the candidate.
  assert.deepEqual(at(null, 775), ['ENTRY:1', 'DEVELOPING:1', 'SOLID:0', 'STRONG:0']);
  // Neither places them: nothing is filled.
  assert.deepEqual(at(null, null), ['ENTRY:0', 'DEVELOPING:0', 'SOLID:0', 'STRONG:0']);
  for (const segment of scoreView.bandSegments(scale, 'ENTRY', 710)) {
    assert.deepEqual(Object.keys(segment).sort(), ['band', 'reached']);
  }
});

test('"last computed" is written in India time and tolerates a missing date', () => {
  assert.equal(scoreView.formatComputedAt(null), null);
  assert.equal(scoreView.formatComputedAt('not a date'), null);
  assert.match(scoreView.formatComputedAt('2026-12-12T10:45:00Z'), /12 Dec 2026/);
  assert.match(scoreView.formatComputedAt('2026-12-12T10:45:00Z'), /4:15/);
});

test('the score pages say what the website’s say', () => {
  const read = (file) => fs.readFileSync(path.join(web, 'features/student/score', file), 'utf8').replace(/\s+/g, ' ');
  const breakdown = read('score-breakdown.tsx');
  const suggestions = read('suggestions.tsx');
  // The words for a missing score are shared by every page, in their own file.
  const reveal = read('score-reveal.tsx') + read('missing-score.ts');
  const { SCORE_DETAILS, SCORE_IMPROVE, SCORE_NOTE, SCORE_PAGE_TITLE, SCORE_PENDING_TITLE, SCORE_PENDING_MESSAGE } = scoreView;
  for (const text of [SCORE_DETAILS.title, SCORE_DETAILS.heading, SCORE_DETAILS.note, SCORE_DETAILS.button]) {
    assert.ok(breakdown.includes(text), `the web breakdown page does not say: ${text}`);
  }
  for (const text of [SCORE_IMPROVE.title, SCORE_IMPROVE.heading, SCORE_IMPROVE.note, SCORE_IMPROVE.button]) {
    assert.ok(suggestions.includes(text), `the web resume-update page does not say: ${text}`);
  }
  for (const text of [SCORE_PAGE_TITLE, SCORE_NOTE, SCORE_PENDING_TITLE, SCORE_PENDING_MESSAGE]) {
    assert.ok(reveal.includes(text), `the web score page does not say: ${text}`);
  }
  // Both pages are reachable from both score screens.
  assert.ok(reveal.includes('/student/score/breakdown') && reveal.includes('/student/score/improve'));
  const app = fs.readFileSync(path.join(root, 'screens/score/ScoreScreen.tsx'), 'utf8');
  assert.ok(app.includes('SCORE_DETAILS.title') && app.includes('SCORE_IMPROVE.title'));
});

// --- the privacy policy -----------------------------------------------------

test('the web privacy policy is the app’s', () => {
  const policy = load('features/student/privacy/policy-content.ts', { '@/lib/site': { CONTACT_EMAIL: 'hello@bharatpath.com' } }, web);
  const screen = fs.readFileSync(path.join(root, 'screens/profile/PrivacyPolicyScreen.tsx'), 'utf8');
  const fromApp = [...screen.matchAll(/\{ title: '([^']+)', text: (['`])(.+?)\2 \}/g)].map((m) => ({ title: m[1], text: m[3].replace('${CONTACT_EMAIL}', 'hello@bharatpath.com') }));
  assert.ok(fromApp.length >= 9, 'could not read the app’s policy sections');
  assert.deepEqual([...policy.PRIVACY_POLICY_SECTIONS, policy.OFFERS_CLAUSE], fromApp);
  const updated = screen.match(/Last updated:? ([0-9]+ [A-Za-z]+ [0-9]{4})/);
  assert.ok(updated, 'could not read the app’s policy date');
  assert.equal(policy.PRIVACY_POLICY_UPDATED, updated[1]);
});

test('everything the app’s Profile reaches, the web Profile reaches too', () => {
  const profile = fs.readFileSync(path.join(web, 'features/student/profile/student-profile.tsx'), 'utf8');
  for (const [label, href] of [
    ['Saved jobs', '/student/profile/saved-jobs'],
    ['Subscription', '/student/subscription'],
    ['Contact support', '/student/support'],
    ['Privacy policy', '/student/profile/privacy-policy'],
    ['Add-ons', '/student/profile/addons'],
    ['Skill courses', '/student/courses'],
  ]) {
    assert.ok(profile.includes(label), `the web Profile has no "${label}" row`);
    assert.ok(profile.includes(href), `the web Profile does not go to ${href}`);
  }
  for (const route of ['saved-jobs', 'privacy-policy']) {
    assert.ok(fs.existsSync(path.join(web, 'app/(portal)/student/profile', route, 'page.tsx')), `no web route for ${route}`);
  }
});

// --- data rights, and the retired Attribute check ---------------------------

test('export and deletion live in the Privacy policy on both, and nowhere else', () => {
  const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
  // Website: on the policy page, no longer under Profile views.
  assert.match(read(web, 'features/student/privacy/privacy-policy.tsx'), /<DataRights \/>/);
  assert.doesNotMatch(read(web, 'features/student/privacy/who-saw-me.tsx'), /DataRights/);
  // App: inside the policy screen.
  assert.match(read(root, 'screens/profile/PrivacyPolicyScreen.tsx'), /<DataRightsSection \/>/);
  for (const file of ['app/who-has-seen-me.tsx', 'screens/profile/WhoHasSeenMeScreen.tsx']) {
    assert.doesNotMatch(read(root, file), /DataRights/);
  }
});

test('the app Profile has no row it cannot draw', () => {
  const screen = fs.readFileSync(path.join(root, 'screens/profile/ProfileScreen.tsx'), 'utf8');
  const route = fs.readFileSync(path.join(root, 'app/you.tsx'), 'utf8');
  assert.doesNotMatch(screen, /onDownloadDataPress|onAttributeReportPress|Attribute report/);
  assert.doesNotMatch(route, /onDownloadDataPress|onAttributeReportPress|attribute-report/);
});

test('the Attribute check is gone from both, pages, code and links', () => {
  const gone = [
    [web, 'app/(portal)/student/attribute'],
    [web, 'features/student/addons/attribute-intro.tsx'],
    [root, 'app/attribute-check.tsx'],
    [root, 'app/attribute-quiz.tsx'],
    [root, 'app/attribute-report.tsx'],
    [root, 'screens/attribute-check'],
    [root, 'services/api/questionnaire.ts'],
  ];
  for (const [base, relative] of gone) {
    assert.ok(!fs.existsSync(path.join(base, relative)), `${relative} should have been removed`);
  }
  const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
  assert.doesNotMatch(layout, /attribute-/);
  for (const file of [
    'features/student/shell/student-header.tsx',
    'features/student/shell/student-app-shell.tsx',
    'features/student/loading/student-portal-loading.tsx',
    'store/student/student.api.ts',
  ]) {
    assert.doesNotMatch(fs.readFileSync(path.join(web, file), 'utf8'), /\/student\/attribute|Questionnaire|AttributeLoading/, file);
  }
});
