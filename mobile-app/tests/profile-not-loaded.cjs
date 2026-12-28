// When the profile could not be loaded, the app drew its form empty and let it
// be saved (2026-12-24): one dropped connection, and everything the student had
// told us was replaced with nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');
const { NO_LISTS } = require('./support/profile-page.cjs');

class ApiError extends Error {
  constructor(status, code, title) { super(title); Object.assign(this, { status, code, problem: { title } }); }
}
const LOST = new ApiError(0, 'network_error', 'Cannot reach the service. Check your connection and try again.');
const NOT_LOADED = 'Your profile details could not be loaded. Check your connection and try again.';
const FORM = [
  { key: 'phone', label: 'Mobile number', section: 'basic', type: 'tel', required: true, options: [] },
  { key: 'current_city', label: 'Current city', section: 'basic', type: 'text', required: true, options: [] },
  { key: 'work_status', label: 'Work status', section: 'employment', type: 'select', required: true,
    options: [{ value: 'EXPERIENCED', label: 'Experienced' }, { value: 'FRESHER', label: 'Fresher' }] },
  { key: 'headline', label: 'Headline', section: 'employment', type: 'text', required: false, options: [] },
];
const SAVED = { phone: '+919820011223', current_city: 'Pune', work_status: 'FRESHER', headline: 'Commerce graduate' };

/** The real profile page, over a server that fails while `server.failure` is set. */
async function openProfile(props, profile = {}) {
  const server = {
    failure: props.failure, sent: [], left: 0,
    profile: { details: SAVED, details_revision: 'r1', resume_version_id: 'v1', resume_file_id: 'f1', completed: true, ...profile },
  };
  const answer = async (url, options) => {
    if (options?.method) server.sent.push([url, options.body]);
    if (server.failure) throw server.failure;
    if (url.endsWith('/form')) return FORM;
    if (options?.method === 'PUT') Object.assign(server.profile, { details: options.body.details });
    return { ...server.profile };
  };
  const career = load('services/api/career.ts', { './client': { apiRequest: answer } });
  const questions = load('screens/onboarding/conversationQuestions.ts');
  const stored = new Map();
  const shown = { field: props.field, onBack() { server.left += 1; }, onDone() {} };
  const page = screen(() => view.CareerDetailsScreen({ ...shown }));
  const shared = {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  };
  shared['@/services/api/career'] = career;
  shared['@/services/profile/profileProgress'] = load('services/profile/profileProgress.ts', { '@/services/api/career': career, '@/services/api/educationState': load('services/api/educationState.ts') });
  for (const part of ['components/ui/MissingChips', 'components/ui/SlidingTabs', 'screens/profile/ProfileOverview']) shared[`@/${part}`] = load(`${part}.tsx`, shared);
  const signedIn = { candidateFullName: 'Meena Kulkarni', session: { userId: 'u1', email: 'meena@example.test' }, rememberCandidate() {} };
  const view = load('screens/profile/CareerDetailsScreen.tsx', { '@/screens/profile/useCareerLists': NO_LISTS,
    ...shared,
    '@/context/AuthContext': { useAuthContext: () => signedIn },
    '@/services/api/client': { ApiError },
    '@/services/api/auth': { updateCandidateName: async (name) => answer('/name', { method: 'PUT', body: { details: server.profile.details, name } }) },
    '@/services/api/career': career,
    '@/services/api/taxonomyState': { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
    '@/services/api/educationState': { isEducationKey: () => false, educationErrors: () => ({}) },
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/profile/profileDisplay': load('services/profile/profileDisplay.ts'),
    '@/services/storage/chatProgress': { getChatProgress: async () => null, saveChatProgress: async () => {}, clearChatProgress: async () => {} },
    '@/services/storage/onboardingMode': load('services/storage/onboardingMode.ts', {
      '@react-native-async-storage/async-storage': { __esModule: true, default: {
        getItem: async (key) => stored.get(key) ?? null, setItem: async (key, value) => { stored.set(key, value); } } },
    }),
    '@/screens/onboarding/conversationQuestions': questions,
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts', {
      './conversationQuestions': questions, '@/services/api/career': career }),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
  });
  await page.settle();
  return { page, server, shown };
}

const labelled = (page, label) => page.all().find((node) => node.props.accessibilityLabel === label);

// From "Finish profile" on Home it opens at one answer (2026-12-28).
for (const field of ['headline', undefined]) {
  const where = field ? 'finishing the profile' : 'the profile page';

  test(`${where}: nothing can be saved over a profile that did not load`, async () => {
    const { page, server } = await openProfile({ field, failure: LOST });
    assert.ok(page.shows(NOT_LOADED));
    // The connection is back, and the student edits and saves what they see.
    server.failure = null;
    for (const label of ['Edit Employment details', 'Save profile']) {
      labelled(page, label)?.props.onPress();
      await page.settle();
    }
    if (page.shows('Save and continue')) await page.press('Save and continue');
    assert.deepEqual(server.profile.details, SAVED);
    assert.deepEqual(server.sent, []);
  });

  test(`${where}: Try again brings the saved details`, async () => {
    const { page, server } = await openProfile({ field, failure: LOST });
    await page.press('Try again');
    assert.ok(page.shows(NOT_LOADED), 'and says so when it fails again');
    server.failure = null;
    await page.press('Try again');
    assert.ok(!page.shows(NOT_LOADED));
    if (field) assert.equal(labelled(page, 'Headline').props.value, 'Commerce graduate');
    else assert.ok(page.shows('Commerce graduate'), page.text());
  });

  test(`${where}: there is a way out when it did not load`, async () => {
    const { page, server } = await openProfile({ field, failure: LOST });
    labelled(page, 'Back').props.onPress();
    assert.equal(server.left, 1);
  });
}

test('what was typed stays when a later load fails', async () => {
  const { page, server, shown } = await openProfile({});
  labelled(page, 'Edit Employment details').props.onPress();
  await page.settle();
  const headline = () => labelled(page, 'Headline');
  headline().props.onChangeText('Tally and GST accountant');
  await page.settle();

  server.failure = LOST;
  shown.versionId = 'v2';
  await page.settle();
  assert.ok(page.shows(NOT_LOADED));
  assert.equal(headline().props.value, 'Tally and GST accountant');

  server.failure = null;
  await page.press('Save and continue');
  assert.equal(server.profile.details.headline, 'Tally and GST accountant');
});

test('a file that was never read is not shown as their resume', async () => {
  // An older app saved its name before anybody tried to open it.
  const { page } = await openProfile({}, { completed: false, resume_version_id: null, resume_file_id: null, resume_filename: 'locked.pdf' });
  assert.ok(page.shows('Meena Kulkarni'), page.text());
  assert.ok(!page.shows('locked.pdf'));
});

test('Home greets nobody by a name that is not theirs', async () => {
  const page = screen(() => view.HomeScreen({}));
  const view = load('screens/home/HomeScreen.tsx', {
    react: page.react,
    'react/jsx-runtime': page.jsx,
    'react-native': reactNative,
    '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
    '@/context/AuthContext': { useAuthContext: () => ({ session: null, candidateFullName: null, setCandidateFullName() {} }) },
    '@/services/profile/display': load('services/profile/display.ts'),
    '@/services/profile/name': { resolveCandidateFullName: async () => { throw LOST; } },
    '@/services/api/interview': { getInterviewOffer: async () => { throw LOST; } },
    '@/services/api/notifications': { cachedUnreadCount: () => 0, getUnreadCount: async () => 0 },
    '@/hooks/useStreak': { useStreak: () => ({ streak: null, loading: false, refresh() {} }) },
    '@/hooks/useHomeSetup': { useHomeSetup: () => ({ state: null, reload: async () => {}, pressScore() {} }) },
  });
  await page.settle();
  assert.ok(page.shows('Hi, there'), page.text()); // As on the website.
  assert.doesNotMatch(page.text(), /Priya|PD/);
});
