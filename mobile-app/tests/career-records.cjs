/* global __dirname */
// What a job and a course hold beside the resume (2026-12-28): salary, industry, course type.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./support/screen.cjs');

const kept = load('utils/careerRecords.ts');
const server = (file) => fs.readFileSync(path.join(__dirname, '../../backend/app/modules/candidate', file), 'utf8').replace(/\r\n/g, '\n');
const LISTS = ['Doctorate / PhD', 'Post Graduation (Masters)', 'Graduation (Bachelors)', '12th Pass'].map((name, i) => ({ id: `q${i}`, name }));
const [PHD, MASTERS, BACHELORS, TWELFTH] = LISTS;
const picked = (option) => ({ ...kept.NEW_STUDY, highest_qualification: option.name, highest_qualification_id: option.id });
const levels = (studies) => studies.asked.map((study) => study.level);

test('the choices are the server’s, and so are the names of what is kept', () => {
  const career = server('career.py');
  for (const { value, label } of [...kept.NOTICE_PERIODS, ...kept.COURSE_TYPES, ...kept.CURRENCIES]) assert.ok(career.includes(`("${value}", "${label}")`), value);
  const fields = (name) => [...server('records.py').split(`class ${name}(ApiSchema):`)[1].split('\n\n\n')[0].matchAll(/^ {4}(\w+): /gm)].map((found) => found[1]).sort();
  assert.deepEqual(Object.keys(kept.NEW_JOB).sort(), fields('JobRecord'));
  assert.deepEqual(Object.keys(kept.NEW_STUDY).sort(), fields('EducationRecord'));
});

test('a salary stays with its job when the jobs are sorted, renamed or fewer', () => {
  const jobs = [{ ...kept.NEW_JOB, company_name: 'HDFC Bank', employment_start: '2023-02', annual_salary: 6 }, { ...kept.NEW_JOB, company_name: 'Reliance', employment_start: '2020-01', annual_salary: 2 }];
  const paid = (rows) => kept.jobsBeside(rows, jobs).map((job) => job.annual_salary);
  assert.deepEqual(paid([{ company: 'Reliance', start_date: '2020-01' }, { company: 'HDFC Bank', start_date: '2023-02' }]), [2, 6]);
  assert.deepEqual(paid([{ company: 'Reliance Retail', start_date: '2020-01' }]), [2]);
  assert.deepEqual(paid([{ company: 'Titan', start_date: '2024-01' }]), [null]);
});

test('total work is counted from the dates, with months at two places counted once', () => {
  const rows = [{ start_date: '2020-01', end_date: '2020-12' }, { start_date: '2020-07', end_date: '2021-06' }];
  assert.equal(kept.monthsWorked(rows, '2026-12'), 18);
  assert.equal(kept.monthsWorked([{ start_date: '2026-01', is_current: true }], '2026-12'), 12);
  assert.equal(kept.monthsWorked([{ start_date: '2020-01' }], '2026-12'), null, 'not known until it has an end');
});

test('a PhD asks for three, a Master’s for two, a Bachelor’s for one', () => {
  const asks = (option) => levels(kept.withHighest([], [], LISTS, picked(option), new Map()));
  assert.deepEqual(asks(PHD), ['phd', 'masters', 'bachelors']);
  assert.deepEqual(asks(MASTERS), ['masters', 'bachelors']);
  assert.deepEqual(asks(BACHELORS), ['bachelors']);
  assert.deepEqual(asks(TWELFTH), [null]);
  const [, lower] = kept.withHighest([], [], LISTS, picked(MASTERS), new Map()).asked;
  assert.equal(lower.record.highest_qualification_id, BACHELORS.id, 'its courses can be listed');
});

test('changing the highest qualification and back loses nothing, and leaves nothing extra in the resume', () => {
  const stash = new Map();
  const first = kept.withHighest([], [], LISTS, picked(MASTERS), stash);
  first.asked[0].row.institution = 'Symbiosis';
  first.asked[1].row.institution = 'Fergusson';
  const masters = kept.writeStudies(first);
  assert.deepEqual(masters.education.map((row) => row.institution), ['Symbiosis', 'Fergusson']);
  const bachelors = kept.writeStudies(kept.withHighest(masters.education, masters.records, LISTS, picked(BACHELORS), stash));
  assert.deepEqual(bachelors.education.map((row) => row.institution), ['Fergusson']);
  const again = kept.writeStudies(kept.withHighest(bachelors.education, bachelors.records, LISTS, picked(MASTERS), stash));
  assert.deepEqual(again.education.map((row) => row.institution), ['Symbiosis', 'Fergusson']);
});

test('an uploaded degree we could not match keeps its own words when its level is chosen', () => {
  const rows = [{ qualification: 'B.E. Mechanical', institution: 'COEP' }, { qualification: 'HSC', institution: 'City School' }];
  const next = kept.withHighest(rows, [], LISTS, picked(BACHELORS), new Map());
  assert.deepEqual([next.asked[0].row.qualification, next.asked[0].row.institution], ['B.E. Mechanical', 'COEP']);
  assert.deepEqual(next.others.map((study) => study.row.qualification), ['HSC'], 'what else the resume says stays');
});

test('the resume says the course, and never "Not applicable"', () => {
  const study = { level: 'bachelors', row: { qualification: BACHELORS.name }, record: picked(BACHELORS) };
  const course = kept.withCourse(study, { ...study.record, course: 'B.Com', course_id: 'c1' });
  assert.equal(course.row.qualification, 'B.Com');
  const special = kept.withCourse(course, { ...course.record, specialization: 'General / Not applicable', specialization_id: 's1' });
  assert.equal(special.row.field_of_study ?? '', '');
  assert.equal(kept.withCourse(special, { ...course.record, specialization: 'Finance', specialization_id: 's2' }).row.field_of_study, 'Finance');
  const school = { level: null, row: {}, record: picked(TWELFTH) };
  assert.equal(kept.withCourse(school, { ...school.record, course: 'CBSE', course_id: 'c2' }).row.qualification, '12th Pass (CBSE)');
});
