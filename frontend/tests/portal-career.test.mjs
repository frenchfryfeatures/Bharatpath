import test from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const resume = component("components/resume/structured-resume.tsx", {}).exports;
const { CandidateOnboardingDetails } = component(
  "features/admin/users/components/candidate-onboarding-details.tsx",
  {
    "@/components/resume/structured-resume": resume,
    "@/lib/format/labels": { choiceLabel: (key) => key.replaceAll("_", " ") },
  },
).exports;

const professional = {
  experience: [
    { company: "Sun", job_title: "Engineer" },
    { company: "Lake", job_title: "Research intern" },
    { company: "Hill", job_title: "Trainee" },
  ],
  education: [{ institution: "Alpha" }, { institution: "Beta" }],
  projects: [{ name: "Wind" }, { name: "Solar" }],
  languages: [{ name: "Marathi", proficiency: "Fluent" }],
};
const studyLevels = ["Master’s", "Bachelor’s"];
const sections = (tree) =>
  nodes(drawn(tree))
    .filter((n) => n.type === "section")
    .map(words);

test("shared resume includes each placement, project and education level in order", () => {
  const all = sections(resume.StructuredResumeView({ resume: professional, studyLevels }));
  assert.ok(all.some((line) => /Jobs.*Sun.*Hill/.test(line) && !line.includes("Lake")));
  assert.ok(all.some((line) => /Internships.*Lake/.test(line)));
  assert.ok(all.some((line) => /Projects.*Wind.*Solar/.test(line)));
  assert.ok(all.some((line) => /Master’s.*Alpha.*Bachelor’s.*Beta/.test(line)));
  assert.ok(all.some((line) => /Marathi.*Fluent/.test(line)));
});

test("staff answers stay with the right job and course when an internship is present", () => {
  const onboarding = {
    career: { details: {}, professional },
    study_levels: studyLevels,
    private_answers: {
      records: {
        jobs: [
          { industry: "Manufacturing", taxonomy_others: {}, notice_period: "IMMEDIATE" },
          { industry: "Other", taxonomy_others: { industry: "Textiles" }, notice_period: "" },
        ],
        education: [
          { course_type: "ONLINE", education_others: {} },
          { course_type: "FULL_TIME", education_others: {} },
        ],
      },
    },
  };
  const all = sections(CandidateOnboardingDetails({ onboarding }));
  assert.ok(all.some((line) => /Jobs.*Sun.*Manufacturing.*Hill.*Textiles/.test(line)));
  assert.ok(all.some((line) => /Alpha.*ONLINE.*Beta.*FULL TIME/.test(line)));
  const shared = sections(resume.StructuredResumeView({ resume: professional, studyLevels }));
  assert.doesNotMatch(shared.join(" "), /Manufacturing|Textiles|ONLINE|FULL TIME/);
});
