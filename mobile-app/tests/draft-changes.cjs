/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../services/profile/draftChanges.ts');
const source = fs.readFileSync(filename, 'utf8');
const loaded = new Module(filename, module);
loaded._compile(
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  filename,
);
const { draftChanges } = loaded.exports;

const templates = [{ key: 'modern', name: 'Modern', font: 'Sans', accent: 'forest', supports_photo: true }];
const resume = { full_name: 'Asha Rao', headline: 'Data Analyst', location: '', skills: ['SQL'] };
const draft = (content) => ({
  content,
  templateKey: 'modern',
  style: { font: null, accent: null, show_photo: false },
  photoAvailable: false,
});

assert.deepEqual(
  draftChanges(
    { content: resume, source: 'BUILDER', extractor: { template_key: 'modern', font: 'Sans', accent: 'forest', photo_printed: false } },
    draft({ ...resume }),
    templates,
  ),
  [],
);
assert.deepEqual(
  draftChanges(
    { content: resume, source: 'EDIT' },
    draft({ ...resume, full_name: 'Asha R', location: 'Pune', skills: ['SQL', 'Git'] }),
    templates,
  ),
  [
    { label: 'Name', before: 'Asha Rao', after: 'Asha R' },
    { label: 'City', before: '', after: 'Pune' },
    { label: 'Skills', before: '', after: 'Git' },
    { label: 'Layout', before: 'your uploaded file', after: 'Modern template' },
  ],
);

// The website keeps its own copy, and only this suite runs in CI: they must not drift.
const body = (text) => text.replace(/\r\n/g, '\n').replace(/^\/\*\*[\s\S]*?\*\/\n/, '');
const website = path.resolve(__dirname, '../../frontend/lib/resume/draft-changes.ts');
assert.equal(body(source), body(fs.readFileSync(website, 'utf8')));

console.log('draft changes: ok');
