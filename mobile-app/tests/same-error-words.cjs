// What a person reads when the server says no (2026-12-24). The website and the
// app each keep the sentences, so a student who uses both must read the same
// ones: the same codes, the same wait, the same number to tell Support.
/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const APP = path.join(__dirname, '../services/api/errorMessages.ts');
const WEBSITE = path.join(__dirname, '../../frontend/lib/api/error-message.ts');

function load(file, imports = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInThisContext(`(function (exports, require) {${code}\n})`)(exports, (name) => imports[name] ?? {});
  return exports;
}

/** The codes one table in a file has a sentence for. */
function codes(file, table) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true);
  const found = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => declaration.name.getText(source) === table);
  assert.ok(found, `${table} is in ${path.basename(file)}`);
  return found.initializer.properties.map((property) => property.name.getText(source)).sort();
}

const app = load(APP);
const website = load(WEBSITE, {
  './errors': { ApiError: class extends Error {} },
  '@/lib/format/labels': { fieldLabel: String },
});
const onWebsite = (status, code, title, more) =>
  website.getApiErrorMessage({ status, data: { status, code, title, ...more } });

test('the app and the website know the same codes for a student, in the same words', () => {
  const known = codes(APP, 'CODE_MESSAGES');
  assert.ok(known.length > 100, `${known.length} codes`);
  assert.deepEqual(known, codes(WEBSITE, 'STUDENT_MESSAGES'));
  for (const code of known) assert.equal(app.codeErrorMessage(code), website.messageForCode(code), code);
});

test('how long to wait reads the same', () => {
  for (const [seconds, wait] of [
    [3, /in a few seconds/], [45, /in less than a minute/], [60, /in about a minute/], [290, /in about 5 minutes/],
    [3600, /in about an hour/], [5400, /in about 2 hours/], [86400, /in about a day/],
    [undefined, /wait a minute/], [0, /wait a minute/], [-5, /wait a minute/], ['soon', /wait a minute/],
  ]) {
    const more = { params: { retry_after_seconds: seconds } };
    const words = app.refusalMessage('rate_limited', 'Too many requests', 429, more);
    assert.match(words, wait, String(seconds));
    assert.equal(words, onWebsite(429, 'rate_limited', 'Too many requests', more));
  }
});

test('a failure of ours ends with the same short number for Support', () => {
  // The app names its own requests "req_...", the website's are named by the server.
  for (const [request_id, number] of [
    ['req_a1b2c3d4mk3x9', 'a1b2c3d4'], ['3f9a1c2e-0d0b-4c55-9a51-1f2e3d4c5b6a', '3f9a1c2e'],
  ]) {
    const words = app.refusalMessage('internal_error', 'Internal error', 500, { request_id });
    assert.ok(words.endsWith(` If it keeps happening, tell Support this number: ${number}.`), words);
    assert.equal(words, onWebsite(500, 'internal_error', 'Internal error', { request_id }));
  }
  assert.doesNotMatch(app.refusalMessage('internal_error', 'Internal error', 500), /Support|undefined/);
});

test('a refusal with no words of its own reads the same', () => {
  for (const [status, code, title] of [
    [400, 'http_400', undefined], [401, 'unauthenticated', 'Authentication required'],
    [401, 'invalid_token', 'Invalid or expired token'], [404, 'not_found', 'Resource not found'],
    [408, 'http_408', undefined], [409, 'conflict', 'Resource state conflict'], [413, 'http_413', undefined],
    [422, 'validation_error', 'Request failed validation'], [409, 'brand_new', 'This seat is taken'],
    [502, 'http_502', undefined], [503, 'brand_new', 'Some service is down'], [504, 'http_504', undefined],
  ]) assert.equal(app.refusalMessage(code, title, status), onWebsite(status, code, title), `${status} ${code}`);
});
