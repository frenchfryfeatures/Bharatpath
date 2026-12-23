// Step 1 of sign-up could not be left by anyone whose work status was not
// already saved (2026-12-23): a student invited by staff, or one whose details
// never reached the server. Step 1 asks for a name, a phone and a city. Work
// status is step 2's first question, so step 1 may not wait for it: the button
// saved, the page jumped up, and nothing said why.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

// The server's own list for the first two steps: GET /candidate/profile/form.
const FORM = [
  { key: 'phone', label: 'Mobile number', section: 'basic', type: 'tel', required: true, options: [] },
  { key: 'current_city', label: 'Current city', section: 'basic', type: 'text', required: true, options: [] },
  { key: 'work_status', label: 'Work status', section: 'employment', type: 'select', required: true,
    options: [{ value: 'EXPERIENCED', label: 'Experienced' }, { value: 'FRESHER', label: 'Fresher' }] },
];

async function openSignUp(details) {
  const server = { details, details_revision: 'r1', resume_version_id: null, resume_file_id: null, completed: false };
  const career = load('services/api/career.ts', {
    './client': { apiRequest: async (url, options) => {
      if (url.endsWith('/form')) return FORM;
      if (options?.method === 'PUT') Object.assign(server, { details: { ...server.details, ...options.body.details } });
      return { ...server };
    } },
  });
  const stored = new Map();
  const questions = load('screens/onboarding/conversationQuestions.ts');
  const page = screen(() => view.CareerDetailsScreen({ onboarding: true, initialSection: 0, onBack() {}, onDone() {} }));
  const signedIn = { candidateFullName: 'Rohan Desai', session: { userId: 'u1', email: 'rohan@example.test' }, rememberCandidate() {} };
  const view = load('screens/profile/CareerDetailsScreen.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/context/AuthContext': { useAuthContext: () => signedIn },
    '@/services/api/auth': { updateCandidateName: async () => ({}) },
    '@/services/api/career': career,
    '@/services/api/taxonomyState': { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
    '@/services/api/educationState': { isEducationKey: () => false, educationErrors: () => ({}) },
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/storage/chatProgress': { getChatProgress: async () => null, saveChatProgress: async () => {}, clearChatProgress: async () => {} },
    '@/services/storage/onboardingMode': load('services/storage/onboardingMode.ts', {
      '@react-native-async-storage/async-storage': { __esModule: true, default: {
        getItem: async (key) => stored.get(key) ?? null, setItem: async (key, value) => { stored.set(key, value); } } },
    }),
    '@/screens/onboarding/conversationQuestions': questions,
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts', {
      './conversationQuestions': questions, '@/services/api/career': career }),
    '@/utils/logger': { logger: { step() {}, warn() {}, error(...said) { throw new Error(said.join(' ')); } } },
  });
  await page.settle();
  return page;
}

test('step 1 can be finished by somebody whose work status is not known yet', async () => {
  const app = await openSignUp({ phone: '+919820011223', current_city: 'Pune' });
  if (app.shows('Basic details')) await app.press('Save and continue');
  assert.ok(app.shows('How would you like to complete your profile?'), 'the next page opens');

  await app.press('form');
  assert.ok(app.shows('Work status'), 'and work status is asked there');
});

test('step 1 still needs a phone and a city', async () => {
  const app = await openSignUp({ phone: '+919820011223', current_city: '' });
  await app.press('Save and continue');
  assert.ok(app.shows('Basic details'));
  assert.ok(app.shows('This field is required.'), 'and says which one is missing');
});
