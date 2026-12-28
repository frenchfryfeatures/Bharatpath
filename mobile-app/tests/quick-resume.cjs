/* global __dirname */
// "Your resume" and the five quick screens (2026-12-28), on the real route.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screen.cjs');
const { LOST, MEMBER, NEW_STUDENT, newPhone, openApp: open } = require('./support/sign-up.cjs');

const openApp = (phone, params) => open(phone, params, { real: true });

const quick = load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': load('utils/entryFields.ts') });
const DID = 'Helped forty customers a day and kept the stock register right.';

/** Signed in, and on the first of the five screens. */
async function building(change = {}) {
  const phone = newPhone({ ...NEW_STUDENT, ...change }).signIn();
  const app = await openApp(phone);
  await app.page.press('Build one in a minute');
  return { phone, app, ...app, page: app.page };
}
const about = async (app) => { await app.types('Full name', 'Meena Kulkarni'); await app.page.press('Pune'); await app.page.press('Continue'); };
/** On to another tab. With nothing in it yet, its boxes are already open. */
const tab = async (app, name) => {
  app.page.all().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel.startsWith(name)).props.onPress();
  await app.page.settle();
};
const internship = async (app) => {
  await tab(app, 'Internship');
  await app.chooses('No');
  await app.types('Company name', 'Reliance Retail');
  await app.types('Your role', 'Sales Intern');
  await app.picks('MonthYearPicker', 'starting', '2024-01');
  await app.picks('MonthYearPicker', 'ending', '2024-06');
  await app.types('Description', DID);
};
const job = async (app, { company = 'HDFC Bank', title = 'Teller', start = '2023-02', end, salary = '600000' } = {}) => {
  await app.chooses(end ? 'No' : 'Yes');
  await app.types('Company name', company);
  await app.types('Job title', title);
  await app.picks('MonthYearPicker', 'starting', start);
  if (end) await app.picks('MonthYearPicker', 'ending', end);
  if (salary) await app.types('Annual salary', salary);
  if (!end) await app.picks('DropdownSelect', 'Notice period', '30_DAYS');
};
const bcom = async (app) => {
  await app.picks('EducationField', 'Highest qualification', HIGHEST('Graduation (Bachelors)'));
  await study(app, 'B.Com', 'Fergusson College', 2018, 2021);
};
/** Fills the degree that is open. */
const study = async (app, course, institution, from, to) => {
  await app.picks('EducationField', 'Course', (now) => ({ ...now, course, course_id: `c-${course}`, specialization: '', specialization_id: null }));
  await app.picks('DropdownSelect', 'Course type', 'FULL_TIME');
  await app.types('University / Institute', institution);
  await app.picks('YearDropdownPicker', 'Starting year', from);
  await app.picks('YearDropdownPicker', 'Passing / expected passing year', to);
};
const HIGHEST = (name) => (now) => ({ ...now, highest_qualification: name, highest_qualification_id: `q-${name}`, course: '', course_id: null, specialization: '', specialization_id: null, education_others: {} });
const working = async (app) => { await about(app); await app.page.press('Working professional'); await app.page.press('Continue'); };
const fresher = async (app) => { await about(app); await app.page.press('Fresher'); await app.page.press('Continue'); };

test('"Your resume" offers two ways, and says how many applied yesterday only when there is a number', async () => {
  const phone = newPhone().signIn();
  const { page } = await openApp(phone);
  assert.match(page.text(), /Give us your resume\. Baaki hum dekh lenge\./);
  assert.match(page.text(), /Upload your resume/);
  assert.match(page.text(), /Build one in a minute/);
  assert.doesNotMatch(page.text(), /yesterday/);
  const busy = newPhone({ ...NEW_STUDENT, applications_yesterday: 2475 }).signIn();
  assert.match((await openApp(busy)).page.text(), /2,475 applications sent yesterday/);
});

test('"Your resume": a new student can log out and has nowhere to go back to; a member goes back Home', async () => {
  const labels = (app) => app.page.all().map((node) => node.props.accessibilityLabel);
  const fresh = await openApp(newPhone().signIn());
  assert.ok(labels(fresh).includes('Log out') && !labels(fresh).includes('Back'));
  const member = await openApp(newPhone({ ...MEMBER, resume_state: 'NONE' }).signIn(), { step: 'resume' });
  assert.ok(labels(member).includes('Back') && !labels(member).includes('Log out'));
});

test('five screens, from a name to a finished draft', async () => {
  const { phone, app, page } = await building();
  assert.match(page.text(), /STEP 1 OF 5/);
  await page.press('Continue');
  assert.match(page.text(), /Enter your full name/, 'a name is the one thing the first screen needs');
  await about(app);
  await page.press('Fresher');
  await page.press('Continue');
  assert.equal(phone.server.details.work_status, 'FRESHER');
  assert.match(page.text(), /Your work so far/);
  await internship(app);
  await page.press('Continue');
  await bcom(app);
  await app.types('CGPA', '8.2');
  await page.press('Continue');
  await page.press('Create my resume');
  assert.match(page.text(), /at least 3 skills/i);
  for (const skill of ['Sales', 'MS Excel', 'Hindi typing']) { await app.types('Add a skill', skill); await page.press('Add'); }
  await page.press('Create my resume');
  const saved = phone.server.draft;
  assert.equal(saved.quick_step, null, 'finished');
  assert.deepEqual([saved.content.full_name, saved.content.location, saved.content.skills], ['Meena Kulkarni', 'Pune', ['Sales', 'MS Excel', 'Hindi typing']]);
  assert.deepEqual(saved.content.experience, [{ job_title: 'Sales Intern', company: 'Reliance Retail', start_date: '2024-01', end_date: '2024-06', is_current: false, description: '', highlights: [DID], employment_type: 'Internship' }]);
  assert.deepEqual(saved.content.education, [{ qualification: 'B.Com', institution: 'Fergusson College', start_date: '2018', end_date: '2021', grade: '8.2 CGPA' }]);
  assert.deepEqual([saved.records.education[0].course_type, saved.records.education[0].course_id], ['FULL_TIME', 'c-B.Com']);
  assert.match(page.text(), /Check your details/);
});

test('closing the app opens the screen they stopped at, with everything typed', async () => {
  const { phone, app } = await building();
  await about(app);
  await app.page.press('Working professional');
  await app.page.press('Continue');
  assert.equal(phone.server.draft.quick_step, 3);
  const again = await openApp(phone);
  assert.match(again.page.text(), /Your work so far/);
  await again.back();
  await again.back();
  assert.equal(again.page.all().find((node) => node.props.accessibilityLabel === 'Full name').props.value, 'Meena Kulkarni');
});

test('opened and left again is not a finished resume', async () => {
  const { phone, app } = await building();
  await app.back();
  assert.ok(!phone.server.draft.saved || phone.server.draft.quick_step === 1, JSON.stringify(phone.server.draft));
  assert.match(app.page.text(), /Build one in a minute/);
});

test('work: a fresher may skip it, a working professional adds a job', async () => {
  const first = await building();
  await fresher(first.app);
  assert.doesNotMatch(first.page.text(), /Add job|Total work experience/);
  await first.page.press('Skip for now');
  assert.match(first.page.text(), /Where did you study/);

  const second = await building();
  await working(second.app);
  assert.doesNotMatch(second.page.text(), /Skip for now/);
  await internship(second.app);
  await second.page.press('Continue');
  assert.match(second.page.text(), /Add at least one job/);
});

test('work: every old question about a job is asked, and what employers must not read stays off the resume', async () => {
  const { app, page, phone } = await building();
  await working(app);
  const words = page.text();
  for (const label of ['Total work experience', 'Are you currently employed here?', 'Company name', 'Job title', 'Employment starting month', 'Salary currency', 'Annual salary', 'Industry', 'Department', 'Role category', 'Job role', 'Description']) assert.ok(words.includes(label), label);
  assert.doesNotMatch(words, /\bAI\b|resume lines|What did you do/i);
  await job(app);
  await app.picks('TaxonomyField', 'Industry', (now) => ({ ...now, industry: 'Banking', industry_id: 'i1' }));
  await app.types('Description', 'Served forty customers a day.\nTrained two new tellers.\n');
  await app.picks('DropdownSelect', 'Total work experience: years', '7');
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/);
  const { content, records } = phone.server.draft;
  assert.deepEqual(content.experience, [{ is_current: true, end_date: '', company: 'HDFC Bank', job_title: 'Teller', start_date: '2023-02', description: '', highlights: ['Served forty customers a day.', 'Trained two new tellers.'] }]);
  const [kept] = records.jobs;
  assert.deepEqual([kept.company_name, kept.employment_start, kept.annual_salary, kept.annual_salary_currency, kept.notice_period, kept.industry], ['HDFC Bank', '2023-02', 600000, 'INR', '30_DAYS', 'Banking']);
  assert.equal(records.experience_years, 7);
  assert.doesNotMatch(JSON.stringify(content), /600000|30_DAYS|Banking/);
});

test('work: several jobs, internships and projects, each opened from its own line', async () => {
  const { app, page, phone } = await building();
  await working(app);
  await job(app);
  await page.press('Add another job');
  await job(app, { company: 'Reliance', title: 'Cashier', start: '2020-01', end: '2022-12', salary: '' });
  await internship(app);
  await tab(app, 'Project');
  await app.types('Project name', 'Shop billing app');
  await app.types('Description', 'Built it for my uncle’s shop.');
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/, 'an older job needs no salary');
  const { content, records } = phone.server.draft;
  assert.deepEqual(content.experience.map((row) => row.company), ['HDFC Bank', 'Reliance', 'Reliance Retail']);
  assert.deepEqual(records.jobs.map((each) => [each.company_name, each.annual_salary]), [['HDFC Bank', 600000], ['Reliance', null]]);
  assert.equal(content.projects[0].name, 'Shop billing app');
  await app.back();
  assert.equal(page.all().find((node) => node.props.accessibilityLabel === 'Company name'), undefined, 'all closed');
  assert.deepEqual(tabsOf(page), [['Job, 2 added', true], ['Internship, 1 added', false], ['Project, 1 added', false]]);
  await page.press('Teller');
  assert.equal(page.all().find((node) => node.props.accessibilityLabel === 'Company name').props.value, 'HDFC Bank');
  await page.press('Remove this job');
  await page.press('Continue');
  await app.saved();
  assert.deepEqual(phone.server.draft.content.experience.map((row) => row.company), ['Reliance', 'Reliance Retail']);
  assert.match(page.text(), /Enter your annual salary/, 'the older one is the latest now');
  assert.deepEqual(phone.server.draft.records.jobs.map((each) => each.company_name), ['Reliance']);
});

const tabsOf = (page) => page.all().filter((node) => node.props.accessibilityRole === 'tab').map((node) => [node.props.accessibilityLabel, node.props.accessibilityState.selected]);
test('work: one kind at a time, and going to another tab and back loses nothing', async () => {
  const { app, page } = await building();
  await working(app);
  assert.deepEqual(tabsOf(page), [['Job', true], ['Internship', false], ['Project', false]]);
  assert.doesNotMatch(page.text(), /Add internship|Add project|Your role|Project name/, 'only jobs are showing');
  await app.types('Company name', 'HDFC Bank');
  await tab(app, 'Internship');
  assert.match(page.text(), /Are you still interning here\?/);
  assert.doesNotMatch(page.text(), /Total work experience|Annual salary/);
  await tab(app, 'Job');
  assert.equal(page.all().find((node) => node.props.accessibilityLabel === 'Company name').props.value, 'HDFC Bank', 'as they left it, still open');
});

const cards = (page) => page.all().filter((node) => node.props.accessibilityState?.expanded !== undefined && !page.textOf(node).startsWith('More details')).map((node) => [page.textOf(node), node.props.accessibilityState.expanded]);
test('work: one closed while empty stays until they remove it, and asks for nothing', async () => {
  const { app, page, phone } = await building();
  await working(app);
  await job(app);
  await tab(app, 'Internship');
  assert.deepEqual(cards(page), [['New internship', true]]);
  await page.press('New internship');
  assert.deepEqual(cards(page), [['New internship', false]], 'closed, and still there');
  await page.press('Add another internship');
  await app.chooses('No');
  await page.press('Add another internship');
  assert.deepEqual(cards(page).map(([, open]) => open), [false, false, true]);
  await page.press('Remove this internship');
  assert.equal(cards(page).length, 2);
  await tab(app, 'Project');
  await page.press('Add another project');
  assert.deepEqual(cards(page), [['New project', false], ['New project', true]], 'the one already showing stays too');
  await tab(app, 'Internship');
  assert.deepEqual(cards(page), [['New internship', false], ['New internship', false]]);
  assert.deepEqual(tabsOf(page)[1], ['Internship', true], 'nothing is counted as added');
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/);
  await app.saved();
  const again = await openApp(phone);
  await again.back();
  await tab(again, 'Internship');
  assert.deepEqual(cards(again.page), [['New internship', false], ['New internship', false]], 'and after closing the app');
});

test('work: an empty first job is not the one their profile speaks of', async () => {
  const { app, page } = await building();
  await working(app);
  await page.press('New job');
  await page.press('Continue');
  assert.match(page.text(), /Add at least one job/);
  assert.deepEqual(cards(page), [['New job', true]]);
  await page.press('Add another job');
  await job(app, { start: '2020-01', end: '2021-12', salary: '' });
  assert.match(page.text(), /Counted from your dates/);
  await page.press('Continue');
  assert.match(page.text(), /Enter your annual salary/, 'asked of the job they did add');
  await app.types('Annual salary', '600000');
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/);
});

test('work: a fresher with only empty ones may still skip, and an empty job is no job', async () => {
  const { app, page, phone } = await building();
  await working(app);
  await page.press('New job');
  await app.back();
  await page.press('Fresher');
  await page.press('Continue');
  assert.deepEqual(tabsOf(page), [['Internship', true], ['Project', false]]);
  await page.press('New internship');
  await page.press('Skip for now');
  assert.match(page.text(), /Where did you study/);
  assert.equal(phone.alerts.length, 0);
});

test('work: Continue goes to the tab that still needs something', async () => {
  const { app, page } = await building();
  await working(app);
  await job(app);
  await tab(app, 'Internship');
  await app.types('Company name', 'Reliance Retail');
  await tab(app, 'Project');
  await page.press('Continue');
  assert.deepEqual(tabsOf(page).find(([, selected]) => selected), ['Internship, 1 added', true]);
  assert.match(page.text(), /Enter your role|Enter your job title/);
});

test('work: a fresher has no job tab, and starts at an internship', async () => {
  const { app, page } = await building();
  await fresher(app);
  assert.deepEqual(tabsOf(page), [['Internship', true], ['Project', false]]);
  assert.match(page.text(), /Are you still interning here\?/);
  assert.match(page.text(), /Skip for now/);
});

test('work: a fresher with a job is told what it means, and can say it was an internship', async () => {
  const { phone, app, page } = await building();
  await working(app);
  await job(app);
  await app.back();
  await page.press('Fresher');
  await page.press('Continue');
  await page.press('Continue');
  const [asked] = phone.alerts;
  assert.match(asked.message, /working professional/);
  assert.match(page.text(), /Your work so far/, 'nothing moves until they answer');
  asked.buttons.find((button) => /internship/i.test(button.text)).onPress();
  await page.settle();
  assert.equal(phone.server.draft.content.experience[0].employment_type, 'Internship');
  assert.deepEqual(phone.server.draft.records.jobs, []);
  assert.equal(phone.server.details.work_status, 'FRESHER');
  assert.match(page.text(), /Where did you study/);
});

test('work: what is missing is said at the box, and nothing typed is thrown away', async () => {
  const { app, page, phone } = await building();
  await working(app);
  await app.types('Annual salary', '4,80,000');
  await page.press('Continue');
  for (const said of [/Enter the company/, /Enter your job title/, /Choose the month and year you started/, /Say whether you work here now/]) assert.match(page.text(), said);
  await app.saved();
  assert.equal(phone.server.draft.records.jobs[0].annual_salary, 480000);
  assert.equal(phone.server.draft.quick_step, 3);
});

test('study: a Master’s asks for the Bachelor’s too, each in its own box to open', async () => {
  const { app, page, phone } = await building();
  await fresher(app);
  await page.press('Skip for now');
  await page.press('Continue');
  assert.match(page.text(), /Choose your highest qualification/);
  await app.picks('EducationField', 'Highest qualification', HIGHEST('Post Graduation (Masters)'));
  assert.match(page.text(), /Master’s degree/);
  assert.match(page.text(), /Bachelor’s degree/);
  assert.doesNotMatch(page.text(), /PhD/);
  await study(app, 'MBA', 'Symbiosis', 2021, 2023);
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/, 'the Bachelor’s opens and says what it needs');
  assert.match(page.text(), /Choose your course/);
  await study(app, 'B.Com', 'Fergusson College', 2018, 2021);
  await page.press('Percentage');
  await app.types('Percentage', '78');
  await page.press('Continue');
  assert.match(page.text(), /Pick your skills/);
  const { content, records } = phone.server.draft;
  assert.deepEqual(content.education.map((row) => [row.qualification, row.institution, row.start_date, row.end_date, row.grade]), [['MBA', 'Symbiosis', '2021', '2023', undefined], ['B.Com', 'Fergusson College', '2018', '2021', '78%']]);
  assert.deepEqual(records.education.map((each) => [each.highest_qualification, each.course, each.course_type, each.starting_year]), [['Post Graduation (Masters)', 'MBA', 'FULL_TIME', 2021], ['Graduation (Bachelors)', 'B.Com', 'FULL_TIME', 2018]]);
});

test('no connection: what they typed stays on the phone and is offered again', async () => {
  const { phone, app, page } = await building();
  await app.types('Full name', 'Meena Kulkarni');
  phone.server.failure = LOST;
  await page.press('Continue');
  await page.press('Fresher');
  await page.press('Continue');
  assert.match(phone.toasts.at(-1), /could not be saved/i);
  assert.match(page.text(), /Where are you in your career/, 'a choice that was not saved is not passed over');
  phone.server.failure = null;
  Object.assign(phone.server.onboarding, { quick_step: 1 });
  const again = await openApp(phone);
  assert.match(again.page.text(), /not saved/i);
  await again.page.press('Use them');
  assert.equal(phone.server.draft.content.full_name ?? again.page.all().find((node) => node.props.accessibilityLabel === 'Full name')?.props.value, 'Meena Kulkarni');
});

test('the draft could not be loaded: they are told, and can try again', async () => {
  const phone = newPhone().signIn();
  const app = await openApp(phone);
  phone.server.failure = LOST;
  await app.page.press('Build one in a minute');
  assert.match(app.page.text(), /could not be loaded/i);
  phone.server.failure = null;
  await app.page.press('Try again');
  assert.match(app.page.text(), /STEP 1 OF 5/);
});

test('changed on another device: they choose, and nothing is saved over it', async () => {
  const { phone, app, page } = await building();
  phone.server.conflict = true;
  await about(app);
  assert.match(page.text(), /changed on another device/i);
  phone.server.conflict = null;
  Object.assign(phone.server.draft, { content: { full_name: 'Meena K' }, saved: true, rev: 7, quick_step: 1 });
  await page.press('Open the newer one');
  assert.equal(page.all().find((node) => node.props.accessibilityLabel === 'Full name').props.value, 'Meena K');
});

test('the internship rule is the server’s', () => {
  for (const [row, expected] of [
    [{ job_title: 'Sales Intern' }, 'internship'], [{ job_title: 'Clerk', employment_type: 'Internship' }, 'internship'],
    [{ job_title: 'Articleship trainee' }, 'internship'], [{ job_title: 'International sales' }, 'job'], [{ job_title: 'Internal auditor' }, 'job'],
  ]) assert.equal(quick.kindOf(row), expected, JSON.stringify(row));
  const rule = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../backend/app/modules/candidate/domain.py'), 'utf8').match(/_INTERNSHIP = re\.compile\(r"(.+?)", re\.I\)/)[1];
  assert.equal(quick.INTERNSHIP.source, rule);
});
