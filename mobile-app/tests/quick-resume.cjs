/* global __dirname */
// "Your resume" and the five quick screens (2026-12-28), on the real route.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screen.cjs');
const { LOST, MEMBER, NEW_STUDENT, newPhone, openApp: open } = require('./support/sign-up.cjs');

const openApp = (phone, params) => open(phone, params, { real: true });

const quick = load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts') });
const DID = 'Helped forty customers a day and kept the stock register right.';

/** Signed in, and on the first of the five screens. */
async function building(change = {}) {
  const phone = newPhone({ ...NEW_STUDENT, ...change }).signIn();
  const app = await openApp(phone);
  await app.page.press('Build one in a minute');
  return { phone, app, ...app, page: app.page };
}
const about = async (app) => { await app.types('Full name', 'Meena Kulkarni'); await app.page.press('Pune'); await app.page.press('Continue'); };
const internship = async (app) => {
  await app.types('Role', 'Sales Intern');
  await app.types('Company', 'Reliance Retail');
  await app.picks('MonthYearPicker', 'starting', '2024-01');
  await app.picks('MonthYearPicker', 'ending', '2024-06');
  await app.types('What did you do?', DID);
};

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
  await page.press('B.Com');
  await app.types('College or school', 'Fergusson College');
  await page.press('Continue');
  await page.press('Create my resume');
  assert.match(page.text(), /at least 3 skills/i);
  for (const skill of ['Sales', 'MS Excel', 'Hindi typing']) { await app.types('Add a skill', skill); await page.press('Add'); }
  await page.press('Create my resume');
  const saved = phone.server.draft;
  assert.equal(saved.quick_step, null, 'finished');
  assert.deepEqual([saved.content.full_name, saved.content.location, saved.content.skills], ['Meena Kulkarni', 'Pune', ['Sales', 'MS Excel', 'Hindi typing']]);
  assert.deepEqual(saved.content.experience, [{ job_title: 'Sales Intern', company: 'Reliance Retail', start_date: '2024-01', end_date: '2024-06', description: DID, employment_type: 'Internship' }]);
  assert.deepEqual(saved.content.education, [{ qualification: 'B.Com', institution: 'Fergusson College' }]);
  assert.ok(app.find('CareerDetailsScreen'), page.text());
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
  const fresher = await building();
  await about(fresher.app);
  await fresher.page.press('Fresher');
  await fresher.page.press('Continue');
  await fresher.page.press('Skip for now');
  assert.match(fresher.page.text(), /Where did you study/);

  const working = await building();
  await about(working.app);
  await working.page.press('Working professional');
  await working.page.press('Continue');
  assert.doesNotMatch(working.page.text(), /Skip for now/);
  await working.page.press('Internship');
  await internship(working.app);
  await working.page.press('Continue');
  assert.match(working.page.text(), /Add at least one job/);
});

test('work: a fresher who adds a job is told what it means, and can say it was an internship', async () => {
  const { phone, app, page } = await building();
  await about(app);
  await page.press('Fresher');
  await page.press('Continue');
  await page.press('Job');
  await internship(app);
  await app.types('Role', 'Sales executive');
  await page.press('Continue');
  const [asked] = phone.alerts;
  assert.match(asked.message, /working professional/);
  assert.match(page.text(), /Your work so far/, 'nothing moves until they answer');
  asked.buttons.find((button) => /internship/i.test(button.text)).onPress();
  await page.settle();
  assert.equal(phone.server.draft.content.experience[0].employment_type, 'Internship');
  assert.equal(phone.server.details.work_status, 'FRESHER');
  assert.match(page.text(), /Where did you study/);
});

test('work: what is missing is said at the box, and a short answer says how much more', async () => {
  const { app, page, phone } = await building();
  await about(app);
  await page.press('Working professional');
  await page.press('Continue');
  await app.types('Role', 'Cashier');
  await app.types('What did you do?', 'Billing');
  assert.match(page.text(), /13 more characters/);
  await page.press('Continue');
  assert.match(page.text(), /Enter the company/);
  assert.match(page.text(), /Choose the month and year you started/);
  await page.press('Led');
  assert.match(page.all().find((node) => node.props.accessibilityLabel === 'What did you do?').props.value, /^Billing\nLed $/);
  assert.equal(phone.server.draft.quick_step, 3);
});

test('work: two entries, one taken away', async () => {
  const { app, page, phone } = await building();
  await about(app);
  await page.press('Fresher');
  await page.press('Continue');
  await internship(app);
  await page.press('Add another');
  await page.press('Project');
  await app.types('Project name', 'Shop billing app');
  await app.types('What did you do?', 'Built a billing app for my uncle’s shop.');
  await page.press('Continue');
  assert.equal(phone.server.draft.content.projects[0].name, 'Shop billing app');
  await app.back();
  page.all().find((node) => node.props.accessibilityLabel === 'Remove Sales Intern').props.onPress();
  await page.settle();
  await page.press('Continue');
  assert.deepEqual(phone.server.draft.content.experience, []);
});

test('the AI turns their words into lines while they go on, and never over a newer answer', async () => {
  const lines = ['Served 40 customers a day.', 'Kept the stock register accurate.'];
  const { app, page, phone } = await building();
  phone.server.polish = () => ({ status: 'READY', entries: [{ section: 'experience', own: DID, polished: lines }], skills: ['Customer service', 'Stock keeping'] });
  await about(app);
  await page.press('Fresher');
  await page.press('Continue');
  await internship(app);
  await page.press('Continue');
  assert.equal(phone.server.polished, 1);
  await page.press('Skip for now');
  assert.deepEqual(phone.server.draft.content.experience[0].highlights, lines);
  assert.equal(phone.server.draft.content.experience[0].description, '');
  assert.match(page.text(), /Suggested from your work/);
  await page.press('Customer service');
  assert.deepEqual(phone.server.draft.content.skills ?? [], [], 'saved as they go on');
  await app.back();
  await app.back();
  // Going back shows what they wrote, not the lines made from it.
  assert.equal(page.all().find((node) => node.props.accessibilityLabel === 'What did you do?').props.value, DID);
  // Words changed since the AI read them keep their place.
  const { content } = quick.withPolished({ experience: [{ description: 'Something newer that I typed.' }] }, [{ section: 'experience', own: DID, polished: lines }]);
  assert.deepEqual(content.experience, [{ description: 'Something newer that I typed.' }]);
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
