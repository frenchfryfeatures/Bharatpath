import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Loads the real modules, so the sentence a candidate reads is what is tested.
const load = (path, modules = {}) => {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const context = { exports: {}, require: (name) => modules[name] ?? {} };
  vm.runInNewContext(outputText, context);
  return context.exports;
};
const messages = load("../lib/api/error-message.ts", {
  "./errors": { ApiError: class ApiError extends Error {} },
  "@/lib/format/labels": { fieldLabel: String },
});
const { parseFailureMessage } = load("../features/student/onboarding/constants.ts", {
  "@/lib/api/error-message": messages,
});
const refused = (code) => ({ status: 422, data: { code, title: "Document could not be read" } });

test("a scan with no text says to paste the text, wherever it is refused", () => {
  const said = messages.getApiErrorMessage(refused("resume_unreadable_document"));
  assert.match(said, /photo or scan/);
  assert.match(said, /past(e|ing) the text/);
  assert.equal(parseFailureMessage("resume_unreadable_document"), said);
});

test("each kind of refused file gets its own remedy", () => {
  for (const [code, remedy] of [
    ["resume_document_encrypted", /without a password/],
    ["resume_legacy_doc_unsupported", /PDF or \.docx/],
    ["upload_legacy_doc_unsupported", /PDF or \.docx/],
    ["resume_unsupported_document", /PDF and \.docx/],
    ["upload_unsupported_type", /PDF and \.docx/],
    ["resume_too_long", /shorter/],
    ["upload_too_large", /10 MB/],
  ]) {
    assert.match(messages.getApiErrorMessage(refused(code)), remedy, code);
    assert.match(parseFailureMessage(code), remedy, code);
  }
});

test("an unknown failure still offers a way forward", () => {
  assert.match(parseFailureMessage(null), /paste the text instead/);
  assert.match(parseFailureMessage("something_new"), /paste the text instead/);
});
