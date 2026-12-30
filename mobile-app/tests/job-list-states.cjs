// What the job list says when it has little to show, the pay on a company's job,
// and the job description kept under an application.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// A page's own clock would keep the test running for ever.
global.setInterval = () => 0;
global.clearInterval = () => {};

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const PLAN_ENDED = new ApiError(402, 'subscription_required', 'An active subscription is required');
const SERVER_BUSY = new ApiError(503, 'unavailable', 'BharatPath is busy. Try again in a minute.');
const LOST = new ApiError(0, 'network_error', 'Cannot reach BharatPath. Check your connection and try again.');
const GONE = new ApiError(404, 'job_not_found', 'This job is no longer open.');

const JOB = { id: 'j1', title: 'Billing Executive', application_stage: null };

function shared(page, went) {
  const names = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': new Proxy(reactNative, { get: (all, name) => (name === 'FlatList' ? FlatList : all[name]) }),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }), useFocusEffect: (run) => page.react.useEffect(run, [run]) },
    '@/services/api/client': { ApiError },
    '@/services/cache/screenCache': { readScreenCache: () => undefined, writeScreenCache() {} },
    '@/types/job': load('types/job.ts'),
  };
  names['@/theme/tokens'] = load('theme/tokens.ts', names);
  /** The list as a person sees it: what heads it is out of sight once they have read to the end. */
  function FlatList({ data, renderItem, onEndReached, onScrollBeginDrag, ListHeaderComponent, ListEmptyComponent, ListFooterComponent }) {
    const [atTheEnd, setAtTheEnd] = page.react.useState(false);
    const rows = data.length ? data.map((item) => renderItem({ item })) : ListEmptyComponent;
    return page.jsx.jsx('List', {
      onEndReached() { setAtTheEnd(true); onEndReached(); },
      onScrollBeginDrag,
      children: [atTheEnd ? null : ListHeaderComponent, rows, ListFooterComponent],
    });
  }
  return names;
}

/** The real job list. `answer` is given what the list asked the server for. */
async function jobList(answer) {
  const went = [];
  const page = screen(() => view.JobsFeedScreen({}));
  const names = shared(page, went);
  names['@/services/api/jobs'] = { searchJobs: answer, getFeedbackRevision: () => 0, rankingEvent: async () => true };
  names['@/hooks/useJobs'] = load('hooks/useJobs.ts', names);
  names['@/hooks/useJobApplications'] = { useJobApplications: () => ({ byJob: {}, loading: false, error: null, reload: async () => {} }) };
  const view = load('screens/jobs/JobsFeedScreen.tsx', names);
  // The list asks a moment after it opens, or after a filter changes.
  const wait = async (ms = 5) => { await page.settle(); await new Promise((resolve) => setTimeout(resolve, ms)); await page.settle(); };
  await wait();
  const drawn = (type) => page.all().find((node) => node.type === type);
  return {
    page, went,
    hasJob: () => Boolean(drawn('JobCard')),
    async scrollToTheEnd() { drawn('List').props.onScrollBeginDrag?.(); drawn('List').props.onEndReached(); await wait(); },
    /** The phone says it again whenever what is under the list changes height, with nobody touching it. */
    async endReachedAgain() { drawn('List').props.onEndReached(); await wait(); },
    /** Asked once they stop typing, so it is waited for. */
    async search(words) { drawn('TextInput').props.onChangeText(words); await wait(330); },
    filters: () => drawn('JobFiltersSheet').props,
    async apply(filters) { drawn('JobFiltersSheet').props.onApply(filters); drawn('JobFiltersSheet').props.onClose(); await wait(); },
  };
}

/** The first page of jobs, a next page that fails once, and then that page. */
const nextPageFails = (failure) => async ({ cursor }) => {
  if (!cursor) return { items: [JOB], next_cursor: 'page-2' };
  if (failure) { const refusal = failure; failure = null; throw refusal; }
  return { items: [{ ...JOB, id: 'j2' }], next_cursor: null };
};

test('a plan that ends while the list is read leads to the plans', async () => {
  const { page, went, hasJob, scrollToTheEnd } = await jobList(nextPageFails(PLAN_ENDED));
  await scrollToTheEnd();
  assert.ok(hasJob(), 'the jobs already read stay');
  assert.match(page.text(), /Membership is required to see jobs/);
  assert.ok(!page.shows('Retry'), page.text());
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('the search box holds what one search can carry', async () => {
  const { page } = await jobList(async () => ({ items: [JOB], next_cursor: null }));
  assert.equal(page.all().find((node) => node.type === 'TextInput').props.maxLength, 100);
});

test('a busy server while the list is read can be asked again', async () => {
  const { page, scrollToTheEnd } = await jobList(nextPageFails(SERVER_BUSY));
  await scrollToTheEnd();
  assert.match(page.text(), /BharatPath is busy.* Retry/);
  assert.ok(!page.shows('See membership plans'), page.text());
  // Reading on asks again too, and then nothing is wrong any more.
  await scrollToTheEnd();
  assert.doesNotMatch(page.text(), /busy|Retry/);
});

test('a next page that failed is asked for once, and then only by the student', async () => {
  const asked = [];
  let offline = true;
  const { page, scrollToTheEnd, endReachedAgain } = await jobList(async ({ cursor }) => {
    asked.push(cursor ?? 'first');
    if (!cursor) return { items: [JOB], next_cursor: 'page-2' };
    if (offline) throw LOST;
    return { items: [{ ...JOB, id: 'j2' }], next_cursor: null };
  });
  await scrollToTheEnd();
  for (let i = 0; i < 5; i++) await endReachedAgain();
  assert.deepEqual(asked, ['first', 'page-2'], 'a phone with no connection asked without end');
  offline = false;
  await page.press('Retry');
  assert.deepEqual(asked, ['first', 'page-2', 'page-2'], 'the page that failed, not the list from its start');
  assert.equal(page.all().filter((node) => node.type === 'JobCard').length, 2);
  assert.ok(!page.shows('Retry'), page.text());
});

test('an empty list promises nothing, and opens the filters', async () => {
  const { page, filters, apply, search } = await jobList(async () => ({ items: [], next_cursor: null }));
  // Only someone who allowed job suggestions is ever told about a new job.
  assert.doesNotMatch(page.text(), /tell you|let you know|notify/i);
  assert.match(page.text(), /check back soon/i);
  await page.press('Change filters');
  assert.equal(filters().visible, true);

  await apply({ ...filters().currentFilters, location: 'Pune' });
  assert.equal(filters().visible, false);
  assert.match(page.text(), /No jobs match these filters Try clearing a filter/);
  await page.press('Change filters');
  assert.equal(filters().visible, true);

  await page.press('Reset filters');
  await search('zzz');
  assert.match(page.text(), /No results found Try a different search/);
});

// The website's own function. It imports zod, which the app does not have and this test does not need.
const anything = new Proxy(() => {}, { get: () => anything, apply: () => anything });
const website = load('../frontend/features/jobs/external-job-summary.ts', { zod: { z: anything } });

test('the pay on a company job reads as it does on the website', async () => {
  const page = screen(() => view.ExternalJobCard({ job, onPress() {} }));
  const view = load('components/jobs/JobCard.tsx', { ...shared(page, []), '@/utils/helpers': load('utils/helpers.ts') });
  const pays = (minimum_minor, maximum_minor, period) => ({
    id: 'e1', title: 'Store Manager', company: 'Deccan Retail', locations: ['Pune'],
    compensation: { currency: 'INR', minimum_minor, maximum_minor, period },
  });
  const job = pays(60_000_000, null, 'annual');
  await page.settle();
  assert.ok(page.shows('From ₹6,00,000 / year'), page.text());

  for (const [minimum, maximum] of [[2_500_000, null], [null, 2_500_000], [2_500_000, 2_500_000], [2_500_000, 4_000_000]]) {
    for (const period of ['annual', 'monthly', 'daily', 'hourly', null]) {
      const pay = pays(minimum, maximum, period);
      assert.equal(view.externalSalaryLabel(pay), website.externalSalaryLabel(pay));
    }
  }
  assert.equal(view.externalSalaryLabel({ ...job, compensation: null }), 'Salary not disclosed');
});

/** The real page of one application, on a server whose answer about the job is `server.job`. */
async function application() {
  const went = [];
  const server = { job: async () => ({ ...JOB, description: 'Prepare GST returns each month' }) };
  const page = screen(() => view.ApplicationDetailScreen({ applicationId: 'a1' }));
  const names = shared(page, went);
  names['@/hooks/useScreenRefresh'] = load('hooks/useScreenRefresh.ts', names);
  const view = load('screens/board/ApplicationDetailScreen.tsx', {
    ...names,
    './board-filters': load('screens/board/board-filters.ts', names),
    '@/types/application': load('types/application.ts'),
    '@/utils/helpers': load('utils/helpers.ts'),
    '@/services/api/applications': {
      ...load('services/api/applications.ts', names),
      getMyApplication: async () => ({ id: 'a1', job_id: 'j1', job_title: 'Billing Executive', employer_name: 'Sharma Traders', stage: 'VIEWED', hire_confirmation: 'NONE', created_at: '2026-12-01T05:00:00Z', history: [] }),
      getApplicationMessages: async () => [],
    },
    '@/services/api/jobs': { getJobDetail: () => server.job() },
    '@/screens/jobs/JobDetailScreen': { JobDescriptionSections: ({ job }) => page.jsx.jsx('Text', { children: job.description }) },
  });
  await page.settle();
  assert.ok(page.shows('Prepare GST returns'), page.text());
  return {
    page, went,
    async pull(failure) {
      server.job = async () => { throw failure; };
      await page.all().find((node) => node.props.refreshControl).props.refreshControl.props.onRefresh();
      await page.settle();
    },
  };
}

test('a dropped connection keeps the job description under an application', async () => {
  const { page, pull } = await application();
  await pull(LOST);
  assert.ok(page.shows('Prepare GST returns'), page.text());
  assert.ok(!page.shows('could not be loaded'), page.text());
});

test('the job description goes when the job has closed or the plan has ended', async () => {
  const closed = await application();
  await closed.pull(GONE);
  assert.ok(!closed.page.shows('Prepare GST returns'));
  assert.match(closed.page.text(), /no longer published/);

  const ended = await application();
  await ended.pull(PLAN_ENDED);
  assert.ok(!ended.page.shows('Prepare GST returns'));
  await ended.page.press('See membership plans');
  assert.deepEqual(ended.went, ['/subscription']);
});

test('while a search runs, an empty list says only what was already answered', async () => {
  let answer = async () => ({ items: [], next_cursor: null });
  const { page, filters, apply, search } = await jobList((query) => answer(query));
  assert.match(page.text(), /check back soon/i);
  answer = () => new Promise(() => {});
  await search('welder');
  assert.ok(!page.shows('No results found'), 'nobody has looked yet');
  answer = async () => { throw LOST; };
  await search('');
  await apply({ ...filters().currentFilters, location: 'Pune' });
  assert.ok(page.shows('Try again'), page.text());
  answer = () => new Promise(() => {});
  await page.press('Try again');
  assert.doesNotMatch(page.text(), /No jobs match|No results found/);
});
