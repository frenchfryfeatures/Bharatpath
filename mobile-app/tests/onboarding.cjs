/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

// Exercise the pure policy/state rules used by the React Native screens.
const filename = path.resolve(__dirname, '../services/profile/onboarding.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const loaded = new Module(filename, module);
loaded._compile(compiled, filename);
const {
  passwordRequirements,
  onboardingDestination,
  membershipResumeVersion,
  profileResumeVersion,
  nextAfterProfile,
  conversationStartStep,
  conversationFieldsForSection,
} = loaded.exports;

const basicAndEmployment = [
  { key: 'phone', section: 'basic', required: true },
  { key: 'current_city', section: 'basic', required: true },
  { key: 'work_status', section: 'employment', required: true },
  { key: 'industry', section: 'employment', required: false },
];
assert.equal(conversationStartStep(1, ['current_city']), 1);
assert.equal(conversationStartStep(3, ['current_city']), 1);
assert.equal(conversationStartStep(3, []), 3);
assert.deepEqual(
  conversationFieldsForSection(
    basicAndEmployment,
    'employment',
    1,
    (field) => field.required,
  ).map((field) => field.key),
  ['phone', 'current_city', 'work_status'],
);

assert.equal(nextAfterProfile({ completed: false, resume_file_id: null, resume_version_id: null }, false), 'review');
assert.equal(nextAfterProfile({ completed: true, resume_file_id: null, resume_version_id: 'manual-version' }, false), 'resume-required');
assert.equal(nextAfterProfile({ completed: true, resume_file_id: 'file-1', resume_version_id: 'version-1' }, false), 'subscribe');
assert.equal(nextAfterProfile({ completed: true, resume_file_id: 'file-1', resume_version_id: 'version-1' }, true), 'paid-scoring');

const careerFilename = path.resolve(__dirname, '../services/api/career.ts');
const careerSource = fs
  .readFileSync(careerFilename, 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace(/^import type .*;$/gm, '');
const careerCompiled = ts.transpileModule(careerSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const careerLoaded = new Module(careerFilename, module);
careerLoaded._compile(careerCompiled, careerFilename);
const apiClientSource = fs.readFileSync(
  path.resolve(__dirname, '../services/api/client.ts'),
  'utf8',
);
const {
  careerDetailsForSave,
  cleanCareerDetailsForApi,
  fieldRequired,
  fieldVisible,
  mergeResumeDetails,
} = careerLoaded.exports;

assert.equal(passwordRequirements('Ashort1').filter((rule) => rule.met).length, 3);
assert.equal(passwordRequirements('OnlyLettersHere').find((rule) => rule.label === 'A number').met, false);
assert.ok(passwordRequirements('StrongPassword12').every((rule) => rule.met), 'symbols are optional');
assert.ok(passwordRequirements('').every((rule) => !rule.met));
assert.match(
  careerSource,
  /new ExpoFile\(file\.fileUri\)/,
  'native resume uploads must include the selected file bytes',
);
assert.match(
  apiClientSource,
  /Platform\.OS !== 'web'[\s\S]*expoFetch/,
  'native multipart resume uploads must use Expo fetch',
);

const completed = { completed: true, resume_version_id: 'current' };
const latest = { resume_version_id: 'current', confirmed: false };
assert.equal(onboardingDestination(completed, latest), 'subscribe', 'completed profiles resume at membership');
assert.equal(onboardingDestination({ ...completed, completed: false }, latest), 'review');
assert.equal(onboardingDestination(completed, { ...latest, resume_version_id: 'replacement' }), 'review');
assert.equal(onboardingDestination(completed, { ...latest, confirmed: true }), 'home');
assert.equal(onboardingDestination(completed), 'review', 'resume-less accounts begin with Basic details');
assert.equal(membershipResumeVersion(completed), 'current');
assert.equal(
  membershipResumeVersion({ completed: false, resume_version_id: 'current' }),
  undefined,
  'payment is blocked until resume-linked profile review is complete',
);
assert.equal(
  profileResumeVersion(
    { resume_version_id: 'profile-linked' },
    { resume_version_id: 'newer-unlinked' },
  ),
  'profile-linked',
  'profile pages do not silently prefill from an unrelated newer version',
);
assert.equal(
  profileResumeVersion(
    { resume_version_id: null },
    { resume_version_id: 'legacy-resume' },
  ),
  'legacy-resume',
  'legacy profiles can import their existing resume once',
);
assert.deepEqual(
  mergeResumeDetails(
    { phone: '+919876543210', current_city: 'Pune', key_skills: ['React'] },
    { phone: '', current_city: 'Mumbai', key_skills: [], course: 'BTech' },
  ),
  {
    phone: '+919876543210',
    current_city: 'Mumbai',
    key_skills: ['React'],
    course: 'BTech',
  },
  'resume facts replace parsed values without erasing fields the parser missed',
);
const companyField = {
  key: 'company_name',
  required: false,
  section: 'employment',
};
// An experienced candidate between jobs gives their last job (backend
// onboarding_policy.field_rules since 2026-11-19: history fields are visible
// and company/title/start required "when EXPERIENCED"). The old expectation
// here hid them, which the server would then refuse as incomplete.
const betweenJobs = { work_status: 'EXPERIENCED', currently_employed: 'NO' };
assert.equal(fieldRequired(companyField, betweenJobs), true);
assert.equal(fieldVisible(companyField, betweenJobs), true);
assert.equal(
  fieldVisible({ key: 'employment_end', required: false, section: 'employment' }, betweenJobs),
  true,
  'the end of the last job is asked of someone between jobs',
);
assert.equal(
  fieldVisible({ key: 'industry', required: false, section: 'employment' }, betweenJobs),
  true,
  "the last job's industry is asked, as the server's rules say",
);
assert.equal(
  fieldRequired({ key: 'industry', required: false, section: 'employment' }, betweenJobs),
  false,
  'but it is optional',
);
assert.equal(
  fieldVisible(
    { key: 'industry', required: false, section: 'employment' },
    { work_status: 'FRESHER', currently_employed: 'NO' },
  ),
  false,
  'industry must be hidden for freshers',
);
assert.equal(
  fieldVisible(
    { key: 'currently_employed', required: false, section: 'employment' },
    { work_status: 'FRESHER' },
  ),
  true,
  'currently_employed question is always asked',
);
// As the website does (frontend career-api.ts careerDetailsForSave): a
// fresher's job history is dropped; someone between jobs keeps their last
// job, which the server now requires of them.
{
  const fresher = careerDetailsForSave({
    work_status: 'FRESHER',
    currently_employed: 'NO',
    company_name: 'Old employer',
    job_title: 'Old title',
    current_city: 'Pune',
  });
  assert.equal(fresher.company_name, undefined, "a fresher's stale company is not sent");
  assert.equal(fresher.job_title, undefined, "a fresher's stale title is not sent");
  assert.equal(fresher.experience_years, 0);
  assert.equal(fresher.notice_period, 'IMMEDIATE');
  const between = careerDetailsForSave({
    work_status: 'EXPERIENCED',
    currently_employed: 'NO',
    company_name: 'Old employer',
    job_title: 'Old title',
    current_city: 'Pune',
  });
  assert.equal(between.company_name, 'Old employer', 'the last job is kept for someone between jobs');
  assert.equal(between.job_title, 'Old title');
  assert.equal(between.notice_period, 'IMMEDIATE');
}
// A phone that is not a phone is refused with a message the form shows,
// rather than silently blanked (2026-11-19): blanking it lost what the
// candidate typed and then failed the completion gate with no reason.
assert.throws(
  () => cleanCareerDetailsForApi({ work_status: 'FRESHER', phone: 'invalid-phone' }),
  /valid mobile number/,
);
// What the cleaner guarantees, rather than its whole output: the API's field
// list grows (ids, currencies, `education_others`) and a frozen copy of it
// here went stale the first time it did.
{
  const cleaned = cleanCareerDetailsForApi({
    work_status: 'FRESHER',
    experience_years: 5,
    experience_months: 6,
    employment_start: '2023-99',
    starting_year: 2020,
    passing_year: 2018,
    extra_forbidden_key: 'malicious or unknown value',
  });
  assert.equal('extra_forbidden_key' in cleaned, false, 'unknown keys never reach the strict API');
  assert.equal(cleaned.work_status, 'FRESHER');
  assert.equal(cleaned.currently_employed, 'NO');
  assert.equal(cleaned.experience_years, 0, 'a fresher has no experience');
  assert.equal(cleaned.experience_months, 0);
  assert.equal(cleaned.employment_start, '', 'an impossible month is cleared');
  assert.equal(cleaned.starting_year, 2020);
  assert.equal(cleaned.passing_year, null, 'passing before starting is cleared');
  assert.equal(cleaned.phone, '');
  assert.equal(cleaned.annual_salary, null);
  assert.deepEqual(cleaned.key_skills, []);
}

// A city is letters, spaces and . ' - only, as the API requires. Since
// 2026-11-19 (with the phone rule above) anything else is refused with a
// message the form shows, rather than cut down to a guess.
for (const city of ['Kanpur, India', 'Pune 411001', '12345', 'a@b.c']) {
  assert.throws(() => cleanCareerDetailsForApi({ current_city: city }), /city name/, city);
}
assert.equal(cleanCareerDetailsForApi({ current_city: '  Navi   Mumbai ' }).current_city, 'Navi Mumbai');
assert.equal(cleanCareerDetailsForApi({ current_city: 'नई दिल्ली' }).current_city, 'नई दिल्ली');
assert.equal(
  cleanCareerDetailsForApi({ current_city: 'Kumar’s Town' }).current_city,
  "Kumar's Town",
  'a curly apostrophe is folded, not refused (BP-19)',
);

console.log('Mobile onboarding policy and resume routing checks passed.');
