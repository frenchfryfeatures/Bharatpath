// Every job, internship, project and qualification on Profile details, read and
// edited in the same boxes as onboarding (2026-12-29).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ApiError, LISTS, LEVELS, openProfile, job, paid } = require('./support/profile-page.cjs');

const count = (text, words) => text.split(words).length - 1;
const lists = (server) => server.sent.filter(([what]) => what === 'lists').map(([, body]) => body);
const details = (server) => server.sent.filter(([what]) => what === 'details').map(([, body]) => body.details);

test('the page shows every job, internship, project and degree once, the highest first', async () => {
  const { page } = await openProfile();
  const said = page.text();
  assert.match(said, /Jobs.*Total work experience.*3 years 6 months.*Sales executive.*Store assistant.*Internships.*Sales intern.*Projects.*Shop billing app.*Education.*Master’s degree.*Bachelor’s degree/s);
  assert.equal(count(said, 'Reliance Retail'), 1, said);
  assert.doesNotMatch(said, /Current Company|Work status/);
});

test('an entry opens to every answer, and says who reads the private ones', async () => {
  const { page } = await openProfile();
  await page.press('Sales executive');
  let said = page.text();
  assert.match(said, /Annual salary.*₹4,20,000.*Only you and our team/s);
  assert.equal(count(said, 'Only you'), 2, 'the salary and the notice period, and not the company');
  await page.press('Sales executive');
  await page.press('Store assistant');
  said = page.text();
  assert.match(said, /₹2,40,000.*Only you see this/s);
  assert.doesNotMatch(said, /our team/);
});

test('two jobs are both edited, a new one leaves them, and an internship is never among the jobs', async () => {
  const { page, server, go, types } = await openProfile();
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Job title', 'Senior sales executive');
  await page.press('Store assistant');
  await types('Job title', 'Store lead');
  await go('Add another job');
  await types('Company name', 'Croma');
  await go('Save profile');
  const [sent] = lists(server);
  assert.deepEqual(sent.experience.map((row) => [row.company, row.job_title ?? '']).sort(), [['Big Bazaar', 'Store lead'], ['Croma', ''], ['Reliance Retail', 'Senior sales executive'], ['Titan', 'Sales intern']]);
  assert.equal(sent.expected_revision, 'L1');
  assert.deepEqual(details(server), [], 'nothing else was changed, so nothing else is sent');
});

test('an internship stays one after a save that changes the order', async () => {
  const { page, server, go, types } = await openProfile({ answer: (kept) => ({ experience: [...kept.experience].reverse() }) });
  await go('Edit Jobs');
  await page.press('Store assistant');
  await types('Job title', 'Store lead');
  await go('Save profile');
  assert.equal(server.lists.experience[0].company, 'Titan');
  await go('Edit Jobs');
  await page.press('Sales intern');
  assert.ok(page.shows('Your role'));
  assert.match(page.text(), /Jobs.*Sales executive.*Store lead.*Internships.*Sales intern/s);
});

test('one Save keeps what was changed on two tabs, in either order', async () => {
  for (const first of ['Edit Jobs', 'Edit About you']) {
    const { page, server, go, types, named } = await openProfile();
    await go(first);
    const work = async () => { await page.press('Sales executive'); await types('Job title', 'Shift lead'); };
    if (first === 'Edit Jobs') { await work(); await go(page.all().find((node) => /^About you/.test(node.props.accessibilityLabel ?? '')).props.accessibilityLabel); }
    await types('Profile headline', 'Retail sales, 4 years');
    if (first !== 'Edit Jobs') { await page.press('Work'); await work(); }
    await go('Save profile');
    assert.deepEqual(server.sent.map(([what]) => what), ['lists', 'details']);
    assert.equal(lists(server)[0].experience[0].job_title, 'Shift lead');
    assert.equal(details(server)[0].headline, 'Retail sales, 4 years');
    assert.equal(server.sent[1][1].expected_details_revision, 'r1+');
    assert.ok(named('Edit Jobs'), 'and the page is shown again');
  }
});

test('when the second part cannot be saved its words stay, and leaving still asks', async () => {
  const { page, server, go, types, named, asked } = await openProfile({ refuse: (what) => (what === 'details' ? new ApiError(0, 'network_error') : null) });
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Job title', 'Shift lead');
  await go(page.all().find((node) => /^About you/.test(node.props.accessibilityLabel ?? '')).props.accessibilityLabel);
  await types('Profile headline', 'Retail sales');
  await go('Save profile');
  assert.equal(named('Profile headline').props.value, 'Retail sales');
  await go('Back');
  assert.match(asked.at(-1).title, /Leave without saving/);
  server.refuse = null;
  await go('Save profile');
  assert.deepEqual(server.sent.map(([what]) => what), ['lists', 'details'], 'the job is not sent twice');
});

test('a file of theirs is asked about once, and nothing is saved before the answer', async () => {
  const { page, server, go, types, asked, opened } = await openProfile({ lists: { resume: 'FILE' },
    refuse: (what, body) => (what === 'lists' && !body.resume_choice ? new ApiError(409, 'resume_choice_needed', { resume: 'FILE' }) : null) });
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Job title', 'Shift lead');
  await go('Save profile');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].title, 'Your resume is the file you uploaded');
  assert.deepEqual(server.sent, []);
  await (async () => { const button = asked[0].buttons.find((each) => each.text === 'Keep my file'); button.onPress(); await page.settle(); })();
  assert.equal(lists(server)[0].resume_choice, 'KEEP');
  assert.equal(asked.length, 1, 'and no second question');
  assert.deepEqual(opened, ['saved']);
});

test('a missing detail opens its own box', async () => {
  const { page, go, named } = await openProfile({ lists: { records: { ...LISTS.records, jobs: [paid('Reliance Retail', '2023-02', null, { notice_period: '15_DAYS' }), LISTS.records.jobs[1]] } }, details: { annual_salary: null } });
  assert.match(page.text(), /Jobs.*1 required detail left/s);
  await go('Add annual salary');
  assert.ok(named('Annual salary'), page.text());
  assert.ok(page.shows('Enter your annual salary.'));
});

test('a job with no salary is saved, and marked', async () => {
  const { page, server, go, types } = await openProfile();
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Annual salary', '');
  await go('Save profile');
  assert.equal(lists(server)[0].records.jobs[0].annual_salary, null);
});

test('a salary typed and saved without leaving its box is kept, and one we cannot read is not', async () => {
  const { page, server, go, types } = await openProfile();
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Annual salary', 'a lot');
  await page.press('Education');
  await go('Save profile');
  assert.deepEqual(server.sent, [], page.text());
  await types('Annual salary', '7.5 LPA');
  await go('Save profile');
  assert.equal(lists(server)[0].records.jobs[0].annual_salary, 750000);
});

test('dates that cannot be true stop the save, from any tab', async () => {
  const { page, server, go, types } = await openProfile({ lists: { experience: [job('Big Bazaar', 'Store assistant', '2023-01', '2021-06')] } });
  await go('Edit About you');
  await types('Profile headline', 'Retail');
  await go('Save profile');
  assert.deepEqual(server.sent.map(([what]) => what), ['details'], 'an old mistake stops nobody from saving something else');
  await go('Edit Jobs');
  await page.press('Store assistant');
  await types('Job title', 'Store lead');
  await page.press('Education');
  const before = server.sent.length;
  await go('Save profile');
  assert.equal(server.sent.length, before);
  assert.ok(page.shows('Jobs'), page.text());
});

test('key skills and the largest team are there, and are saved', async () => {
  const { page, server, go, types, named } = await openProfile();
  assert.match(page.text(), /Skills.*Billing/s);
  await go('Edit Skills');
  await types('Key skills', 'Billing, Hindi');
  await page.press('Work');
  await types('Largest team managed', '12');
  await go('Save profile');
  assert.equal(lists(server)[0].team_size_managed, 12);
  assert.deepEqual(details(server)[0].key_skills, ['Billing', 'Hindi']);
  assert.ok(named('Edit Skills'));
});

test('"I have not had a job yet" is said once, and only while it was never answered', async () => {
  const none = { experience: [], records: { experience_years: null, experience_months: null, jobs: [], education: [] } };
  const { page, server, go } = await openProfile({ lists: none, details: { work_status: '', company_name: '', annual_salary: null } });
  await go('Add work status');
  await page.press('I have not had a job yet');
  await go('Save profile');
  assert.equal(lists(server)[0].no_job_yet, true);
  const answered = await openProfile({ lists: none, details: { work_status: 'FRESHER' } });
  await answered.go('Edit Jobs');
  assert.ok(!answered.page.shows('I have not had a job yet'));
});

test('removing the only job says first what goes with it', async () => {
  const { page, go, asked, says } = await openProfile({ lists: { experience: [LISTS.experience[0]] } });
  await go('Edit Jobs');
  await page.press('Sales executive');
  await page.press('Remove this job');
  assert.match(asked[0].words, /salary, notice period and total/);
  assert.ok(page.shows('Sales executive'), 'it stays until they say so');
  await says('Remove it');
  assert.ok(!page.shows('Reliance Retail'));
});

test('a profile changed elsewhere keeps what they typed and offers the newer one', async () => {
  const { page, server, go, types, named, asked, says } = await openProfile({ refuse: (what) => (what === 'lists' ? new ApiError(409, 'profile_changed') : null) });
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Job title', 'Shift lead');
  await go('Save profile');
  assert.match(asked[0].title, /changed somewhere else/);
  assert.equal(named('Job title').props.value, 'Shift lead');
  server.lists.experience[0].job_title = 'Area manager';
  server.lists.revision = 'L9';
  await says('Load the newer one');
  assert.match(page.text(), /Area manager/);
  assert.doesNotMatch(page.text(), /Shift lead/);
});

test('leaving with a changed job asks first, and what is discarded is gone', async () => {
  const { page, go, types, asked, says, server } = await openProfile();
  await go('Edit Jobs');
  await page.press('Sales executive');
  await types('Job title', 'Shift lead');
  await go('Back');
  assert.equal(asked.length, 1);
  await says('Discard changes');
  assert.ok(page.shows('Sales executive'));
  assert.ok(!page.shows('Shift lead'));
  await go('Edit About you');
  await types('Profile headline', 'Retail');
  await go('Save profile');
  assert.deepEqual(server.sent.map(([what]) => what), ['details']);
});

test('three degrees are edited as three, and the resume part says none of it again', async () => {
  const education = [{ qualification: 'PhD', institution: 'IIT Bombay', start_date: '2023', end_date: '2027' }, ...LISTS.education];
  const records = { ...LISTS.records, education: [{ ...LISTS.records.education[0], qualification: 'PhD', institution: 'IIT Bombay', starting_year: 2023, highest_qualification: LEVELS[0], highest_qualification_id: `q-${LEVELS[0]}`, course: 'PhD' }, ...LISTS.records.education] };
  const { page, go } = await openProfile({ lists: { education, records, study_levels: ['PhD', 'Master’s degree', 'Bachelor’s degree'] },
    profile: { professional: { summary: 'Sells well', education, experience: LISTS.experience, projects: LISTS.projects, languages: [{ name: 'Hindi', proficiency: 'Fluent' }] } } });
  const said = page.text();
  assert.equal(count(said, 'IIT Bombay'), 1);
  assert.match(said, /From your resume.*Sells well.*Hindi, Fluent/s);
  assert.equal(count(said, 'Shop billing app'), 1);
  await go('Edit Education');
  assert.match(page.text(), /IIT Bombay.*Pune University.*Fergusson College/s);
});

test('a server without the route keeps the page it had', async () => {
  const { page, named } = await openProfile({ lists: { missing: true } });
  assert.ok(named('Edit Employment details'), page.text());
  assert.ok(page.shows('Current Company'));
});

test('a job that began and ended in one month keeps its end', async () => {
  const sent = [];
  const { saveCareerProfile } = require('./support/screen.cjs').load('services/api/career.ts', { './client': { apiRequest: async (_url, { body }) => { sent.push(body); return {}; } } });
  await saveCareerProfile({ work_status: 'EXPERIENCED', currently_employed: 'NO', employment_start: '2024-05', employment_end: '2024-05' }, null, false);
  assert.equal(sent[0].details.employment_end, '2024-05');
});

test('an entry the server refuses is opened and named', async () => {
  const { page, go, types } = await openProfile({ refuse: (what) => (what === 'lists' ? new ApiError(422, 'career_entry_invalid', { section: 'experience', entry: 1, field: 'end_date', reason: 'TOO_FAR_AHEAD' }) : null) });
  await go('Edit Jobs');
  await page.press('Store assistant');
  await types('Job title', 'Store lead');
  await page.press('Store lead');
  await go('Save profile');
  assert.match(page.text(), /Job 2, Big Bazaar: /);
  assert.ok(page.shows('Employment ending month'), page.text());
});

test('languages have a tab after About you, and are saved with everything else', async () => {
  const { page, server, go, types, named } = await openProfile({ lists: { languages: [{ name: 'Hindi', proficiency: 'Native' }] }, profile: { professional: { summary: 'Sells well', languages: [{ name: 'Hindi', proficiency: 'Native' }] } } });
  assert.match(page.text(), /About you.*Languages.*Hindi.*Native.*From your resume/s);
  assert.equal(count(page.text(), 'Hindi'), 1, 'not again with the resume');
  await go('Edit Languages');
  const names = page.all().filter((node) => node.props.accessibilityRole === 'tab').map((node) => node.props.accessibilityLabel.split(',')[0]);
  assert.deepEqual(names, ['Basic', 'Work', 'Education', 'About you', 'Languages']);
  await go('Add another language');
  const level = page.all().find((node) => node.props.modalTitle === 'How well you know it');
  level.props.onChange('Fluent');
  await page.settle();
  await go('Save profile');
  assert.equal(server.sent.length, 0, 'a level without its language says nothing');
  assert.match(page.text(), /Enter the language/);
  await types('Language', 'English');
  await go('Save profile');
  assert.deepEqual(lists(server).at(-1).languages, [{ name: 'Hindi', proficiency: 'Native' }, { name: 'English', proficiency: 'Fluent' }]);
});

test('with no language yet the profile offers to add one here, not on the resume', async () => {
  const { page, opened, go, named } = await openProfile({ lists: { languages: [] } });
  assert.ok(!page.shows('Your languages are kept on your resume.'));
  await go('Add languages, optional');
  assert.ok(named('Add language'), page.text());
  assert.deepEqual(opened, []);
});

test('a server that does not take languages here is never sent them', async () => {
  const { page, server, go, types, named } = await openProfile();
  assert.ok(page.shows('See or add languages'));
  await go('Edit Jobs');
  assert.ok(!named('Languages'));
  await page.press('Sales executive');
  await types('Job title', 'Lead');
  await go('Save profile');
  assert.ok(!('languages' in lists(server)[0]));
});
