// Answering a course assessment (2026-12-22): what counts as answered, what is sent, and how
// long until another try. The web portal has the same file, and the two must stay identical.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const APP_COPY = path.join(__dirname, '../utils/assessmentAnswers.ts');
const WEB_COPY = path.join(__dirname, '../../frontend/features/student/courses/assessment-answers.ts');

// Run in this context, so the arrays it returns compare as ordinary arrays.
function load(file) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInThisContext(`(function (exports, require) {${code}\n})`)(exports, (name) => {
    throw new Error(`Unexpected import ${name}`);
  });
  return exports;
}

test('the web and app copies are the same file', () => {
  const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(read(APP_COPY), read(WEB_COPY));
});

const {
  answerText,
  attemptsLabel,
  buildSubmission,
  cooldownLabel,
  isAnswered,
  stateLabel,
  toggleChoice,
  unansweredKeys,
} = load(APP_COPY);


const single = { key: 'q1', type: 'SINGLE' };
const multi = { key: 'q2', type: 'MULTI' };
const number = { key: 'q3', type: 'NUMBER' };
const NOW = new Date('2026-12-22T06:00:00Z');
const after = (ms) => new Date(NOW.getTime() + ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test('a question is answered once something was chosen or typed, and zero is an answer', () => {
  assert.equal(isAnswered(single, undefined), false);
  assert.equal(isAnswered(single, ''), false);
  assert.equal(isAnswered(single, 'o1'), true);
  assert.equal(isAnswered(multi, []), false);
  assert.equal(isAnswered(multi, ['o1']), true);
  assert.equal(isAnswered(number, '  '), false);
  assert.equal(isAnswered(number, '0'), true);
  assert.equal(isAnswered(number, '1,000'), true);
});

test('one choice replaces the last; several are added and taken off in the order chosen', () => {
  assert.equal(toggleChoice(single, 'o1', 'o2'), 'o2');
  assert.deepEqual(toggleChoice(multi, undefined, 'o2'), ['o2']);
  assert.deepEqual(toggleChoice(multi, ['o2'], 'o1'), ['o2', 'o1']);
  assert.deepEqual(toggleChoice(multi, ['o2', 'o1'], 'o2'), ['o1']);
});

test('only answered questions are sent, and a typed number is sent exactly as typed', () => {
  const draft = { q3: '1,000', q1: '', q2: ['o1'] };
  assert.deepEqual(buildSubmission([single, multi, number], draft), { q2: ['o1'], q3: '1,000' });
  assert.deepEqual(buildSubmission([number], { q3: '१०००' }), { q3: '१०००' });
  assert.deepEqual(buildSubmission([number], { q3: ' 12.5 kg' }), { q3: ' 12.5 kg' });
  assert.deepEqual(draft, { q3: '1,000', q1: '', q2: ['o1'] });
});

test('an answer to a question that is not in this attempt is never sent', () => {
  assert.deepEqual(buildSubmission([single], { q1: 'o1', q9: 'o4' }), { q1: 'o1' });
});

test('unanswered questions are named in the order they are asked', () => {
  assert.deepEqual(unansweredKeys([single, multi, number], { q3: '', q2: ['o1'] }), ['q1', 'q3']);
});

test('a cooldown is rounded up, so it never ends earlier than it says', () => {
  assert.equal(cooldownLabel(after(0), NOW), 'now');
  assert.equal(cooldownLabel(after(-HOUR), NOW), 'now');
  assert.equal(cooldownLabel(after(45_000), NOW), 'in 1m');
  assert.equal(cooldownLabel(after(12 * MINUTE), NOW), 'in 12m');
  assert.equal(cooldownLabel(after(3 * HOUR), NOW), 'in 3h');
  assert.equal(cooldownLabel(after(3 * HOUR + 20 * MINUTE), NOW), 'in 3h 20m');
  assert.equal(cooldownLabel(after(24 * HOUR), NOW), 'in 1d');
  assert.equal(cooldownLabel(after(28 * HOUR), NOW), 'in 1d 4h');
  assert.equal(cooldownLabel(after(27 * HOUR + 30 * MINUTE), NOW), 'in 1d 4h');
  assert.equal(cooldownLabel('not a date', NOW), 'now');
});

test('every state has words', () => {
  assert.deepEqual(['LOCKED', 'AVAILABLE', 'COOLDOWN', 'PASSED'].map(stateLabel), [
    'Locked', 'Ready', 'Try again later', 'Passed',
  ]);
});

test('attempts left are counted in words', () => {
  assert.equal(attemptsLabel(3), '3 attempts left');
  assert.equal(attemptsLabel(1), '1 attempt left');
  assert.equal(attemptsLabel(0), 'No attempts left');
});

test('an answer is read back in the words of the question, not its keys', () => {
  const options = [{ key: 'o1', text: 'Red' }, { key: 'o2', text: 'Blue' }];
  assert.equal(answerText({ options, unit: null }, 'o2'), 'Blue');
  assert.equal(answerText({ options, unit: null }, ['o2', 'o1']), 'Red, Blue');
  assert.equal(answerText({ options: [], unit: 'kg' }, '12.5'), '12.5 kg');
  assert.equal(answerText({ options: [], unit: null }, '0'), '0');
  assert.equal(answerText({ options, unit: null }, undefined), 'Not answered');
  assert.equal(answerText({ options, unit: null }, []), 'Not answered');
});
