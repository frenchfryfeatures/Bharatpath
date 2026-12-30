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

const templates = [
  { key: "classic", name: "Classic", font: "Serif", accent: "navy", supports_photo: false },
  { key: "modern", name: "Modern", font: "Sans", accent: "forest", supports_photo: true },
];

const resume = {
  full_name: "Asha Rao",
  headline: "Data Analyst",
  location: "Pune",
  summary: "Three years in retail analytics.",
  contacts: { email: "asha@example.com", phone: "+919876543210", github: "https://www.github.com/asha/", others: [] },
  experience: [{ job_title: "Analyst", company: "Acme", start_date: "2022-01", is_current: true, highlights: ["Built dashboards"] }],
  education: [{ qualification: "B.Sc", institution: "Fergusson College", end_date: "2021-05" }],
  skills: ["SQL", "Python"],
  projects: [],
  certifications: [],
  languages: [{ name: "English", proficiency: "Fluent" }],
  achievements: [],
  interests: [],
  other_sections: [],
};

const built = (content = resume, extractor = { template_key: "modern", font: "Sans", accent: "forest", photo_printed: false }) =>
  ({ content, source: "BUILDER", extractor });
const draftOf = (content, more = {}) =>
  ({ content, templateKey: "modern", style: { font: null, accent: null, show_photo: false }, photoAvailable: true, ...more });

for (const [name, path] of [["web", "../lib/resume/draft-changes.ts"], ["mobile", "../../mobile-app/services/profile/draftChanges.ts"]]) {
  const { draftChanges } = load(path);
  // The module runs in its own realm, so compare plain copies.
  const changes = (current, draft) => JSON.parse(JSON.stringify(draftChanges(current, draft, templates)));

  test(`${name}: compare only the content that appears in the PDF`, () => {
    const draft = draftOf({...resume, projects: [{name:"Hidden"}]}, {
      style: { hidden_sections: ["summary"], hidden_projects: ["Hidden"] },
    });
    assert.deepEqual(changes(built({...resume,summary:""}), draft), []);
    assert.equal(draft.content.projects[0].name, "Hidden");
    assert.equal(draft.content.summary, resume.summary);
  });

  test(`${name}: a draft that matches the resume has no changes`, () => {
    assert.deepEqual(changes(built(), draftOf(structuredClone(resume))), []);
  });

  test(`${name}: names each changed detail, and the layout an uploaded file would get`, () => {
    const draft = { ...structuredClone(resume), full_name: "Asha R", headline: "Senior Data Analyst", location: "", skills: ["SQL", "Python", "Git/GitHub"] };
    assert.deepEqual(changes({ content: resume, source: "EDIT" }, draftOf(draft)), [
      { label: "Name", before: "Asha Rao", after: "Asha R" },
      { label: "Headline", before: "Data Analyst", after: "Senior Data Analyst" },
      { label: "City", before: "Pune", after: "" },
      { label: "Skills", before: "", after: "Git/GitHub" },
      { label: "Layout", before: "your uploaded file", after: "Modern template" },
    ]);
  });

  test(`${name}: writing the same thing differently is not a change`, () => {
    const draft = structuredClone(resume);
    draft.full_name = "  Asha   Rao ";
    draft.contacts = { email: "Asha@Example.com", phone: "+91 98765 43210", github: "github.com/asha" };
    draft.skills = ["sql", "PYTHON"];
    draft.experience[0].location = "";
    assert.deepEqual(changes(built(), draftOf(draft)), []);
  });

  test(`${name}: a masked phone number cannot be compared`, () => {
    const current = built({ ...resume, contacts: { ...resume.contacts, phone: "XXXXXX3210" } });
    assert.deepEqual(changes(current, draftOf(structuredClone(resume))), []);
  });

  test(`${name}: says which jobs, courses and languages were added, removed or edited`, () => {
    const draft = structuredClone(resume);
    draft.experience = [{ ...draft.experience[0], highlights: ["Built forecasting models"] }, { job_title: "Intern", company: "Beta", start_date: "2021-06" }];
    draft.education = [];
    draft.languages = [{ name: "English", proficiency: "Native" }];
    assert.deepEqual(changes(built(), draftOf(draft)), [
      { label: "Experience · Highlights", entryIndex: 0, context: "Analyst at Acme", before: "Built dashboards", after: "Built forecasting models" },
      { label: "Internships", entryIndex: 1, before: "", after: "Intern at Beta" },
      { label: "Education", before: "B.Sc at Fergusson College", after: "" },
      { label: "Languages · Proficiency", entryIndex: 0, context: "English", before: "Fluent", after: "Native" },
    ]);
  });

  test(`${name}: shows the saved and draft summary for each kind of edit`, () => {
    assert.deepEqual(changes(built(), draftOf({ ...resume, summary: "Now leads a team of four." })), [{ label: "Summary", before: resume.summary, after: "Now leads a team of four." }]);
    assert.deepEqual(changes(built(), draftOf({ ...resume, summary: "" })), [{ label: "Summary", before: resume.summary, after: "" }]);
    assert.deepEqual(changes(built({ ...resume, summary: "" }), draftOf(resume)), [{ label: "Summary", before: "", after: resume.summary }]);
  });

  test(`${name}: a changed contact or link is named`, () => {
    const draft = { ...resume, contacts: { ...resume.contacts, email: "asha.rao@example.com", linkedin: "linkedin.com/in/asha", others: [{ label: "Blog", url: "asha.blog" }] } };
    assert.deepEqual(changes(built(), draftOf(draft)), [
      { label: "Email", before: "asha@example.com", after: "asha.rao@example.com" },
      { label: "LinkedIn", before: "", after: "linkedin.com/in/asha" },
      { label: "Other links", entryIndex: 0, before: "", after: "Blog" },
    ]);
  });

  test(`${name}: a different template, look or photo on a built resume`, () => {
    assert.deepEqual(changes(built(), draftOf(resume, { templateKey: "classic" })), [{ label: "Template", before: "Modern", after: "Classic" }]);
    assert.deepEqual(changes(built(), draftOf(resume, { style: { font: null, accent: "navy", show_photo: false } })), [{ label: "Colour", before: "forest", after: "navy" }]);
    assert.deepEqual(changes(built(), draftOf(resume, { style: { font: null, accent: "forest", show_photo: true } })), [{ label: "Photo", before: "", after: "Profile photo" }]);
    // Switched on with no photo to print changes nothing.
    assert.deepEqual(changes(built(), draftOf(resume, { style: { font: null, accent: null, show_photo: true }, photoAvailable: false })), []);
  });

  test(`${name}: a typed or pasted resume is not called an uploaded file`, () => {
    for (const source of ["PASTE", "MANUAL"]) {
      assert.deepEqual(changes({ content: resume, source }, draftOf(structuredClone(resume))), [{ label: "Layout", before: "your typed details", after: "Modern template" }]);
    }
  });

  test(`${name}: compares job locations and lists only added and removed skills`, () => {
    const draft = structuredClone(resume);
    draft.experience[0].location = "Noida";
    draft.skills = ["SQL", "Git", "Go"];
    assert.deepEqual(changes(built(), draftOf(draft)), [
      { label: "Experience · Location", entryIndex: 0, context: "Analyst at Acme", before: "", after: "Noida" },
      { label: "Skills", before: "Python", after: "Git\nGo" },
    ]);
  });

  test(`${name}: a sparse app draft compares without failing`, () => {
    assert.deepEqual(changes(built({ full_name: "Asha Rao" }), draftOf({ full_name: "Asha Rao" })), []);
  });
  test(name + ": section order changes are visible even without text edits", () => {
    const section_order = ["skills", "experience", "summary"];
    const draft = draftOf(resume, {style: {section_order}});
    assert.deepEqual(changes(built(), draft), [{label:"Section order", before:"Template layout", after:"Skills → Experience → Summary"}]);
    const saved = built(resume, {template_key:"modern", section_order});
    assert.deepEqual(changes(saved, draft), []);
    assert.equal(changes(saved, draftOf(resume))[0].after,"Template layout");
  });
  test(name + ": sidebar-only moves are visible and hidden projects keep original form positions", () => {
    const section_order = ["experience", "skills"];
    const current = built({...resume, projects:[{name:"B",role:"Old"}]}, {template_key:"modern", section_order, two_columns:true, sidebar_sections:["skills"]});
    const draft = draftOf({...resume,projects:[{name:"A"},{name:"B",role:"New"}]}, {style:{section_order,two_columns:true,sidebar_sections:["experience"],hidden_projects:["A"]}});
    const result=changes(current,draft);
    assert.equal(result[0].entryIndex,1);
    assert.equal(result[1].label,"Columns");
    assert.match(result[1].after,/Experience/);
  });
}
