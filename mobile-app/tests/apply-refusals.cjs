// What a student sees when an application is refused, on the job page and in
// Saathi: why, and where to go next. And where one that went through is found.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// A message on screen takes itself away after a while; the test does not wait for it.
const later = global.setTimeout;
global.setTimeout = (run, ms) => { const timer = later(run, ms); timer.unref?.(); return timer; };

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
// The client puts a refusal into words before a screen sees it.
const { refusalMessage } = load('services/api/errorMessages.ts');
const refused = (status, code) => new ApiError(status, code, refusalMessage(code, '', status));
const PLAN_ENDED = refused(402, 'subscription_required');
const JOB_CLOSED = refused(404, 'job_not_found');
const SCORE_TOO_LOW = refused(403, 'eligibility_below_threshold');
const NO_SCORE = refused(409, 'score_pending');
const LOST = new ApiError(0, 'network_error', 'Cannot reach BharatPath.');
const UNDER_REVIEW = refused(409, 'profile_under_review');

const ASKS = [{ id: 'q1', question: 'Have you prepared GST returns before?', type: 'YES_NO', options: ['Yes', 'No'], mandatory: true }];
const ASKS_NOTHING = [];

const still = { start: (done) => done?.() };
const phone = (page) => new Proxy(reactNative, {
  get: (names, name) => ({
    // A closed window draws nothing, and takes what was in it away.
    Modal: ({ visible, children }) => (visible ? children : null),
    Animated: { ...names.Animated, timing: () => still, parallel: () => still },
    Keyboard: { ...names.Keyboard, dismiss() {} },
    TextInput: (props) => page.jsx.jsx('Field', props),
  }[name] ?? names[name]),
});

/** What the job page and Saathi share. `reading` and `sending` are how the server refuses a job and an application. */
function shared(page, went, { questions = ASKS_NOTHING, stage = null, reading, sending }) {
  const apiRequest = async (path) => {
    const refusal = path === '/candidate/applications' ? sending : reading;
    if (refusal) throw refusal;
    return {
      id: path.slice(-2), title: 'Billing Executive', employer_name: 'Deccan Retail', application_stage: stage, eligibility: 'ELIGIBLE',
      skills: [], salary_disclosed: false, details: {}, screening: { version: 'v1', questions },
    };
  };
  const names = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': phone(page),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', SafeAreaProvider: 'SafeAreaProvider', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }), useLocalSearchParams: () => ({ id: 'j1' }) },
    '@/services/api/client': { ApiError, apiRequest },
    './client': { ApiError, apiRequest },
    '@/utils/screening': load('utils/screening.ts'),
    '@/utils/applyBatch': load('utils/applyBatch.ts'),
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
    '@/services/api/auth': { getCurrentSession: async () => ({ userId: 'asha' }) },
  };
  names['@/theme/tokens'] = load('theme/tokens.ts', names);
  names['@/services/api/courses'] = load('services/api/courses.ts', names);
  names['@/services/api/jobs'] = load('services/api/jobs.ts', names);
  names['@/components/jobs/ScreeningQuestionField'] = load('components/jobs/ScreeningQuestionField.tsx', names);
  return names;
}

/** The real job page, opened from the list of jobs. */
async function jobPage(server) {
  const went = [];
  let router;
  const page = screen(() => {
    const [at, setAt] = page.react.useState('job');
    router = { push: (to) => went.push(to), replace: (to) => went.push(to), back: () => setAt('list') };
    return [
      page.jsx.jsx(toast.AppToastRoot, {}),
      at === 'job' ? page.jsx.jsx(route.default, {}) : page.jsx.jsx('Text', { children: 'The list of jobs' }),
    ];
  });
  const names = shared(page, went, server);
  names['expo-router'] = { ...names['expo-router'], useRouter: () => router };
  const toast = names['@/components/feedback/AppToast'] = load('components/feedback/AppToast.tsx', names);
  names['@/components/layout/AppModal'] = load('components/layout/AppModal.tsx', names);
  names['@/components/resume-builder/PreviewDialog'] = load('components/resume-builder/PreviewDialog.tsx', names);
  names['@/services/api/resume'] = {
    listResumeVersions: async () => [{ resume_version_id: 'v1', current: true }],
    previewResumeVersion: async () => ({ pages: ['page-1'], truncated: false }),
  };
  names['@/utils/applicationResume'] = load('utils/applicationResume.ts');
  names['@/screens/jobs/JobDetailScreen'] = load('screens/jobs/JobDetailScreen.tsx', {
    ...names,
    '@/components/jobs/ApplyResumePreview': load('components/jobs/ApplyResumePreview.tsx', names),
    '@/components/jobs/ScreeningQuestionsSheet': load('components/jobs/ScreeningQuestionsSheet.tsx', names),
    '@/services/api/savedJobs': { useSavedJob: () => ({ saved: false, pending: false }) },
    '@/services/api/scoring': { getMyScore: async () => ({ status: 'NOT_REQUESTED' }) },
    '@/screens/score/score-view': load('screens/score/score-view.ts'),
    '@/types/application': load('types/application.ts'),
    '@/utils/helpers': load('utils/helpers.ts'),
    '@/utils/jobLocations': load('utils/jobLocations.ts'),
  });
  const route = load('app/job-detail.tsx', {
    ...names,
    '@/hooks/useJobApplications': { useJobApplications: () => ({ byJob: {}, loading: false, error: null, reload: async () => {} }) },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
  });
  await page.settle();
  return { page, went };
}

/** Applying on that page, up to the server's refusal. */
async function refusedOnTheJobPage(server) {
  const { page, went } = await jobPage(server);
  await page.press('Review resume & apply');
  assert.ok(page.shows('Review your resume'), page.text());
  await page.press('Next');
  if (server.questions.length) {
    assert.ok(page.shows('A few questions'), page.text());
    await page.press('Yes');
    await page.press('Submit application');
  }
  return { page, went };
}

const noWindowIsOpen = (page) => {
  assert.ok(!page.shows('A few questions'), page.text());
  assert.ok(!page.shows('Review your resume'), page.text());
};

for (const [from, questions] of [['the resume check', ASKS_NOTHING], ['the employer’s questions', ASKS]]) {
  test(`a job that closed meanwhile says so on the way back, from ${from}`, async () => {
    const { page } = await refusedOnTheJobPage({ questions, sending: JOB_CLOSED });
    assert.ok(page.shows('The list of jobs'), page.text());
    assert.ok(page.shows('This job is no longer open.'), page.text());
  });

  test(`a plan that ended opens the plans with nothing in front of them, from ${from}`, async () => {
    const { page, went } = await refusedOnTheJobPage({ questions, sending: PLAN_ENDED });
    assert.deepEqual(went, ['/subscription']);
    noWindowIsOpen(page);
  });
}

for (const [from, questions] of [['the resume check', ASKS_NOTHING], ['the employer’s questions', ASKS]]) {
  test(`a profile held for a check says so once the windows have closed, with a way to support, from ${from}`, async () => {
    const { page, went } = await refusedOnTheJobPage({ questions, sending: UNDER_REVIEW });
    noWindowIsOpen(page);
    assert.match(page.text(), /being reviewed/);
    // The message itself can be pressed too: that only puts it away.
    const button = page.all().find((node) => node.type === 'Pressable' && node.props.children?.props?.children === 'Contact support');
    assert.ok(button, 'the button was drawn in a window that closed');
    button.props.onPress();
    assert.deepEqual(went, ['/support?new=PROFILE_REVIEW']);
  });
}

test('a score below what the job asks closes the questions, and the page says so without a number', async () => {
  const { page } = await refusedOnTheJobPage({ questions: ASKS, sending: SCORE_TOO_LOW });
  noWindowIsOpen(page);
  assert.ok(page.shows('Not eligible for this job yet'), page.text());
  assert.doesNotMatch(page.text(), /\d/);
});

test('a missing score closes the questions, and the page says what is needed', async () => {
  const { page } = await refusedOnTheJobPage({ questions: ASKS, sending: NO_SCORE });
  noWindowIsOpen(page);
  assert.ok(page.shows('Get your Bharatpath Score to apply'), page.text());
  // Nothing is being worked out for someone who never asked for a score.
  assert.ok(page.shows('You need a Bharatpath Score to apply for this job.'), page.text());
});

const JOBS = ['j1', 'j2'].map((id) => ({ id, title: 'Billing Executive', employer_name: 'Deccan Retail', eligibility: 'ELIGIBLE', application_stage: null }));

/** The real chat, where Saathi found two jobs and offers to apply to the first. */
async function chat(server) {
  const went = [];
  const closed = [];
  const toasts = [];
  const page = screen(() => view.CareerAssistantModal({ visible: true, onClose: () => closed.push(true) }));
  const names = shared(page, went, server);
  names['expo-router'] = { ...names['expo-router'], router: { push: (to) => went.push(to) } };
  names['@/components/feedback/AppToast'] = { AppToast: { errorWithAction: (message, action) => toasts.push({ message, action }) } };
  const view = load('components/assistant/CareerAssistantModal.tsx', {
    ...names,
    '@/services/api/assistant': {
      sendAssistantMessage: async () => ({
        reply: '', jobs: JOBS, job: null, has_more: false, applications: [], suggestions: [], state: 's',
        apply: { job_id: 'j1', job_title: 'Billing Executive', employer_name: 'Deccan Retail', in_app: true },
      }),
    },
    './SaathiBatch': load('components/assistant/SaathiBatch.tsx', names),
  });
  await page.settle();
  await page.press('Find my best matches');
  const sendBoth = async () => {
    page.all().filter((node) => node.props.accessibilityRole === 'checkbox').forEach((box) => box.props.onPress({}));
    await page.settle();
    await page.press('Apply to selected jobs');
  };
  return {
    page, went, closed, toasts,
    confirm: () => page.press('Confirm Application'),
    sendBoth,
    async applyToBoth() {
      await sendBoth();
      assert.ok(page.shows('Some applications could not be sent'), page.text());
    },
  };
}

async function leadsToThePlans({ page, went, closed }) {
  assert.match(page.text(), /Membership is required to apply/);
  assert.doesNotMatch(page.text(), /retry|try again/i);
  await page.press('See membership plans');
  assert.deepEqual([went, closed.length], [['/subscription'], 1], 'the chat closes, or it covers the plans');
}

test('Saathi: one job refused because the plan ended leads to the plans', async () => {
  const saathi = await chat({ sending: PLAN_ENDED });
  await saathi.confirm();
  await leadsToThePlans(saathi);
});

test('Saathi: a profile held for a check leads to support, with nothing in front of it', async () => {
  const { went, closed, sendBoth, toasts } = await chat({ sending: UNDER_REVIEW });
  await sendBoth();
  assert.equal(toasts.length, 1, 'said once for the batch');
  assert.match(toasts[0].message, /being reviewed/);
  toasts[0].action.onPress();
  assert.deepEqual([went.length, closed.length], [1, 1], 'the chat closes, or it covers the support page');
});

test('Saathi: any other refusal says why, and sends nobody to the plans', async () => {
  const { page, confirm } = await chat({ sending: SCORE_TOO_LOW });
  await confirm();
  assert.match(page.text(), /does not meet this employer/);
  assert.ok(!page.shows('See membership plans'), page.text());
});

for (const [when, server] of [['a job is read', { reading: PLAN_ENDED }], ['an application is sent', { sending: PLAN_ENDED }]]) {
  test(`Saathi: several jobs lead to the plans when the plan has ended as ${when}`, async () => {
    const saathi = await chat(server);
    await saathi.applyToBoth();
    await leadsToThePlans(saathi);
  });
}

test('Saathi: several jobs can be sent again after a dropped connection', async () => {
  const { page, applyToBoth } = await chat({ sending: LOST });
  await applyToBoth();
  assert.ok(page.shows('Retry failed jobs'), page.text());
  assert.ok(!page.shows('See membership plans'), page.text());
});

/** What the page after sending an application says. */
async function sentPage() {
  const page = screen(() => view.ApplicationSentScreen({ jobTitle: 'Billing Executive', companyName: 'Deccan Retail' }));
  const view = load('screens/jobs/ApplicationSentScreen.tsx', shared(page, [], {}));
  await page.settle();
  return page.text();
}

test('an application that went through is found where the app keeps it', async () => {
  const invites = load('screens/board/invite-filters.ts');
  const saathi = await chat({});
  await saathi.confirm();
  const { page } = await jobPage({ stage: 'SUBMITTED' });
  for (const words of [
    invites.confirmInviteText({ job_title: 'Billing Executive', employer_name: 'Deccan Retail' }, true).message,
    invites.answeredInviteText({ status: 'ACCEPTED' }),
    saathi.page.text(),
    page.text(),
  ]) {
    assert.match(words, /under Track, Applications/);
    // The app's tab is called Track. Only the website has a board.
    assert.doesNotMatch(words, /board/i);
  }
  const sent = await sentPage();
  assert.match(sent, /Manage application Track, Applications/);
  assert.doesNotMatch(sent, /board/i);
});
