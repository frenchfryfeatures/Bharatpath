// "Check your details" (2026-12-28): one screen for an upload and a quick build, on the real route.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screen.cjs');
const { ApiError, LOST, MEMBER, TO_CHECK, TO_PAY, newPhone, openApp } = require('./support/sign-up.cjs');

const quick = load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': load('utils/entryFields.ts') });
const VERSION = '00000000-0000-4000-8000-000000000001';
const JOB = { job_title: 'Cashier', company: 'DMart', start_date: '2022-04', is_current: true };
const INTERN = { job_title: 'Sales Intern', company: 'Reliance Retail', start_date: '2021-01', end_date: '2021-06' };
const FILE = { full_name: 'Meena Kulkarni', location: 'Pune', experience: [INTERN, JOB], projects: [{ name: 'Billing app', description: 'A shop billing app.' }], education: [{ qualification: 'B.Com', institution: 'Fergusson College' }], skills: ['Sales'] };
const MISSING = [
  { key: 'gender', label: 'Gender', held_by: 'DETAILS' }, { key: 'course_type', label: 'Course type', held_by: 'DETAILS' },
  { key: 'starting_year', label: 'Starting year', held_by: 'RESUME' },
];

/** An uploaded file, opened on "Check your details". */
async function checking({ onboarding = {}, draft, ...server } = {}) {
  const phone = newPhone({ ...TO_CHECK, review_version_id: VERSION, missing_fields: MISSING, ...onboarding }).signIn();
  Object.assign(phone.server, { file: FILE }, server);
  Object.assign(phone.server.draft, draft);
  const app = await openApp(phone, {}, { real: true });
  return { phone, app, page: app.page, server: phone.server };
}
const button = (page, label) => page.all().find((node) => node.props.onPress && node.props.accessibilityLabel === label);
const box = (page, label) => page.all().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);
const continues = (page) => page.press('This is right, continue');

test('an upload is shown in sections, with jobs and internships apart, and no preview or download', async () => {
  const { page, server } = await checking();
  assert.deepEqual(server.opened, [VERSION]);
  const words = page.text();
  assert.equal(box(page, 'Full name').props.value, 'Meena Kulkarni');
  const at = (text) => { assert.ok(words.includes(text), text); return words.indexOf(text); };
  assert.ok(at('Jobs') < at('Cashier') && at('Cashier') < at('Internships') && at('Internships') < at('Sales Intern') && at('Sales Intern') < at('Projects'));
  for (const section of ['Education', 'Skills', 'Certifications', 'Languages', 'Achievements', 'Interests']) at(section);
  assert.doesNotMatch(words, /download|preview/i);
});

test('one press approves it: the draft they saw, with the few details they answered', async () => {
  const { app, page, server, phone } = await checking();
  assert.match(page.text(), /A few more details/);
  assert.match(page.text(), /You can finish these later/);
  await app.picks('DropdownSelect', 'Gender', 'FEMALE');
  await continues(page);
  assert.deepEqual(server.approved, [{ expected_updated_at: `r${server.draft.rev}`, details: { gender: 'FEMALE' } }]);
  assert.ok(app.find('SubscribeScreen'), page.text());
  assert.equal(phone.server.saves.length, 0, 'details go with the approval, never in a profile save of their own');
});

test('details still missing are marked in their own section and never stop them; a missing name does', async () => {
  const { app, page, server } = await checking();
  assert.match(page.text(), /Still needed: Course type, Starting year/, 'both are answered with the degree they are about');
  await app.types('Full name', ' ');
  await continues(page);
  assert.equal(server.approved.length, 0);
  assert.match(page.text(), /Enter your full name/);
  await app.types('Full name', 'Meena Kulkarni');
  await continues(page);
  assert.equal(server.approved.length, 1);
});

test('adding under Internships makes it one, and the order of the file is kept', async () => {
  const { app, page, server } = await checking();
  await page.press('Add another internship');
  await app.types('Your role', 'Trainee');
  await app.types('Company name', 'Tata Motors');
  await continues(page);
  assert.deepEqual(server.draft.content.experience.map((row) => row.company), ['Reliance Retail', 'DMart', 'Tata Motors']);
  assert.equal(server.draft.content.experience[2].employment_type, 'Internship');
});

test('one added and closed while empty stays on the page, and their file stays their resume', async () => {
  const { app, page, server } = await checking();
  const cards = () => page.all().filter((node) => node.props.accessibilityState?.expanded !== undefined).map((node) => page.textOf(node));
  await page.press('Add another job');
  await page.press('New job');
  await page.press('Add another qualification');
  await page.press('New qualification');
  assert.equal(cards().filter((words) => /^New (job|qualification)$/.test(words)).length, 2);
  assert.match(page.text(), /Your file stays your resume, exactly as it is/);
  await page.press('New qualification');
  await page.press('Remove this');
  assert.ok(!cards().includes('New qualification'));
  await app.types('Headline', 'Cashier');
  assert.match(page.text(), /a new resume made from these details/);
  await continues(page);
  assert.equal(server.approved.length, 1);
  assert.deepEqual(server.draft.content.experience.map((row) => row.company), ['Reliance Retail', 'DMart', undefined], 'the server leaves it off the resume');
});

test('a row stays where it is while it is edited', () => {
  const rows = [INTERN, JOB];
  const kinds = rows.map(quick.kindOf);
  assert.deepEqual(kinds, ['internship', 'job']);
  const renamed = quick.regroup(rows, kinds, 'job', [{ ...JOB, job_title: 'Intern manager' }]);
  assert.deepEqual([renamed.rows.map((row) => row.job_title), renamed.kinds], [['Sales Intern', 'Intern manager'], ['internship', 'job']]);
  const gone = quick.regroup(rows, kinds, 'internship', []);
  assert.deepEqual([gone.rows, gone.kinds], [[JOB], ['job']]);
  const more = quick.regroup(rows, kinds, 'job', [JOB, { job_title: 'Clerk' }]);
  assert.deepEqual([more.rows.map((row) => row.job_title), more.kinds], [['Sales Intern', 'Cashier', 'Clerk'], ['internship', 'job', 'job']]);
});

test('three points on top; each opens what it is about; an edit makes them older', async () => {
  const points = [{ section: 'experience', entry: 1, advice: 'Say how many customers you served at DMart.' }, { section: 'skills', entry: null, advice: 'Name the billing software you used.' }];
  const { app, page, server } = await checking({ draft: { points, points_current: true } });
  assert.ok(page.text().indexOf('2 ways to improve your resume') < page.text().indexOf('About you'));
  assert.doesNotMatch(page.text(), /Get new points/);
  button(page, 'Edit: Say how many customers you served at DMart.').props.onPress();
  await page.settle();
  assert.equal(box(page, 'Company name').props.value, 'DMart', 'the job it speaks of, though it is second in the file');
  await app.types('Description', 'Served 200 customers a day.');
  server.morePoints = [{ section: 'summary', entry: null, advice: 'Open with two lines about yourself.' }];
  await app.saved();
  assert.match(page.text(), /You have edited your resume since/);
  await page.press('Get new points');
  assert.match(page.text(), /Open with two lines about yourself/);
  assert.equal(server.askedPoints, 1);
});

test('a quick build asks for its points by itself, and shows no card when the AI is not there', async () => {
  const built = { review_version_id: null, missing_fields: [] };
  const { server, page } = await checking({ onboarding: built, draft: { content: FILE, saved: true, rev: 1 }, morePoints: [{ section: 'projects', entry: 0, advice: 'Add what the app does for the shop.' }] });
  assert.equal(server.askedPoints, 1);
  assert.match(page.text(), /1 way to improve your resume/);
  const down = await checking({ onboarding: built, draft: { content: FILE, saved: true, rev: 1 } });
  assert.doesNotMatch(down.page.text(), /improve your resume/);
});

test('an upload gets the old questions too, and the answers stay with their job and their degree', async () => {
  const { app, page, server } = await checking();
  await page.press('Cashier');
  await app.types('Annual salary', '3,60,000');
  await app.picks('DropdownSelect', 'Notice period', '30_DAYS');
  assert.match(page.text(), /Your file stays your resume, exactly as it is/, 'a salary is not on the resume');
  await app.picks('EducationField', 'Highest qualification', (now) => ({ ...now, highest_qualification: 'Graduation (Bachelors)', highest_qualification_id: 'q1' }));
  assert.equal(box(page, 'Company name'), undefined, 'one open at a time');
  assert.equal(box(page, 'University / Institute').props.value, 'Fergusson College');
  assert.match(page.text(), /Your resume says “B.Com”/);
  await app.picks('DropdownSelect', 'Course type', 'FULL_TIME');
  assert.match(page.text(), /Your file stays your resume, exactly as it is/);
  await continues(page);
  assert.deepEqual(server.draft.content, { ...FILE }, 'the resume is untouched');
  assert.deepEqual(server.draft.records.jobs.map((job) => [job.company_name, job.annual_salary, job.notice_period]), [['DMart', 360000, '30_DAYS']]);
  assert.deepEqual(server.draft.records.education.map((each) => [each.qualification, each.highest_qualification, each.course_type]), [['B.Com', 'Graduation (Bachelors)', 'FULL_TIME']]);
});

test('no answer sits in a box of its own: every part has the page’s whole width', async () => {
  const { page } = await checking();
  const part = page.all().find((node) => node.type === 'View' && node.props.onLayout);
  const style = Object.assign({}, ...[part.props.style].flat(9));
  assert.deepEqual([style.backgroundColor, style.padding, style.paddingHorizontal, style.borderWidth], [undefined, undefined, undefined, undefined]);
});

test('it says what employers will get: their own file, or a new one in our layout', async () => {
  const { app, page } = await checking();
  assert.match(page.text(), /Your file stays your resume, exactly as it is/);
  await app.types('Headline', 'Cashier');
  assert.match(page.text(), /a new resume made from these details, in our layout/);
  const pasted = await checking({ source: 'PASTE' });
  assert.match(pasted.page.text(), /Employers get a resume made from these details, in our layout/);
  assert.doesNotMatch(pasted.page.text(), /Your file/);
});

test('a file we could not sort into sections is never an empty form', async () => {
  const { page, server, app } = await checking({ file: null });
  assert.match(page.text(), /could not sort it into sections/);
  assert.equal(box(page, 'Full name'), undefined);
  await page.press('Use my file as it is');
  assert.deepEqual(server.approved, [{ resume_version_id: VERSION }]);
  assert.ok(app.find('SubscribeScreen'));
  const build = await checking({ file: null });
  await build.page.press('Build one instead');
  assert.match(build.page.text(), /STEP 1 OF 5/);
  assert.equal(build.server.keptDraft, undefined, 'nothing was saved before it, so there is nothing to keep');
  const before = await checking({ file: null, draft: { content: { full_name: 'Meena K' }, saved: true, rev: 2, out_of_date: true } });
  await before.page.press('Build one instead');
  assert.match(before.page.text(), /STEP 1 OF 5/);
  assert.equal(before.server.keptDraft, true, 'or the server would open that file again each time');
});

test('typed answers and a file: they are asked which one to use, and neither is lost before that', async () => {
  const typed = { content: { full_name: 'Meena K', skills: ['Tally'] }, quick_step: 4, saved: true, rev: 3 };
  const first = await checking({ draft: typed });
  assert.match(first.page.text(), /Which one should we use/);
  assert.equal(first.server.draft.quick_step, 4);
  await first.page.press('Use my file');
  assert.equal(box(first.page, 'Full name').props.value, 'Meena Kulkarni');
  const second = await checking({ draft: typed });
  await second.page.press('Keep what I typed');
  assert.equal(second.server.keptDraft, true);
  assert.match(second.page.text(), /Where did you study/, 'on the screen they stopped at');
});

test('the name on the file is not theirs: today’s warning is still shown', async () => {
  const notice = 'The name on this resume is different from the name on your account.';
  const { page } = await checking({ notice });
  assert.match(page.text(), new RegExp(notice));
});

test('what goes wrong on the last press is said, and nothing is lost', async () => {
  const { page, server, phone, app } = await checking({ refuse: new ApiError(503, 'resume_renderer_unavailable', 'Your resume could not be made just now. Try again in a minute.') });
  await continues(page);
  assert.match(phone.toasts.at(-1), /Try again in a minute/);
  assert.equal(box(page, 'Full name').props.value, 'Meena Kulkarni');
  server.refuse = LOST;
  await continues(page);
  assert.match(phone.toasts.at(-1), /connection/);
  server.refuse = new ApiError(409, 'draft_changed', 'A draft was saved elsewhere.');
  await continues(page);
  assert.match(page.text(), /changed on another device/);
  assert.ok(!app.find('SubscribeScreen'));
});

test('Back leads to "Your resume", and back again; from the plans they can still change it', async () => {
  const { app, page } = await checking();
  await app.back();
  assert.match(page.text(), /Give us your resume/);
  button(page, 'Back').props.onPress();
  await page.settle();
  assert.equal(box(page, 'Full name').props.value, 'Meena Kulkarni');
  const paying = await checking({ onboarding: { ...TO_PAY }, draft: { content: FILE, saved: true, rev: 1 } });
  await paying.app.tells('SubscribeScreen', 'onBack');
  assert.equal(box(paying.page, 'Full name').props.value, 'Meena Kulkarni');
});

test('a member who adds a resume from Home goes back Home', async () => {
  const phone = newPhone({ ...MEMBER, resume_state: 'WAITING', review_version_id: VERSION }).signIn();
  phone.server.file = FILE;
  const { page } = await openApp(phone, { step: 'resume' }, { real: true });
  await continues(page);
  assert.equal(phone.went.at(-1), '/home');
});
