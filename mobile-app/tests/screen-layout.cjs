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

test('the job feed sorts from an icon in the header, beside the filter', () => {
  const screen = read('screens/jobs/JobsFeedScreen.tsx');
  const actions = screen.slice(screen.indexOf('style={styles.topActionsRow}'), screen.indexOf('<NotificationButton />'));
  assert.match(actions, /<DropdownSelect[\s\S]*?icon=\{[\s\S]*?options=\{JOB_SORT_OPTIONS\}/);
  assert.ok(actions.includes('Open job filters'), 'the filter button is in the same row');
  assert.ok(!screen.includes('Sort by</Text>'), 'no sort row under the search bar');
  assert.ok(!screen.includes('sortChip'), 'no chips left');
});

test('an icon dropdown draws the icon alone and still opens its choices', () => {
  const vm = require('node:vm');
  const cells = [];
  let cursor = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: 'fragment',
    useState(initial) { const i = cursor++; if (!(i in cells)) cells[i] = initial; return [cells[i], (value) => { cells[i] = value; }]; },
    useMemo: (make) => make(),
  };
  const native = Object.fromEntries(['View', 'Text', 'Pressable', 'FlatList', 'KeyboardAvoidingView', 'TouchableWithoutFeedback', 'TextInput']
    .map((name) => [name, name]));
  native.StyleSheet = { create: (styles) => styles, absoluteFillObject: {} };
  native.Platform = { OS: 'android' };
  native.Keyboard = { dismiss() {} };
  const imports = {
    react: { __esModule: true, default: React, ...React },
    'react-native': native,
    '@/components/layout/BottomSheet': { BottomSheet: 'BottomSheet' },
    '@/components/AppText': { Text: 'Text' },
    'phosphor-react-native': { CaretDown: 'caret', Check: 'check', X: 'x' },
    '@/theme/tokens': { FormBox: { minHeight: 44 }, FormText: 15 },
  };
  const code = ts.transpileModule(read('components/inputs/DropdownSelect.tsx'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => imports[name] });
  const find = (node, matches) => {
    if (!node || typeof node !== 'object') return undefined;
    if (Array.isArray(node)) return node.map((child) => find(child, matches)).find(Boolean);
    return matches(node) ? node : find(node.props.children, matches);
  };
  const render = () => {
    cursor = 0;
    return exports.DropdownSelect({
      icon: 'sort-icon', value: 'newest', options: [{ value: 'newest', label: 'Newest' }],
      modalTitle: 'Sort jobs', onChange() {},
    });
  };
  const trigger = find(render(), (node) => node.props.accessibilityLabel === 'Sort jobs');
  assert.deepEqual([...trigger.props.children], ['sort-icon'], 'no label or caret beside the icon');
  assert.equal(trigger.props.accessibilityValue.text, 'Newest', 'a screen reader still hears the order');
  trigger.props.onPress();
  assert.equal(find(render(), (node) => node.type === 'BottomSheet').props.visible, true);
});

// Android can measure a label narrower than it draws it; a label that only
// hugs its own text then loses its last word ("You can apply" -> "You can").
test('the job card status label fills its row rather than hugging its words', () => {
  const card = read('components/jobs/JobCard.tsx');
  assert.match(card, /style=\{\[styles\.footerText, styles\.statusText, \{ color: statusColor \}\]\}/);
  assert.match(card, /statusText: \{ flexGrow: 1 \}/);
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

test('a notification is one card, with no button hanging under it', () => {
  const screen = read('screens/notifications/NotificationScreen.tsx');
  assert.ok(screen.includes('<NotificationRow item={item} onPress={() => handleTap(item)} />'), 'tapping it still opens it');
  assert.doesNotMatch(screen, /dismiss/i);
});
