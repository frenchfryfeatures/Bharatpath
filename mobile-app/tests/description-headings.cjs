// A job description is plain text, one block per line, so the sub-headings have to be found
// from the shape of the lines (2026-12-15, client: "sub heading in bold"). The rule was
// measured on 1,184 stored company descriptions (about 49,000 lines); these cases pin what
// it must and must not bold. The same rule is written twice -- the web portal and the app --
// and the last test holds the two copies equal.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name) => { throw new Error(`Unexpected import ${name}`); }, Set, RegExp, Math, Number, String, Array });
  return exports;
}

// Objects made inside the sandbox have another Object.prototype, which a strict comparison sees.
const wrap = (module) => ({ describeLines: (text) => JSON.parse(JSON.stringify(module.describeLines(text))) });
const app = wrap(load('utils/descriptionLines.ts'));
const web = wrap(load('../frontend/features/jobs/description-lines.ts'));

// "H:" a heading, "L:" a label with its value, "T:" plain text, "-" a blank line.
function view(lines) {
  return lines.map((line) => {
    if (line.kind === 'heading') return `H:${line.text}`;
    if (line.kind === 'label') return `L:${line.label}|${line.rest}`;
    if (line.kind === 'blank') return '-';
    return `T:${line.text.slice(0, 14)}`;
  });
}
const kinds = (text, impl = app) => view(impl.describeLines(text)).map((entry) => entry.slice(0, 2));
const headings = (text, impl = app) => impl.describeLines(text).filter((l) => l.kind === 'heading').map((l) => l.text);

// -- a description shaped like the ones companies publish ------------------------------------
const BODY = 'It is a long sentence about the company, the team and the work, written the way a person writes a paragraph.';
const POSTING = [
  'Acme Group (Corporate)',
  BODY,
  'Acme Advertising',
  BODY,
  'Job Description: Account Manager – Video Ads',
  'Company: Acme',
  'Experience: 5+ years',
  'Function: Account Management / Client Services',
  'About Acme',
  BODY,
  'Role Overview',
  BODY,
  'Key Responsibilities',
  'Account Management & Client Relationships',
  'Own day-to-day relationships with a portfolio of advertisers, ensuring timely communication.',
  'Understand client business objectives, marketing priorities, and performance expectations.',
  'Data, Insights & Reporting',
  'Prepare and present regular campaign performance reports and actionable insights.',
  'Required Qualifications & Experience',
  'Minimum 5 years of experience in account management within digital advertising.',
  'What Makes You Successful in This Role?',
  'Client-first mindset: You build trust, understand business needs, and focus on measurable value.',
  'Platform curiosity: You understand the platforms beyond the basics.',
  'Why Join Acme?',
  BODY,
].join('\n');

assert.deepEqual(headings(POSTING), [
  'Acme Group (Corporate)',
  'Acme Advertising',
  'About Acme',
  'Role Overview',
  'Key Responsibilities',
  'Account Management & Client Relationships',
  'Data, Insights & Reporting',
  'Required Qualifications & Experience',
  'What Makes You Successful in This Role?',
  'Why Join Acme?',
]);

// Label lines: the label is bold and the value is not.
assert.deepEqual(
  app.describeLines(POSTING).filter((l) => l.kind === 'label').map((l) => `${l.label}|${l.rest}`),
  [
    'Job Description:|Account Manager – Video Ads',
    'Company:|Acme',
    'Experience:|5+ years',
    'Function:|Account Management / Client Services',
    'Client-first mindset:|You build trust, understand business needs, and focus on measurable value.',
    'Platform curiosity:|You understand the platforms beyond the basics.',
  ],
);

// -- the three kinds of heading --------------------------------------------------------------
// A capital letter and a colon at the end: it introduces what follows, in any case style.
assert.deepEqual(headings(`Who you are:\n${BODY}\nWhat You Bring :\n${BODY}`), ['Who you are:', 'What You Bring :']);
// Lower case with a colon is the middle of a sentence, not a heading.
assert.deepEqual(headings(`${BODY}\nincluding:\n${BODY}`), []);
// ALL CAPS.
assert.deepEqual(headings(`ABOUT THE ROLE\n${BODY}\nDIVERSITY & INCLUSION\n${BODY}`), ['ABOUT THE ROLE', 'DIVERSITY & INCLUSION']);
// Title Case, with small words left lower: "in", "of", "and".
assert.deepEqual(headings(`Life at the Heart of Technology\n${BODY}`), ['Life at the Heart of Technology']);
// Sentence case counts only when it begins like a heading and stands alone.
assert.deepEqual(
  headings([BODY, 'What you’ll do', BODY, 'About the team', BODY, 'Preferred qualifications', BODY, 'Why work for us?', BODY].join('\n')),
  ['What you’ll do', 'About the team', 'Preferred qualifications', 'Why work for us?'],
);
// ...and a sentence-case line that does not begin like one is a list item or a sentence.
assert.deepEqual(headings([BODY, 'Competitive salary', BODY, 'Other duties as required', BODY].join('\n')), []);
// A starter word is not enough on its own: "Experience using data ..." is a requirement.
assert.deepEqual(headings([BODY, 'Experience using data to lead decision-making', BODY].join('\n')), []);
assert.deepEqual(headings([BODY, 'Experience', BODY].join('\n')), ['Experience']);

// -- what must stay plain --------------------------------------------------------------------
// A list of short lines with no full stops is a list, not four headings.
assert.deepEqual(
  headings([BODY, 'Parental leave options', 'Retirement options', 'Flexible PTO and holidays', 'Employee Medical Coverage', BODY].join('\n')),
  [],
);
assert.deepEqual(headings([BODY, 'Python', 'SQL', 'Machine Learning', 'Data Analysis', BODY].join('\n')), []);
// A line that ends like a sentence is never a heading, nor is a long one.
assert.deepEqual(headings(`We are hiring.\n${BODY}\nApply today!\n${BODY}\nJoin us;\n${BODY}`), []);
assert.deepEqual(headings(`${'Word '.repeat(14).trim()}\n${BODY}`), []);
// Links are not headings.
assert.deepEqual(headings(`https://careers.example.com/jobs/123\n${BODY}`), []);
// A bullet marker is a list item.
assert.deepEqual(headings([BODY, '- Python', '• Team Player', '1. Communication', BODY].join('\n')), []);
// A requisition code is not a heading, though it is all capitals.
assert.deepEqual(headings(`GAQ427R213\n${BODY}`), []);
// The last line has nothing after it to introduce.
assert.deepEqual(headings(`${BODY}\nAbout Us`), []);
assert.deepEqual(headings(`${BODY}\nResponsibilities:`), []);
// The line after must be there, even across blank lines.
assert.deepEqual(headings(`About Us\n\n\n${BODY}`), ['About Us']);

// -- labels ----------------------------------------------------------------------------------
const labelOf = (line) => app.describeLines(`${line}\n${BODY}`).filter((l) => l.kind === 'label').map((l) => `${l.label}|${l.rest}`);
assert.deepEqual(labelOf('Location: Bengaluru'), ['Location:|Bengaluru']);
assert.deepEqual(labelOf('Note: By submitting you agree to the terms.'), ['Note:|By submitting you agree to the terms.']);
// A colon with no space after it is a time or a link, not a label.
assert.deepEqual(labelOf('Shifts start at 10:30 sharp'), []);
assert.deepEqual(labelOf('Apply at https://example.com/jobs'), []);
// More than four words before the colon is a sentence.
assert.deepEqual(labelOf('We would also like you to know: this role travels'), []);
// A colon inside brackets is not the label's.
assert.deepEqual(labelOf('Zscaler (NASDAQ: ZS) is hiring across India'), []);
// Lower-case start: a sentence.
assert.deepEqual(labelOf('including the following: python, sql'), []);

// -- shape -----------------------------------------------------------------------------------
// Blank lines are kept, so an employer's own paragraphs keep their gaps.
assert.deepEqual(view(app.describeLines(`${BODY}\n\n\n${BODY}`)), ['T:It is a long s', '-', '-', 'T:It is a long s']);
// Windows line ends and stray spaces.
assert.deepEqual(headings(`  About Us  \r\n${BODY}\r\n`), ['About Us']);
// Nothing in, nothing out.
assert.deepEqual(app.describeLines(''), []);
assert.deepEqual(app.describeLines('Just one line of plain text that is rather long and ends with a stop.'), [
  { kind: 'text', text: 'Just one line of plain text that is rather long and ends with a stop.' },
]);
// A script with no capitals is a heading only when a colon says so.
assert.deepEqual(headings(`भूमिका और जिम्मेदारियां\n${BODY}`), []);
assert.deepEqual(headings(`भूमिका और जिम्मेदारियां:\n${BODY}`), ['भूमिका और जिम्मेदारियां:']);

// -- the web portal and the app read a description the same way ------------------------------
const samples = [
  POSTING,
  `Who you are:\n${BODY}\nABOUT THE ROLE\n${BODY}\nWhat you’ll do\n${BODY}\nParental leave options\nRetirement options\nFlexible PTO\n${BODY}`,
  'Location: Pune\nType: Full time\n\nAbout the role\nBuild things people use.\nResponsibilities\n- one\n- two',
  `${BODY}\n\n\nAbout Us\r\n${BODY}`,
  'भूमिका:\nयह एक लंबा विवरण है जो कई शब्दों से बना है और एक वाक्य की तरह लिखा गया है।',
  '',
  'x',
];
for (const sample of samples) {
  assert.deepEqual(app.describeLines(sample), web.describeLines(sample), `web and app disagree on: ${JSON.stringify(sample.slice(0, 60))}`);
}
// A pseudo-random battery built from the shapes above, so the two copies cannot drift apart
// on a combination nobody wrote a case for.
const pool = [BODY, 'About Us', 'Responsibilities:', 'ABOUT THE ROLE', 'Python', 'Key Responsibilities', 'Company: Acme', '', '- item', 'What you’ll do', 'Parental leave options', 'We are hiring.', 'Why Join Acme?', 'Role Overview'];
let seed = 7;
const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
for (let n = 0; n < 300; n++) {
  const text = Array.from({ length: 1 + (next() % 12) }, () => pool[next() % pool.length]).join(next() % 5 ? '\n' : '\r\n');
  assert.deepEqual(app.describeLines(text), web.describeLines(text), `web and app disagree on case ${n}`);
}

console.log('description-headings ok');
