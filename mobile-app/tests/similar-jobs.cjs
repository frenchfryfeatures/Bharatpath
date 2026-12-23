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

/** The section, on a server that gives `answer` until it is changed. */
async function open(props, answer) {
  const server = { answer };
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
    '@/services/api/jobs': { getRecommendedJobs: ask, getRelatedJobs: ask },
  });
  await page.settle();
  return { page, server, async comeBack() { focus(); await page.settle(); } };
}
const cards = (page) => page.all().filter((node) => node.type === 'JobCard').length;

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
