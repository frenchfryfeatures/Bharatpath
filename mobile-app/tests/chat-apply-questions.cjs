// BharatPath Saathi's "Confirm Application" on a job with screening questions
// sent no answers (2026-12-23). The server refused it, and the chat said "This
// job's screening questions have changed": untrue, and no way on. "Apply to
// selected jobs" already asked the same questions, one by one. The website's
// side is frontend/tests/saathi-chat.test.mjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const QUESTION = { id: 'q1', question: 'Have you prepared GST returns before?', type: 'YES_NO', options: ['Yes', 'No'], mandatory: true };
const OFFER = {
  reply: 'Shall I apply?', action: 'APPLY', jobs: [], job: null, has_more: false, applications: [], suggestions: [], state: 's',
  apply: { job_id: 'j1', job_title: 'Billing Executive', employer_name: 'Deccan Retail', in_app: true },
};

/** The real chat, the real batch and the real apply call, on a server the test writes. */
async function chat({ questions = [], refusal } = {}) {
  const sent = [];
  const apiRequest = async (path, options) => {
    if (path === '/candidate/jobs/j1') {
      return { id: 'j1', application_stage: null, eligibility: 'ELIGIBLE', details: {}, screening: { version: 'v1', questions } };
    }
    assert.equal(path, '/candidate/applications');
    sent.push(options.body);
    if (refusal) throw refusal;
    if (questions.length && !options.body.screening) {
      throw new ApiError(409, 'screening_questions_changed', 'This job’s screening questions have changed');
    }
    return { id: 'a1', job_id: 'j1' };
  };
  const page = screen(() => view.CareerAssistantModal({ visible: true, onClose() {} }));
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/services/api/client': { ApiError, apiRequest },
    './client': { ApiError, apiRequest },
    '@/utils/applyBatch': load('utils/applyBatch.ts'),
    '@/utils/screening': load('utils/screening.ts'),
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
    '@/services/api/auth': { getCurrentSession: async () => ({ userId: 'asha' }) },
    'expo-router': { useRouter: () => ({ push() {} }), router: { push() {} } },
  };
  shared['@/services/api/jobs'] = load('services/api/jobs.ts', shared);
  shared['@/components/jobs/ScreeningQuestionField'] = load('components/jobs/ScreeningQuestionField.tsx', shared);
  const view = load('components/assistant/CareerAssistantModal.tsx', {
    ...shared,
    '@/services/api/assistant': { sendAssistantMessage: async () => OFFER },
    './SaathiBatch': load('components/assistant/SaathiBatch.tsx', shared),
  });
  await page.settle();
  await page.press('Find my best matches');
  await page.press('Confirm Application');
  return { page, sent };
}

test('Confirm asks the questions, then applies with the answers', async () => {
  const { page, sent } = await chat({ questions: [QUESTION] });
  assert.ok(page.shows(QUESTION.question), page.text());
  assert.ok(!/questions have changed/.test(page.text()), page.text());

  await page.press('Yes');
  await page.press('Review answers');
  await page.press('Submit application');
  assert.deepEqual(sent.at(-1), { job_id: 'j1', screening: { version: 'v1', answers: [{ question_id: 'q1', value: 'Yes' }] } });
  assert.match(page.text(), /Apply to Billing Executive\? Deccan Retail Applied/, 'the offer says it is done');
  assert.ok(!page.shows('Confirm Application'));
});

test('Confirm on a job without questions applies at once', async () => {
  const { page, sent } = await chat();
  assert.deepEqual(sent, [{ job_id: 'j1' }]);
  assert.match(page.text(), /Applied/);
});

test('a refusal still says why', async () => {
  const { refusalMessage } = load('services/api/errorMessages.ts');
  const words = refusalMessage('experience_requirement', 'Too little experience', 409);
  const { page } = await chat({ refusal: new ApiError(409, 'experience_requirement', words) });
  assert.match(page.text(), /asks for more experience than your profile shows/);
});
