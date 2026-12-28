// The Profile details page says what must be filled to complete the profile,
// and what need not be (the user, 2026-12-29). It used to say "N/A" for both.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./support/screen.cjs');

const rules = (required_when, visible_when = 'ALWAYS') => ({ required_when, visible_when, education_max_years: 7 });
const field = (section, key, label, type, when, seen, options = []) => ({ section, key, label, type, required: when === 'ALWAYS', options, rules: rules(when, seen) });
const pick = (...values) => values.map((value) => ({ value, label: value.toLowerCase() }));
const FORM = [
  field('basic', 'phone', 'Mobile number', 'tel', 'ALWAYS', 'ALWAYS'),
  field('basic', 'current_city', 'Current city', 'text', 'ALWAYS', 'ALWAYS'),
  field('employment', 'work_status', 'Work status', 'select', 'ALWAYS', 'ALWAYS', pick('EXPERIENCED', 'FRESHER')),
  field('employment', 'experience_years', 'Total work experience - years', 'number', 'NEVER', 'EXPERIENCED'),
  field('employment', 'experience_months', 'Total work experience - months', 'number', 'NEVER', 'EXPERIENCED'),
  field('employment', 'company_name', 'Current Company', 'text', 'EXPERIENCED', 'EXPERIENCED'),
  field('employment', 'employment_start', 'Employment starting month', 'month', 'EXPERIENCED', 'EXPERIENCED'),
  field('employment', 'annual_salary_currency', 'Salary currency', 'select', 'NEVER', 'EXPERIENCED', pick('INR')),
  field('employment', 'annual_salary', 'Annual Salary', 'number', 'EXPERIENCED', 'EXPERIENCED'),
  field('employment', 'industry', 'Industry', 'text', 'NEVER', 'EXPERIENCED'),
  field('education', 'institution', 'University / Institute', 'text', 'ALWAYS', 'ALWAYS'),
  field('preferences', 'headline', 'Profile headline', 'text', 'NEVER', 'ALWAYS'),
  field('preferences', 'gender', 'Gender', 'select', 'ALWAYS', 'ALWAYS', pick('FEMALE', 'MALE')),
];
const SAVED = {
  phone: '+919820011223', current_city: 'Pune', work_status: 'EXPERIENCED', experience_years: 2, experience_months: 7, company_name: 'Reliance Retail',
  employment_start: '2024-06', annual_salary_currency: 'INR', annual_salary: null, industry: '', institution: 'Fergusson College', headline: '', gender: '',
};
const LEFT = { profile_percent: 77, missing_fields: [{ key: 'annual_salary', label: 'Annual Salary', held_by: 'DETAILS' }, { key: 'gender', label: 'Gender', held_by: 'DETAILS' }] };

async function open({ details = {}, state = LEFT, professional = null, field: at } = {}) {
  const sent = [];
  const opened = [];
  const server = { state, asked: 0, profile: { details: { ...SAVED, ...details }, details_revision: 'r1', resume_version_id: 'v1', resume_file_id: 'f1', completed: false, professional } };
  const page = screen(() => view.CareerDetailsScreen({ onBack: () => opened.push('left'), onDone() {}, field: at }));
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative };
  shared['@/theme/tokens'] = load('theme/tokens.ts', shared);
  shared['@/components/ui/MissingChips'] = load('components/ui/MissingChips.tsx', shared);
  shared['@/components/ui/SlidingTabs'] = load('components/ui/SlidingTabs.tsx', shared);
  const career = load('services/api/career.ts', { './client': { apiRequest: async (url, options) => {
    if (url.endsWith('/form')) return FORM;
    if (options?.method === 'PUT') { sent.push(options.body); server.profile = { ...server.profile, details: options.body.details }; }
    return { ...server.profile };
  } } });
  shared['@/services/api/career'] = career;
  shared['@/services/profile/profileDisplay'] = load('services/profile/profileDisplay.ts');
  shared['@/screens/profile/ProfileOverview'] = load('screens/profile/ProfileOverview.tsx', shared);
  const questions = load('screens/onboarding/conversationQuestions.ts');
  const view = load('screens/profile/CareerDetailsScreen.tsx', {
    ...shared,
    'expo-router': { router: { push: (path) => opened.push(path) } },
    '@/context/AuthContext': { useAuthContext: () => ({ candidateFullName: 'Meena Kulkarni', session: { userId: 'u1', email: 'meena@example.test' }, rememberCandidate() {} }) },
    '@/services/api/client': { ApiError: class extends Error {} },
    '@/services/api/auth': { updateCandidateName: async () => ({}) },
    '@/services/api/onboardingState': { getOnboardingState: async () => { server.asked += 1; if (!server.state) throw new Error('lost'); return server.state; } },
    '@/services/api/taxonomyState': { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
    '@/services/api/educationState': { isEducationKey: () => false, educationErrors: () => ({}) },
    '@/utils/fullName': load('utils/fullName.ts'), '@/utils/salaryInput': load('utils/salaryInput.ts'),
    '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts', { './conversationQuestions': questions, '@/services/api/career': career }),
  });
  await page.settle();
  const named = (label) => page.all().find((node) => node.props.accessibilityLabel === label);
  return { page, sent, opened, server, named, async go(label) { assert.ok(named(label), `${label}: ${page.text()}`); named(label).props.onPress(); await page.settle(); } };
}

test('the top of the page says how much is done and names what is still needed', async () => {
  const { page, named } = await open();
  assert.ok(page.shows('Your profile is 77% complete'), page.text());
  assert.ok(page.shows('2 required details left'));
  assert.equal(page.all().find((node) => node.props.accessibilityRole === 'progressbar').props.accessibilityValue.now, 77);
  for (const label of ['Add annual salary', 'Add gender']) assert.ok(named(label), label);
});

test('each section says whether it is done, and marks what it needs', async () => {
  const { page } = await open();
  const said = page.text();
  assert.match(said, /Basic details.*Complete.*Employment details.*1 required detail left.*Education details.*Complete.*About you.*1 required detail left/s);
  assert.doesNotMatch(said, /N\/A/);
  // Needed, not needed, and there already.
  assert.match(said, /Annual Salary \*.*Add/s);
  assert.match(said, /Industry.*Optional/s);
  assert.doesNotMatch(said, /Industry \*/);
  assert.match(said, /Current Company \*.*Reliance Retail/s);
  assert.match(said, /2 years 7 months/);
  assert.match(said, /Jun 2024/);
  assert.doesNotMatch(said, /Salary currency/, 'it is said with the amount');
  assert.ok(said.indexOf('Gender') < said.indexOf('Profile headline'), 'what is needed comes first');
});

test('pressing a needed detail, or an empty one, opens the form there', async () => {
  for (const [label, box] of [['Add annual salary', 'Annual Salary'], ['Add industry, optional', 'Industry'], ['Edit Education details', 'University / Institute']]) {
    const { named, go } = await open();
    await go(label);
    assert.ok(named(box), box);
  }
});

test('a fresher is not asked about a job they never had', async () => {
  const { page } = await open({ details: { work_status: 'FRESHER' } });
  assert.doesNotMatch(page.text(), /Current Company|Annual Salary \*|Industry/);
});

test('with nothing left it says so, and asks for nothing', async () => {
  const { page } = await open({ details: { annual_salary: 300000, gender: 'FEMALE' }, state: { profile_percent: 100, missing_fields: [] } });
  assert.ok(page.shows('Your profile is complete'), page.text());
  assert.doesNotMatch(page.text(), /needed|required details? left/);
  assert.match(page.text(), /₹3,00,000/);
});

test('when the percentage cannot be read, what is needed is still named', async () => {
  const { page, named } = await open({ state: null });
  assert.doesNotMatch(page.text(), /%/);
  assert.ok(page.shows('2 required details left'), page.text());
  assert.ok(named('Add gender'));
});

test('the form marks each box as needed or optional, and each section with some left', async () => {
  const { page, named, go } = await open();
  await go('Edit Employment details');
  const said = page.text();
  assert.match(said, /Annual Salary \*/);
  assert.match(said, /Industry \(optional\)/);
  assert.match(said, /Fields marked \* are required/);
  for (const [tab, name] of [['Basic', 'Basic'], ['Work', 'Work, 1 needed'], ['Education', 'Education'], ['About you', 'About you, 1 needed']]) assert.ok(named(name), tab);
  named('Annual Salary').props.onChangeText('300000');
  named('Annual Salary').props.onBlur();
  await page.settle();
  assert.ok(named('Work'), 'and stops marking it once it is filled');
});

test('one section is saved while another still needs something, and the page says what is left', async () => {
  const { page, sent, server, go } = await open({ field: 'gender' });
  await page.press('female');
  server.state = { profile_percent: 90, missing_fields: [LEFT.missing_fields[0]] };
  await page.press('Save');
  assert.equal(sent[0]?.details.gender, 'FEMALE', page.text());
  assert.equal(sent[0].complete, false);
  assert.ok(page.shows('Your profile is 90% complete'), page.text());
  assert.ok(page.shows('1 required detail left'));
  await go('Add annual salary');
});

test('the arrow at the top leaves the form for the page, whichever section is open', async () => {
  const { page, opened, go } = await open({ field: 'gender' });
  await go('Back');
  assert.ok(page.shows('Your profile is 77% complete'), page.text());
  await go('Back');
  assert.deepEqual(opened, ['left']);
});

test('what was typed and not saved is not shown as saved', async () => {
  const { page, named, go } = await open();
  await go('Edit Basic details');
  await go('Work, 1 needed');
  named('Current Company').props.onChangeText('Infosys');
  await page.settle();
  await go('Back');
  assert.ok(page.shows('Reliance Retail'), page.text());
  await go('Edit Employment details');
  assert.equal(named('Current Company').props.value, 'Infosys', 'and is not lost');
});

test('the resume part is one line for each entry, and is edited on the resume', async () => {
  const { page, opened, go } = await open({ professional: {
    experience: [{ job_title: 'Sales Executive', company: 'Reliance Retail', start_date: '2024-06', is_current: true, highlights: ['Handled 40 customers a day'] }],
    languages: [{ name: 'Hindi', proficiency: 'Fluent' }],
  } });
  assert.ok(page.shows('Sales Executive, Reliance Retail (Jun 2024 to now)'), page.text());
  assert.ok(!page.shows('Handled 40 customers'));
  assert.ok(page.shows('Hindi, Fluent'));
  await go('Edit your resume');
  assert.deepEqual(opened, ['/resume-details']);
});

test('saving is said in passing, and stops nobody from adding the next detail', async () => {
  const told = [];
  const page = screen(() => route.default({}));
  const route = load('app/profile-details.tsx', {
    react: page.react, 'react/jsx-runtime': page.jsx,
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({}) },
    '@/services/api/career': { getCareerProfile: async () => ({}) }, '@/services/api/resume': { listResumeVersions: async () => [] },
    '@/components/feedback/AppAlert': { AppAlert: { alert: (title) => told.push(['asked', title]) } },
    '@/components/feedback/AppToast': { AppToast: { success: (words) => told.push(['said', words]) } },
  });
  await page.settle();
  await page.all().find((node) => node.props.onDone).props.onDone({});
  assert.deepEqual(told, [['said', 'Profile saved.']]);
});
