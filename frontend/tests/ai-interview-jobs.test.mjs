// A job with AI Interviews says so wherever a student meets it: on its card, on
// its page, on the saved list and on the public board.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { drawer, named, textOf } from "./draw.mjs";

const listing = {
  id: "j1", title: "Accounts executive", employerName: "Sharma Traders", skills: [], location: "Pune", workMode: "ONSITE",
  experienceMinMonths: 0, salaryMinMinor: 0, salaryMaxMinor: 0, salaryDisclosed: false, canApplyExternally: false,
  publishedAt: "2026-12-20T10:00:00Z", eligibility: "ELIGIBLE", experienceMet: true,
};
const words = { "@/features/student/formatters": new Proxy({}, { get: () => () => "" }) };

test("the job card carries the label only when the job has interviews", () => {
  const card = drawer("../features/student/components/job-card.tsx", {
    modules: { ...words, "next/navigation": { useRouter: () => ({ push() {} }) }, "@/features/student/jobs/match-reasons": { matchReasonText: () => null } },
  });
  assert.equal(named(card.draw("JobCard", { job: { ...listing, aiInterview: "VIDEO" } }), "AiInterviewLabel").length, 1);
  assert.equal(named(card.draw("JobCard", { job: { ...listing, aiInterview: null } }), "AiInterviewLabel").length, 0);
});

test("the server's field reaches the card, and an older server's silence is no label", () => {
  const api = drawer("../store/student/student.api.ts", {
    modules: { "@/store/api/base-api": { baseApi: { injectEndpoints: () => new Proxy({}, { get: () => ({}) }) } } },
  }).exports;
  const row = { id: "j1", title: "t", employer_name: null, skills: [], location: null, work_mode: "REMOTE", experience_min_months: null, salary_min_minor: 0, salary_max_minor: 0, published_at: "", eligibility: "ELIGIBLE" };
  assert.equal(api.mapJob({ ...row, ai_interview: "AUDIO" }).aiInterview, "AUDIO");
  assert.equal(api.mapJob(row).aiInterview, null);
});

test("the job page explains that only shortlisted applicants are invited", () => {
  const page = drawer("../features/jobs/ai-interview-label.tsx");
  const video = textOf(page.draw("AiInterviewNotice", { kind: "VIDEO" }));
  assert.match(video, /Only shortlisted applicants will be invited/);
  assert.match(video, /6 questions/);
  assert.match(video, /up to 2 minutes/);
  assert.match(video, /on camera or in your own voice, for up to 2 minutes/, "a video interview may be answered in audio");
  assert.doesNotMatch(textOf(page.draw("AiInterviewNotice", { kind: "AUDIO" })), /camera/);
  const detail = fs.readFileSync(new URL("../features/student/jobs/job-detail.tsx", import.meta.url), "utf8");
  assert.match(detail, /<AiInterviewNotice kind=\{listing\.aiInterview\}/);
});

test("the public board and the saved list show it too", () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../components/marketing/use-public-jobs.ts"), /ai_interview: z\.enum\(\["AUDIO", "VIDEO"\]\)\.nullish\(\)/);
  assert.match(read("../features/student/profile/saved-jobs.tsx"), /job\.aiInterview \? <AiInterviewLabel/);
});
