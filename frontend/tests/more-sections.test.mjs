// Certifications, languages, achievements, interests and the rest: the same
// boxes, words and rules as the app, and nothing refused that may be left out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { career, markup, pressed } from "./support/career-boxes.mjs";
import { lines, loader } from "./support/html.mjs";

const { MoreSections, ListSection, moreErrors, moreRowErrors, MORE_PARTS } = career("more-sections.tsx");
const files = loader();
/** The app's own lists and rules. */
const app = loader({
  "@/utils/resumeDate": files("lib/career/resumeDate.ts"), "@/utils/quickResume": files("lib/career/quickResume.ts"),
  "@/utils/indianMobile": { indianMobileError: () => undefined },
})("../mobile-app/screens/onboarding/resume-builder/model.ts");
const LISTS = ["certifications", "languages", "other_sections", "contact_links"];
const shut = () => {};
const plain = (value) => JSON.parse(JSON.stringify(value));
/** A list drawn for real, with its first entry open. */
const list = (section, items) => markup(ListSection, { section, items, onChange: shut, openAt: { index: 0 } });

test("each list has the app's name, boxes and words, and only the first box is needed", () => {
  for (const section of LISTS) {
    const { title, singular, fields } = app.sections[section];
    const one = singular.toLowerCase();
    const empty = markup(ListSection, { section, items: [], onChange: shut });
    assert.ok(lines(empty).includes(title) && lines(empty).includes(`No ${title.toLowerCase()} added yet.`), section);
    assert.ok(empty.includes(`aria-label="Add ${one}"`), section);
    const page = lines(list(section, [{}]));
    assert.ok(page.includes(`New ${one}`) && page.includes(`Remove this ${one}`), section);
    for (const { key, label, kind } of fields) {
      const needed = key === fields[0].key || section === "contact_links" || kind === "lines";
      assert.ok(page.includes(needed ? label : `${label} (optional)`), `${section}: ${label}`);
    }
  }
  const written = lines(markup(MoreSections, { content: {}, patch: shut }));
  for (const words of ["Achievements", "One on each line", "Interests", "Separated by commas"]) assert.ok(written.includes(words), words);
});

test("what is refused is what the app refuses, in its words", () => {
  const long = "a".repeat(301);
  const rows = {
    certifications: [{}, { name: "GST basics" }, { issuer: "ICAI" }, { name: "GST", issue_date: "2023-05", expiry_date: "2022-01" }, { name: "GST", issue_date: "someday" }, { name: long }, { name: "GST", url: "u".repeat(501) }],
    languages: [{}, { name: "Marathi" }, { proficiency: "Native" }],
    other_sections: [{}, { heading: "Volunteering", items: [] }, { heading: "Volunteering", items: ["NSS"] }, { items: ["NSS"] }, { heading: "Many", items: Array(61).fill("x") }],
    contact_links: [{}, { label: "Blog" }, { url: "meena.example" }],
  };
  for (const [section, each] of Object.entries(rows)) for (const row of each)
    assert.deepEqual(plain(moreRowErrors(section, row)), plain(app.moreErrors(section, row)), `${section} ${JSON.stringify(row).slice(0, 80)}`);
});
test("what stops a save names its entry, and an untouched card stops nothing", () => {
  assert.deepEqual(plain(moreErrors({ certifications: [{ name: "GST basics" }, { issuer: "ICAI" }, { name: "", issuer: "", issue_date: "", expiry_date: "", credential_id: "", url: "" }], other_sections: [{ heading: "NSS", items: [] }] })),
    ["Certification 2: Enter certification name.", "Section 1: Add at least one item."]);
  assert.deepEqual(plain(moreErrors({ interests: Array(41).fill("x"), achievements: ["y".repeat(5001)] })), ["Keep each achievement under 5000 characters.", "You can add up to 40 interests."]);
  assert.deepEqual(plain(moreErrors({})), []);
});

test("a full list has no Add", () => {
  for (const [section, most] of [["certifications", 40], ["languages", 20], ["other_sections", 20], ["contact_links", 20]]) {
    const full = markup(ListSection, { section, items: Array(most).fill({ name: "x" }), onChange: shut });
    assert.ok(!full.includes("Add another") && lines(full).includes(`You can add up to ${most}.`), section);
    assert.ok(markup(ListSection, { section, items: Array(most - 1).fill({ name: "x" }), onChange: shut }).includes("Add another"), section);
  }
});

const parts = (props) => [...markup(MoreSections, { content: {}, patch: shut, ...props }).matchAll(/data-more="([^"]+)"/g)].map(([, part]) => part);
test("a page can show some of the parts, always in the app's order", () => {
  assert.deepEqual(parts(), [...MORE_PARTS]);
  assert.deepEqual(parts({ only: ["interests", "languages"] }), ["languages", "interests"]);
});
test("a part the page names is opened at its entry", () => {
  const page = lines(markup(MoreSections, { content: { languages: [{ name: "Marathi" }, { name: "Hindi" }] }, patch: shut, openAt: { section: "languages", index: 1 }, errors: { certifications: "Add one first." } }));
  assert.equal(page.filter((line) => line === "Remove this language").length, 1);
  assert.ok(page.includes("Add one first."));
});

test("a new entry opens, holds every answer the server keeps, and is taken out again", () => {
  let items = [];
  const view = pressed("features/student/career/more-sections.tsx", "ListSection", () => ({ section: "certifications", items, onChange: (next) => { items = next; } }));
  view.find("ListTitle").props.add();
  assert.deepEqual(Object.keys(items[0]), ["name", "issuer", "issue_date", "expiry_date", "credential_id", "url"]);
  assert.equal(view.find("EntryCard").props.open, true);
  view.find("MoreBox").props.onChange("GST basics");
  assert.equal(items[0].name, "GST basics");
  view.find("RemoveRow").props.onPress();
  assert.equal(items.length, 0);
});

test("two lines are two achievements, and what is typed is not tidied under their hands", () => {
  let value = [];
  const view = pressed("features/student/career/entry-parts.tsx", "LinesBox", () => ({ label: "One on each line", value, onChange: (next) => { value = next; }, most: 2 }));
  const type = (text) => view.find("TextBox").props.onChange(text);
  type("First in college, 2022\nSpoke at PyCon \n");
  assert.deepEqual(plain(value), ["First in college, 2022", "Spoke at PyCon"]);
  assert.equal(view.find("TextBox").props.value, "First in college, 2022\nSpoke at PyCon \n");
  type("a\nb\nc");
  assert.deepEqual(plain(value), ["a", "b"]);
  assert.equal(view.find("TextBox").props.error, "Only the first 2 lines are kept.");
});

/** The badge box, with what it adds. */
function badges(props = {}, world = {}) {
  let value = props.value ?? [];
  const view = pressed("features/student/career/badge-list-field.tsx", "BadgeListField", () => ({ label: "Skills", singular: "skill", maxItems: 150, maxLength: 300, ...props, value, onChange: (next) => { value = next; } }), world);
  const box = () => view.find("input");
  return { ...view, value: () => plain(value), box, type: (text) => box().props.onChange({ target: { value: text } }), key: (key) => box().props.onKeyDown({ key, preventDefault() {}, stopPropagation() {} }), said: () => view.draw().find((node) => node.props?.role === "alert")?.props.children };
}
test("a pasted list of skills is one badge each, and none twice", () => {
  const skills = badges({ value: ["Tally"] });
  assert.equal(skills.box().props.maxLength, undefined, "a browser would cut a long paste in silence");
  skills.type("Excel, tally,\nMS Word, ");
  skills.key("Enter");
  assert.deepEqual(skills.value(), ["Tally", "Excel", "MS Word"]);
  assert.equal(skills.box().props.value, "");
});
test("a word left in the box is added when they move on", () => {
  const skills = badges();
  skills.type("Billing");
  skills.box().props.onBlur();
  assert.deepEqual(skills.value(), ["Billing"]);
});
test("a skill that is too long, or one too many, is refused with the reason", () => {
  const skills = badges({ maxItems: 1, plural: "skills" });
  skills.type("a".repeat(301));
  skills.key("Enter");
  assert.equal(skills.said(), "Keep each skill under 300 characters.");
  skills.type("Excel, Tally");
  skills.key("Enter");
  assert.equal(skills.said(), "You can add up to 1 skills.");
  assert.deepEqual(skills.value(), []);
});
test("suggestions are chosen with the arrows, and replace only what was being typed", () => {
  const skills = badges({ suggest: true, addButton: true, value: ["Python"] }, { skills: ["Python", "Excel", "Excel VBA"] });
  skills.box().props.onFocus();
  skills.type("Tally, exc");
  assert.deepEqual(skills.draw().filter((node) => node.props?.role === "option").map((node) => node.props.children), ["Excel", "Excel VBA"]);
  skills.key("ArrowDown");
  skills.key("Enter");
  assert.deepEqual(skills.value(), ["Python", "Tally", "Excel"]);
});
