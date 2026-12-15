// The job feed can be read in three orders (2026-12-15), and a job says when it closes.
// A deadline is a calendar day in India: it must read the same for someone abroad, and a
// count has no order, so only the feed is sent one.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) => {
      assert.ok(name in imports, `Unexpected import ${name}`);
      return imports[name];
    },
    console, Date, Math, Number, Intl, JSON, URLSearchParams, Promise, Error, String,
  });
  return exports;
}

const { formatClosing } = load('utils/helpers.ts', {
  '@/types/job': {},
  '@/theme/tokens': { Colors: {}, Typography: {} },
});

// 10 Dec 2026, 09:00 IST (03:30 UTC).
const NOW = Date.parse('2026-12-10T03:30:00Z');
const at = (value) => JSON.parse(JSON.stringify(formatClosing(value, NOW)));

assert.equal(formatClosing(null, NOW), null);
assert.equal(formatClosing(undefined, NOW), null);
assert.equal(formatClosing('', NOW), null);

assert.deepEqual(at('2026-12-09'), { label: 'Deadline passed', soon: false });
assert.deepEqual(at('2026-12-10'), { label: 'Closes today', soon: true });
assert.deepEqual(at('2026-12-11'), { label: 'Closes tomorrow', soon: true });
assert.deepEqual(at('2026-12-13'), { label: 'Closes in 3 days', soon: true });
assert.deepEqual(at('2026-12-17'), { label: 'Closes in 7 days', soon: true });
assert.deepEqual(at('2026-12-18'), { label: 'Closes 18 Dec 2026', soon: false });
assert.deepEqual(at('2027-01-05'), { label: 'Closes 5 Jan 2027', soon: false });

// A timestamp is judged by its Indian day: 20:00 UTC on the 10th is 01:30 IST on the 11th.
assert.deepEqual(at('2026-12-10T20:00:00Z'), { label: 'Closes tomorrow', soon: true });
// ...and it is still the 10th in India at 18:29 UTC, whatever hour it is where the reader is.
assert.deepEqual(at('2026-12-10T18:29:00Z'), { label: 'Closes today', soon: true });
// Late evening in India is still today: 22:00 IST on the 10th is 16:30 UTC.
assert.equal(formatClosing('2026-12-10', Date.parse('2026-12-10T16:30:00Z')).label, 'Closes today');
// Just after midnight in India the day has turned, though it is still the 9th in UTC.
assert.equal(formatClosing('2026-12-10', Date.parse('2026-12-10T18:31:00Z')).label, 'Deadline passed');

assert.equal(formatClosing('not a date', NOW), null);

// The query: only the feed carries an order, and `relevant` is the default, sent as nothing.
const requested = [];
const withClient = load('services/api/jobs.ts', {
  './client': {
    apiRequest: async (url) => { requested.push(url); return { items: [], next_cursor: null, count: 0 }; },
    ApiError: class {},
  },
  '@/services/applicationEvents': { publishApplicationChange() {} },
  '@/types/job': {},
});
(async () => {
  await withClient.searchJobs({ sort: 'deadline', limit: 20 });
  await withClient.searchJobs({ sort: 'newest' });
  await withClient.searchJobs({ sort: 'relevant', limit: 20 });
  await withClient.getJobCount({ sort: 'deadline', q: 'sales' });
  assert.deepEqual(requested, [
    '/candidate/job-feed?sort=deadline&limit=20',
    '/candidate/job-feed?sort=newest',
    '/candidate/job-feed?limit=20',
    '/candidate/job-feed/count?q=sales',
  ]);
  console.log('job-sort ok');
})().catch((error) => { console.error(error); process.exit(1); });
