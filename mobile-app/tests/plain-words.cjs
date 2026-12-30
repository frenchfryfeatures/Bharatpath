/* global __dirname */
// What a candidate reads when something fails. "Payments are not switched on
// for this backend yet" and "Storage refused the upload (403 AccessDenied)"
// both reached them: true, and no help at all (launch test, flag 36).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
class ApiError extends Error {
  constructor(problem) { super(problem.title); this.problem = problem; this.code = problem.code; this.status = problem.status; }
}
const silent = { info() {}, warn() {}, error() {}, step() {}, debug() {} };
function load(file, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const stubs = {
    './client': { ApiError, apiRequest: async () => ({}), storageTransfer: (transfer) => transfer(), getApiBaseUrl: () => 'http://test.invalid/api/v1', API_BASE_URL: 'http://test.invalid/api/v1' },
    'react-native': { Platform: { OS: 'web' } },
    '@/utils/logger': { logger: silent, sanitizeForLog: (value) => value },
  };
  vm.runInNewContext(code, { module, exports: module.exports, require: (name) => stubs[name] ?? {}, URL, Blob, Error, console: silent, setTimeout, clearTimeout, ...globals });
  return module.exports;
}
const { codeErrorMessage, refusalMessage } = load('services/api/errorMessages.ts');
/** A refusal as the client hands it to a screen. */
const refusal = (code, status) => new ApiError({ code, status, title: refusalMessage(code, 'A title of the server', status) });
const refused = '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>';
const TECHNICAL = /backend|\bAPI\b|\bHTTP\b|bucket|AccessDenied|storage|\b[45]\d\d\b/i;
const plain = (message, about) => { assert.doesNotMatch(message, TECHNICAL); assert.match(message, about); };

test('payments that are off, and a lost connection, are said in plain words', () => {
  const { billingErrorMessage } = load('services/api/subscription.ts');
  plain(billingErrorMessage(refusal('payments_unavailable', 503), 'x'), /payments are unavailable right now.*nothing was charged/i);
  const lost = new ApiError({ code: 'network_error', status: 0, title: 'Cannot reach the service. Check your connection and try again.' });
  plain(billingErrorMessage(lost, 'x'), /check your connection/i);
});

// Seven screens kept older lists of their own, which won over the shared table
// (2026-12-24). An invitation to a job that had closed since was "already
// answered or withdrawn", and a discount code was only "not valid".
for (const [file, say, codes] of [
  ['services/api/invitations.ts', 'inviteErrorMessage', { shortlist_job_not_open: 409, shortlist_not_pending: 409, shortlist_not_found: 404, subscription_required: 402 }],
  ['services/api/subscription.ts', 'billingErrorMessage', {
    plan_not_found: 404, discount_code_invalid: 422, discount_code_expired: 409, discount_code_exhausted: 409,
    discount_code_already_used: 409, discount_exceeds_price: 409, subscription_not_active: 409,
  }],
  ['services/api/interview.ts', 'interviewErrorMessage', {
    subscription_required: 402, interview_device_check_required: 409, interview_purchase_required: 409,
    interview_no_score_increase_unacknowledged: 409, interview_answer_not_uploaded: 409, answer_too_small: 422, answer_too_large: 422,
    answer_not_audio: 422, answer_duration_out_of_range: 422, interview_answer_already_stored: 409, interview_answers_missing: 409,
    interview_session_not_completed: 409,
  }],
  ['services/api/courses.ts', 'coursesErrorMessage', { subscription_required: 402, course_not_purchased: 403, course_already_purchased: 409 }],
  ['services/api/courses.ts', 'assessmentProblem', {
    assessment_locked: 409, assessment_cooldown: 409, assessment_already_passed: 409, assessment_attempt_not_open: 409, assessment_not_found: 404,
  }],
  ['services/api/jobs.ts', 'applyErrorMessage', {
    eligibility_below_threshold: 403, experience_requirement: 403, score_pending: 409, application_unavailable: 409, job_not_found: 404,
  }],
]) {
  test(`${say} says the sentences every other screen says`, () => {
    const words = load(file)[say];
    for (const [code, status] of Object.entries(codes)) {
      const said = words(refusal(code, status), 'x');
      assert.equal(said.message ?? said, codeErrorMessage(code), code);
    }
  });
}

test('interviews and courses say the same when payments are off', () => {
  // They show the service's own title, "Payments are not available", unless the
  // shared table has better words for it.
  plain(String(codeErrorMessage('payments_unavailable')), /payments are unavailable right now.*nothing was charged/i);
});

test('an interview answer that could not be sent says to send it again', async () => {
  const answers = [new Response(new Blob(['a'])), new Response(refused, { status: 403 })];
  const api = load('services/api/interview.ts', { fetch: async () => answers.shift() });
  const failure = await api.putInterviewAudio({ url: 'http://store.invalid/a' }, 'blob:a', 'audio/webm').then(() => null, (error) => error);
  plain(api.interviewErrorMessage(failure, 'x'), /answer.*again/i);
});

test('a resume that could not be sent says so, and the log keeps the code', () => {
  const { UploadTransferError } = load('services/api/resume.ts');
  const failure = new UploadTransferError(403, refused);
  plain(failure.message, /resume.*again/i);
  assert.deepEqual([failure.status, failure.storageCode], [403, 'AccessDenied']);
});

test('a question carries no note to ourselves', () => {
  const { conversationQuestion } = load('screens/onboarding/conversationQuestions.ts');
  for (const key of ['starting_year', 'employment_start']) {
    assert.doesNotMatch(conversationQuestion({ key, label: key }), /till current/, key);
  }
});

test('nobody is offered a made-up resume as their own', () => {
  // One tap put an invented person's work history into a real, scored profile.
  const source = fs.readFileSync(path.join(ROOT, 'screens/onboarding/PasteTextModal.tsx'), 'utf8');
  assert.match(source, /showSampleAction = __DEV__,/);
  assert.match(source, /\{showSampleAction \? \(/);
  for (const caller of ['app/resume-details.tsx', 'screens/onboarding/ResumeUploadRequiredScreen.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, caller), 'utf8'), /showSampleAction/);
  }
});

test('pasting a resume reads the same on the website, and nobody is asked to parse', () => {
  const app = fs.readFileSync(path.join(ROOT, 'screens/onboarding/PasteTextModal.tsx'), 'utf8');
  const website = fs.readFileSync(path.join(ROOT, '../frontend/features/student/onboarding/components/intake-steps.tsx'), 'utf8');
  for (const source of [app, website]) {
    assert.match(source, /so we can read your profile properly\./);
    assert.match(source, /Ready to continue/);
    assert.doesNotMatch(source, /(&|&amp;) Parse|Ready to parse|scoring engine/);
  }
});

test('no screen speaks of the backend, except to a developer', () => {
  const onlyInDevelopment = (text) => [
    'Skip for now (this backend has no payment gateway)', // __DEV__ builds
    'Priya Sharma', // the sample CV, __DEV__ builds
  ].some((start) => text.startsWith(start));
  const found = [];
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return walk(file);
    if (!/\.tsx?$/.test(entry.name)) return;
    const visit = (node) => {
      if (ts.isCallExpression(node) && /^(logger|console)\./.test(node.expression.getText())) return;
      if ((ts.isStringLiteralLike(node) || ts.isJsxText(node)) && /\b(backend|localhost|API|parse|parsing|scoring engine)\b/i.test(node.text)
        && !ts.isImportDeclaration(node.parent) && /\s/.test(node.text.trim())) found.push(node.text.trim());
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  });
  ['app', 'components', 'screens'].forEach((folder) => walk(path.join(ROOT, folder)));
  assert.deepEqual(found.filter((text) => !onlyInDevelopment(text)), []);
});

test('a pretend payment says so in the same words on the website', () => {
  // Both live servers take pretend payments until a gateway is chosen, so students read these words.
  const app = fs.readFileSync(path.join(ROOT, 'screens/subscription/PaymentSheet.tsx'), 'utf8').replace(/\s+/g, ' ');
  const website = fs.readFileSync(path.join(ROOT, '../frontend/components/billing/simulated-payment-dialog.tsx'), 'utf8').replace(/\s+/g, ' ');
  for (const source of [app, website]) assert.match(source, /This is a test payment\. No money will be charged\./);
  assert.match(app, />Pay \{amount\}</);
  assert.doesNotMatch(app, /'The stub gateway|Settle \{amount\}|Settle \$\{amount\}/);
  assert.doesNotMatch(website, /development simulation|Development payment simulation/);
});

test('the interview check speaks of a microphone, not of our storage or their hardware', () => {
  for (const file of ['screens/interview/DeviceCheckScreen.tsx', 'screens/interview/MockInterviewIntroScreen.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /interview storage|system hardware/i, file);
  }
});
