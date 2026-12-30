/* global __dirname */
// One list of boxes for a job, an internship, a project and a qualification (2026-12-29).
// The server and the website are tested against the same file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./support/screen.cjs');
const { NEW_STUDENT, TO_CHECK, newPhone, openApp } = require('./support/sign-up.cjs');

const LIST = JSON.parse(fs.readFileSync(path.join(__dirname, '../../backend/tests/fixtures/entry_fields.json'), 'utf8'));
const { ENTRY_FIELDS, LIMITS } = load('utils/entryFields.ts');
const resumeDate = load('utils/resumeDate.ts');
const quick = load('utils/quickResume.ts', { './resumeDate': resumeDate, './entryFields': { LIMITS } });
const records = load('utils/careerRecords.ts');
const asked = (kind, but = []) => LIST.fields[kind].filter((field) => !but.includes(field.key)).map((field) => field.asked);

/** The labels of the boxes on the page, in order. */
const labels = (page, kind) => {
  const names = new Set(asked(kind));
  const all = page.all();
  // "About you" on the same page has a City too.
  return all.slice(Math.max(0, all.findIndex((node) => node.type === 'Text' && page.textOf(node) === 'Highest qualification'))).filter((node) => node.type === 'Text').map((node) => page.textOf(node).replace(/ \(optional\)$/, '')).filter((words) => names.has(words));
};
const box = (page, label) => page.all().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);
async function working(kind = 'Working professional') {
  const phone = newPhone(NEW_STUDENT).signIn();
  const app = await openApp(phone, {}, { real: true });
  const { page } = app;
  await page.press('Build one in a minute');
  await app.types('Full name', 'Meena Kulkarni');
  await page.press('Pune');
  await page.press('Continue');
  await page.press(kind);
  await page.press('Continue');
  const tab = async (name) => { page.all().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel.startsWith(name)).props.onPress(); await page.settle(); };
  return { app, page, phone, tab };
}
const checking = async (content) => {
  const phone = newPhone({ ...TO_CHECK, review_version_id: '00000000-0000-4000-8000-000000000001', missing_fields: [] }).signIn();
  Object.assign(phone.server, { file: { full_name: 'Meena Kulkarni', ...content } });
  const app = await openApp(phone, {}, { real: true });
  return { app, page: app.page, phone };
};

test('the app’s list of boxes and its limits are the shared ones', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ENTRY_FIELDS)), LIST.fields);
  assert.deepEqual({ ...LIMITS }, LIST.limits);
});

test('an entry is asked for what the list says, and for nothing else', () => {
  const needed = (kind, ...whens) => LIST.fields[kind].filter((field) => whens.includes(field.needed) && field.key !== 'annual_salary_currency').map((field) => field.key).sort();
  for (const kind of ['job', 'internship', 'project']) {
    const all = (paid) => [...new Set([true, false, undefined].flatMap((is_current) => Object.keys(quick.entryErrors(kind, kind === 'project' ? {} : { is_current }, paid))))].sort();
    assert.deepEqual(all(null), needed(kind, 'always'));
    if (kind === 'job') assert.deepEqual(all({ annual_salary: null, notice_period: '' }), needed(kind, 'always', 'latest'));
  }
  const { studyErrors } = load('screens/onboarding/quick/StudySections.tsx', { '@/services/api/educationState': load('services/api/educationState.ts'), '@/utils/careerRecords': records, '@/utils/quickResume': quick, '@/screens/onboarding/resume-builder/model': { sections: {} } });
  const study = (level, change = {}) => ({ level, row: {}, record: { ...records.NEW_STUDY, highest_qualification: 'x', highest_qualification_id: 'q', ...change } });
  assert.deepEqual(Object.keys(studyErrors(study('masters'))).sort(), needed('study', 'degree'));
  assert.deepEqual(studyErrors(study(null)), {}, 'a 12th or a diploma needs nothing');
  assert.ok(studyErrors(study('masters', { course: 'x', course_id: 'c', education_others: { specialization: '' } })).specialization, 'Others was chosen, and nothing written');
});

test('jobs are put in the order the server uses', () => {
  for (const { why, rows, order } of LIST.work_order) assert.deepEqual([...quick.workOrder(rows.map(([job_title, start_date, is_current]) => ({ job_title, start_date, is_current })))], order, why);
});

test('the job and the internship forms ask everything on the list, in its order', async () => {
  const { app, page, tab } = await working();
  await app.chooses('Yes');
  await page.press('More details (optional)');
  assert.deepEqual(labels(page, 'job'), asked('job', ['end_date']));
  await app.chooses('No');
  assert.deepEqual(labels(page, 'job'), asked('job', ['notice_period']));
  await tab('Internship');
  await app.chooses('No');
  await page.press('More details (optional)');
  assert.deepEqual(labels(page, 'internship'), asked('internship'));
  await tab('Project');
  assert.deepEqual(labels(page, 'project'), asked('project'));
});

test('the highest degree and one below it ask the same; any other study is asked what it is', async () => {
  const { app, page } = await checking({ education: [{ qualification: 'M.Com' }] });
  await app.picks('EducationField', 'Highest qualification', (now) => ({ ...now, highest_qualification: 'Post Graduation (Masters)', highest_qualification_id: 'q2' }));
  await page.press('More details (optional)');
  assert.deepEqual(labels(page, 'study'), asked('study', ['highest_qualification']));
  await page.press('Bachelor’s degree');
  await page.press('More details (optional)');
  assert.deepEqual(labels(page, 'study'), asked('study', ['highest_qualification']));
  await page.press('Add another qualification');
  await page.press('More details (optional)');
  assert.deepEqual(labels(page, 'study'), asked('study'));
});

test('more details are open when the resume has one, and an unusual kind of employment stays', async () => {
  const { page } = await checking({ experience: [{ job_title: 'Cashier', company: 'DMart', start_date: '2022', employment_type: 'Fixed term' }] });
  await page.press('Cashier');
  const kind = page.all().find((node) => node.type === 'DropdownSelect' && node.props.modalTitle === 'Employment type');
  assert.equal(kind.props.value, 'Fixed term');
  assert.deepEqual(kind.props.options.map((option) => option.label), ['Full time', 'Part time', 'Contract', 'Freelance', 'Temporary', 'Volunteer', 'Fixed term']);
  assert.match(page.text(), /Your resume says 2022\. Choose the month too\./);
});

test('marks are a CGPA, a percentage or their own words, and changing the choice clears nothing', async () => {
  const read = (grade) => { const { scale, value } = quick.readGrade(grade); return [scale, value]; };
  assert.deepEqual([read('8.2 CGPA'), read('78%'), read('First class'), read('A+'), read('8.2/10'), read('')], [['CGPA', '8.2'], ['%', '78'], ['OTHER', 'First class'], ['OTHER', 'A+'], ['OTHER', '8.2/10'], ['CGPA', '']]);
  assert.equal(quick.gradeError('First class of 2019'), undefined);
  assert.match(quick.gradeError('11 CGPA'), /at most 10/);
  const { app, page, phone } = await checking({ education: [{ qualification: 'B.Com', grade: 'First class' }] });
  const chosen = (name) => page.all().find((node) => node.props.accessibilityRole === 'radio' && page.textOf(node) === name).props.accessibilityState.selected;
  await app.picks('EducationField', 'Highest qualification', (now) => ({ ...now, highest_qualification: 'Graduation (Bachelors)', highest_qualification_id: 'q3' }));
  assert.ok(chosen('Other'));
  assert.equal(box(page, 'Marks').props.value, 'First class');
  await app.chooses('CGPA');
  assert.equal(box(page, 'CGPA').props.value, '');
  assert.match(page.text(), /Your resume says “First class”/);
  await app.saved();
  assert.equal(phone.server.draft.content.education[0].grade, 'First class', 'only the choice changed');
  await app.types('CGPA', '8.2');
  await app.chooses('Percentage');
  assert.equal(box(page, 'Percentage').props.value, '8.2');
  await app.types('Percentage', '78');
  await app.saved();
  assert.equal(phone.server.draft.content.education[0].grade, '78%');
});

test('a PhD may take ten years, another degree seven', async () => {
  const { app, page } = await checking({ education: [{ qualification: 'PhD', start_date: '2018' }] });
  const last = () => page.all().find((node) => node.type === 'YearDropdownPicker' && node.props.modalTitle.startsWith('Passing')).props.maxYear;
  await app.picks('EducationField', 'Highest qualification', (now) => ({ ...now, highest_qualification: 'Doctorate / PhD', highest_qualification_id: 'q1' }));
  assert.equal(last(), 2028);
  await page.press('Master’s degree');
  await app.picks('YearDropdownPicker', 'Starting year', 2018);
  assert.equal(last(), 2025);
});

test('a salary keeps what is typed and says what it comes to; what cannot be read is never saved as another number', async () => {
  const { app, page, phone } = await working();
  const leaves = async () => { box(page, 'Annual salary').props.onBlur(); await page.settle(); };
  const kept = async () => { await app.saved(); return phone.server.draft.records.jobs[0].annual_salary; };
  await app.chooses('Yes');
  await app.types('Company name', 'HDFC Bank');
  await app.types('Job title', 'Teller');
  await app.picks('MonthYearPicker', 'starting', '2023-02');
  await app.picks('DropdownSelect', 'Notice period', '30_DAYS');
  for (const [typed, amount, shown] of [['7.5 LPA', 750000, /₹7,50,000 \/ year/], ['50k/month', 600000, /₹6,00,000 \/ year/], ['3,60,000', 360000, /₹3,60,000 \/ year/]]) {
    await app.types('Annual salary', typed);
    assert.equal(box(page, 'Annual salary').props.value, typed);
    assert.equal(await kept(), amount);
    await leaves();
    assert.match(page.text(), shown);
  }
  await app.types('Annual salary', '$75,000');
  assert.equal(await kept(), null);
  assert.doesNotMatch(page.text(), /Select USD/, 'not while they are still typing');
  await leaves();
  assert.match(page.text(), /Select USD before entering a dollar amount/);
  await page.press('Continue');
  assert.match(page.text(), /Your work so far/, 'it stops here');
  await page.press('Teller');
  await page.press('Teller');
  assert.equal(box(page, 'Annual salary').props.value, '$75,000', 'closing the job does not lose it');
  await app.picks('DropdownSelect', 'Salary currency', 'USD');
  assert.equal(await kept(), 75000);
  await page.press('Continue');
  assert.match(page.text(), /Where did you study/);
});

test('a salary that cannot be read stops Check your details too', async () => {
  const { app, page, phone } = await checking({ experience: [{ job_title: 'Cashier', company: 'DMart', start_date: '2022-04', is_current: true }] });
  await page.press('Cashier');
  await app.types('Annual salary', 'negotiable');
  await page.press('Cashier');
  await page.press('This is right, continue');
  assert.equal(phone.server.approved.length, 0);
  assert.equal(box(page, 'Annual salary').props.value, 'negotiable');
});

test('jobs are shown the latest first and stay put while they type; what is kept stays in its place', async () => {
  const { app, page, phone } = await checking({ experience: [{ job_title: 'Clerk', company: 'Titan', start_date: '2019-01', end_date: '2020-01' }, { job_title: 'Cashier', company: 'DMart', start_date: '2022-04', is_current: true }] });
  const order = () => ['Cashier', 'Clerk'].sort((a, b) => page.text().indexOf(a) - page.text().indexOf(b));
  assert.deepEqual(order(), ['Cashier', 'Clerk']);
  await page.press('Clerk');
  await app.picks('MonthYearPicker', 'starting', '2024-01');
  await app.types('Annual salary', '300000');
  assert.deepEqual(order(), ['Cashier', 'Clerk']);
  await app.saved();
  assert.deepEqual(phone.server.draft.content.experience.map((row) => row.company), ['Titan', 'DMart']);
  assert.deepEqual(phone.server.draft.records.jobs.map((job) => [job.company_name, job.annual_salary]), [['Titan', 300000], ['DMart', null]]);
});

test('a job can be made an internship and back again, with its salary', async () => {
  const { app, page, phone } = await checking({ experience: [{ job_title: 'Cashier', company: 'DMart', start_date: '2022-04', is_current: true }] });
  await page.press('Cashier');
  await app.types('Annual salary', '300000');
  await page.press('This was an internship');
  const asks = phone.alerts.at(-1);
  assert.match(asks.message, /salary/);
  asks.buttons.at(-1).onPress();
  await page.settle();
  await app.saved();
  assert.deepEqual([phone.server.draft.content.experience[0].employment_type, phone.server.draft.records.jobs], ['Internship', []]);
  assert.ok(box(page, 'Your role'), 'still open, under Internships');
  await app.types('Your role', 'Sales intern');
  await page.press('This was a job');
  assert.match(phone.alerts.at(-1).message, /Sales intern/);
  assert.ok(box(page, 'Your role'), 'its title says it was an internship');
  await app.types('Your role', 'Cashier');
  await page.press('This was a job');
  await app.saved();
  assert.deepEqual([phone.server.draft.content.experience[0].employment_type, phone.server.draft.records.jobs[0].annual_salary], ['', 300000]);
});

test('forty jobs and internships together, and it says so', async () => {
  const place = (i) => ({ job_title: i % 2 ? 'Clerk' : 'Sales intern', company: `Shop ${i}`, start_date: '2020-01', end_date: '2020-02' });
  const { page } = await checking({ experience: Array.from({ length: 40 }, (_, i) => place(i)) });
  assert.doesNotMatch(page.text(), /Add another (job|internship)/);
  assert.match(page.text(), /up to 40 jobs and internships together/);
});
