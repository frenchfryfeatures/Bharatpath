// The job screen lists each place once (2026-12-01).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'utils/jobLocations.ts'), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
}).outputText;
const mod = {};
vm.runInNewContext(source, {exports: mod, Set});
const places = job => JSON.parse(JSON.stringify(mod.uniqueLocations(job)));

assert.deepEqual(places({location: 'Bengaluru, India', details: {location: {additional_locations: ['Bengaluru']}}}), ['Bengaluru, India']);
assert.deepEqual(
  places({location: 'Bengaluru', details: {location: {additional_locations: ['Noida', 'bengaluru ', ' Noida', 'Pune']}}}),
  ['Bengaluru', 'Noida', 'Pune'],
);
assert.deepEqual(places({location: null, details: null}), []);
assert.deepEqual(places({location: '  ', details: {location: {additional_locations: ['Navi  Mumbai']}}}), ['Navi Mumbai']);
console.log('job-locations: ok');
