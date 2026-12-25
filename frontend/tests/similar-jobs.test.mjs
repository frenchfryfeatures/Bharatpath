// Similar jobs are an extra. Until there are some to show, the section is not on
// the page at all, heading included (asked for on 2026-12-23). The app's side is
// mobile-app/tests/similar-jobs.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const job = (id) => ({ id, title: "Billing Executive", employerName: "Sharma Traders", eligibility: "ELIGIBLE", skills: [], matchedSkills: [], matchReasons: [] });
const done = { isLoading: false, isError: false, refetch() {} };
const failed = (status, code) => ({ ...done, isError: true, error: { status, data: { status, code, title: "No" } } });

const NOTHING_TO_SHOW = {
  "while they load": { ...done, isLoading: true },
  "when there are none": { ...done, data: { items: [], hasBasis: true } },
  "before the first application": { ...done, data: { items: [], hasBasis: false } },
  "when they cannot be loaded": failed(503, "service_unavailable"),
  "without a membership": failed(402, "subscription_required"),
};
const SOME = { ...done, data: { items: [job("j2")], hasBasis: true } };

function list(name, result, props = {}) {
  const view = component("features/student/jobs/recommended-jobs.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/student": { useGetJobsMatchingProfileQuery: () => result, useGetJobsSimilarToAppliedQuery: () => result },
  });
  return view.render(() => drawn(view.exports[name](props)));
}

for (const [when, result] of Object.entries(NOTHING_TO_SHOW)) {
  test(`Home: no similar jobs section ${when}`, () => {
    assert.deepEqual(nodes(list("SimilarToAppliedJobs", result)), []);
  });
}

test("Home: the section is there once it has a job", () => {
  const page = list("SimilarToAppliedJobs", SOME);
  assert.match(words(page), /Similar to jobs you applied for/);
  assert.equal(nodes(page).filter((node) => node.type === "JobCard").length, 1);
});

test("Home: jobs for the profile still say how to get some", () => {
  const page = nodes(list("MatchingProfileJobs", NOTHING_TO_SHOW["before the first application"]));
  assert.equal(page.find((node) => node.type === "EmptyState").props.title, "Add your skills to get recommendations");
});

test("the page of similar jobs is never blank", () => {
  const page = nodes(list("SimilarToAppliedJobs", NOTHING_TO_SHOW["before the first application"], { fullPage: true }));
  assert.equal(page.find((node) => node.type === "EmptyState").props.title, "Apply to a job to get recommendations");
});

/** What a job's page puts in its side column; undefined is no column at all. */
function sideColumn(similar, applyError) {
  const view = component("features/student/jobs/job-detail.tsx", {
    "next/navigation": { useParams: () => ({ id: "j1" }), useRouter: () => ({ push() {} }) },
    "@/lib/api/error-message": messages,
    "@/features/jobs": { candidateDetailsWithDefaults: () => ({ application: {} }), JobDescriptionView: "JobDescriptionView" },
    "@/features/student/formatters": { formatSalary: () => "" },
    "@/features/student/score/missing-score": { scoreForJob: () => ({}) },
    "./screening-controls": { classifyApplyError: ({ kind }) => ({ kind }) },
    "@/store/student": {
      useGetStudentJobQuery: () => ({ ...done, data: job("j1") }),
      useGetRelatedJobsQuery: () => similar,
      useGetStudentScoreQuery: () => done,
      useGetStudentApplicationsQuery: () => done,
      useGetResumeVersionsQuery: () => done,
      useRenderResumeDocumentMutation: () => [() => {}, done],
      useApplyToStudentJobMutation: () => [() => {}, { ...done, error: applyError }],
      useSetStudentJobSavedMutation: () => [() => {}, done],
    },
  });
  return view.render(() => drawn(nodes(view.exports.JobDetail()).find((node) => node.type === "JobDescriptionView").props.aside));
}

test("a job: the side column is kept, and empty, while similar jobs load", () => {
  const column = sideColumn(NOTHING_TO_SHOW["while they load"]);
  assert.ok(column, "or the page would narrow when they arrive");
  assert.equal(words(column).trim(), "");
});

for (const when of ["when there are none", "when they cannot be loaded", "without a membership"]) {
  test(`a job: no side column ${when}`, () => assert.equal(sideColumn(NOTHING_TO_SHOW[when]), undefined));
}

test("a job is not similar to itself", () => {
  assert.equal(sideColumn({ ...done, data: { items: [job("j1")], hasBasis: true } }), undefined);
});

test("a job: similar jobs are there once there are some", () => {
  assert.match(words(sideColumn(SOME)), /Jobs you might be interested in[^]*Billing Executive[^]*See all jobs/);
});

test("a job: a failed application is still said when there are no similar jobs", () => {
  const column = nodes(sideColumn(NOTHING_TO_SHOW["when there are none"], { kind: "under_review" }));
  assert.equal(column.filter((node) => node.type === "StudentErrorState").length, 1);
  assert.match(words(column), /Contact support/);
  assert.equal(sideColumn(NOTHING_TO_SHOW["when there are none"], { kind: "answers_invalid" }), undefined, "said in the form");
});
