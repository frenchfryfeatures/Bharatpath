// A page that has loaded stays when a refresh cannot reach the server (launch
// test, flag 49, 2026-12-23). The app reads a page again each time someone comes
// back to it or pulls down. One dropped connection used to replace a job, an
// application or half-filled job preferences with "Could not load", and "Your
// resume" with an offer to upload a new one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// A page's own clock would keep the test running for ever.
global.setInterval = () => 0;
global.clearInterval = () => {};

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const LOST = new ApiError(0, 'network_error', 'Cannot reach BharatPath. Check your connection and try again.');
const GONE = new ApiError(404, 'not_found', 'Not found');

/** One page on a server that answers until `failure` is set, or keeps it waiting once `slow` is. */
async function open({ file, name, props = {}, modules }, { failure = null } = {}) {
  const server = { failure };
  const answers = (value) => async () => { if (server.slow) await new Promise(() => {}); if (server.failure) throw server.failure; return typeof value === 'function' ? value() : value; };
  const toasts = [];
  const page = screen(() => view[name](props));
  const focused = new Set();
  const useFocusEffect = (run) => page.react.useEffect(() => {
    focused.add(run);
    const stop = run();
    return () => { focused.delete(run); stop?.(); };
  }, [run]);
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => ({ push() {}, replace() {}, back() {}, canGoBack: () => true }), useLocalSearchParams: () => ({ id: 'j1' }), useFocusEffect },
    '@react-navigation/native': { useFocusEffect },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/api/client': { ApiError },
    '@/services/cache/screenCache': { readScreenCache: () => undefined, writeScreenCache() {} },
    '@/components/feedback/AppToast': { AppToast: { error: (words) => toasts.push(words), success() {} } },
  };
  shared['@/hooks/useScreenRefresh'] = load('hooks/useScreenRefresh.ts', shared);
  const view = load(file, { ...shared, ...modules(answers, shared) });
  await page.settle();
  return {
    page, server, toasts,
    /** Leaves for another screen and comes back. */
    async comeBack() { [...focused].forEach((run) => run()); await page.settle(); },
    /** Pulls the page down. */
    async pull() {
      const held = page.all().find((node) => node.props.refreshControl || node.props.onRefresh);
      await (held.props.refreshControl?.props ?? held.props).onRefresh();
      await page.settle();
    },
  };
}

const drew = (type) => (page) => page.all().some((node) => node.type === type);
const application = { id: 'a1', job_id: 'j1', job_title: 'Billing Executive', employer_name: 'Sharma Traders', stage: 'VIEWED', hire_confirmation: 'NONE', created_at: '2026-12-01T05:00:00Z', history: [] };
const message = { id: 'm1', kind: 'MESSAGE', body: 'Please bring your degree certificate', created_at: '2026-12-02T05:00:00Z' };
const applicationPage = {
  file: 'screens/board/ApplicationDetailScreen.tsx', name: 'ApplicationDetailScreen', props: { applicationId: 'a1' },
  modules: (answers, shared) => ({
    './board-filters': load('screens/board/board-filters.ts', shared),
    '@/types/application': load('types/application.ts'),
    '@/utils/helpers': load('utils/helpers.ts'),
    '@/services/api/applications': { ...load('services/api/applications.ts', shared), getMyApplication: answers(application), getApplicationMessages: answers([message]) },
    '@/services/api/jobs': { getJobDetail: answers({ id: 'j1', title: 'Billing Executive' }) },
  }),
};

/** Every page that reads itself again: how it is asked to, and what must still be there. */
const PAGES = {
  'a job': {
    file: 'app/job-detail.tsx', name: 'default', again: 'pull', says: true, gone: /no longer open/,
    modules: (answers) => ({
      '@/hooks/useJobApplications': { useJobApplications: () => ({ byJob: {}, loading: false, error: null, reload: async () => {} }) },
      '@/services/api/jobs': { getJobDetail: answers({ id: 'j1', title: 'Billing Executive', application_stage: null }) },
    }),
    kept: drew('JobDetailScreen'),
  },
  'an application': { ...applicationPage, again: 'comeBack', says: true, gone: /could not be found/, kept: (page) => page.shows('Sharma Traders') && page.shows('degree certificate') },
  'your resume': {
    file: 'app/resume-details.tsx', name: 'default', again: 'comeBack', says: true,
    modules: (answers) => ({
      '@/context/AuthContext': { useAuthContext: () => ({ session: {}, candidateScore: null, setCandidateScore() {}, refreshScore() {} }) },
      '@/services/api/resume': { listResumeVersions: answers([{ resume_version_id: 'v1', current: true }]), getResumeVersionDetails: answers({ source: 'UPLOAD', parsed: {} }), getResumeScoringWindow: answers({}) },
      '@/services/api/resumeBuilder': { getResumeDraft: answers(null), getResumeTemplates: answers({ templates: [] }) },
      '@/services/api/scoring': { getMyScore: answers({ status: 'NOT_REQUESTED' }) },
      '@/services/api/subscription': { getCandidateSubscription: answers({ has_access: true }) },
      '@/services/api/career': { getResumeImport: answers({}) },
      '@/services/profile/resumeStatus': { pickCurrentVersion: (list) => list[0], hasDraftWaiting: () => false, scoringState: () => ({}), scoreUpdatesLine: () => '' },
    }),
    kept: drew('ReviewDetailsScreen'),
  },
  'job preferences': {
    file: 'screens/profile/JobPreferencesPanel.tsx', name: 'JobPreferencesPanel', again: 'comeBack',
    modules: (answers) => ({
      '@/services/api/career': {
        getJobPreferences: answers({ profile_completed: true, updated_at: '1', preferred_roles: ['Accountant'], preferred_industries: [], work_modes: [], job_types: [], shifts: [], preferred_locations: [] }),
        getJobPreferenceOptions: answers(new Proxy({}, { get: () => [] })),
      },
    }),
    kept: (page) => page.shows('Accountant'),
  },
  'interview reports': {
    file: 'screens/interview/InterviewSessionsScreen.tsx', name: 'InterviewSessionsScreen', again: 'pull', says: true,
    modules: (answers, shared) => ({
      '@/services/api/interview': { ...load('services/api/interview.ts', { ...shared, './client': { ApiError } }), listInterviewSessions: answers([{ id: 's1', state: 'EVALUATED', created_at: '2026-12-01T05:00:00Z' }]) },
    }),
    kept: (page) => page.shows('COMPLETED'),
  },
  notifications: {
    file: 'screens/notifications/NotificationScreen.tsx', name: 'NotificationScreen', again: 'pull', says: true,
    modules: (answers) => ({
      'react-native': new Proxy(reactNative, { get: (names, name) => name === 'AppState' ? { currentState: 'active', addEventListener: () => ({ remove() {} }) } : names[name] }),
      '@/services/api/notifications': { noteUnreadCount() {}, getNotificationPreferences: async () => ({ push_enabled: true }), getInbox: answers({ items: [{ id: 'n1', template_code: 'IN_APP_STAGE', body: 'Sharma Traders viewed your application', created_at: '2026-12-01T05:00:00Z' }], unread: 0, next_cursor: null }) },
      '@/services/notifications/device': { getDeviceNotificationStatus: async () => ({ status: 'granted' }), thisPhoneDisabled: async () => false },
    }),
    kept: (page) => page.shows('Sharma Traders viewed your application'),
  },
  'recommended jobs': {
    file: 'components/jobs/RecommendedJobsSection.tsx', name: 'RecommendedJobsSection', props: { kind: 'matching-profile', variant: 'home' }, again: 'comeBack',
    modules: (answers) => ({
      '@/utils/jobCarouselLayout': load('utils/jobCarouselLayout.ts'),
      '@/services/api/jobs': { getRecommendedJobs: answers({ items: [{ id: 'j1', title: 'Billing Executive' }], has_basis: true }) },
      './JobCard': { JobCard: 'JobCard' },
      './RankedItem': { RankedItem: 'RankedItem' },
    }),
    kept: drew('JobCard'),
  },
};

for (const [what, page] of Object.entries(PAGES)) {
  test(`${what} stays when a refresh cannot reach the server`, async () => {
    const opened = await open(page);
    assert.ok(page.kept(opened.page), `drawn at all: ${opened.page.text()}`);
    opened.server.failure = LOST;
    await opened[page.again]();
    assert.ok(page.kept(opened.page), `replaced by: ${opened.page.text()}`);
    // Old news shown as new is its own mistake: the person is told.
    assert.equal(opened.toasts.length, page.says ? 1 : 0, opened.toasts.join(' | '));
  });

  test(`${what}: a first visit that cannot reach the server can be tried again`, async () => {
    const opened = await open(page, { failure: LOST });
    assert.equal(page.kept(opened.page), false);
    assert.match(opened.page.text(), /try again|tap to retry/i);
    assert.doesNotMatch(opened.page.text(), /upload a resume/i);
    // And while it tries, it does not say there is nothing.
    opened.server.slow = true;
    await opened.page.press(/Retry/.test(opened.page.text()) ? 'Retry' : 'ry again');
    assert.doesNotMatch(opened.page.text(), /\byet\b|could not|couldn/i);
  });
}

for (const [what, page] of Object.entries(PAGES).filter(([, { gone }]) => gone)) {
  test(`${what} still gives way when the server says it is gone`, async () => {
    const opened = await open(page);
    opened.server.failure = GONE;
    await opened[page.again]();
    assert.equal(page.kept(opened.page), false);
    assert.match(opened.page.text(), page.gone);
  });
}

test('an employer’s messages that cannot be read are said to be missing, not left out', async () => {
  let failing = true;
  const opened = await open({ ...applicationPage, modules: (answers, shared) => {
    const modules = applicationPage.modules(answers, shared);
    modules['@/services/api/applications'].getApplicationMessages = async () => { if (failing) throw LOST; return [message]; };
    return modules;
  } });
  assert.ok(opened.page.shows('Sharma Traders'));
  assert.match(opened.page.text(), /messages from the employer could not be loaded/i);
  failing = false;
  await opened.page.press('Try again');
  assert.ok(opened.page.shows('degree certificate'));
  assert.doesNotMatch(opened.page.text(), /could not be loaded/i);
  failing = true;
  await opened.pull();
  assert.ok(opened.page.shows('degree certificate'), 'the message they had read is still there');
});

// Their own applications stay readable after a plan ends; the posting under one does not.
test('an ended plan leads from the job description under an application to the plans', async () => {
  const went = [];
  const { page } = await open({ ...applicationPage, modules: (answers, shared) => ({
    ...applicationPage.modules(answers, shared),
    'expo-router': { ...shared['expo-router'], useRouter: () => ({ push: (to) => went.push(to) }) },
    '@/services/api/jobs': { getJobDetail: async () => { throw new ApiError(402, 'subscription_required', 'An active subscription is required'); } },
  }) });
  assert.ok(page.shows('Sharma Traders'));
  assert.ok(!page.shows('could not be loaded'), page.text());
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});
