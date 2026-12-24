/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, dependencies = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { exports: {}, require: (name) => dependencies[name] ?? {}, ...globals };
  vm.runInNewContext(code, context);
  return context.exports;
}
const messages = load('services/api/errorMessages.ts');
const rejected = [{ loc: ['body', 'details', 'annual_salary_currency'], type: 'extra_forbidden', msg: 'Extra inputs are not permitted' }];
assert.match(messages.validationErrorMessage(rejected), /service needs an update/);
assert.doesNotMatch(messages.validationErrorMessage(rejected), /annual_salary_currency|Extra inputs|details\./);
assert.equal(messages.validationErrorMessage([{ loc: ['body', 'details', 'notice_period'], type: 'missing' }]), 'Please enter your notice period.');
assert.equal(messages.validationErrorMessage([{ loc: ['body', 'details', 'phone'], type: 'value_error', msg: 'internal technical text' }]), 'Please check your mobile number and try again.');
let emptyStatus;
const client = load('services/api/client.ts', {
  'react-native': { Platform: { OS: 'web' } },
  'expo-constants': { __esModule: true, default: {} },
  './errorMessages': messages,
  '@/utils/logger': { logger: { info() {}, warn() {}, error() {} }, sanitizeForLog: (value) => value },
}, {
  process: { env: { EXPO_PUBLIC_API_BASE_URL: 'http://test.invalid/api/v1' } },
  AbortController, FormData, setTimeout, clearTimeout,
  fetch: async () => emptyStatus
    ? new Response(null, { status: emptyStatus, headers: { 'content-type': 'application/json' } })
    : new Response(JSON.stringify({ detail: rejected }), { status: 422, headers: { 'content-type': 'application/json' } }),
});
// A refused resume: the server's title is for logs ("Document could not be
// read"); a candidate needs to be told what to do about it.
let refusedCode;
let refusal = { title: 'Document could not be read', status: 422 };
const upload = load('services/api/client.ts', {
  'react-native': { Platform: { OS: 'web' } },
  'expo-constants': { __esModule: true, default: {} },
  './errorMessages': messages,
  '@/utils/logger': { logger: { info() {}, warn() {}, error() {} }, sanitizeForLog: (value) => value },
}, {
  process: { env: { EXPO_PUBLIC_API_BASE_URL: 'http://test.invalid/api/v1' } },
  AbortController, FormData, setTimeout, clearTimeout,
  fetch: async () => new Response(JSON.stringify({ ...refusal, code: refusedCode }), {
    status: refusal.status, headers: { 'content-type': 'application/problem+json' } }),
});
async function refusedResumes() {
  for (const [code, remedy] of [
    ['resume_unreadable_document', /photo or scan.*pasting/],
    ['resume_document_encrypted', /without a password/],
    ['resume_legacy_doc_unsupported', /PDF or \.docx/],
    ['resume_unsupported_document', /PDF and \.docx/],
    ['resume_too_long', /shorter/],
  ]) {
    refusedCode = code;
    await assert.rejects(upload.apiRequest('/candidate/resume/intake', { method: 'POST', body: {} }),
      (error) => error.code === code && remedy.test(error.problem.title) && remedy.test(error.message), code);
  }
}
const said = async (status, code, title, more) => {
  refusal = { title, status, ...more };
  refusedCode = code;
  const error = await upload.apiRequest('/candidate/streak/me').then(() => assert.fail('it was allowed'), (caught) => caught);
  assert.equal(error.message, error.problem.title);
  return error.message;
};
// Most refusals carry only the server's general title, and those are for logs.
async function generalTitles() {
  for (const [status, code, title] of [
    [500, 'internal_error', 'Internal error'],
    [404, 'not_found', 'Resource not found'],
    [409, 'conflict', 'Resource state conflict'],
    [409, 'a_code_with_no_words', 'Resource state conflict'],
    [422, 'validation_error', 'Request failed validation'],
    [403, 'permission_denied', 'Permission denied'],
    [401, 'unauthenticated', 'Authentication required'],
    [429, 'rate_limited', 'Too many requests'],
    [500, 'streak_rules_invalid', 'Streak rules are misconfigured'],
  ]) assert.equal(await said(status, code, title), messages.httpErrorMessage(status), title);
  assert.match(messages.httpErrorMessage(409), /changed.*refresh/i);
  assert.equal(await said(409, 'a_code_with_no_words', 'This course is already yours'), 'This course is already yours');
  // What the answer adds reaches the sentence: how long to wait, and which request it was.
  assert.match(await said(429, 'rate_limited', 'Too many requests', { params: { retry_after_seconds: 290 } }), /in about 5 minutes/);
  assert.match(await said(500, 'internal_error', 'Internal error', { request_id: 'req_a1b2c3d4mk3x9' }), /tell Support this number: a1b2c3d4\.$/);
}
// Refusals a student meets on both sides, in the same words.
async function sameWords() {
  const website = load('../frontend/lib/api/error-message.ts', {
    './errors': { ApiError: class extends Error {} }, '@/lib/format/labels': { fieldLabel: String },
  });
  for (const [code, about] of [
    ['eligibility_below_threshold', /does not meet this employer/],
    ['experience_requirement', /more experience/],
    ['score_pending', /need a Bharatpath Score/],
    ['primary_resume_changed', /review it again before applying/i],
    ['resume_version_superseded', /newer resume/],
    ['resume_builder_personal_detail', /date of birth.*marital status/],
    ['resume_builder_invalid_date', /check your dates/i],
    ['resume_builder_invalid_phone', /10-digit/],
    ['resume_builder_too_long', /shorten it/i],
    ['resume_builder_incomplete', /your name and at least one/],
    ['resume_builder_draft_missing', /save your resume first/i],
    ['resume_render_failed', /details are saved/],
    ['resume_renderer_unavailable', /details are saved/],
    ['dsr_request_already_open', /already have a request open/],
    ['dsr_request_not_withdrawable', /no longer be withdrawn/],
    ['dsr_export_not_ready', /not ready yet/],
    ['dsr_export_expired', /ask for a new one/i],
    ['interview_not_on_sale', /not available right now/],
    ['upload_empty', /empty.*another file/i],
    ['resume_scan_pending', /again in a minute/],
    ['resume_scan_blocked', /safety check.*different file/i],
    ['course_already_purchased', /already own/],
    ['course_not_purchased', /unlock this course/],
  ]) {
    const words = await said(409, code, 'Resource state conflict');
    assert.match(words, about, code);
    assert.equal(website.messageForCode(code), words, `${code} reads the same on the website`);
    assert.doesNotMatch(words, /\d{3}/, 'and never a number from the score');
  }
}
async function main() {
  await refusedResumes();
  await generalTitles();
  await sameWords();
  await assert.rejects(client.apiRequest('/candidate/profile/details', { method: 'PUT', body: { details: { annual_salary_currency: 'USD' } } }),
    (error) => error instanceof client.ApiError && error.status === 422 && /service needs an update/.test(error.message) &&
      !error.message.includes('annual_salary_currency') && error.problem.params.detail[0].type === 'extra_forbidden');
  for (emptyStatus of [204, 205]) {
    let receivedHeaders = false;
    const result = await client.apiRequest('/candidate/jobs/ranking-events', {
      method: 'POST',
      onResponseHeaders: () => { receivedHeaders = true; },
    });
    assert.equal(result, undefined);
    assert.equal(receivedHeaders, true);
  }
  console.log('API validation errors use natural language and preserve technical details only as metadata.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
