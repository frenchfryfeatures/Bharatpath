/* global __dirname */
// Every box says its limit before anything is sent, keeps what was typed, and
// stops where the server stops (2026-12-24).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, screen, reactNative } = require('./support/screen.cjs');
const { NO_LISTS } = require('./support/profile-page.cjs');

/** A server file without its spaces, so that a rule can be found however it is laid out. */
const server = (file) => fs.readFileSync(path.join(__dirname, '../../backend/app/modules', file), 'utf8').replace(/\s/g, '');
const shared = (page) => ({
  react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative,
  '@/theme/tokens': load('theme/tokens.ts', { 'react-native': reactNative }),
  '@/utils/helpers': load('utils/helpers.ts'),
  '@/utils/logger': { logger: { step() {}, info() {}, warn() {}, error() {} } },
});
/** Finds a box by its name, and types in it. */
const boxes = (page) => {
  const box = (label) => page.all().find((node) => node.type === 'TextInput' && [node.props.accessibilityLabel, node.props.placeholder].includes(label));
  return { box, async type(label, text) { box(label).props.onChangeText(text); await page.settle(); } };
};

// ---- Sign-up -----------------------------------------------------------------

const NAME_BOX = 'e.g. Priya Sharma';
async function signUp() {
  const page = screen(() => view.SignUpScreen({}));
  const view = load('screens/auth/SignUpScreen.tsx', {
    ...shared(page),
    'expo-router': { useLocalSearchParams: () => ({}) },
    '@/services/api/referrals': { readInvite: async () => undefined },
    '@/context/AuthContext': { useAuthContext: () => ({ rememberCandidate() {} }) },
    '@/utils/fullName': load('utils/fullName.ts'),
  });
  await page.settle();
  return { page, ...boxes(page) };
}

test('sign-up takes a name as long as the server does, and a longer one is not cut', async () => {
  assert.ok(server('candidate/domain.py').includes('MAX_NAME_LENGTH:Final=200'));
  const { page, box, type } = await signUp();
  await type(NAME_BOX, `${'a'.repeat(120)}   ${'b'.repeat(79)} `);
  await page.press('Create Account');
  assert.ok(page.shows('Please enter your email address.'), 'the name is accepted, spaces counted as the server counts them');

  await type(NAME_BOX, 'a'.repeat(201));
  assert.deepEqual([box(NAME_BOX).props.value.length, box(NAME_BOX).props.maxLength], [201, undefined]);
  await page.press('Create Account');
  assert.ok(page.shows('200 characters'), page.text());
});

// ---- The profile form --------------------------------------------------------

const field = (key, label, section, type, options = []) => ({ key, label, section, type, required: false, options });
const FORM = [
  field('phone', 'Mobile number', 'basic', 'tel'), field('current_city', 'Current city', 'basic', 'text'),
  field('work_status', 'Work status', 'employment', 'select', [{ value: 'EXPERIENCED', label: 'Experienced' }, { value: 'FRESHER', label: 'Fresher' }]),
  field('company_name', 'Current Company', 'employment', 'text'), field('key_skills', 'Key skills', 'employment', 'list'),
  { ...field('team_size_managed', 'Largest team managed', 'employment', 'number'), rules: { required_when: 'NEVER', visible_when: 'PROFILE', education_max_years: 7 } },
  field('starting_year', 'Starting year', 'education', 'number'), field('passing_year', 'Passing year', 'education', 'number'),
  field('headline', 'Profile headline', 'preferences', 'text'), field('preferred_locations', 'Preferred work locations', 'preferences', 'list'),
  field('preferred_salary_currency', 'Preferred salary currency', 'preferences', 'select', [{ value: 'INR', label: '₹ INR' }, { value: 'USD', label: '$ USD' }]),
  field('preferred_salary', 'Preferred Annual Salary', 'preferences', 'number'),
];
const PROFILE = {
  phone: '+919820011223', current_city: 'Pune', work_status: 'FRESHER', gender: 'FEMALE', highest_qualification: 'B.Com', course: 'B.Com',
  course_type: 'FULL_TIME', institution: 'Pune University', starting_year: 2020, passing_year: 2023,
  annual_salary_currency: 'INR', preferred_salary_currency: 'INR',
};

/** The saved profile, opened for editing at one of its four sections or one answer, or just open. */
async function openProfile(title, details = {}, professional = null, field = undefined) {
  const sent = [];
  const opened = [];
  const names = [];
  const profile = { details: { ...PROFILE, ...details }, details_revision: 'r1', resume_version_id: 'v1', resume_file_id: 'f1', completed: true, professional };
  const page = screen(() => view.CareerDetailsScreen({ onBack() {}, onDone() {}, field }));
  const career = load('services/api/career.ts', { './client': { apiRequest: async (url, options) => {
    if (url.endsWith('/form')) return FORM;
    if (options?.method === 'PUT') { sent.push(options.body.details); Object.assign(profile, { details: options.body.details }); }
    return { ...profile };
  } } });
  const questions = load('screens/onboarding/conversationQuestions.ts');
  const parts = { ...shared(page), '@/services/api/career': career };
  parts['@/services/profile/profileProgress'] = load('services/profile/profileProgress.ts', { '@/services/api/career': career, '@/services/api/educationState': load('services/api/educationState.ts') });
  for (const part of ['components/ui/MissingChips', 'components/ui/SlidingTabs', 'screens/profile/ProfileOverview']) parts[`@/${part}`] = load(`${part}.tsx`, parts);
  const signedIn = { candidateFullName: 'Meena Kulkarni', session: { userId: 'u1', email: 'meena@example.test' }, rememberCandidate() {} };
  const view = load('screens/profile/CareerDetailsScreen.tsx', { '@/screens/profile/useCareerLists': NO_LISTS,
    ...parts,
    'expo-router': { router: { push: (path) => opened.push(path) }, useRouter: () => ({ push: (path) => opened.push(path) }) },
    '@/context/AuthContext': { useAuthContext: () => signedIn },
    '@/services/api/client': { ApiError: class extends Error {} },
    '@/services/api/auth': { updateCandidateName: async (name) => { names.push(name); } },
    '@/services/api/career': career,
    '@/services/api/taxonomyState': { isTaxonomyKey: () => false, taxonomyErrors: () => ({}) },
    '@/services/api/educationState': { isEducationKey: () => false, educationErrors: () => ({}) },
    '@/services/profile/onboarding': load('services/profile/onboarding.ts'),
    '@/services/profile/profileDisplay': load('services/profile/profileDisplay.ts'),
    '@/services/storage/chatProgress': { getChatProgress: async () => null, saveChatProgress: async () => {}, clearChatProgress: async () => {} },
    '@/services/storage/onboardingMode': { getOnboardingMode: async () => null, shouldOfferOnboardingMode: () => false },
    '@/screens/onboarding/conversationQuestions': questions,
    '@/screens/onboarding/conversationValidation': load('screens/onboarding/conversationValidation.ts', { './conversationQuestions': questions, '@/services/api/career': career }),
    '@/utils/fullName': load('utils/fullName.ts'),
    '@/utils/salaryInput': load('utils/salaryInput.ts'),
  });
  await page.settle();
  const edit = async (section) => {
    page.all().find((node) => node.props.accessibilityLabel === `Edit ${section}`).props.onPress();
    await page.settle();
  };
  if (title) await edit(title);
  const save = async () => { await page.press(page.shows('Save and continue') ? 'Save and continue' : 'Save'); };
  return { page, sent, opened, names, edit, save, find: (match) => page.all().find(match), ...boxes(page) };
}

test('the profile form refuses a name the server would, beside the box, and keeps it', async () => {
  const { page, sent, names, box, type, save } = await openProfile('Basic details');
  for (const [name, why] of [['a'.repeat(201), '200 characters'], ['Meena 2', 'no digits']]) {
    await type('Full name', name);
    await save();
    assert.ok(page.shows(why), page.text());
    assert.equal(box('Full name').props.value, name);
  }
  assert.deepEqual([names, sent], [[], []]);
  await type('Full name', 'Meena D’Souza');
  await save();
  assert.deepEqual(names, ['Meena D’Souza']);
});

test('"Finish profile" on Home opens the form at the answer that is missing, ready to type', async () => {
  for (const [field, open, elsewhere] of [['passing_year', 'Passing year', 'Preferred work locations'], ['headline', 'Profile headline', 'Passing year'], ['full_name', 'Full name', 'Passing year']]) {
    const { page } = await openProfile(null, {}, null, field);
    assert.ok(page.shows('Save'), page.text());
    assert.ok(page.shows(open) || page.all().some((node) => node.props.accessibilityLabel === open), `${field}: ${page.text()}`);
    assert.ok(!page.shows(elsewhere), `${field} opened another section`);
  }
  // Told nothing, or something this form does not have, it opens as it always did.
  for (const field of [undefined, 'shoe_size']) {
    const { page } = await openProfile(null, {}, null, field);
    assert.ok(page.all().some((node) => node.props.accessibilityLabel === 'Edit Education details'));
  }
});

test('words longer than the server keeps are said beside the box, not cut', async () => {
  const career = server('candidate/career.py');
  assert.match(career, /Text=Annotated\[str,[^\]]*max_length=300/);
  assert.ok(career.includes('key_skills:Annotated[list[Annotated[str,Field(min_length=1,max_length=80)]],Field(max_length=100)]'));
  for (const [title, label, typed, why] of [
    ['About you', 'Profile headline', 'a'.repeat(301), 'up to 300 characters'],
    ['Employment details', 'Key skills', `Tally, ${'a'.repeat(81)}`, 'each with 1–80 characters'],
    ['Employment details', 'Key skills', Array.from({ length: 101 }, (_, i) => `skill ${i}`).join(', '), 'up to 100'],
  ]) {
    const { page, sent, box, type, save } = await openProfile(title);
    await type(label, typed);
    await save();
    assert.ok(page.shows(why), page.text());
    assert.deepEqual(sent, []);
    assert.equal(box(label).props.value, typed);
  }
});

test('an answer the server already took does not stop an edit beside it', async () => {
  const { sent, type, save } = await openProfile('About you', { headline: '---' });
  await type('Preferred Annual Salary', '500000');
  await save();
  assert.deepEqual([sent[0].headline, sent[0].preferred_salary], ['---', 500_000]);
});

for (const [typed, amount, shown] of [['7.5 LPA', 750_000, '₹7,50,000 / year'], ['600000.50', 600_001, '₹6,00,001 / year'], ['50k/month', 600_000, '₹6,00,000 / year']]) {
  test(`a salary typed in the profile form as "${typed}" is ${shown}`, async () => {
    const { page, sent, box, type, save } = await openProfile('About you');
    const label = 'Preferred Annual Salary';
    for (let end = 1; end <= typed.length; end++) await type(label, typed.slice(0, end));
    assert.ok(!page.shows('/ year'), 'half of an amount is a different amount');
    box(label).props.onBlur();
    await page.settle();
    assert.ok(page.shows(shown), page.text());
    await save();
    assert.equal(sent[0].preferred_salary, amount);
  });
}

test('a salary that cannot be read is said beside the box, and follows the currency', async () => {
  const { page, sent, box, type, edit, save } = await openProfile('About you', { preferred_salary: 500_000 });
  await type('Preferred Annual Salary', '$75,000');
  await save();
  assert.ok(page.shows('Select USD'), page.text());
  assert.deepEqual([sent, box('Preferred Annual Salary').props.value], [[], '$75,000']);
  await page.press('$ USD');
  await save();
  assert.deepEqual([sent[0].preferred_salary, sent[0].preferred_salary_currency], [75_000, 'USD']);
  await edit('Basic details');
  await save();
  assert.equal(sent[1].preferred_salary, 75_000, 'and saving another section keeps it');
});

test('years and places stop where the server stops', async () => {
  const career = server('candidate/career.py');
  for (const year of ['starting_year', 'passing_year']) assert.ok(career.includes(`${year}:Annotated[int|None,Field(default=None,ge=1950,`));
  assert.ok(career.includes('preferred_locations:Annotated[list[Annotated[str,Field(min_length=1,max_length=100)]],Field(max_length=5)]'));
  const education = await openProfile('Education details', { starting_year: null, passing_year: null });
  const years = education.page.all().filter((node) => node.type === 'YearDropdownPicker');
  assert.deepEqual(years.map((node) => node.props.minYear), [1950, 1950]);
  const { find } = await openProfile('About you');
  assert.equal(find((node) => node.type === 'IndianCityDropdown').props.maxSelections, 5);

  const { parseConversationAnswer } = load('screens/onboarding/conversationValidation.ts');
  const { cleanCareerDetailsForApi } = load('services/api/career.ts');
  for (const key of ['starting_year', 'passing_year']) {
    const asked = field(key, key, 'education', 'number');
    assert.match(parseConversationAnswer(asked, '1949', true, {}).error, /1950/);
    assert.equal(parseConversationAnswer(asked, '1950', true, {}).value, 1950);
    assert.deepEqual([1949, 1950].map((value) => cleanCareerDetailsForApi({ [key]: value })[key]), [null, 1950]);
  }
});

// ---- Saathi ------------------------------------------------------------------

test('a message too long for Saathi stays in its box, and says by how much', async () => {
  assert.ok(server('assistant/domain.py').includes('MAX_MESSAGE_CHARS:Final=1_000'));
  const sent = [];
  const page = screen(() => view.CareerAssistantModal({ visible: true, onClose() {} }));
  const deps = {
    ...shared(page),
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
    '@/services/api/auth': { getCurrentSession: async () => ({ userId: 'asha' }) },
    '@/utils/applyBatch': load('utils/applyBatch.ts'),
  };
  const view = load('components/assistant/CareerAssistantModal.tsx', {
    ...deps,
    './SaathiBatch': load('components/assistant/SaathiBatch.tsx', deps),
    '@/services/api/assistant': { sendAssistantMessage: async ({ message }) => {
      sent.push(message.length);
      return { reply: 'Here you are.', action: 'SEARCH', jobs: [], job: null, apply: null, applications: [], suggestions: [], state: 's' };
    } },
  });
  await page.settle();
  const { box, type } = boxes(page);
  const label = 'Ask Saathi about jobs or applications…';
  const send = () => page.all().find((node) => node.props.accessibilityLabel === 'Send message');

  await type(label, 'a'.repeat(1_005));
  assert.ok(page.shows('5 characters'), page.text());
  assert.equal(send().props.disabled, true);
  box(label).props.onSubmitEditing();
  await page.settle();
  assert.deepEqual([sent, box(label).props.value.length], [[], 1_005]);

  await type(label, ` ${'a'.repeat(1_000)} `);
  assert.ok(!page.shows('Shorten'), page.text());
  send().props.onPress();
  await page.settle();
  assert.deepEqual([sent, box(label).props.value], [[1_000], '']);
});

test('the largest team managed is an employment answer, checked beside its box', async () => {
  assert.ok(server('candidate/career.py').includes('team_size_managed:Annotated[int|None,Field(default=None,ge=0,le=100_000)]'));
  const label = 'Largest team managed';
  const { page, sent, type, save } = await openProfile('Employment details', { team_size_managed: 4 });
  for (const [typed, why] of [['100001', 'from 0 to 100000'], ['2.5', 'whole number']]) {
    await type(label, typed);
    await save();
    assert.ok(page.shows(why), page.text());
    assert.deepEqual(sent, []);
  }
  await type(label, '12');
  await save();
  assert.equal(sent[0].team_size_managed, 12);
  await save();
  assert.equal(sent[1].team_size_managed, 12, 'and saving the next section keeps it');
  const emptied = await openProfile('Employment details', { team_size_managed: 12 });
  await emptied.type(label, '');
  await emptied.save();
  assert.equal(emptied.sent[0].team_size_managed, null, 'an emptied box is an answer');
  // A server from before the field refuses one it does not know.
  const older = await openProfile('Basic details');
  await older.save();
  assert.ok(!('team_size_managed' in older.sent[0]));
});

test('sign-up never asks for the largest team managed', () => {
  const { askedInProfileOnly, fieldVisible } = load('services/api/career.ts');
  const team = FORM.find((item) => item.key === 'team_size_managed');
  assert.equal(askedInProfileOnly(team), true);
  for (const work_status of ['EXPERIENCED', 'FRESHER']) assert.equal(fieldVisible(team, { work_status }), false);
});

test('languages are read from the resume, and changed there', async () => {
  const known = await openProfile(null, {}, { languages: [{ name: 'Hindi', proficiency: 'Native' }, { name: 'English' }] });
  assert.ok(known.page.shows('Hindi, Native · English'), known.page.text());
  assert.ok(!known.page.shows('kept on your resume'));
  for (const professional of [null, { languages: [], projects: [{ name: 'Sales dashboard' }] }]) {
    const { page, opened } = await openProfile(null, {}, professional);
    assert.ok(page.shows('Your languages are kept on your resume.'), page.text());
    await page.press('See or add languages');
    assert.deepEqual(opened, ['/resume-details']);
  }
});

// ---- The resume builder ------------------------------------------------------

const builderDeps = { '@/utils/indianMobile': load('utils/indianMobile.ts'), '@/utils/resumeDate': load('utils/resumeDate.ts') };
const builderRules = load('screens/onboarding/resume-builder/model.ts', builderDeps);

test("the resume builder's lists stop where the server stops, and say which one", () => {
  const { rowErrors, stepErrors } = builderRules;
  const document = server('resume/structuring.py');
  const row = (section, key) => (value) => rowErrors(section, { [key]: value })[key];
  const step = (number, key) => (value) => stepErrors(number, { [key]: value })[0];
  for (const [key, type, items, chars, said] of [
    ['highlights', 'Long', 40, 5_000, row('experience', 'highlights')],
    ['skills_used', 'Short', 60, 300, row('experience', 'skills_used')],
    ['technologies', 'Short', 60, 300, row('projects', 'technologies')],
    ['items', 'Long', 60, 5_000, row('other_sections', 'items')],
    ['skills', 'Short', 150, 300, step(3, 'skills')],
    ['achievements', 'Long', 60, 5_000, step(5, 'achievements')],
    ['interests', 'Short', 40, 300, step(5, 'interests')],
  ]) {
    assert.ok(document.includes(`${key}:Annotated[list[${type}],Field(max_length=${items})]`), key);
    const many = (count) => Array.from({ length: count }, (_, i) => `${i + 1}`);
    assert.deepEqual([said(many(items)), said(['a'.repeat(chars)])], [undefined, undefined], key);
    assert.match(String(said(many(items + 1))), new RegExp(`up to ${items} `));
    assert.match(String(said(['a'.repeat(chars + 1)])), new RegExp(`${chars} characters`));
  }
});

test('a long list of skills is pasted whole, and one that is too long stays to be shortened', async () => {
  const saved = [];
  const said = [];
  const page = screen(() => view.ResumeBuilderScreen({ onDone() {}, onBack() {}, startWithTemplates: false, initialStep: 3, api }));
  const api = {
    getResumeDraft: async () => ({ template_key: 'classic', saved: true, content: { full_name: 'Kavya Nair', skills: ['Tally'] } }),
    getResumeTemplates: async () => ({ version: '1', templates: [{ key: 'classic', name: 'Classic' }] }),
    saveResumeDraft: async (_template, content) => { saved.push(content.skills); return {}; },
  };
  const toast = { AppToast: { error: (text) => said.push(text), success() {} } };
  const react = { ...page.react, createContext: (value) => ({ value, Provider: 'Provider' }), useContext: ({ value }) => value };
  const listener = () => ({ remove() {} });
  const phone = new Proxy(reactNative, { get: (names, name) => ({ AppState: { addEventListener: listener }, Keyboard: { addListener: listener, dismiss() {} } })[name] ?? names[name] });
  const deps = { ...shared(page), ...builderDeps, react, 'react-native': phone, '@/components/feedback/AppToast': toast };
  const view = load('screens/onboarding/ResumeBuilderScreen.tsx', {
    ...deps,
    './resume-builder/model': builderRules,
    '@/components/resume-builder/BuilderFields': load('components/resume-builder/BuilderFields.tsx', { ...deps, '@/screens/onboarding/resume-builder/model': builderRules }),
    './resume-builder/useResumeBuilderDraft': load('screens/onboarding/resume-builder/useResumeBuilderDraft.ts', {
      ...deps,
      '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } },
      '@/context/AuthContext': { useAuthContext: () => ({ session: { userId: 'u1' } }) },
      '@/services/api/client': { getBaseUrl: () => 'test' },
      '@/services/api/resumeBuilder': { DEFAULT_RESUME_STYLE: { font: null, accent: null, show_photo: false } },
      '@/services/storage/resumeDraftQueue': load('services/storage/resumeDraftQueue.ts'),
    }),
  });
  await page.settle();
  const { box, type } = boxes(page);
  assert.equal(box('Add skills').props.maxLength, undefined, 'the box holds a whole list');

  const long = 'a'.repeat(301);
  await type('Add skills', `GST filing, ${long}`);
  await page.press('Next Step');
  assert.deepEqual(said, ['Keep each skill under 300 characters.']);
  assert.ok(page.shows('GST filing') && page.shows(long), page.text());
  page.all().find((node) => node.props.accessibilityLabel === `Remove skill ${long}`).props.onPress();
  await page.settle();

  const pasted = Array.from({ length: 60 }, (_, i) => `Skill number ${i + 1}`);
  await type('Add skills', pasted.join(', '));
  await page.press('Next Step');
  assert.deepEqual([said.length, saved.at(-1)], [1, ['Tally', 'GST filing', ...pasted]]);
});

// ---- Finding jobs ------------------------------------------------------------

test('the job filters stop at what one search can carry, and keep what was typed', async () => {
  const jobs = server('jobs/router.py');
  for (const name of ['location', 'skill']) assert.ok(jobs.includes(`${name}:Annotated[str|None,Query(max_length=300)]=None`));
  assert.ok(jobs.includes('q:Annotated[str|None,Query(max_length=80,'));
  const { DEFAULT_JOB_FILTERS } = load('types/job.ts');
  const chosen = Array.from({ length: 12 }, (_, i) => `Accounting skill ${i + 10}`);
  const currentFilters = { ...DEFAULT_JOB_FILTERS, skill: chosen.join(', ') };
  const applied = [];
  const page = screen(() => view.JobFiltersSheet({ visible: true, currentFilters, onApply: (filters) => applied.push(filters.skill), onClose() {}, onReset() {} }));
  const view = load('screens/jobs/JobFiltersSheet.tsx', {
    ...shared(page),
    '@/components/filters/FilterPanel': load('components/filters/FilterPanel.tsx', shared(page)),
    '@/types/job': load('types/job.ts'),
    '@/hooks/useJobCount': { useJobCount: () => ({ count: null, loading: false, error: true }) },
    '@/services/api/jobs': { getBoardSkills: async () => ['Tally'] },
  });
  await page.settle();
  const { box, type } = boxes(page);
  const label = 'Search or add skills (e.g. React, Python)';
  assert.equal(box(label).props.maxLength, 80);
  assert.equal(page.all().find((node) => node.type === 'IndianCityDropdown').props.maxSelections, 5);

  const more = 'Bank reconciliation, GST filing and TDS returns for small shops';
  assert.ok([...chosen, more].join(', ').length > 300);
  await type(label, more);
  box(label).props.onSubmitEditing();
  await page.settle();
  assert.ok(page.shows('Remove one to add another.'), page.text());
  assert.equal(box(label).props.value, more);
  await page.press('Show jobs');
  assert.deepEqual(applied, [], 'a search that would be refused is not sent');

  page.all().find((node) => node.props.accessibilityLabel === `Remove ${chosen[0]}`).props.onPress();
  await page.settle();
  page.all().find((node) => node.props.accessibilityLabel === `Remove ${chosen[1]}`).props.onPress();
  await page.settle();
  page.all().find((node) => node.props.accessibilityLabel === `Remove ${chosen[2]}`).props.onPress();
  await page.settle();
  assert.ok(!page.shows('Remove one to add another.'));
  await page.press('Show jobs');
  assert.deepEqual(applied, [[...chosen.slice(3), more].join(', ')]);
});
