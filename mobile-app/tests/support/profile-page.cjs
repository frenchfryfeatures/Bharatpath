// The real Profile details page over a server that keeps every job,
// internship, project and qualification (GET and PUT /candidate/profile/career).
const assert = require('node:assert/strict');
const { load, screen, reactNative } = require('./screen.cjs');

class ApiError extends Error {
  constructor(status, code, params = {}) { super(code); Object.assign(this, { status, code, problem: { title: code, params } }); }
}
const pick = (...values) => values.map((value) => ({ value, label: value.toLowerCase() }));
const field = (section, key, label, type, when, seen, options = []) => ({ section, key, label, type, required: when === 'ALWAYS', options, rules: { required_when: when, visible_when: seen, education_max_years: 7 } });
const FORM = [
  field('basic', 'phone', 'Mobile number', 'tel', 'ALWAYS', 'ALWAYS'),
  field('employment', 'work_status', 'Work status', 'select', 'ALWAYS', 'ALWAYS', pick('EXPERIENCED', 'FRESHER')),
  field('employment', 'experience_years', 'Total work experience - years', 'number', 'NEVER', 'EXPERIENCED'),
  field('employment', 'experience_months', 'Total work experience - months', 'number', 'NEVER', 'EXPERIENCED'),
  field('employment', 'company_name', 'Current Company', 'text', 'EXPERIENCED', 'EXPERIENCED'),
  field('employment', 'annual_salary', 'Annual Salary', 'number', 'EXPERIENCED', 'EXPERIENCED'),
  field('employment', 'key_skills', 'Key skills', 'list', 'NEVER', 'ALWAYS'),
  field('employment', 'team_size_managed', 'Largest team managed', 'number', 'NEVER', 'PROFILE'),
  field('education', 'highest_qualification', 'Highest qualification', 'text', 'ALWAYS', 'ALWAYS'),
  field('education', 'course', 'Course', 'text', 'ALWAYS', 'ALWAYS'),
  field('preferences', 'headline', 'Profile headline', 'text', 'NEVER', 'ALWAYS'),
  field('preferences', 'gender', 'Gender', 'select', 'ALWAYS', 'ALWAYS', pick('FEMALE', 'MALE')),
];
const job = (company, title, start, end) => ({ company, job_title: title, start_date: start, end_date: end ?? '', is_current: !end, highlights: [] });
const paid = (company, start, salary, more = {}) => ({ company_name: company, employment_start: start, annual_salary_currency: 'INR', annual_salary: salary, notice_period: '', industry: '', industry_id: null, department: '', department_id: null, role_category: '', role_category_id: null, job_role: '', job_role_id: null, taxonomy_others: {}, ...more });
const study = (qualification, institution, start, end) => ({ qualification, institution, start_date: start, end_date: end });
const level = (name, qualification, institution, start) => ({ qualification, institution, starting_year: start, highest_qualification: name, highest_qualification_id: `q-${name}`, course: qualification, course_id: 'c1', specialization: '', specialization_id: null, education_others: {}, course_type: 'FULL_TIME' });
const LEVELS = ['Doctorate / PhD', 'Post Graduation (Masters)', 'Graduation (Bachelors)', '12th Pass'];

const LISTS = {
  experience: [job('Reliance Retail', 'Sales executive', '2023-02'), job('Big Bazaar', 'Store assistant', '2021-06', '2023-01'), job('Titan', 'Sales intern', '2021-01', '2021-05')],
  projects: [{ name: 'Shop billing app', description: 'Bills a small shop\nUsed by 3 shops' }],
  education: [study('M.Com', 'Pune University', '2021', '2023'), study('B.Com', 'Fergusson College', '2018', '2021')],
  records: { experience_years: 3, experience_months: 6, jobs: [paid('Reliance Retail', '2023-02', 420000, { notice_period: '15_DAYS' }), paid('Big Bazaar', '2021-06', 240000)],
    education: [level(LEVELS[1], 'M.Com', 'Pune University', 2021), level(LEVELS[2], 'B.Com', 'Fergusson College', 2018)] },
  team_size_managed: null, study_levels: ['Master’s degree', 'Bachelor’s degree'], revision: 'L1', resume: 'BUILT',
};
const DETAILS = { phone: '+919820011223', work_status: 'EXPERIENCED', currently_employed: 'YES', experience_years: 3, experience_months: 6, company_name: 'Reliance Retail', annual_salary: 420000, annual_salary_currency: 'INR', key_skills: ['Billing'], team_size_managed: null, highest_qualification: LEVELS[1], course: 'M.Com', headline: '', gender: '' };
const copy = (value) => JSON.parse(JSON.stringify(value));

async function openProfile({ lists = {}, details = {}, profile = {}, field: at, refuse, answer } = {}) {
  const server = {
    lists: { ...copy(LISTS), ...copy(lists) }, sent: [], refuse,
    profile: { details: { ...DETAILS, ...details }, details_revision: 'r1', resume_version_id: '11111111-1111-4111-8111-111111111111', resume_file_id: 'f1', completed: false, professional: null, ...profile },
  };
  const asked = [];
  const opened = [];
  const page = screen(() => view.CareerDetailsScreen({ onBack: () => opened.push('left'), onDone() { opened.push('saved'); }, field: at }));
  const apiRequest = async (url, options) => {
    if (url.endsWith('/form')) return FORM;
    const what = url.endsWith('/career') ? 'lists' : 'details';
    if (options?.method === 'PUT') {
      const problem = server.refuse?.(what, options.body);
      if (problem) throw problem;
      server.sent.push([what, copy(options.body)]);
      if (what === 'details') { server.profile = { ...server.profile, details: options.body.details, details_revision: `${server.profile.details_revision}+` }; return copy(server.profile); }
      const { expected_revision: _old, no_job_yet: _none, resume_choice: _choice, ...kept } = copy(options.body);
      server.lists = { ...server.lists, ...kept, revision: `${server.lists.revision}+`, ...(answer?.(kept) ?? {}) };
      server.profile = { ...server.profile, details_revision: `${server.profile.details_revision}+` };
      return copy({ ...server.lists, profile: server.profile });
    }
    if (what === 'details') return copy(server.profile);
    if (server.lists.missing) throw new ApiError(404, 'not_found');
    return copy(server.lists);
  };
  const shared = { react: page.react, 'react/jsx-runtime': page.jsx, 'react-native': reactNative, '@/services/api/client': { ApiError, apiRequest }, './client': { ApiError, apiRequest } };
  const add = (name, ext, extra = {}) => { shared[`@/${name}`] = load(`${name}.${ext}`, { ...shared, ...extra }); };
  shared['expo-router'] = { router: { push: (path) => opened.push(path) } };
  shared['@/context/AuthContext'] = { useAuthContext: () => ({ candidateFullName: 'Meena Kulkarni', session: { userId: 'u1', email: 'meena@example.test' }, rememberCandidate() {} }) };
  shared['@/services/api/auth'] = { updateCandidateName: async () => ({}) };
  shared['@/components/feedback/AppAlert'] = { AppAlert: { alert: (title, words, buttons = []) => asked.push({ title, words, buttons }) } };
  shared['@/components/feedback/AppToast'] = { AppToast: { success() {}, error() {}, info() {} } };
  shared['@/utils/logger'] = { logger: { step() {}, info() {}, warn() {}, error() {} } };
  shared['@/components/inputs/EducationField'] = { EducationField: 'EducationField', useEducationAutoNA: () => false, useQualifications: () => LEVELS.map((name) => ({ id: `q-${name}`, name })) };
  shared['@/components/resume-builder/BuilderFields'] = { BuilderField: 'BuilderField', BuilderScroll: 'BuilderScroll', useReveal: () => () => {} };
  for (const name of ['theme/tokens', 'utils/resumeDate', 'utils/entryFields', 'utils/fullName', 'utils/salaryInput', 'services/api/career', 'services/api/educationState', 'services/api/taxonomyState']) add(name, 'ts');
  add('utils/quickResume', 'ts', { './resumeDate': shared['@/utils/resumeDate'], './entryFields': shared['@/utils/entryFields'] });
  add('utils/careerRecords', 'ts');
  add('utils/entryView', 'ts', Object.fromEntries(['entryFields', 'quickResume', 'careerRecords', 'salaryInput'].map((name) => [`./${name}`, shared[`@/utils/${name}`]])));
  shared['./conversationQuestions'] = load('screens/onboarding/conversationQuestions.ts');
  for (const name of ['screens/onboarding/conversationValidation', 'screens/onboarding/resume-builder/model', 'services/profile/profileProgress', 'services/profile/profileDisplay', 'services/api/careerLists']) add(name, 'ts');
  for (const name of ['MissingChips', 'SlidingTabs', 'Segmented', 'Chip']) add(`components/ui/${name}`, 'tsx');
  for (const name of ['QuickParts', 'WorkSections', 'StudySections']) { add(`screens/onboarding/quick/${name}`, 'tsx'); shared[`./${name}`] = shared[`@/screens/onboarding/quick/${name}`]; }
  add('screens/profile/useCareerLists', 'ts');
  for (const name of ['ProfileOverview', 'EntryCards', 'EntryTabs']) { add(`screens/profile/${name}`, 'tsx'); shared[`./${name}`] = shared[`@/screens/profile/${name}`]; }
  const view = load('screens/profile/CareerDetailsScreen.tsx', shared);
  await page.settle();
  const named = (label) => page.all().find((node) => node.props.accessibilityLabel === label);
  return {
    page, server, asked, opened, named,
    async go(label) { assert.ok(named(label), `${label}: ${page.text()}`); named(label).props.onPress(); await page.settle(); },
    async types(label, value) { assert.ok(named(label), `a "${label}" box: ${page.text()}`); named(label).props.onChangeText(value); await page.settle(); },
    /** The answer to the last question. */
    async says(label) { const button = asked.at(-1)?.buttons.find((each) => each.text === label); assert.ok(button, `"${label}" among ${JSON.stringify(asked.at(-1))}`); button.onPress?.(); await page.settle(); },
  };
}
/** A server from before the lists: the page is the one it was. */
const NO_LISTS = { useCareerLists: () => ({ saved: null, changed: false, discard() {}, load: async () => null }) };
module.exports = { NO_LISTS, ApiError, LISTS, LEVELS, openProfile, job, paid };
