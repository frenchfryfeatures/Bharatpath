// Buying a course, and a course once the plan has ended (2026-12-24).
//
// A student whose college gives them a seat paid for a course, and the payment
// window went on "waiting for the bank": it was waiting for a membership of
// their own, which they never bought. And a plan that had ended was answered
// with "Try again", which cannot bring it back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');
const sheetNow = require('./support/sheet.cjs');

// The payment window asks again on a clock. Here the test is the clock.
const waiting = new Set();
global.setTimeout = (run) => { const wait = { run }; waiting.add(wait); return wait; };
global.clearTimeout = (wait) => waiting.delete(wait);

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
// The client puts a refusal into words before a screen sees it.
const { refusalMessage } = load('services/api/errorMessages.ts');
const refused = (status, code) => new ApiError(status, code, refusalMessage(code, '', status));
const PLAN_ENDED = refused(402, 'subscription_required');
const LOST = new ApiError(0, 'network_error', 'Cannot reach BharatPath. Check your connection and try again.');
const refuses = (error) => () => { throw error; };

const COURSE = {
  id: 'c1', title: 'Tally basics', price_minor: 49900, completed: false, percent_complete: 0, lessons_total: 1, lessons_completed: 0,
  assessments_total: 0, assessments_passed: 0, course_assessments: [],
  modules: [{ id: 'm1', title: 'Start', assessments: [], lessons: [{ id: 'l1', title: 'Welcome', duration_seconds: 120, position_seconds: 0, completed: false, media_kind: 'YOUTUBE', media_url: null }] }],
};
const SEAT = { state: 'NONE', has_access: true, through_college: true, current_period_end: null };
const COURSE_PATH = 'GET /candidate/courses/c1';
const ATTEMPTS = 'POST /candidate/courses/c1/assessments/a1/attempts';

/** One part of the course pages, on a server that opens a course in the moment its payment succeeds. */
async function open(file, name, props, answers = {}) {
  waiting.clear();
  const server = {
    paid: false,
    [COURSE_PATH]: () => ({ ...COURSE, locked: !server.paid }),
    'POST /candidate/courses/c1/checkout': () => ({ payment_id: 'p1', status: 'PENDING', amount_minor: 49900, list_amount_minor: null, currency: 'INR', redirect_url: 'https://bank.example/p1' }),
    'POST /candidate/courses/c1/lessons/l1/progress': () => ({ completed: false }),
    'GET /billing/payments/p1': () => ({ id: 'p1', status: server.paid ? 'SUCCEEDED' : 'PENDING', failure_code: null }),
    'GET /candidate/subscription': () => SEAT,
    ...answers,
  };
  const went = [];
  const alerts = [];
  const page = screen(() => view[name](props));
  const client = { ApiError, apiRequest: async (path, { method = 'GET' } = {}) => server[`${method} ${path}`]() };
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => ({ push: (to) => went.push(to), canGoBack: () => true, back() {} }) },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/services/profile/planStatus': load('services/profile/planStatus.ts'),
    '@/services/api/client': client,
    './client': client,
    '@/utils/assessmentAnswers': load('utils/assessmentAnswers.ts'),
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message, buttons = []) => alerts.push({ title, message, buttons }) } },
  };
  shared['@/components/layout/BottomSheet'] = sheetNow(page);
  shared['@/services/api/courses'] = load('services/api/courses.ts', shared);
  shared['@/services/api/subscription'] = load('services/api/subscription.ts', shared);
  shared['@/screens/subscription/PaymentSheet'] = load('screens/subscription/PaymentSheet.tsx', shared);
  const view = load(file, shared);
  await page.settle();
  return { page, server, went, alerts };
}
const openCourse = (answers) => open('screens/courses/CourseDetailScreen.tsx', 'CourseDetailScreen', { courseId: 'c1' }, answers);

/** Every wait that has begun comes to its end. */
async function timePasses(page) {
  for (const wait of [...waiting]) { waiting.delete(wait); wait.run(); }
  await page.settle();
}

test('a student with a college seat who pays for a course is told it is open, and it is', async () => {
  const { page, server } = await openCourse();
  await page.press('Unlock for ₹499');
  server.paid = true;
  for (let minute = 0; minute < 10 && !page.shows('Payment confirmed'); minute++) await timePasses(page);
  assert.ok(page.shows('Your course is open.'), page.text());
  await timePasses(page);
  assert.ok(!page.shows('Payment confirmed'), 'the window closes');
  assert.ok(!page.shows('Unlock'), 'and the lessons are open');
});

test('while it waits, the payment window talks about the course and not about a membership', async () => {
  const { page } = await openCourse();
  await page.press('Unlock for ₹499');
  assert.ok(page.shows('Your course opens only after the bank confirms.'), page.text());
  assert.doesNotMatch(page.text(), /membership/i);
});

test('a course costs the same on its page and in the payment window, paise included', async () => {
  const { page } = await openCourse({ [COURSE_PATH]: () => ({ ...COURSE, locked: true, price_minor: 31920 }) });
  assert.ok(page.shows('Unlock for ₹319.20'), page.text());
});

test('a bank page that does not open, or a payment that fails, is said in plain words', async () => {
  const { page, server } = await openCourse();
  await page.press('Unlock for ₹499');
  await page.press('Pay ₹499');
  assert.ok(page.shows('The payment page could not be opened. Please try again.'), page.text());
  server['GET /billing/payments/p1'] = () => ({ id: 'p1', status: 'FAILED', failure_code: 'GW_DECLINED_57' });
  await page.press('check now');
  assert.ok(page.shows('The payment did not go through. Nothing was charged.'), page.text());
  assert.doesNotMatch(page.text(), /GW_DECLINED/);
});

test('closing the payment window reads the course again', async () => {
  // The bank may have answered in the seconds before they closed it.
  const { page, server } = await openCourse();
  await page.press('Unlock for ₹499');
  server.paid = true;
  page.all().find((node) => node.props.onRequestClose).props.onRequestClose();
  await page.settle();
  assert.ok(!page.shows('Unlock'), page.text());
});

test('a course opened after the plan has ended leads to the plans', async () => {
  const { page, went } = await openCourse({ [COURSE_PATH]: refuses(PLAN_ENDED) });
  assert.ok(page.shows(PLAN_ENDED.message), page.text());
  assert.doesNotMatch(page.text(), /try again/i);
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('a plan that ends just before buying a course leads to the plans', async () => {
  const { page, went } = await openCourse({ 'POST /candidate/courses/c1/checkout': refuses(PLAN_ENDED) });
  await page.press('Unlock for ₹499');
  assert.ok(page.shows(PLAN_ENDED.message), page.text());
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('a lesson that cannot be saved because the plan has ended leads to the plans', async () => {
  const { page, server, went, alerts } = await openCourse({ [COURSE_PATH]: () => ({ ...COURSE, locked: false }) });
  const finish = async (failure) => {
    server['POST /candidate/courses/c1/lessons/l1/progress'] = refuses(failure);
    await page.press('Complete');
    return alerts.pop();
  };
  const plans = ({ buttons }) => buttons.find((button) => button.text === 'See membership plans');
  assert.equal(plans(await finish(LOST)), undefined, 'a lost connection says nothing about their plan');
  const alert = await finish(PLAN_ENDED);
  assert.equal(alert.message, PLAN_ENDED.message);
  assert.ok(plans(alert), JSON.stringify(alert));
  plans(alert).onPress();
  assert.deepEqual(went, ['/subscription']);
});

test('a course that could not be reached can still be tried again', async () => {
  const { page, server } = await openCourse({ [COURSE_PATH]: refuses(LOST) });
  assert.ok(!page.shows('See membership plans'), page.text());
  server[COURSE_PATH] = () => ({ ...COURSE, locked: true });
  await page.press('Try Again');
  assert.ok(page.shows('Unlock for ₹499'), page.text());
});

const ASSESSMENT = { id: 'a1', title: 'Check what you learned', pass_percent: 70 };
const ATTEMPT = { attempt_id: 't1', number: 1, questions: [{ key: 'q1', type: 'SINGLE', prompt: 'Which entry comes first?', unit: null, marks: 1, options: [{ key: 'a', text: 'The journal' }, { key: 'b', text: 'The ledger' }] }] };
async function openAssessment(answers) {
  const closed = [];
  const props = { courseId: 'c1', assessment: ASSESSMENT, onChanged() {}, onClose: () => closed.push(true) };
  return { closed, ...await open('screens/courses/AssessmentModal.tsx', 'AssessmentModal', props, answers) };
}

test('an assessment that cannot start because the plan has ended leads to the plans', async () => {
  const { page, went, closed } = await openAssessment({ [ATTEMPTS]: refuses(PLAN_ENDED) });
  assert.doesNotMatch(page.text(), /try again/i);
  await page.press('See membership plans');
  assert.deepEqual([went, closed.length], [['/subscription'], 1], 'the assessment closes, or it covers the plans');
});

test('answers that cannot be sent because the plan has ended stay, with a way to the plans', async () => {
  const { page, went, closed } = await openAssessment({ [ATTEMPTS]: () => ATTEMPT, [`${ATTEMPTS}/t1/submit`]: refuses(PLAN_ENDED) });
  await page.press('The journal');
  await page.press('Submit answers');
  assert.ok(page.all().some((node) => node.props.accessibilityState?.checked), 'the answer is still there');
  await page.press('See membership plans');
  assert.deepEqual([went, closed.length], [['/subscription'], 1]);
});

test('an assessment that could not be reached can still be tried again', async () => {
  const { page, server } = await openAssessment({ [ATTEMPTS]: refuses(LOST) });
  assert.ok(!page.shows('See membership plans'), page.text());
  server[ATTEMPTS] = () => ATTEMPT;
  await page.press('Try again');
  assert.ok(page.shows('Which entry comes first?'), page.text());
});
