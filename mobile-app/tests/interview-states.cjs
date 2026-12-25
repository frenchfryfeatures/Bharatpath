/* global __dirname */
// What the interview pages say when something is in the way (2026-12-24).
//
// "Your next question is ready" was said of an interview that never loaded.
// With nothing on sale, a student was sent to check their phone and refused
// after it. And an interview whose feedback failed could not be opened at all.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
// The client puts a refusal into words before a screen sees it.
const { refusalMessage } = load('services/api/errorMessages.ts');
const refused = (status, code) => new ApiError(status, code, refusalMessage(code, '', status));
const PLAN_ENDED = refused(402, 'subscription_required');
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const refuses = (error) => () => { throw error; };

// Every recording on this phone is five seconds long.
const now = Date.now;
let spoken = 0;
Date.now = () => now() + spoken;

const OFFER = {
  on_sale: true, price_minor: 19900, currency: 'INR', will_increase_score: false, requires_acknowledgement: false,
  device_check_passed: true, device_check_valid_until: '2999-01-01T00:00:00Z', sessions_available: 0, open_session_id: null,
  video: null, video_sessions_available: 0, language: 'en', agreements: { AUDIO_PRIVACY: '2026-12-24', VIDEO_PRIVACY: '2026-12-24' },
};
// The server has no price to give once nothing is on sale.
const OFF_SALE = { ...OFFER, on_sale: false, price_minor: null, requires_acknowledgement: true };
const question = (index) => ({ index, key: null, prompt: `Question number ${index + 1}?`, preparation_seconds: 30, answer_seconds: 120, audio_offered: false });
const STORED = { question_index: 0, upload_state: 'STORED' };
const SESSION = { id: 's1', session_number: 1, state: 'IN_PROGRESS', questions_total: 6, questions: [question(0)], answers: [] };

const START = ['MockInterviewIntroScreen', {}];
const INTERVIEW = ['InterviewSessionScreen', { sessionId: 's1' }];
const PAST = ['InterviewSessionsScreen', {}];
const ONE = 'GET /candidate/interview/sessions/s1';
const NEXT = 'POST /candidate/interview/sessions/s1/next-question';

async function open([name, props], server) {
  const went = [];
  const go = (to) => went.push(to);
  const router = { push: go, replace: go, canGoBack: () => true, back() {} };
  const page = screen(() => view[name](props));
  const client = {
    ApiError, getBaseUrl: () => 'https://api.test', storageTransfer: (send) => send(),
    apiRequest: async (where, { method = 'GET' } = {}) => server[`${method} ${where}`](),
  };
  let isRecording = false;
  const recorder = {
    uri: 'file:///answer.m4a', prepareToRecordAsync: async () => {},
    record() { isRecording = true; spoken += 5000; }, stop: async () => { isRecording = false; },
  };
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useRouter: () => router },
    'expo-audio': { setAudioModeAsync: async () => {}, useAudioRecorder: () => recorder, useAudioRecorderState: () => ({ isRecording, durationMillis: 5000 }) },
    'expo-file-system/legacy': { uploadAsync: async () => ({ status: 200 }), FileSystemUploadType: {} },
    'expo-keep-awake': { activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} },
    'expo-modules-core': { uuid: { v4: () => 'this-phone' } },
    '@/hooks/useScreenRefresh': { useScreenRefresh: () => ({ refreshing: false, onRefresh() {} }) },
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/utils/interviewText': load('utils/interviewText.ts'),
    './client': client,
    '@/services/api/client': client,
  };
  shared['@/services/api/interview'] = load('services/api/interview.ts', shared);
  shared['@/services/api/courses'] = load('services/api/courses.ts', shared);
  shared['@/services/api/subscription'] = load('services/api/subscription.ts', shared);
  shared['@/hooks/useInterviewSession'] = load('hooks/useInterviewSession.ts', shared);
  const view = load(`screens/interview/${name}.tsx`, shared);
  await page.settle();
  return { page, server, went };
}
/** The start page asks audio or video first. These tests are about audio. */
async function openOffer(offer, answers = {}) {
  const opened = await open(START, { 'GET /candidate/interview/offer': () => offer, ...answers });
  opened.page.all().find((node) => node.type === 'ModePicker')?.props.onChange('AUDIO');
  await opened.page.settle();
  return opened;
}

const NOT_ON_SALE = 'New interview sessions are not available right now.';

test('with no interview on sale, the page says so and has nothing to press for one', async () => {
  const website = fs.readFileSync(path.resolve(__dirname, '../../frontend/app/(portal)/student/interview/page.tsx'), 'utf8');
  assert.ok(website.includes(NOT_ON_SALE));
  for (const device_check_passed of [true, false]) {
    const { page } = await openOffer({ ...OFF_SALE, device_check_passed });
    assert.ok(page.shows(NOT_ON_SALE), page.text());
    assert.doesNotMatch(page.text(), /Proceed|proceed|I understand/);
    assert.ok(!page.all().some((node) => node.type === 'ModePicker'), 'nothing to choose between');
  }
});

test('a session already paid for, or already begun, still opens when no new one is on sale', async () => {
  const paid = await openOffer({ ...OFF_SALE, sessions_available: 1 }, { 'POST /candidate/interview/sessions': () => SESSION });
  assert.ok(!paid.page.shows(NOT_ON_SALE), paid.page.text());
  await paid.page.press('Start Interview');
  const begun = await openOffer({ ...OFF_SALE, open_session_id: 's1' });
  assert.ok(!begun.page.shows(NOT_ON_SALE), begun.page.text());
  await begun.page.press('Continue interview');
  for (const { went } of [paid, begun]) assert.deepEqual(went, [{ pathname: '/interview-session', params: { sessionId: 's1' } }]);
});

for (const [what, offer, where, button] of [
  ['buying', OFFER, 'POST /candidate/interview/checkout', 'Proceed'],
  ['starting', { ...OFFER, sessions_available: 1 }, 'POST /candidate/interview/sessions', 'Start Interview'],
]) {
  test(`${what} an interview after the plan has ended leads to the plans`, async () => {
    const { page, went } = await openOffer(offer, { [where]: refuses(PLAN_ENDED) });
    await page.press(button);
    assert.ok(!page.shows(button), 'the button that cannot work is gone');
    await page.press('See membership plans');
    assert.deepEqual(went, ['/subscription']);
  });

  test(`${what} an interview without a connection can be tried again`, async () => {
    const { page } = await openOffer(offer, { [where]: refuses(LOST) });
    await page.press(button);
    assert.ok(page.shows(button) && !page.shows('See membership plans'), page.text());
  });
}

test('finishing early after the plan has ended leads to the plans', async () => {
  const { page, server, went } = await openOffer({ ...OFFER, open_session_id: 's1', open_session_mode: 'AUDIO', answers_saved: 6, questions_total: 6 },
    { 'POST /candidate/interview/sessions/s1/complete': refuses(PLAN_ENDED) });
  server['GET /candidate/interview/offer'] = refuses(PLAN_ENDED);
  await page.press('Finish interview');
  assert.ok(!page.shows('Continue interview'), page.text());
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('closing the payment window reads the offer again', async () => {
  // The bank may have answered in the seconds before they closed it: buying again would be paying twice.
  const { page, server } = await openOffer(OFFER, { 'POST /candidate/interview/checkout': () => ({ payment_id: 'p1', status: 'PENDING', amount_minor: 19900, redirect_url: 'https://bank.example/p1' }) });
  await page.press('Proceed');
  server['GET /candidate/interview/offer'] = () => ({ ...OFFER, sessions_available: 1 });
  page.all().find((node) => node.type === 'PaymentSheet').props.onClose();
  await page.settle();
  assert.ok(page.shows('Start Interview') && !page.shows('Proceed'), page.text());
});

test('an interview that could not be loaded says so, and can be tried again', async () => {
  const { page, server } = await open(INTERVIEW, { [ONE]: refuses(LOST) });
  assert.ok(page.shows(LOST.message), page.text());
  assert.doesNotMatch(page.text(), /next question|answers saved/i);
  server[ONE] = () => SESSION;
  await page.press('Try again');
  assert.ok(page.shows('Question number 1?') && page.shows('0 of 6 answers saved'), page.text());
});

test('an interview opened after the plan has ended leads to the plans', async () => {
  const { page, went } = await open(INTERVIEW, { [ONE]: refuses(PLAN_ENDED) });
  assert.ok(page.shows('Your membership is not active'), page.text());
  assert.doesNotMatch(page.text(), /next question|try again/i);
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('a plan that ends between two questions leads to the plans', async () => {
  const { page, went } = await open(INTERVIEW, { [ONE]: () => ({ ...SESSION, answers: [STORED] }), [NEXT]: refuses(PLAN_ENDED) });
  await page.press('Get next question');
  assert.doesNotMatch(page.text(), /retry/i);
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

test('a plan that ends as an answer is saved: the answer is safe, and the way on is the plans', async () => {
  const { page, server, went } = await open(INTERVIEW, {
    [ONE]: () => SESSION,
    'POST /candidate/interview/sessions/s1/answers/0/upload': () => ({ url: 'https://files.test/a', max_duration_ms: 120000 }),
    'POST /candidate/interview/sessions/s1/answers/0/complete': () => { server[ONE] = refuses(PLAN_ENDED); return {}; },
    [NEXT]: refuses(PLAN_ENDED),
  });
  for (const button of ['Record answer', 'Stop recording', 'Save']) {
    await page.press(button);
    await page.settle(); // The phone itself says when it starts and stops recording.
  }
  assert.ok(page.shows('Your answer is saved.'), page.text());
  assert.doesNotMatch(page.text(), /try again/i);
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
});

/** A question answered and sent, on a phone whose connection does what `answers` says. */
async function answerOne(answers) {
  const interview = await open(INTERVIEW, {
    [ONE]: () => SESSION,
    'POST /candidate/interview/sessions/s1/answers/0/upload': () => ({ url: 'https://files.test/a', max_duration_ms: 120000 }),
    'POST /candidate/interview/sessions/s1/answers/0/complete': () => { Object.assign(interview.server, answers); return {}; },
  });
  for (const button of ['Record answer', 'Stop recording', 'Save']) {
    await interview.page.press(button);
    await interview.page.settle();
  }
  return interview;
}

test('an answer that was saved is not asked for again when the connection drops after it', async () => {
  const { page, server } = await answerOne({ [ONE]: refuses(LOST), [NEXT]: refuses(LOST) });
  assert.ok(page.shows('Your answer is saved.'), page.text());
  assert.ok(!page.shows('Record answer') && page.shows('1 of 6 answers saved'), page.text());
  server[NEXT] = () => ({});
  server[ONE] = () => ({ ...SESSION, questions: [question(0), question(1)], answers: [STORED] });
  await page.press('Get next question');
  assert.ok(page.shows('Question number 2?'), page.text());
});

test('an interview that could not be finished says why', async () => {
  const answers = [0, 1, 2, 3, 4, 5].map((question_index) => ({ question_index, upload_state: 'STORED' }));
  const { page } = await open(INTERVIEW, {
    [ONE]: () => ({ ...SESSION, questions: answers.map((_, index) => question(index)), answers }),
    'POST /candidate/interview/sessions/s1/complete': refuses(new ApiError(503, 'unavailable', 'BharatPath is busy. Try again in a minute.')),
  });
  await page.press('Finish');
  assert.ok(page.shows('BharatPath is busy. Try again in a minute.'), page.text());
});

const REPORT = [{ pathname: '/interview-report', params: { sessionId: 's1' } }];

test('an interview whose feedback failed says so in the list, and opens its report', async () => {
  const { page, went } = await open(PAST, { 'GET /candidate/interview/sessions': () => [{ ...SESSION, state: 'FAILED', created_at: '2026-12-01T05:00:00Z', completed_at: '2026-12-01T06:00:00Z' }] });
  assert.ok(page.shows('Feedback could not be prepared') && page.shows('COMPLETED'), page.text());
  assert.ok(!page.shows('Failed'));
  await page.press('Mock interview #1');
  assert.deepEqual(went, REPORT);
});

test('an interview whose feedback failed opens its report from its own page too', async () => {
  const { page, went } = await open(INTERVIEW, { [ONE]: () => ({ ...SESSION, state: 'FAILED', answers: [STORED] }) });
  assert.deepEqual(went, REPORT);
  assert.doesNotMatch(page.text(), /next question|unavailable/i);
});
