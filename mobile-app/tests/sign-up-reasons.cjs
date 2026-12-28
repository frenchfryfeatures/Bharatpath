/* global __dirname */
// What a new student is told on the way to a score (2026-12-24): what to
// correct when the server refuses their resume, when scoring starts, that a
// plan is missing, and that "---" is not the name of a company.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');

// The waits of both screens end at once.
global.setTimeout = (run, _ms, ...given) => setImmediate(run, ...given);
global.clearTimeout = clearImmediate;
global.setInterval = () => 0;
global.clearInterval = () => {};

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const { refusalMessage } = load('services/api/errorMessages.ts');
const refused = (status, code) => new ApiError(status, code, refusalMessage(code, '', status));
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const BUSY = refused(503, 'http_503');
const PLAN_ENDED = refused(402, 'subscription_required');

const phone = new Proxy(reactNative, {
  get: (names, name) => ({
    Keyboard: { dismiss() {} },
    AppState: { addEventListener: () => ({ remove() {} }) },
  }[name] ?? names[name]),
});
const shared = (page) => ({
  react: page.react,
  'react/jsx-runtime': page.jsx,
  'react-native': phone,
  '@/theme/tokens': load('theme/tokens.ts', { 'react-native': phone }),
  '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
});

// ---- The resume builder ------------------------------------------------------

/** The real builder and its saved draft, over a server that refuses with `server.failure`. */
async function openBuilder(props, failure = null) {
  const server = { failure };
  const said = [];
  const alerts = [];
  const answer = (value) => async () => { if (server.failure) throw server.failure; return value; };
  const api = {
    getResumeDraft: answer({ template_key: 'classic', saved: true, content: { full_name: 'Kavya Nair', skills: ['Tally'] } }),
    getResumeTemplates: async () => ({ version: '1', templates: [{ key: 'classic', name: 'Classic' }] }),
    saveResumeDraft: answer({}),
    previewResumeDraft: answer({ pages: [], mime: 'image/png' }),
    downloadAndShareResumePdf: answer({ outcome: 'shared' }),
    pushResumeDraft: answer({ resume_version_id: 'v1' }),
  };
  const page = screen(() => view.ResumeBuilderScreen({ onDone() {}, onBack() {}, startWithTemplates: false, api, ...props }));
  const toast = { AppToast: { error: (text) => said.push(text), success() {} } };
  const indianMobile = load('utils/indianMobile.ts');
  const view = load('screens/onboarding/ResumeBuilderScreen.tsx', {
    ...shared(page),
    '@/components/feedback/AppToast': toast,
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title, message, buttons, options) => {
      alerts.push({ title, buttons });
      options?.onShow?.();
    } } },
    '@/utils/indianMobile': indianMobile,
    './resume-builder/model': load('screens/onboarding/resume-builder/model.ts', {
      '@/utils/indianMobile': indianMobile, '@/utils/resumeDate': load('utils/resumeDate.ts') }),
    './resume-builder/useResumeBuilderDraft': load('screens/onboarding/resume-builder/useResumeBuilderDraft.ts', {
      ...shared(page),
      '@/components/feedback/AppToast': toast,
      '@/utils/indianMobile': indianMobile, '@/utils/quickResume': load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': load('utils/entryFields.ts') }),
      '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
      '@/context/AuthContext': { useAuthContext: () => ({ session: { userId: 'u1' } }) },
      '@/services/api/client': { getBaseUrl: () => 'test' },
      '@/services/api/resumeBuilder': { DEFAULT_RESUME_STYLE: { font: null, accent: null, show_photo: false } },
      '@/services/storage/resumeDraftQueue': load('services/storage/resumeDraftQueue.ts'),
    }),
  });
  const labelled = async (label) => {
    const button = page.all().find((node) => node.props.accessibilityLabel === label);
    assert.ok(button && !button.props.disabled, `there is a "${label}" button`);
    button.props.onPress();
    await page.settle();
  };
  await page.settle();
  return { page, server, said, alerts, labelled };
}

/** Each place where the builder says that something did not work. */
const places = {
  'while typing': [5, async () => {}, 'Your changes could not be saved. They are kept on this device. Check your connection and retry.'],
  'Save': [5, ({ labelled }) => labelled('Save draft'), 'Your changes could not be saved. Check your connection and retry.'],
  'Next Step': [0, ({ page }) => page.press('Next Step'), 'Your changes could not be saved. Check your connection and retry.'],
  'the cloud at the top': [5, ({ labelled }) => labelled('Save failed. Tap to retry'), 'Your changes could not be saved. Check your connection and retry.'],
  'Preview': [5, ({ labelled }) => labelled('Preview resume'), 'Your resume preview could not be opened. Check your details and connection, then try again.'],
  'Download': [5, ({ labelled }) => labelled('Download resume PDF'), 'Your PDF could not be downloaded. Your edits are still here; please try again.'],
  'Use this resume': [5, ({ page }) => page.press('Use this resume and continue'), 'Your resume could not be finalized. Check your details and retry.'],
  'leaving': [5, async ({ page, labelled, alerts }) => {
    await labelled('Cancel and leave the resume builder');
    alerts.at(-1).buttons.find((button) => button.text === 'Save and exit').onPress();
    await page.settle();
  }, 'Your changes could not be saved.'],
};

for (const [place, [initialStep, act, whenLost]] of Object.entries(places)) {
  test(`the resume builder, ${place}: a refusal says what to correct, a lost connection says so`, async () => {
    const answers = {};
    for (const [name, failure] of Object.entries({ refusal: refused(422, 'resume_builder_personal_detail'), busy: BUSY, lost: LOST })) {
      const opened = await openBuilder({ initialStep });
      opened.server.failure = failure;
      const field = opened.page.all().find((node) => node.type === 'BuilderField');
      field.props.onChange(initialStep === 5 ? ['Born in Pune'] : 'Kavya S Nair');
      await opened.page.settle();
      if (place !== 'while typing') opened.said.length = 0;
      await act(opened);
      answers[name] = opened.said;
    }
    assert.deepEqual(answers, {
      refusal: ['Take out any date of birth, age, gender, marital status or family details. We do not print them on a resume.'],
      busy: [BUSY.message],
      lost: [whenLost],
    });
  });
}

test('the resume builder, opening it: only a lost connection is called one', async () => {
  assert.deepEqual((await openBuilder({}, LOST)).said, ['Your resume could not be loaded. Check your connection and try again.']);
  assert.deepEqual((await openBuilder({}, BUSY)).said, [BUSY.message]);
});

// ---- Waiting for the score ---------------------------------------------------

async function waitForScore(server) {
  const went = [];
  let focus;
  let asked = 0;
  let left = 0;
  const page = screen(() => view.ScoringScreen({ onReady: (score) => went.push(score.value), onContinueWithoutScore() { left += 1; } }));
  const services = { './client': { ApiError }, '@/services/api/client': { ApiError } };
  const router = { push: (to) => went.push(to) };
  const navigation = { useRouter: () => router, useFocusEffect: (run) => { focus = run; page.react.useEffect(run, [run]); } };
  const view = load('screens/onboarding/ScoringScreen.tsx', {
    ...shared(page),
    'expo-router': navigation,
    '@/hooks/useScreenRefresh': load('hooks/useScreenRefresh.ts', { react: page.react, 'expo-router': navigation }),
    '@/utils/backoff': load('utils/backoff.ts'),
    '@/screens/score/score-view': load('screens/score/score-view.ts'),
    '@/services/api/courses': load('services/api/courses.ts', services),
    '@/services/api/scoring': { ...load('services/api/scoring.ts', services), getMyScore: async () => {
      asked += 1;
      if (server.failure) throw server.failure;
      return { status: 'READY', value: 812, band: 'SOLID', computed_at: '2026-12-24T09:00:00Z' };
    } },
  });
  await page.settle();
  return { page, went, asked: () => asked, left: () => left, comeBack: async () => { focus(); await page.settle(); } };
}

test('waiting for the score: a plan that has ended is asked about once, and leads to the plans', async () => {
  const { page, went, asked, left } = await waitForScore({ failure: PLAN_ENDED });
  assert.equal(asked(), 1);
  assert.ok(!page.shows('Check again'));
  assert.match(page.text(), /membership is required to see your Bharatpath Score/i);
  await page.press('See membership plans');
  assert.deepEqual(went, ['/subscription']);
  await page.press('Continue without Bharatpath Score');
  assert.equal(left(), 1);
});

test('waiting for the score: back from the plans with one, the score is asked for again', async () => {
  const server = { failure: PLAN_ENDED };
  const { page, went, comeBack } = await waitForScore(server);
  await page.press('See membership plans');
  server.failure = null;
  await comeBack();
  assert.deepEqual(went, ['/subscription', 812]);
});

test('waiting for the score: a busy server is asked again, and can be checked again', async () => {
  const { page, asked } = await waitForScore({ failure: BUSY });
  assert.equal(asked(), 12);
  assert.ok(page.shows('Check again'));
  assert.ok(!page.shows('See membership plans'));
});

// ---- The guided questions ----------------------------------------------------

test('the guided questions: an answer needs a letter or a digit, as on the website', () => {
  const questions = load('screens/onboarding/conversationQuestions.ts');
  const career = load('services/api/career.ts', { './client': {} });
  const app = load('screens/onboarding/conversationValidation.ts', { './conversationQuestions': questions, '@/services/api/career': career });
  const site = load('../frontend/features/student/profile/conversation-validation.ts', { '../salary': load('../frontend/features/student/salary.ts') });
  const field = (key, type) => ({ key, type, label: key, section: 'employment', required: true, options: [] });
  for (const side of [app, site]) {
    const said = (key, type, text) => side.parseConversationAnswer(field(key, type), text, true, {});
    for (const text of ['---', '...', '?!']) {
      assert.ok(said('company_name', 'text', text).error, text);
      assert.ok(said('key_skills', 'list', text).error, text);
      assert.ok(said('key_skills', 'list', `Tally, ${text}`).error, `Tally, ${text}`);
    }
    for (const text of ['3M', 'टाटा मोटर्स', 'L&T']) assert.equal(said('company_name', 'text', text).value, text);
    assert.deepEqual(said('key_skills', 'list', 'C++, हिंदी, 5S').value, ['C++', 'हिंदी', '5S']);
  }
});

// ---- When scoring starts -----------------------------------------------------

test('every page says that a plan or a college seat starts the scoring', () => {
  for (const file of ['screens/onboarding/WelcomeSlides.tsx', 'screens/onboarding/ParsingScreen.tsx']) {
    const words = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\s+/g, ' ');
    assert.ok(words.includes('Scoring starts once you have a plan or a college seat.'), file);
    assert.doesNotMatch(words, /scoring starts after/i, file);
  }
});
