// The resume page's score line, the You tab's tiles and the job feed's order (2026-12-16).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');

function load(relative) {
  const filename = path.resolve(__dirname, '..', relative);
  const compiled = ts.transpileModule(read(relative), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

test('the score updates line says how many are left and the day they reset', () => {
  const { scoreUpdatesLine } = load('services/profile/resumeStatus.ts');
  assert.deepEqual(scoreUpdatesLine({ remaining: 10, resets_at: '2026-12-19T09:30:00Z' }), {
    title: '10 of 10 score updates remaining',
    detail: 'Resets 19 Dec 2026',
  });
  // The day is India's: 20:00 UTC on the 19th is already the 20th there.
  assert.equal(scoreUpdatesLine({ remaining: 0, resets_at: '2026-12-19T20:00:00Z' }).detail, 'Resets 20 Dec 2026');
  assert.equal(scoreUpdatesLine({ remaining: 3, resets_at: null }).detail, '');
  // Nothing to say until the server has said it.
  assert.equal(scoreUpdatesLine({ remaining: null }), null);
  assert.equal(scoreUpdatesLine(null), null);
});

test('Add-ons is the tile beside Active applications, not a row in the menu', () => {
  const screen = read('screens/profile/ProfileScreen.tsx');
  const tiles = screen.slice(screen.indexOf('style={styles.statsRow}'), screen.indexOf('<ProfileInsightsSummary'));
  assert.ok(tiles.includes('onPress={onAddonsPress}'), 'the tile opens Add-ons');
  assert.equal(screen.split('onPress={onAddonsPress}').length - 1, 1, 'and nothing else does');
  assert.ok(!tiles.includes('Courses completed'));
});

test('the job feed picks its order from a dropdown', () => {
  const screen = read('screens/jobs/JobsFeedScreen.tsx');
  assert.match(screen, /<DropdownSelect[\s\S]*?options=\{JOB_SORT_OPTIONS\}/);
  assert.ok(!screen.includes('sortChip'), 'no chips left');
});

test('the You tab has no Skill courses row: courses are reached through Add-ons', () => {
  assert.ok(!read('screens/profile/ProfileScreen.tsx').includes('Skill courses</Text>'));
  assert.ok(!read('app/you.tsx').includes('courseCounts'), 'and nothing is fetched for it');
  assert.ok(read('screens/profile/AddOnsScreen.tsx').includes("route: '/courses'"), 'courses are still reachable');
});

test('the Add-ons tile says what is inside, in ordinary weight', () => {
  const screen = read('screens/profile/ProfileScreen.tsx');
  assert.ok(screen.includes('<Text style={styles.statHint}>Courses & interviews</Text>'));
  assert.ok(!screen.includes('>Rewards</Text>'));
});
