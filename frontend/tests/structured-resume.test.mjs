// What an employer, a college and our team read of a career (2026-12-29): the same
// four lists, in the same words, as the student sees in the app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { html, lines, loader } from "./support/html.mjs";
import { LEVELS, PRIVATE, RESUME } from "./support/career.mjs";

const load = loader();
const { StructuredResumeView } = load("components/resume/structured-resume.tsx");
const { OriginalResumeView } = load("components/resume/original-resume-view.tsx");
const read = (props) => lines(html(StructuredResumeView, props));
const between = (all, from, to) => all.slice(all.indexOf(from) + 1, to ? all.indexOf(to) : undefined);

test("jobs, internships, projects and education, each under its own heading, then the rest", () => {
  const all = read({ resume: RESUME, studyLevels: LEVELS });
  assert.deepEqual(between(all, "Jobs", "Internships"), [
    "Sales executive", "Reliance Retail · Feb 2023 – Present", "Handled 40 customers a day at the counter", "Employment type", "Full time", "Skills used", "Billing, Hindi",
    "Store assistant", "Big Bazaar · Jun 2021 – Jan 2023", "Ran the till", "Location", "Pune",
  ]);
  assert.deepEqual(between(all, "Internships", "Projects"), ["Marketing intern", "Zomato · Jan 2020 – Jun 2020"]);
  assert.deepEqual(between(all, "Projects", "Education"), ["Shop billing app", "Built it alone", "Prints a bill.", "Keeps the stock.", "Technologies used", "Python", "Project link", "github.com/meena/billing"]);
  assert.deepEqual(between(all, "Education", "Skills"), [
    "Master’s degree", "M.Com · Pune University · 2021 – 2023 · 8.2 CGPA", "Specialization", "Accounts",
    "Bachelor’s degree", "B.Com · Fergusson College · 2018 – 2021 · 72%",
  ]);
  assert.ok(all.indexOf("Skills") < all.indexOf("Contact and links") && all.indexOf("Contact and links") < all.indexOf("Certifications"));
});

test("no stored date and no computer-style name reaches the page", () => {
  const all = read({ resume: RESUME, studyLevels: LEVELS }).join("\n");
  assert.doesNotMatch(all, /\d{4}-\d{2}/);
  assert.doesNotMatch(all, /Is current|Current role|Field of study|Highlights|Start date/i);
  assert.match(all, /GST basics\nICAI · Apr 2022/);
});

test("nothing private can be drawn, even when it is handed over", () => {
  const paid = { annual_salary: 750000, annual_salary_currency: "INR", notice_period: "30_DAYS", industry: "Retail", department: "Stores", role_category: "Sales", job_role: "Executive" };
  const resume = {
    ...RESUME,
    experience: RESUME.experience.map((row) => ({ ...row, ...paid })),
    education: RESUME.education.map((row) => ({ ...row, course_type: "FULL_TIME" })),
  };
  const all = read({ resume, studyLevels: LEVELS, record: paid, records: { jobs: [paid] } });
  for (const label of PRIVATE) assert.ok(!all.includes(label), label);
  assert.doesNotMatch(all.join("\n"), /7,50,000|30 days|FULL_TIME/);
});

test("a server that sends no levels: a study is headed by its own name, in the order given", () => {
  const all = read({ resume: RESUME });
  assert.deepEqual(between(all, "Education", "Skills").filter((line) => /Com/.test(line)), ["M.Com", "B.Com"]);
});

test("jobs an older server sends unsorted are put in the same order", () => {
  const all = read({ resume: { ...RESUME, experience: [...RESUME.experience].reverse() } });
  assert.ok(all.indexOf("Sales executive", all.indexOf("Jobs")) < all.indexOf("Store assistant"));
  assert.ok(all.indexOf("Store assistant") < all.indexOf("Marketing intern"));
});

test("an old resume with only years, and entries with little in them", () => {
  const blank = { job_title: "", company: "", location: "", employment_type: "", start_date: "", end_date: "", is_current: false, description: "", highlights: [], skills_used: [] };
  const all = read({ resume: { ...RESUME, projects: [], experience: [{ ...blank, job_title: "Clerk", company: "Titan", start_date: "2018", end_date: "2020" }, blank, { ...blank, location: "Nashik", start_date: "2016" }] } });
  assert.deepEqual(between(all, "Jobs", "Education"), ["Clerk", "Titan · 2018 – 2020", "2016", "Location", "Nashik"]);
  assert.ok(!all.includes("Internships") && !all.includes("Projects"));
});

const parts = (props) => lines(html(OriginalResumeView, props));

test("the details are open from the start, above the file", () => {
  const all = parts({ fileUrl: "https://files.test/cv.pdf", fileMime: "application/pdf", structured: RESUME, studyLevels: LEVELS, structuredStatus: "READY" });
  assert.ok(all.includes("Master’s degree"));
  assert.ok(all.indexOf("Jobs") < all.indexOf("Loading the resume…"));
  assert.ok(!all.some((line) => /details we read/.test(line)));
});

test("a resume we could not organise is read as the text we have, not called unavailable", () => {
  const sections = [{ kind: "header", heading: null, body: "Meena Kulkarni" }, { kind: "experience", heading: "Work", body: "Big Bazaar 2021" }];
  assert.deepEqual(parts({ structured: null, structuredStatus: "FAILED", sections, text: "Meena Kulkarni\nWork\nBig Bazaar 2021" }), ["Meena Kulkarni", "Work", "Big Bazaar 2021"]);
  assert.deepEqual(parts({ structured: null, structuredStatus: "FAILED", text: "Big Bazaar 2021" }), ["Big Bazaar 2021"]);
  assert.match(parts({ structured: null, structuredStatus: "FAILED" }).join(" "), /unavailable/);
});

test("a certificate that only says when it runs out says so", () => {
  const [card] = RESUME.certifications;
  const dated = (issue_date, expiry_date) => read({ resume: { ...RESUME, certifications: [{ ...card, issue_date, expiry_date }] } });
  assert.ok(dated("", "2024-04").includes("ICAI · Expires Apr 2024"));
  assert.ok(dated("2022-04", "2025-04").includes("ICAI · Apr 2022 – Apr 2025"));
});
