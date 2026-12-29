// How a job, an internship, a project and a qualification are read, the same on every screen (2026-12-29).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screen.cjs');

const entryFields = load('utils/entryFields.ts');
const quickResume = load('utils/quickResume.ts', { './resumeDate': load('utils/resumeDate.ts'), './entryFields': entryFields });
const careerRecords = load('utils/careerRecords.ts');
const { entryView, moreFacts } = load('utils/entryView.ts', { './entryFields': entryFields, './quickResume': quickResume, './careerRecords': careerRecords, './salaryInput': load('utils/salaryInput.ts') });
const plain = (value) => JSON.parse(JSON.stringify(value));
const facts = (view) => view.facts.map((fact) => [fact.label, fact.value, fact.private]);

const JOB = { job_title: 'Sales executive', company: 'Reliance Retail', start_date: '2023-02', is_current: true, highlights: ['Handled 40 customers a day at the counter'], employment_type: 'Full time', skills_used: ['Billing', 'Hindi'] };

test('a job: its title, where and when, a line for each point, and its answers', () => {
  const view = entryView('job', JOB, { record: { ...careerRecords.NEW_JOB, annual_salary: 750000, notice_period: '30_DAYS', industry: 'Retail' } });
  assert.deepEqual(plain([view.title, view.detail, view.lines]), ['Sales executive', 'Reliance Retail · Feb 2023 – Present', ['Handled 40 customers a day at the counter']]);
  assert.deepEqual(facts(view), [
    ['Company name', 'Reliance Retail', false], ['Job title', 'Sales executive', false], ['Starting month', 'Feb 2023', false], ['Ending month', 'Present', false],
    ['Annual salary', '₹7,50,000 / year', true], ['Notice period', '30 days', true], ['Industry', 'Retail', true],
    ['Employment type', 'Full time', false], ['Skills used', 'Billing, Hindi', false],
  ]);
});

test('without the student’s own record nothing private is there', () => {
  assert.ok(entryView('job', JOB).facts.every((fact) => !fact.private));
});

test('an old entry with only years shows years', () => {
  assert.equal(entryView('job', { job_title: 'Clerk', company: 'Titan', start_date: '2018', end_date: '2020' }).detail, 'Titan · 2018 – 2020');
});

test('an internship and a project', () => {
  const intern = entryView('internship', { job_title: 'Marketing intern', company: 'Zomato', employment_type: 'Internship', start_date: '2024-01', end_date: '2024-06', is_current: false });
  assert.deepEqual(plain([intern.title, intern.detail]), ['Marketing intern', 'Zomato · Jan 2024 – Jun 2024']);
  assert.ok(!facts(intern).some(([label]) => label === 'Employment type'));
  const project = entryView('project', { name: 'Shop billing app', role: 'Built it alone', description: 'Prints a bill.\nKeeps the stock.', technologies: ['Python'], url: 'github.com/meena/billing' });
  assert.deepEqual(plain([project.title, project.detail, project.lines]), ['Shop billing app', 'Built it alone', ['Prints a bill.', 'Keeps the stock.']]);
  assert.deepEqual(facts(project).map(([label]) => label), ['Project name', 'Role', 'Technologies used', 'Project link']);
});

test('a qualification is headed by its level when there is one, else by its own name', () => {
  const row = { qualification: 'M.Com', field_of_study: 'Accounts', institution: 'Pune University', start_date: '2023', end_date: '2025', grade: '8.2 CGPA' };
  const view = entryView('study', row, { level: 'Master’s degree', record: { ...careerRecords.NEW_STUDY, highest_qualification: 'Post Graduation (Masters)', course: 'M.Com', course_type: 'FULL_TIME', specialization: 'Accounts' } });
  assert.deepEqual([view.title, view.detail], ['Master’s degree', 'M.Com · Pune University · 2023 – 2025 · 8.2 CGPA']);
  assert.deepEqual(facts(view), [
    ['Qualification', 'Post Graduation (Masters)', false], ['Course', 'M.Com', false], ['Course type', 'Full time', true], ['Specialization', 'Accounts', false],
    ['University / Institute', 'Pune University', false], ['Starting year', '2023', false], ['Passing year', '2025', false], ['Marks', '8.2 CGPA', false],
  ]);
  const bare = entryView('study', row);
  assert.deepEqual([bare.title, bare.detail], ['M.Com', 'Pune University · 2023 – 2025 · 8.2 CGPA']);
  assert.deepEqual(facts(bare).slice(0, 2), [['Course', 'M.Com', false], ['Specialization', 'Accounts', false]]);
});

test('an empty entry has no title of its own', () => {
  assert.deepEqual(plain(entryView('job', {})), { title: '', detail: '', lines: [], facts: [] });
});

test('what the first two lines did not say, and only that', () => {
  const more = (type, row, extra) => plain(moreFacts(type, entryView(type, row, extra)).map((fact) => [fact.label, fact.value]));
  assert.deepEqual(more('job', JOB), [['Employment type', 'Full time'], ['Skills used', 'Billing, Hindi']]);
  assert.deepEqual(more('internship', { job_title: 'Marketing intern', company: 'Zomato', employment_type: 'Internship' }), []);
  assert.deepEqual(more('project', { name: 'Shop billing app', role: 'Built it alone', url: 'github.com/meena/billing' }), [['Project link', 'github.com/meena/billing']]);
  // A city inside the college's name is still an answer of its own.
  assert.deepEqual(more('study', { qualification: 'M.Com', institution: 'Pune University', location: 'Pune' }), [['City', 'Pune']]);
  assert.deepEqual(more('job', { job_title: 'HR executive', company: 'Titan', skills_used: ['HR'] }), [['Skills used', 'HR']]);
});

test('a date in the resume’s own words is shown as it stands', () => {
  assert.equal(entryView('job', { job_title: 'Clerk', company: 'Titan', start_date: 'Feb 2023', end_date: 'Mar 2024' }).detail, 'Titan · Feb 2023 – Mar 2024');
  assert.equal(entryView('study', { qualification: 'B.Com', start_date: 'June 2018', end_date: '2021-05' }).detail, '2018 – 2021');
});

test('a level that is also the name of the study is said once', () => {
  assert.deepEqual(plain(entryView('study', { qualification: '12th Pass', institution: 'Modern School', end_date: '2016' }, { level: '12th Pass' }).detail), 'Modern School · 2016');
});

test('a name with a dot in the middle is not said twice', () => {
  const kept = (type, row) => plain(moreFacts(type, entryView(type, row)).map((fact) => fact.label));
  assert.deepEqual(kept('job', { job_title: 'Clerk', company: 'Titan · Pune', start_date: '2023-02' }), []);
  assert.deepEqual(kept('study', { qualification: 'B.Com', institution: 'Fergusson College · Pune' }), []);
});
