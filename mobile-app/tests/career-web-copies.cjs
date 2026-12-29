// What an entry is made of and how it is shown exist twice, here and on the website
// (2026-12-29). The two must stay the same file: a rule changed in one place only would
// have an employer read another career than the student sees on their phone.
// Sign-up and the draft came with it: which page is next, how much of a profile is
// filled in, how a resume is read back and how it is saved while it is typed. Those are
// not the same file, because each stands on its own side's types, so what they answer is
// compared instead.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mock, test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');

for (const name of ['entryFields', 'entryView', 'quickResume', 'careerRecords', 'salaryInput', 'resumeDate']) {
  test(`the web and app copies of ${name}.ts are the same`, () => {
    assert.equal(read(`../../frontend/lib/career/${name}.ts`), read(`../utils/${name}.ts`));
  });
}

test('the web and app say the same about a name', () => {
  assert.equal(read('../../frontend/lib/career/full-name.ts'), read('../utils/fullName.ts'));
});

/** Runs a file of one side with the files it imports. `given` stands in for the rest. */
function side(folder, given = {}, globals = {}) {
  const root = path.join(__dirname, folder);
  const loaded = new Map();
  const load = (file) => {
    if (loaded.has(file)) return loaded.get(file);
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
    const exports = {};
    loaded.set(file, exports);
    vm.runInThisContext(`(function (exports, require, ${Object.keys(globals).join(', ')}) {${outputText}\n})`, { filename: file })(exports, (name) => {
      if (name in given) return given[name];
      const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(file), name);
      return load(`${base}.ts`);
    }, ...Object.values(globals));
    return exports;
  };
  return (file) => load(path.join(root, file));
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the same answer from the server opens the same page', () => {
  const app = side('..')('services/profile/signUpProgress.ts');
  const web = side('../../frontend')('features/student/onboarding/onboarding-step.ts');
  for (const next_step of ['RESUME', 'REVIEW', 'PAYMENT', 'HOME']) for (const resume_state of ['NONE', 'WAITING', 'SAVED']) for (const quick_step of [null, 1, 5]) {
    const state = { next_step, resume_state, quick_step };
    assert.equal(web.stepFor(state), app.stepFor(state), JSON.stringify(state));
    assert.equal(web.resumeStep(state), app.resumeStep(state), JSON.stringify(state));
  }
  for (const status of [0, 400, 401, 402, 404, 408, 409, 429, 500, 503]) assert.equal(web.isTemporaryFailure({ status }), app.isTemporaryFailure({ status }), String(status));
  // The same pages are open before Home, by the website's addresses. Sign-up, the terms and the public policy are outside its portal.
  assert.deepEqual([...web.OPEN_BEFORE_HOME].sort(), app.OPEN_BEFORE_HOME
    .filter((page) => !['/', '/terms'].includes(page))
    .map((page) => (page === '/privacy-policy' ? '/student/profile/privacy-policy' : `/student${page}`)).sort());
});

test('the same profile is as full on both, and lacks the same boxes', () => {
  // The rules beside the requests: neither side's requests are needed.
  const rules = (folder, file, from, to) => {
    const source = read(`${folder}/${file}`);
    const { outputText } = ts.transpileModule(source.slice(source.indexOf(from), source.indexOf(to)), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const exports = {};
    vm.runInThisContext(`(function (exports) {${outputText}\n})`)(exports);
    return exports;
  };
  const app = side('..', { '@/services/api/career': rules('..', 'services/api/career.ts', 'function matchesRule', 'export function fieldVisible') })('services/profile/profileProgress.ts');
  const web = side('../../frontend', { '@/features/student/profile/career-api': rules('../../frontend', 'features/student/profile/career-api.ts', 'function matchesRule', 'export function visibleCareerField') })('lib/career/profile-progress.ts');
  const { fields, cases } = JSON.parse(read('../../backend/tests/fixtures/profile_progress.json'));
  for (const { why, details, name } of cases) {
    const [here, there] = [app.profileProgress(fields, details, name), web.profileProgress(fields, details, name)];
    assert.equal(there.percent, here.percent, why);
    assert.deepEqual(there.missing.map(({ key }) => key), plain(here.missing), why);
  }
});

test('a resume is read back in the same parts, the same order and the same words', () => {
  const app = side('..')('services/profile/structuredResume.ts');
  const web = side('../../frontend')('lib/career/structuredResume.ts');
  const job = { job_title: 'Sales executive', company: 'Reliance Retail', location: 'Pune', employment_type: 'Full time', start_date: '2023-02', end_date: '', is_current: true, description: '', highlights: ['Handled 40 customers a day'], skills_used: ['Billing'] };
  const study = { qualification: 'B.Com', field_of_study: '', institution: 'Fergusson College', location: '', start_date: '2018', end_date: '2021', grade: '72%', description: '' };
  const contacts = { email: 'meena@example.test', phone: '', linkedin: '', github: '', behance: 'be.net/meena', website: '', instagram: '', tiktok: '', pinterest: '', x_twitter: '', medium: '', dev_to: '', stack_overflow: '', others: [{ label: '', url: 'meena.example' }] };
  const none = { full_name: 'Meena Kulkarni', headline: '', location: '', summary: '', contacts, experience: [], education: [], skills: [], projects: [], certifications: [], languages: [], achievements: [], interests: [], other_sections: [] };
  const full = {
    ...none, headline: 'Sales executive', location: 'Pune', summary: 'Three years in retail.', skills: ['Billing', 'Tally'],
    experience: [{ ...job, job_title: 'Store assistant', company: 'Big Bazaar', start_date: '2021-06', end_date: '2023-01', is_current: false }, job, { ...job, job_title: 'Marketing intern', company: 'Zomato', employment_type: 'Internship', start_date: '2020-01', end_date: '2020-06', is_current: false }],
    projects: ['Shop billing app', { name: 'Stock list', role: '', description: '', technologies: ['Python'], url: '', start_date: '', end_date: '' }],
    education: [study, { ...study, qualification: 'M.Com', institution: 'Pune University', start_date: '2021', end_date: '2023' }],
    certifications: [{ name: 'GST basics', issuer: 'ICAI', issue_date: '2022-04', expiry_date: '', credential_id: '', url: '' }], languages: [{ name: 'Marathi', proficiency: 'Native' }],
    other_sections: ['Achievements', 'Interests', 'Internships', 'Volunteering', 'Skills', ''].map((heading) => ({ heading, items: ['Taught on Sundays'] })),
  };
  const levels = ['Bachelor’s degree', 'Master’s degree'];
  // Each entry by its first line: how it is drawn is each side's own.
  for (const [resume, above] of [[none, []], [full, levels], [full, []], [{ ...full, achievements: ['Best seller'] }, levels]]) {
    const here = app.everySection(app.structuredResumeSections(resume, above));
    const there = web.everySection(resume, above);
    assert.deepEqual(there.map(({ heading, filled }) => [heading, filled]), here.map(({ heading, body }) => [heading ?? 'Basics', Boolean(body)]));
    there.forEach(({ group }, i) => {
      if (group) assert.deepEqual(group.entries.map(({ view }) => view.title), here[i].body ? here[i].body.split('\n\n').map((entry) => entry.split('\n')[0]) : []);
    });
    assert.deepEqual(web.basicRows(resume), app.basicRows(resume));
    for (const key of ['experience', 'projects', 'education', 'skills']) {
      const rows = key === 'projects' ? resume[key].filter((row) => typeof row !== 'string') : resume[key];
      assert.equal(web.describeChange(key, rows, String), app.describeChange(key, rows, String), key);
    }
  }
});

test('what is typed is saved at the same moments on both', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const timers = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
    const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
    const story = async (Queue, saved) => {
      const said = [];
      const waiting = [];
      const queue = new Queue('first', saved, (value) => { said.push(`send ${value}`); return new Promise((resolve, reject) => waiting.push({ resolve, reject })); }, (state, error) => said.push(error ? `${state} ${error.message}` : state));
      const type = (value) => (queue.update ?? queue.enqueue).call(queue, value);
      const wait = async (ms) => { said.push(`wait ${ms}`); mock.timers.tick(ms); await settle(); };
      type('a'); await wait(400); type('ab'); await wait(699); await wait(1);
      type('abc'); await wait(700); waiting.shift().resolve(); await settle();
      waiting.shift().reject(new Error('offline')); await settle();
      said.push(String(queue.dirty)); await wait(5000);
      const now = queue.flush().then(() => said.push('flushed'), (error) => said.push(`refused ${error.message}`));
      type('abcd'); waiting.shift().resolve(); await settle(); waiting.shift()?.resolve(); await settle(); await now;
      type('abcd'); await wait(700);
      type('left'); queue.dispose(); await wait(5000);
      const last = queue.flush().then(() => said.push('flushed'), (error) => said.push(`refused ${error.message}`));
      waiting.shift().reject(new Error('refused')); await last;
      return [...said, String(queue.dirty), queue.value];
    };
    const { ResumeDraftQueue } = side('..', {}, timers)('services/storage/resumeDraftQueue.ts');
    const { DraftQueue } = side('../../frontend', {}, timers)('lib/resume/draft-queue.ts');
    for (const saved of [true, false]) {
      const app = await story(ResumeDraftQueue, saved);
      assert.ok(app.includes('send abc') && app.includes('error offline'));
      assert.deepEqual(await story(DraftQueue, saved), app);
    }
  } finally {
    mock.timers.reset();
  }
});

test('what was typed at sign-up is given back to the same person only', async () => {
  const kept = () => { const map = new Map(); return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: (key) => { map.delete(key); } }; };
  const typed = { email: ' Meena@Example.test ', fullName: 'Meena', phone: '9000000001' };
  const app = side('..', { '@react-native-async-storage/async-storage': { __esModule: true, default: kept() }, 'expo-file-system': {}, 'react-native': { Platform: { OS: 'web' } } })('services/storage/pendingResume.ts');
  const web = side('../../frontend', {}, { window: { localStorage: kept() } })('lib/auth/kept-sign-up.ts');
  for (const who of ['MEENA@example.test ', 'ravi@example.test', 'meena@example.test', null]) {
    await app.keepSignUp(typed);
    web.keepSignUp(typed);
    assert.deepEqual(plain(web.claimSignUp(who)), plain(await app.claimSignUp(who)), String(who));
    assert.deepEqual(plain(web.claimSignUp('meena@example.test')), plain(await app.claimSignUp('meena@example.test')), `after ${who}`);
  }
});
