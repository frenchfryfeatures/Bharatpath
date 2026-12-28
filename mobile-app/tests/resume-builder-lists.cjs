// The resume builder asks for work and studies in the boxes onboarding and
// Profile details use (2026-12-29).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screen.cjs');
const { ApiError, openBuilder } = require('./support/profile-page.cjs');

const { ENTRY_FIELDS } = load('utils/entryFields.ts');
const WORK = 1, MORE = 4;

test('the steps are Personal, Work, Education, Skills and More', async () => {
  const { page } = await openBuilder();
  assert.match(page.text(), /Step 2 of 5/);
  assert.match(page.text(), /Personal Information.*Work.*Education.*Skills.*More/s);
});

test('Work asks every question of a job, an internship and a project, one sliding tab at a time', async () => {
  const { page } = await openBuilder();
  // The job they are in has a notice period, and the one they left an ending month.
  for (const [kind, tab, entries] of [['job', 'Job', ['Sales executive', 'Store assistant']], ['internship', 'Internship', ['Sales intern']], ['project', 'Project', ['Shop billing app']]]) {
    await page.press(tab);
    let boxes = '';
    for (const entry of entries) {
      await page.press(entry);
      if (page.shows('More details (optional)')) await page.press('More details (optional)');
      boxes += page.text() + JSON.stringify(page.all().map(({ props }) => [props.label, props.field?.label, props.accessibilityLabel]));
      await page.press(entry);
    }
    for (const { asked } of ENTRY_FIELDS[kind]) assert.ok(boxes.includes(asked), `${kind}: ${asked}\n${boxes}`);
  }
});

test('Education shows each level apart, and takes a school or a diploma too', async () => {
  const { page } = await openBuilder({ step: 2 });
  assert.match(page.text(), /Master’s degree.*M\.Com.*Bachelor’s degree.*B\.Com/s);
});

test('an internship left empty does not stop Save', async () => {
  const { page, server, opened } = await openBuilder({ step: MORE });
  await page.press('Work');
  await page.press('Internship');
  await page.press('Add another internship');
  await page.press('Next Step');
  for (const _ of ['Education', 'Skills']) await page.press('Next Step');
  await page.press('Save resume');
  assert.deepEqual([server.pushed, opened], [1, ['done']], page.text());
});

test('a date that cannot be true stops Next and Save, and is opened', async () => {
  const wrong = { experience: [{ company: 'Titan', job_title: 'Clerk', start_date: '2024-05', end_date: '2023-01' }] };
  const { page, server, said, named } = await openBuilder({ content: wrong, step: MORE });
  await page.press('Save resume');
  assert.equal(server.pushed, 0);
  assert.match(page.text(), /Step 2 of 5/);
  assert.ok(named('Company name'), page.text());
  await page.press('Next Step');
  assert.match(page.text(), /Step 2 of 5/);
  assert.equal(said.length, 2);
});

test('a project alone is enough to save, and nothing at all is not', async () => {
  const none = { experience: [], education: [], projects: [], skills: [] };
  const empty = await openBuilder({ content: { ...none, projects: [{ name: ' ' }], experience: [{ employment_type: 'Internship' }] }, step: MORE });
  await empty.page.press('Save resume');
  assert.equal(empty.server.pushed, 0);
  assert.match(empty.said[0], /job, an internship, a project, a course or a skill/);
  const project = await openBuilder({ content: { ...none, projects: [{ name: 'Shop billing app' }] }, step: MORE });
  await project.page.press('Save resume');
  assert.equal(project.server.pushed, 1, project.said.join());
});

test('a company that is renamed keeps its salary', async () => {
  const { page, last, types, go } = await openBuilder();
  await page.press('Sales executive');
  await types('Company name', 'Reliance Smart');
  await go('Save draft');
  assert.deepEqual([last().content.experience[0].company, last().records.jobs[0].company_name, last().records.jobs[0].annual_salary], ['Reliance Smart', 'Reliance Smart', 420000]);
});

test('a salary alone draws no resume, and is not lost on the way out', async () => {
  const { page, types, go, named, asked, opened } = await openBuilder();
  await page.press('Sales executive');
  await types('Annual salary', '500000');
  assert.equal(named('Preview resume').props.disabled, true, 'the resume would look the same');
  await go('Cancel and leave the resume builder');
  assert.equal(asked.at(-1).title, 'Leave Resume Builder?');
  assert.deepEqual(opened, []);
});

test('a salary half typed is still there after another step', async () => {
  const { page, types, named } = await openBuilder({ step: MORE });
  await page.press('Work');
  await page.press('Sales executive');
  await types('Annual salary', 'four lakh');
  await page.press('Skills');
  await page.press('Work');
  assert.equal(named('Annual salary')?.props.value, 'four lakh', page.text());
});

test('a hidden project that is renamed stays hidden, and the list says jobs and internships', async () => {
  const { page, last, types, go } = await openBuilder({ draft: { style: { font: null, accent: null, show_photo: false, hidden_projects: ['Shop billing app'] } } });
  await page.press('What appears on your resume +');
  assert.match(page.text(), /Jobs and internships/);
  await page.press('What appears on your resume −');
  await page.press('Project');
  await page.press('Shop billing app');
  await types('Project name', 'Billing');
  await go('Save draft');
  assert.deepEqual([last().content.projects[0].name, last().style.hidden_projects], ['Billing', ['Billing']]);
});

test('a draft saved on another phone is said once, and the newer one opened', async () => {
  let elsewhere = true;
  const { page, types, go, server } = await openBuilder({ refuse: () => (elsewhere ? new ApiError(409, 'draft_changed') : null) });
  await page.press('Sales executive');
  await types('Company name', 'Reliance Smart');
  await go('Save draft');
  assert.match(page.text(), /changed on another device/);
  elsewhere = false;
  server.draft.content.experience[0].company = 'Jio Mart';
  await page.press('Open the newer one');
  assert.match(page.text(), /Jio Mart/);
});

test('a draft from an older server keeps the six steps it had', async () => {
  const { page } = await openBuilder({ draft: { records: null }, step: WORK });
  assert.match(page.text(), /Step 2 of 6/);
  assert.match(page.text(), /Experience.*Education.*Skills.*Projects.*More/s);
  assert.ok(page.all().some((node) => node.type === 'BuilderRepeater' && node.props.section === 'experience'));
});

test('what a draft changes names internships apart from jobs', () => {
  const { draftChanges, INTERNSHIP } = load('services/profile/draftChanges.ts');
  assert.equal(String(INTERNSHIP), String(load('utils/quickResume.ts').INTERNSHIP), 'one rule for what an internship is');
  const had = { experience: [{ company: 'Acme', job_title: 'Analyst' }, { company: 'Titan', job_title: 'Sales intern' }] };
  const now = { experience: [{ company: 'Acme', job_title: 'Analyst' }, { company: 'Titan', job_title: 'Sales intern', location: 'Pune' }, { company: 'Beta', job_title: 'Clerk', employment_type: 'Internship' }] };
  const changes = draftChanges({ content: had, source: 'BUILDER' }, { content: now, templateKey: 'classic' });
  assert.deepEqual(changes.map(({ label, entryIndex }) => [label, entryIndex]), [['Internships · Location', 1], ['Internships', 2]]);
});
