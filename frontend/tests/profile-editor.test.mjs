// The form of Profile details: one Save for every tab, in an order that loses nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { settled } from "./support/hook.mjs";
import { DETAILS, editor, LISTS, LOST } from "./support/profile.mjs";

const names = (form) => form.state.sent.map(([name]) => name);
const body = (form, name) => form.state.sent.filter(([each]) => each === name).at(-1)[1];
const refused = (status, code, params = {}) => ({ status, data: { status, code, title: code, params } });
/** Changes one of their jobs, as its box does. */
const rename = (form, company, index = 0) => form.entry("WorkSection", { kind: "job" }).props.work.change("job", index, { company });

test("a job and an answer beside it are saved by one press, the lists first", async () => {
  const form = editor({ tab: "employment" });
  rename(form, "Reliance Retail Ltd");
  form.find("SlidingTabs").props.onChange("basic");
  form.box("current_city").props.onChange("Nagpur");
  await form.send();
  assert.deepEqual(names(form), ["lists", "details"]);
  assert.equal(body(form, "lists").experience[0].company, "Reliance Retail Ltd");
  assert.equal(body(form, "lists").expected_revision, "r1");
  assert.equal(body(form, "details").details.current_city, "Nagpur");
  assert.equal(body(form, "details").expected_details_revision, "d2", "the one the first save answered with");
  assert.equal(body(form, "details").complete, true);
  assert.deepEqual(form.state.shown, ["Profile saved."]);
  assert.deepEqual(form.calls, ["done"]);
});

test("Save sends only what was changed", async () => {
  const untouched = editor();
  await untouched.send();
  assert.deepEqual([names(untouched), untouched.calls], [[], ["done"]]);
  const city = editor();
  city.box("current_city").props.onChange("Nagpur");
  await city.send();
  assert.deepEqual(names(city), ["details"]);
  const job = editor({ tab: "employment" });
  rename(job, "Reliance");
  await job.send();
  assert.deepEqual([names(job), job.state.shown], [["lists"], ["Profile saved."]]);
});

test("a name is saved with one space between its parts, before the details", async () => {
  const form = editor();
  form.find("NamedBox", { name: "full_name" }).props.children({ id: "x" }).props.onChange({ target: { value: "  Meena   K " } });
  await form.send();
  assert.deepEqual(names(form), ["name", "details"]);
  assert.equal(body(form, "name"), "Meena K");
  const empty = editor();
  empty.find("NamedBox", { name: "full_name" }).props.children({ id: "x" }).props.onChange({ target: { value: " " } });
  await empty.send();
  assert.deepEqual(names(empty), []);
  assert.ok(empty.find("NamedBox", { name: "full_name" }).props.error);
});

test("a missing answer stops nothing: the rest is kept and the profile is not called complete", async () => {
  const form = editor({}, { details: { ...DETAILS, gender: "" } });
  form.box("current_city").props.onChange("Nagpur");
  await form.send();
  assert.equal(body(form, "details").complete, false);
  assert.deepEqual(form.calls, ["done"]);
});

test("what cannot be right is said on its box, on the tab it is in, and nothing is sent", async () => {
  const form = editor();
  form.box("phone").props.onChange("98765");
  form.find("SlidingTabs").props.onChange("education");
  await form.send();
  assert.deepEqual(names(form), []);
  assert.equal(form.find("SlidingTabs").props.selected, "basic");
  assert.match(form.box("phone").props.error, /international format/);
  const work = editor();
  work.find("SlidingTabs").props.onChange("employment");
  work.entry("WorkSection", { kind: "job" }).props.work.change("job", 1, { end_date: "2020-01" });
  work.find("SlidingTabs").props.onChange("basic");
  await work.send();
  assert.deepEqual(names(work), []);
  assert.equal(work.find("SlidingTabs").props.selected, "employment");
  assert.deepEqual({ ...work.entry("WorkSection", { kind: "job" }).props.open }, { kind: "job", index: 1 }, "that job is open");
});

test("a ten digit number is an Indian one", async () => {
  const form = editor();
  form.box("phone").props.onChange("98765 43211");
  await form.send();
  assert.equal(body(form, "details").details.phone, "+919876543211");
});

test("a resume that is not ours is asked about, and the answer goes with the same save", async () => {
  for (const [resume, title, which, choice] of [["FILE", "Your resume is the file you uploaded", "first", "NEW"], ["TEXT", "Your resume is the text you pasted", "second", "KEEP"]]) {
    const form = editor({ tab: "employment" }, { lists: { ...LISTS, resume } });
    form.state.refuse.lists = refused(409, "resume_choice_needed");
    rename(form, "Reliance");
    await form.send();
    assert.deepEqual(form.calls, []);
    assert.equal(form.find("ChoiceDialog", { title }).props.open, true);
    form.state.refuse = {};
    form.answered(title, which);
    await settled();
    assert.equal(body(form, "lists").resume_choice, choice);
    assert.equal(body(form, "lists").experience[0].company, "Reliance", "what they typed is still there");
    assert.deepEqual(form.calls, ["done"]);
  }
});

test("a profile changed somewhere else is never written over", async () => {
  const title = "Your profile was changed somewhere else";
  const form = editor({ tab: "employment" });
  form.state.refuse.lists = refused(409, "profile_changed");
  rename(form, "Reliance");
  await form.send();
  assert.match(form.find("ChoiceDialog", { title }).props.description, /^Nothing was saved\./);
  form.answered(title, "second");
  assert.equal(form.entry("WorkSection", { kind: "job" }).props.work.rows("job")[0].company, "Reliance", "kept, to copy");
  await form.send();
  form.answered(title, "first");
  assert.deepEqual(form.calls, ["reload"]);
});

test("when only the second half fails, the first is not sent again and is not called unsaved", async () => {
  const form = editor({ tab: "employment" });
  rename(form, "Reliance");
  form.find("SlidingTabs").props.onChange("basic");
  form.box("current_city").props.onChange("Nagpur");
  form.state.refuse.details = LOST;
  await form.send();
  assert.ok(form.said());
  assert.deepEqual(form.calls, []);
  form.state.refuse.details = refused(409, "profile_changed");
  await form.send();
  assert.doesNotMatch(form.find("ChoiceDialog", { title: "Your profile was changed somewhere else" }).props.description, /Nothing was saved/);
  form.state.refuse = {};
  await form.send();
  assert.deepEqual(names(form), ["lists", "details", "details", "details"]);
  assert.equal(body(form, "details").details.current_city, "Nagpur");
});

test("an entry the server refuses is opened, named, and marked on the box it means", async () => {
  const form = editor({ tab: "basic" });
  form.find("SlidingTabs").props.onChange("employment");
  rename(form, "Big", 1);
  form.state.refuse.lists = refused(422, "career_entry_invalid", { section: "experience", entry: 1, field: "company", reason: "company" });
  await form.send();
  const section = form.entry("WorkSection", { kind: "job" });
  assert.deepEqual({ ...section.props.open }, { kind: "job", index: 1 });
  assert.ok(section.props.errorsOf("job", 1).company);
  assert.match(form.said(), /^Job 2, Big: /);
  section.props.work.change("job", 1, { company: "Big Bazaar" });
  assert.equal(form.entry("WorkSection", { kind: "job" }).props.errorsOf("job", 1).company, undefined, "gone once it is changed");
});

test("required answers the server names are marked, and the first is opened", async () => {
  const form = editor();
  form.box("current_city").props.onChange("Nagpur");
  form.state.refuse.details = refused(422, "career_profile_incomplete", { fields: ["gender"] });
  await form.send();
  assert.equal(form.find("SlidingTabs").props.selected, "preferences");
  assert.equal(form.box("gender").props.error, "This field is required.");
  assert.match(form.said(), /Please complete the required field: Gender\./);
});

test("a list this server did not send is never sent back to it", async () => {
  const older = Object.fromEntries(Object.entries(LISTS).filter(([key]) => !["certifications", "languages", "achievements", "interests", "other_sections"].includes(key)));
  const form = editor({ tab: "employment" }, { lists: older });
  assert.ok(!form.find("SlidingTabs").props.options.some(({ key }) => key === "more"));
  rename(form, "Reliance");
  await form.send();
  for (const key of ["certifications", "languages", "achievements", "interests", "other_sections"]) assert.ok(!(key in body(form, "lists")), key);
});

test("a refresh behind the form takes nothing they typed", () => {
  const form = editor({ tab: "employment" });
  rename(form, "Reliance");
  form.state.lists = { ...LISTS, revision: "r9", experience: [] };
  assert.equal(form.entry("WorkSection", { kind: "job" }).props.work.rows("job")[0].company, "Reliance");
  const basic = editor();
  basic.box("current_city").props.onChange("Nagpur");
  basic.state.profile = { ...basic.state.profile, details_revision: "d9", details: { ...DETAILS, current_city: "Delhi" } };
  assert.equal(basic.box("current_city").props.details.current_city, "Nagpur");
});

test("somebody who has never said is asked whether they have worked", async () => {
  const empty = { ...LISTS, experience: [], projects: [], education: [], records: { experience_years: null, experience_months: null, jobs: [], education: [] } };
  const form = editor({ tab: "employment" }, { lists: empty, details: { phone: "+919876543210" } });
  form.entry("FilterChip", { label: "I have not had a job yet" }).props.onPress();
  await form.send();
  assert.equal(body(form, "lists").no_job_yet, true);
  const known = editor({ tab: "employment" }, { lists: empty, details: { ...DETAILS, work_status: "FRESHER" } });
  assert.equal(known.entry("FilterChip"), undefined);
});

test("leaving is asked about only when something was changed", () => {
  const close = (form) => form.find("button", { "aria-label": "Close" }).props.onClick();
  const form = editor();
  close(form);
  assert.deepEqual(form.calls, ["closed"]);
  assert.equal(form.state.guarded, false);
  const typed = editor({ tab: "employment" });
  rename(typed, "Reliance");
  close(typed);
  assert.deepEqual([typed.calls, typed.state.asked, typed.state.guarded], [[], true, true]);
  typed.state.leave();
  assert.deepEqual(typed.calls, ["closed"]);
  assert.equal(typed.entry("WorkSection", { kind: "job" }).props.work.rows("job")[0].company, "Reliance Retail");
});

test("a salary that cannot be read is never dropped by Save or by Close", async () => {
  const [now, before] = LISTS.records.jobs; // No salary is kept for the second, so nothing kept has changed.
  const form = editor({ tab: "employment" }, { lists: { ...LISTS, records: { ...LISTS.records, jobs: [now, { ...before, annual_salary: null }] } } });
  form.entry("WorkSection", { kind: "job" }).props.work.pay(1, "12.5.3", "INR");
  form.find("SlidingTabs").props.onChange("basic");
  await form.send();
  assert.deepEqual([names(form), form.state.shown, form.calls], [[], [], []]);
  assert.equal(form.find("SlidingTabs").props.selected, "employment");
  assert.equal(form.state.guarded, true, "leaving the page asks first");
});

test("Save leaves the box first, so a badge still being typed is saved with it", async () => {
  let left = 0;
  class HTMLInputElement { blur() { left += 1; form.box("current_city").props.onChange("Nagpur"); } }
  const form = editor({}, {}, { HTMLInputElement, HTMLTextAreaElement: class {}, document: { querySelector: () => null, activeElement: new HTMLInputElement() } });
  await form.send();
  assert.equal(left, 1);
  assert.equal(body(form, "details").details.current_city, "Nagpur");
});
