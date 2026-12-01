// Saved jobs (2026-12-01): the optimistic bookmark store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
function load(file, imports = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true},
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {exports, require: name => {
    assert.ok(name in imports, `Unexpected import ${name}`); return imports[name];
  }, console, Set, Map, URLSearchParams, Promise});
  return exports;
}

(async () => {
  const calls = [];
  let fail = false;
  const pending = [];
  const client = {
    apiRequest: (endpoint, options = {}) => {
      calls.push([options.method || 'GET', endpoint]);
      if (endpoint.startsWith('/candidate/saved-jobs')) {
        return Promise.resolve({items: [{id: 'listed', saved: true}], next_cursor: null});
      }
      return new Promise((resolve, reject) => {
        pending.push(() => {
          if (fail) reject(Object.assign(new Error('nope'), {status: 500}));
          else resolve({job_id: endpoint.split('/')[3], saved: options.method === 'PUT', saved_at: null});
        });
      });
    },
  };
  const react = {useState: () => [], useEffect: () => {}, useCallback: f => f};
  const store = load('services/api/savedJobs.ts', {'./client': client, react});
  const seen = [];
  store.subscribeToSavedJobs((id, saved) => seen.push([id, saved]));

  // The server's answer is remembered; the icon flips before the request returns.
  store.rememberSaved('a', false);
  const saving = store.setJobSaved('a', true);
  assert.equal(store.isJobSaved('a'), true);
  assert.deepEqual(calls.at(-1), ['PUT', '/candidate/jobs/a/saved']);
  // A refetch mid-request cannot undo the tap.
  store.rememberSaved('a', false);
  assert.equal(store.isJobSaved('a'), true);
  pending.shift()();
  assert.equal(await saving, true);

  // A failure puts the previous state back and rethrows.
  fail = true;
  const removing = store.setJobSaved('a', false);
  assert.equal(store.isJobSaved('a'), false);
  pending.shift()();
  await assert.rejects(removing);
  assert.equal(store.isJobSaved('a'), true);

  // Rapid taps: an older request failing never reverts the newer choice.
  const first = store.setJobSaved('b', true);
  const second = store.setJobSaved('b', false);
  pending.shift()(); // the first (PUT) fails...
  assert.equal(await first, false);
  assert.equal(store.isJobSaved('b'), false);
  fail = false;
  pending.shift()(); // ...the second (DELETE) succeeds.
  assert.equal(await second, false);
  assert.equal(store.isJobSaved('b'), false);

  // Listing marks every job on it as saved.
  await store.listSavedJobs(null, 5);
  assert.deepEqual(calls.at(-1), ['GET', '/candidate/saved-jobs?limit=5']);
  assert.equal(store.isJobSaved('listed'), true);
  assert.ok(seen.some(([id, saved]) => id === 'listed' && saved));

  // Sign-out forgets everything, and a request still in flight then changes nothing.
  const late = store.setJobSaved('c', true);
  store.forgetSavedJobs();
  assert.equal(store.isJobSaved('listed'), false);
  assert.equal(store.isJobSaved('c'), false);
  pending.shift()();
  await late;
  assert.equal(store.isJobSaved('c'), false);
  console.log('saved-jobs: ok');
})().catch(err => { console.error(err); process.exit(1); });
