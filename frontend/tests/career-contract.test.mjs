import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(file, imports = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const context = { exports: {}, require: (name) => imports[name] ?? {}, console, Intl };
  vm.runInNewContext(compiled, context);
  return context.exports;
}
const web = load("../features/student/profile/career-api.ts", {
  "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } },
});
const mobile = load("../../mobile-app/services/api/career.ts");
const salary = load("../features/student/salary.ts");
const mobileSalary = load("../../mobile-app/screens/onboarding/conversationValidation.ts");
const mobileMoney = load("../../mobile-app/utils/salaryInput.ts");

for (const [client, api, visible, required] of [
  ["web", web, "visibleCareerField", "careerFieldRequired"],
  ["mobile", mobile, "fieldVisible", "fieldRequired"],
]) {
  test(`${client} preserves previous employment, currency and immediate joining`, () => {
    const details = { work_status: "EXPERIENCED", currently_employed: "NO", company_name: "Previous company",
      job_title: "Engineer", employment_end: "2024-01", annual_salary: 75000, annual_salary_currency: "USD" };
    const saved = api.careerDetailsForSave(details);
    assert.equal(saved.company_name, details.company_name);
    assert.equal(saved.annual_salary_currency, "USD");
    assert.equal(saved.annual_salary, 75000);
    assert.equal(saved.notice_period, "IMMEDIATE");
    assert.equal(api[visible]({ key: "employment_end" }, details), true);
    assert.equal(api[required]({ key: "employment_end" }, details), true);
    // Server rule (onboarding_policy): notice period is shown once employment
    // is chosen, either answer, and required only of someone employed.
    assert.equal(api[visible]({ key: "notice_period" }, details), true);
    assert.equal(api[required]({ key: "notice_period" }, details), false);
    assert.equal(api[required]({ key: "notice_period" }, { ...details, currently_employed: "YES" }), true);
  });
}

const webChat = load("../features/student/profile/conversation-validation.ts", { "../salary": salary });
let sent;
const mobileSave = load("../../mobile-app/services/api/career.ts", {
  "./client": { apiRequest: async (_path, options) => { sent = options.body.details; return {}; } },
});

test("neither client writes a skill the candidate never gave", () => {
  for (const work_status of ["FRESHER", "EXPERIENCED"]) {
    assert.equal(web.careerDetailsForSave({ work_status, key_skills: [] }).key_skills.length, 0);
    mobileSave.saveCareerProfile({ work_status, key_skills: [] }, null, true);
    assert.equal(sent.key_skills.length, 0);
  }
  assert.equal(web.careerDetailsForSave({ work_status: "FRESHER", key_skills: ["SQL"] }).key_skills[0], "SQL");
});

for (const [client, chat] of [["web", webChat], ["mobile", mobileSalary]]) {
  test(`${client} chat asks how long an experienced person has worked`, () => {
    // The server starts everybody at 0 years and 0 months, so that pair is a question not asked yet.
    const start = { work_status: "EXPERIENCED", experience_years: 0, experience_months: 0 };
    const years = { key: "experience_years", answer: "0" };
    const months = { key: "experience_months", answer: "0" };
    const open = (key, details, history = []) => chat.experienceNotAsked(key, details, history);
    assert.equal(open("experience_years", start), true);
    assert.equal(open("experience_years", start, [years]), false, "a typed 0 is an answer");
    assert.equal(open("experience_months", start, [years]), true);
    assert.equal(open("experience_months", { ...start, experience_years: 3 }, [years]), true, "years were typed, months were not");
    assert.equal(open("experience_months", { ...start, experience_years: 3 }, [years, months]), false);
    // Read from a resume: 3 years, or 6 months, is a full answer already.
    assert.equal(open("experience_years", { ...start, experience_years: 3 }), false);
    assert.equal(open("experience_months", { ...start, experience_years: 3 }), false);
    assert.equal(open("experience_years", { ...start, experience_months: 6 }), false);
    assert.equal(open("experience_years", { ...start, work_status: "FRESHER" }), false);
    assert.equal(open("company_name", start), false);
  });
}

test("salary amounts have the same explicit units in both clients", () => {
  for (const parse of [salary.parseSalaryLpa, mobileSalary.parseSalaryInput]) {
    assert.equal(parse("75", "INR").value, 75);
    assert.equal(parse("75000", "USD").value, 75000);
    assert.ok(parse("$75000", "INR").error);
    assert.ok(parse("₹75000", "USD").error);
  }
  assert.ok(salary.formatSalaryLpaFromRupees(75000, "USD").startsWith("$"));
  assert.ok(mobileMoney.formatSalaryDisplay(75000, "USD").startsWith("$"));
});

test("current and previous labels follow the employment context", () => {
  assert.equal(salary.profileFieldLabel("company_name", ""), "Current Company");
  assert.equal(salary.profileFieldLabel("job_title", ""), "Current Job Title");
  assert.equal(salary.profileFieldLabel("annual_salary", ""), "Annual Salary");
  assert.equal(salary.profileFieldLabel("company_name", "", { work_status: "EXPERIENCED", currently_employed: "NO" }), "Previous Company");
});

const webValidation = load("../features/student/profile/conversation-validation.ts", {"../salary": salary});
for (const [name, api, fn] of [["web", web, "careerFieldRequired"], ["mobile", mobile, "fieldRequired"]]) {
  test(`${name}: salary required for current and previous employment, exempt for freshers`, () => {
    for (const employed of ["YES", "NO"]) assert.equal(api[fn]({key: "annual_salary"}, {work_status: "EXPERIENCED", currently_employed: employed}), true);
    assert.equal(api[fn]({key: "annual_salary"}, {work_status: "FRESHER", currently_employed: "NO"}), false);
  });
}
for (const [name, api] of [["web", webValidation], ["mobile", mobileSalary]]) {
  // The app lets a job end in the month it began (2026-12-29); the website follows with its own forms.
  const never = name === "web" ? ["2020-01", "2020-02"] : ["2020-01"];
  test(`${name}: employment ending month must not come before the starting one`, () => {
    const field = {key: "employment_end", type: "month", options: []};
    if (name === "mobile") assert.equal(api.parseConversationAnswer(field, "2020-02", true, {employment_start: "2020-02"}).value, "2020-02");
    for (const value of never) assert.ok(api.parseConversationAnswer(field, value, true, {employment_start: "2020-02"}).error);
    assert.equal(api.parseConversationAnswer(field, "2020-03", true, {employment_start: "2020-02"}).value, "2020-03");
    assert.ok(api.parseConversationAnswer({...field, key: "employment_start"}, "2020-03", true, {employment_end: "2020-02"}).error);
  });
}

test("a changed detail reads as a person would say it, the same on the website and in the app", () => {
  for (const { describeFact } of [web, mobile]) {
    // Stored documents come back with their keys in any order.
    const study = { end_date: "2024", grade: "", start_date: "2021-07", description: "",
      institution: "Delhi University", qualification: "B.Com", field_of_study: "Commerce" };
    assert.equal(describeFact([study]), "B.Com, Commerce, Delhi University (Jul 2021 to 2024)");
    const job = { company: "Acme", end_date: "", is_current: true, start_date: "2024-01-15", skills_used: [],
      highlights: ["Built reports", "Led a team"], job_title: "Analyst" };
    assert.equal(describeFact([job, { ...job, is_current: false, highlights: [], start_date: "" }]),
      "Analyst, Acme (Jan 2024 to now): Built reports; Led a team · Analyst, Acme");
    assert.equal(describeFact([{ name: "English", proficiency: "Fluent" }, { name: "Hindi", proficiency: "" }]),
      "English, Fluent · Hindi");
    assert.equal(describeFact([{ name: "AWS Practitioner", issuer: "Amazon", issue_date: "2025-03", expiry_date: "2028-03" }]),
      "AWS Practitioner, Amazon (Mar 2025 to Mar 2028)");
    assert.equal(describeFact(["Excel", "SQL"]), "Excel, SQL");
    assert.equal(describeFact(["Won the state-level hackathon for farm logistics", "School captain"]),
      "Won the state-level hackathon for farm logistics; School captain");
    for (const nothing of [[], "", null, undefined, {}, { name: "", end_date: "" }]) assert.equal(describeFact(nothing), "None");
    assert.equal(describeFact("Pune"), "Pune");
  }
});
