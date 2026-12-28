/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./support/screen.cjs');

const near = (names, given = {}) => Object.fromEntries(names.map((name) => [`./${name}`, given[name]]));
const resumeDate = load('utils/resumeDate.ts');
const entryFields = load('utils/entryFields.ts');
const salaryInput = load('utils/salaryInput.ts');
const quickResume = load('utils/quickResume.ts', { './resumeDate': resumeDate, './entryFields': entryFields, '@/utils/resumeDate': resumeDate, '@/utils/entryFields': entryFields });
const careerRecords = load('utils/careerRecords.ts', { './quickResume': quickResume, '@/utils/quickResume': quickResume });
const entryView = load('utils/entryView.ts', near(['entryFields', 'quickResume', 'careerRecords', 'salaryInput'], { entryFields, quickResume, careerRecords, salaryInput }));
const loaded = { exports: load('services/profile/structuredResume.ts', { '@/utils/entryView': entryView, '@/utils/quickResume': quickResume }) };
const {
  readyStructuredResume,
  structuredResumeSections,
  structuredResumeCareerDetails,
} = loaded.exports;

const structured = {
  full_name: 'Sameer Gupta',
  headline: 'Mobile developer',
  location: 'Pune',
  contacts: {
    email: 'sameer@example.com',
    phone: '+919876543210',
    github: 'https://github.com/sameer',
  },
  experience: [
    {
      job_title: 'Engineer',
      company: 'Example',
      start_date: '2023-01',
      is_current: true,
      highlights: ['Built the app'],
      skills_used: ['React Native'],
    },
  ],
  education: [
    {
      qualification: 'BTech',
      field_of_study: 'Computer Science',
      institution: 'Example University',
      end_date: '2023',
    },
  ],
  skills: ['TypeScript'],
  projects: [{ name: 'Portfolio', url: 'https://example.com' }],
  certifications: ['AWS Practitioner'],
  languages: ['English'],
  achievements: ['Hackathon winner'],
  interests: ['Open source'],
  other_sections: [{ heading: 'Volunteering', items: ['Mentor'] }],
};

assert.equal(
  readyStructuredResume({
    structured_status: 'READY',
    structured_resume: structured,
    parsed: {},
  }),
  structured,
);
assert.equal(
  readyStructuredResume({
    structured_status: 'FAILED',
    structured_resume: structured,
    parsed: {},
  }),
  null,
);
assert.equal(readyStructuredResume({ structured_status: 'READY', structured_resume: { skills: 'not an array' } }), null);
assert.equal(readyStructuredResume({ structured_status: 'READY', structured_resume: { experience: [null] } }), null);
assert.equal(readyStructuredResume({ structured_status: 'READY', structured_resume: { other_sections: [{ heading: 'Other', items: null }] } }), null);

const sections = structuredResumeSections(structured);
assert.match(sections.find((section) => section.kind === 'header').body, /sameer@example.com/);
assert.match(sections.find((section) => section.kind === 'experience').body, /Built the app/);
assert.match(sections.find((section) => section.kind === 'education').body, /Computer Science/);
assert.deepEqual(
  sections.find((section) => section.kind === 'skills').items,
  [{ text: 'TypeScript', unclear: false }],
);
assert.match(sections.find((section) => section.heading === 'Volunteering').body, /Mentor/);

const career = structuredResumeCareerDetails(structured, {
  phone: '+911111111111',
  course_type: 'FULL_TIME',
});
assert.equal(career.phone, '+919876543210');
assert.equal(career.work_status, 'EXPERIENCED');
assert.equal(career.currently_employed, 'YES');
assert.equal(career.company_name, 'Example');
assert.equal(career.job_title, 'Engineer');
assert.equal(career.current_city, 'Pune');
assert.equal(
  structuredResumeCareerDetails({
    ...structured,
    location: 'Delhi, India',
    experience: [{ ...structured.experience[0], location: 'Mumbai' }],
  }, {}).current_city,
  'Delhi',
);
assert.equal(
  structuredResumeCareerDetails({
    ...structured,
    location: '',
    experience: [{ ...structured.experience[0], is_current: false, location: 'Mumbai' }],
    education: [{ ...structured.education[0], location: 'Pune' }],
  }, {}).current_city ?? '',
  '',
);
assert.equal(
  structuredResumeCareerDetails({
    ...structured,
    location: '',
    experience: [{ ...structured.experience[0], location: 'Mumbai' }],
  }, {}).current_city,
  'Mumbai',
);
assert.equal(career.highest_qualification, 'BTech');
assert.equal(career.specialization, 'Computer Science');
assert.deepEqual(career.key_skills, ['TypeScript']);
assert.equal(career.course_type, 'FULL_TIME');

// A college internship is not work experience: marking a fresher EXPERIENCED
// demands a salary and shuts them out of "freshers only" jobs. The server's
// rule is `professional.is_internship`; the two must agree.
const internship = {
  job_title: 'Accounts Intern', company: 'Joshi & Co', employment_type: 'Internship',
  start_date: '2026-01', end_date: '2026-03',
};
const withJobs = (experience, current = {}) =>
  structuredResumeCareerDetails({ ...structured, experience }, current);
for (const stated of ['FRESHER', '']) {
  const fresher = withJobs([internship], { work_status: stated });
  assert.equal(fresher.work_status, 'FRESHER');
  assert.equal(fresher.company_name || '', '');
  assert.equal(fresher.experience_months || 0, 0);
}
assert.equal(withJobs([{ ...internship, job_title: 'Marketing' }]).work_status, 'FRESHER');
assert.equal(withJobs([internship], { work_status: 'EXPERIENCED' }).company_name, 'Joshi & Co');
assert.equal(withJobs([structured.experience[0], internship]).work_status, 'EXPERIENCED');
for (const job_title of ['Internal Auditor', 'Management Trainee', 'International Sales Executive']) {
  assert.equal(withJobs([{ ...structured.experience[0], job_title }]).work_status, 'EXPERIENCED');
}

// City sanitization regression checks
const { sanitizeCity } = loaded.exports;
assert.equal(sanitizeCity('Kanpur, India'), 'Kanpur');
assert.equal(sanitizeCity('Gurugram, Haryana'), 'Gurugram');
assert.equal(sanitizeCity('Rajpura, Punjab'), 'Rajpura');
assert.equal(sanitizeCity('Bengaluru, Karnataka, India'), 'Bengaluru');
assert.equal(sanitizeCity('Pune 411001'), 'Pune');
assert.equal(sanitizeCity('New Delhi, Delhi'), 'New Delhi');
assert.equal(sanitizeCity('St. Louis, MO'), 'St. Louis');
assert.equal(sanitizeCity("O'Fallon, IL"), "O'Fallon");
assert.equal(sanitizeCity('12345'), '');
assert.equal(sanitizeCity('---'), '');

console.log('Structured resume response mapping and city sanitization checks passed.');

// Every page names an entry the same way (2026-12-29).
const work = [
  { job_title: 'Sales intern', company: 'Titan', start_date: '2021-01', end_date: '2021-05', employment_type: 'Internship' },
  { job_title: 'Store assistant', company: 'Big Bazaar', start_date: '2021-06', end_date: '2023-01', location: 'Pune', highlights: ['Ran the till'] },
  { job_title: 'Sales executive', company: 'Reliance Retail', start_date: '2023-02', is_current: true },
];
const studies = [{ qualification: 'M.Com', institution: 'Pune University', start_date: '2021', end_date: '2023' }];
const shown = structuredResumeSections({ experience: work, projects: [{ name: 'Shop billing app', description: 'Bills a small shop' }], education: studies });
assert.deepEqual(shown.map((section) => section.heading), ['Experience', 'Internships', 'Projects', 'Education']);
assert.equal(shown[0].body, 'Sales executive\nReliance Retail · Feb 2023 – Present\n\nStore assistant\nBig Bazaar · Jun 2021 – Jan 2023\n• Ran the till\nLocation: Pune');
assert.equal(shown[1].body, 'Sales intern\nTitan · Jan 2021 – May 2021', 'it is under its own heading, so nothing says "Internship" again');
assert.equal(shown[3].body, 'M.Com\nPune University · 2021 – 2023');

const { describeChange } = loaded.exports;
assert.equal(describeChange('education', studies, () => 'the old words'), 'M.Com · Pune University · 2021 – 2023');
assert.equal(describeChange('experience', [], () => 'the old words'), 'None');
assert.equal(describeChange('skills', ['SQL'], (value) => value.join()), 'SQL');

// The highest study is read first and under its level, as on Profile details and
// in the PDF. While one level is unknown the student's own order stays.
const three = [{ qualification: 'Class 12', institution: 'Modern School' }, { qualification: 'M.Com', institution: 'Pune University', end_date: '2023' }, { qualification: 'PhD in Commerce', institution: 'Gokhale Institute' }];
const studiesIn = (levels) => structuredResumeSections({ education: three }, levels)[0].body.split('\n\n');
assert.deepEqual(studiesIn(['12th Pass', 'Master’s degree', 'PhD']), ['PhD\nPhD in Commerce · Gokhale Institute', 'Master’s degree\nM.Com · Pune University · 2023', '12th Pass\nClass 12 · Modern School']);
assert.equal(studiesIn(['', 'Master’s degree', 'PhD'])[0], 'Class 12\nModern School');
assert.equal(studiesIn(undefined)[0], 'Class 12\nModern School', 'an older server says no levels');
const names = [...fs.readFileSync(path.join(__dirname, '../../backend/app/modules/education_taxonomy/domain.py'), 'utf8').split('QUALIFICATION_ORDER = (')[1].split('\n)')[0].matchAll(/"(.+)"/g)].map((found) => found[1]);
assert.equal(names.length, 9);
for (const name of names.slice(3)) assert.equal(studiesIn([name, 'Master’s degree', 'PhD'])[2], `${name}\nClass 12 · Modern School`, `${name} is a level the app knows`);
