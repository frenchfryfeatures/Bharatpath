// Similar jobs are an extra. Until there are some to show, the section is not on
// the page at all, heading included (asked for on 2026-12-23). The website's side
// is frontend/tests/similar-jobs.test.mjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const some = async () => ({ items: [{ id: 'j2', title: 'Billing Executive' }], has_basis: true });
const offline = async () => { throw new Error('offline'); };
const NOTHING_TO_SHOW = {
  'while they load': () => new Promise(() => {}),
  'when there are none': async () => ({ items: [], has_basis: true }),
  'before the first application': async () => ({ items: [], has_basis: false }),
  'when they cannot be loaded': offline,
  'without a membership': async () => { throw Object.assign(new Error('Payment required'), { status: 402 }); },
};

/** The section, on a server that gives `answer` until it is changed, and `feed` as the Jobs tab. */
async function open(props, answer, feed = async () => ({ items: [] })) {
  const server = { answer, feed };
  const ask = () => server.answer();
  const page = screen(() => view.RecommendedJobsSection(props));
  let focus;
  const view = load('components/jobs/RecommendedJobsSection.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'expo-router': { useFocusEffect: (run) => { focus = run; page.react.useEffect(run, [run]); } },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/jobCarouselLayout': load('utils/jobCarouselLayout.ts'),
    '@/services/cache/screenCache': { readScreenCache: () => undefined, writeScreenCache() {} },
    '@/services/api/courses': { isSubscriptionRequiredError: (error) => error.status === 402 },
    '@/services/api/jobs': { getRecommendedJobs: ask, getRelatedJobs: ask, searchJobs: (query) => server.feed(query) },
  });
  await page.settle();
  return { page, server, async comeBack() { focus(); await page.settle(); } };
}
const cards = (page) => page.all().filter((node) => node.type === 'JobCard' || node.type === 'ExternalJobCard').length;

for (const [where, props, heading] of [
  ['Home', { kind: 'similar-to-applied', variant: 'home' }, 'Similar Jobs'],
  ['A job', { kind: 'matching-profile', excludeJobId: 'j1', heading: 'Recommended jobs' }, 'Recommended jobs'],
]) {
  for (const [when, answer] of Object.entries(NOTHING_TO_SHOW)) {
    test(`${where}: no similar jobs section ${when}`, async () => {
      const { page } = await open(props, answer);
      assert.equal(page.all().length, 0, page.text());
    });
  }

  test(`${where}: the section appears once it has a job, and stays when a refresh fails`, async () => {
    const { page, server, comeBack } = await open(props, NOTHING_TO_SHOW['when there are none']);
    server.answer = some;
    await comeBack();
    assert.ok(page.shows(heading), page.text());
    assert.equal(cards(page), 1);
    server.answer = offline;
    await comeBack();
    assert.equal(cards(page), 1);
  });
}

test('A job is not similar to itself', async () => {
  const { page } = await open({ kind: 'matching-profile', excludeJobId: 'j2' }, some);
  assert.equal(page.all().length, 0, page.text());
});

test('Home: jobs for the profile still say how to get some', async () => {
  const { page } = await open({ kind: 'matching-profile', variant: 'home' }, NOTHING_TO_SHOW['before the first application']);
  assert.match(page.text(), /Recommended Jobs[^]*Add your skills, experience and preferences/);
});

const HOME = { kind: 'matching-profile', variant: 'home' };
const open2 = async () => ({ items: [{ id: 't1', title: 'Cashier' }, { id: 't2', title: 'Clerk', provider: 'lever' }] });
const nothing = async () => ({ items: [], has_basis: true });

test('Home: with nothing matched, the Jobs tab\'s own first ten are shown', async () => {
  let asked;
  const { page } = await open(HOME, nothing, (query) => { asked = query; return open2(); });
  assert.deepEqual(asked, { limit: 10, exclude_applied: true });
  assert.equal(cards(page), 2);
  assert.match(page.text(), /Top jobs to get you started/);
  assert.doesNotMatch(page.text(), /Based on your profile/);
});

test('Home: top jobs still say how to get matched ones', async () => {
  const { page } = await open(HOME, NOTHING_TO_SHOW['before the first application'], open2);
  assert.match(page.text(), /Add skills to your profile/);
});

test('Home: top jobs already on the page stay when a refresh fails', async () => {
  const { page, server, comeBack } = await open(HOME, nothing, open2);
  server.feed = offline;
  await comeBack();
  assert.equal(cards(page), 2);
});

test('Home: top jobs that cannot be loaded can be asked for again', async () => {
  const { page } = await open(HOME, nothing, offline);
  assert.match(page.text(), /Try again/);
});
