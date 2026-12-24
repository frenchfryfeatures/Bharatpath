// A member whose plan had ended was told "Try again" on six pages, at the
// moment they might renew, and Courses' own button opened their
// profile (2026-12-23). Trying again cannot bring a plan back: say what is
// missing and open the plans.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const PLAN_ENDED = new ApiError(402, 'subscription_required', 'An active subscription is required');
const SERVER_BUSY = new ApiError(503, 'unavailable', 'The server is busy');

/** One page, on a server that answers every read with `failure`. */
async function open(file, name, failure, props = {}) {
  const went = [];
  const answer = async () => { throw failure; };
  const page = screen(() => view[name](props));
  const onView = (run) => page.react.useEffect(run, [run]);
  const services = {
    './client': { ApiError }, '@/services/api/client': { ApiError },
  };
  const courses = { ...load('services/api/courses.ts', services), listCourses: answer };
  const view = load(file, {
    ...services,
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to), canGoBack: () => true, back() {} }), useLocalSearchParams: () => ({ id: 'j1' }), useFocusEffect: onView },
    '@/hooks/useJobApplications': { useJobApplications: () => ({ byJob: {}, loading: false, reload: async () => {} }) },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/jobCarouselLayout': load('utils/jobCarouselLayout.ts'),
    '@/services/cache/screenCache': { readScreenCache: () => null, writeScreenCache() {} },
    '@/services/api/courses': courses,
    '@/services/api/interview': { ...load('services/api/interview.ts', services), getInterviewOffer: answer, listInterviewSessions: answer, getInterviewReport: answer },
    '@/services/api/jobs': { getRecommendedJobs: answer, getRelatedJobs: answer, getJobDetail: answer },
    '@/services/api/assistant': { sendAssistantMessage: answer },
    '@/components/assistant/SaathiBatch': {},
    './SaathiBatch': { useSaathiBatch: () => ({ settledOutcomes: {}, running: false, reset() {} }) },
  });
  await page.settle();
  return { page, went };
}

for (const [what, file, name, button] of [
  ['Mock interview', 'screens/interview/MockInterviewIntroScreen.tsx', 'MockInterviewIntroScreen', 'See membership plans'],
  ['Interview reports', 'screens/interview/InterviewSessionsScreen.tsx', 'InterviewSessionsScreen', 'See membership plans'],
  ['One interview report', 'screens/interview/InterviewReportScreen.tsx', 'InterviewReportScreen', 'See membership plans'],
  ['Courses', 'screens/courses/CoursesListScreen.tsx', 'CoursesListScreen', 'See membership plans'],
  ['A job', 'app/job-detail.tsx', 'default', 'See membership plans'],
]) {
  test(`${what}: an ended plan leads to the plans`, async () => {
    const { page, went } = await open(file, name, PLAN_ENDED);
    assert.ok(!/try again/i.test(page.text()), page.text());
    await page.press(button);
    assert.deepEqual(went, ['/subscription']);
  });

  test(`${what}: a busy server can still be tried again`, async () => {
    const { page } = await open(file, name, SERVER_BUSY);
    assert.match(page.text(), /try again/i);
    assert.ok(!page.text().includes(button), page.text());
  });
}

test('Home: recommended jobs wait for the membership, which the card above them sells', async () => {
  const section = ['components/jobs/RecommendedJobsSection.tsx', 'RecommendedJobsSection'];
  const props = { kind: 'matching-profile', variant: 'home' };
  const ended = await open(...section, PLAN_ENDED, props);
  assert.ok(!/try again|couldn.t load/i.test(ended.page.text()), ended.page.text());
  assert.match(ended.page.text(), /when your membership is active/);

  const busy = await open(...section, SERVER_BUSY, props);
  assert.match(busy.page.text(), /couldn.t load these recommendations\.\s*Try again/);
});

test('Saathi: an ended plan leads to the plans', async () => {
  const closed = [];
  const saathi = ['components/assistant/CareerAssistantModal.tsx', 'CareerAssistantModal'];
  const props = { visible: true, onClose: () => closed.push(true) };
  const { page, went } = await open(...saathi, PLAN_ENDED, props);
  await page.press('Find my best matches');
  assert.ok(!/try again/i.test(page.text()), page.text());
  await page.press('See membership plans');
  assert.deepEqual([went, closed.length], [['/subscription'], 1], 'the chat closes, or it covers the plans');

  const busy = await open(...saathi, SERVER_BUSY, props);
  await busy.page.press('Find my best matches');
  assert.match(busy.page.text(), /try again/i);
});
