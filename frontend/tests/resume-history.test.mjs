import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = { exports: {} };
  vm.runInNewContext(compiled, context);
  return context.exports;
}

for (const [platform, file] of [
  ["web", "../lib/resume/history.ts"],
  ["mobile", "../../mobile-app/services/profile/resumeHistory.ts"],
]) {
  const { scoreChange, recommendation, versionTitle, origin, restoreMessage } = load(file);
  const old = { number: 8, score: 810, name: "Analyst" };
  const current = { number: 10, score: 829, restored_from: 8 };
  test(platform + " compares recorded scores from previous to current", () => {
    assert.equal(scoreChange(old, current), "+19 points from V8 to V10");
    assert.equal(scoreChange(current, old), "-19 points from V10 to V8");
    assert.equal(scoreChange(old, old), "No score change");
    assert.match(scoreChange(old, { score: null }), /both versions/);
  });
  test(platform + " keeps the writing assessment independent from scores", () => {
    assert.equal(recommendation({ stronger: "previous" }, old, current), "V8 reads stronger");
    assert.equal(recommendation({ stronger: "similar" }, old, current), "Similar writing quality");
  });
  test(platform + " identifies restored versions and partial restores", () => {
    assert.equal(origin(current), "Restored from V8");
    assert.ok(versionTitle(old).includes("Analyst"));
    assert.match(restoreMessage({ ...old, partial: true }), /merged/);
    assert.match(restoreMessage(old), /hidden entries/);
  });
}
