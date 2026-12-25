import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = { exports: {}, URLSearchParams };
  vm.runInNewContext(compiled, context);
  return context.exports;
}

for (const [platform, file] of [
  ["web", "../features/student/board/board-filters.ts"],
  ["mobile", "../../mobile-app/screens/board/board-filters.ts"],
]) {
  const { defaults, changeTab, dateIssue, boardQuery, stages, statusFor, eventTitle } = load(file);
  test(platform + " keeps outcomes separate from active and disputed hires", () => {
    assert.equal(defaults.tab, "ACTIVE");
    assert.ok(stages("ACTIVE").includes("DISPUTED"));
    assert.ok(stages("ACTIVE").includes("PENDING"));
    assert.equal(stages("CLOSED").join(","), "REJECTED,WITHDRAWN,EXPIRED");
    assert.equal(statusFor("DECISION","PENDING",undefined,0).label,"Confirm your hire");
    assert.equal(statusFor("DECISION","DISPUTED",undefined,0).label,"Hire disputed");
    assert.equal(statusFor("HIRED","CONFIRMED",undefined,0).label,"Hired");
    assert.equal(eventTitle("HIRE_PROPOSED","DECISION"), "Employer reported a hire");
  });
  test(platform + " hides expired and terminal interview links", () => {
    const time="2026-11-11T08:00:00Z";
    const now=Date.parse(time);
    assert.ok(statusFor("INTERVIEW","NONE",time,now).join);
    assert.equal(statusFor("INTERVIEW","NONE",time,now+3600000).join,false);
    assert.equal(statusFor("WITHDRAWN","NONE",time,now).join,false);
    assert.equal(statusFor("INTERVIEW","NONE",undefined,now).label,"Interview pending");
    // An AI Interview has no set time: do not say the employer still owes one.
    assert.doesNotMatch(statusFor("INTERVIEW","NONE",undefined,now).hint,/not scheduled/);
  });
  test(platform + " validates dates and resets incompatible filters", () => {
    const f={...defaults,status:"SHORTLISTED",company:"A & B",q:"C++",range:"custom",start:"2026-12-10",end:"2026-12-15"};
    assert.equal(dateIssue(f),"");
    assert.ok(dateIssue({...f,start:"2026-02-30"}));
    assert.ok(dateIssue({...f,end:"2026-11-01"}));
    const url=new URL(boardQuery(f,"cursor+1"),"https://example.test");
    assert.equal(url.searchParams.get("q"),"C++");
    assert.equal(url.searchParams.get("company"),"A & B");
    assert.equal(url.searchParams.get("cursor"),"cursor+1");
    const hired=changeTab(f,"HIRED");
    assert.equal(hired.range,"");
    assert.equal(hired.status,"");
    assert.equal(hired.company,f.company);
  });
}
