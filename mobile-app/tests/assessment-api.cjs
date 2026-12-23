// Taking a course assessment (2026-12-22): the paths asked, the answers sent as typed, and the
// refusals a screen has to tell apart by their code.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const calls = [];
let answer = { ok: true };
class ApiError extends Error {
  constructor(problem) {
    super(problem.title);
    this.problem = problem;
    this.status = problem.status;
    this.code = problem.code;
  }
}

function load(file, imports) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInThisContext(`(function (exports, require) {${code}\n})`)(exports, (name) => {
    assert.ok(name in imports, `Unexpected import ${name}`);
    return imports[name];
  });
  return exports;
}

const api = load('services/api/courses.ts', {
  './client': {
    ApiError,
    apiRequest: async (url, options) => { calls.push({ url, ...options }); return answer; },
  },
  '@/types/course': {},
  '@/utils/assessmentAnswers': {},
});

test('starting and submitting ask the attempt routes', async () => {
  calls.length = 0;
  await api.startAssessmentAttempt('c1', 'a1');
  await api.submitAssessmentAttempt('c1', 'a1', 't1', {});
  assert.deepEqual(calls.map(({ url, method }) => [method, url]), [
    ['POST', '/candidate/courses/c1/assessments/a1/attempts'],
    ['POST', '/candidate/courses/c1/assessments/a1/attempts/t1/submit'],
  ]);
});

test('a course from a server without assessments still opens', async () => {
  answer = { id: 'c1', lessons_total: 1, modules: [{ id: 'm1', title: 'One', lessons: [] }] };
  const course = await api.getCourseDetail('c1');
  assert.deepEqual(course.modules[0].assessments, []);
  assert.deepEqual(course.course_assessments, []);
  assert.equal(course.assessments_total, 0);
  assert.equal(course.assessments_passed, 0);
  answer = { ok: true };
});

test('answers are sent exactly as given', async () => {
  calls.length = 0;
  await api.submitAssessmentAttempt('c1', 'a1', 't1', { q1: 'b', q2: ['c', 'a'], q3: '१०००', q4: ' 1,000' });
  assert.deepEqual(calls[0].body, { answers: { q1: 'b', q2: ['c', 'a'], q3: '१०००', q4: ' 1,000' } });
});

const refusal = (code, params) => new ApiError({ title: 'An answer is not in a form', status: 409, code, params });

test('a refusal is known by its code, and anything else has none', () => {
  assert.equal(api.assessmentErrorCode(refusal('assessment_cooldown')), 'assessment_cooldown');
  assert.equal(api.assessmentErrorCode(new Error('Network request failed')), null);
  assert.equal(api.assessmentErrorCode(refusal(undefined)), null);
  assert.equal(api.assessmentErrorCode(null), null);
});

test('an answer that could not be read says which question to fix', () => {
  assert.deepEqual(
    api.assessmentProblem(refusal('assessment_answer_invalid', { reason: 'not_a_number', question_key: 'q3' })),
    { questionKey: 'q3', message: 'Enter a number, for example 12.5' },
  );
  assert.equal(api.assessmentProblem(refusal('assessment_answer_invalid', { reason: 'unknown_question' })).questionKey, null);
});

test('refusals are said in our words, never the server title', () => {
  for (const code of ['assessment_locked', 'assessment_cooldown', 'assessment_already_passed', 'assessment_attempt_not_open', 'assessment_not_found', 'assessment_answer_invalid']) {
    assert.doesNotMatch(api.assessmentProblem(refusal(code)).message, /form|assessment_/, code);
  }
  assert.match(api.assessmentProblem(new Error('offline')).message, /still here/);
});

test('an attempt that is over closes the questions; a lost connection does not', () => {
  assert.equal(api.attemptIsOver(refusal('assessment_attempt_not_open')), true);
  assert.equal(api.attemptIsOver(refusal('assessment_cooldown')), true);
  assert.equal(api.attemptIsOver(refusal('assessment_answer_invalid')), false);
  assert.equal(api.attemptIsOver(new Error('offline')), false);
});
