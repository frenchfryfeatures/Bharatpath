// "Check your details": what stops them, what does not, and what is sent.
import assert from "node:assert/strict";
import test from "node:test";

import { given } from "./support/career-boxes.mjs";
import { nodes, words } from "./support/component.mjs";
import { hook, settled } from "./support/hook.mjs";

const missing = (key, held_by = "RESUME", label = key) => ({ key, label, held_by });
const STATE = { next_step: "PAYMENT", missing_fields: [] };
const FIELDS = [
  { key: "gender_free", label: "Never asked", type: "text", options: [], section: "x" },
  { key: "job_type", label: "Job type", type: "select", options: [{ value: "FULL", label: "Full time" }], section: "preferences" },
  { key: "expected_salary", label: "Expected salary", type: "number", options: [], section: "preferences" },
];

function check(options = {}) {
  const world = { calls: [], toasts: [], approved: [], elsewhere: 0, focused: 0, changed: false, state: { ...STATE }, content: { full_name: "Meena Kulkarni" }, records: { jobs: [], education: [] }, at: "r1", ...options };
  const answer = (name, said) => (body) => ({ unwrap: async () => {
    world.calls.push(body === undefined ? [name] : [name, body]);
    const given = world.answers?.[name] ?? said();
    if (given.status) throw given;
    return given;
  } });
  const run = hook((files) => files("features/student/onboarding/check/check-details.tsx").CheckDetails, {
    ...given(),
    "@/features/student/profile/career-api": { useGetCareerFieldsQuery: () => ({ data: FIELDS }) },
    "@/store/student/onboarding.api": {
      useApproveResumeMutation: () => [world.approve ??= answer("approve", () => STATE)],
      useLazyGetOnboardingStateQuery: () => [world.ask ??= answer("state", () => world.state)],
    },
    "@/lib/feedback/success-feedback": { showErrorFeedback: (said) => world.toasts.push(said) },
    "@/lib/ui/focus-form-error": { focusFormError: () => { world.focused++; } },
  }, { window: { matchMedia: () => ({ matches: true }), scrollTo() {} }, document: { activeElement: null } });
  const builder = {
    get draft() { return { content: world.content, records: world.records, updated_at: world.at }; },
    getLatest: () => ({ content: world.content, records: world.records, updated_at: world.at }),
    update: ({ content, records }) => { world.content = content; if (records) world.records = records; world.changed = true; },
    flush: async () => { world.calls.push(["flush"]); world.at = "r2"; if (world.unsaved) throw world.unsaved; },
    hasChanges: () => world.changed, markChangedElsewhere: () => { world.elsewhere++; }, status: "idle",
  };
  const draw = () => run.render({
    builder, state: world.state, source: "file", nameNotice: null, busy: Boolean(world.busy), setBusy: (busy) => { world.busy = busy; },
    onBack() {}, onApproved: (state) => world.approved.push(state), ...options.props,
  });
  const all = () => nodes(draw());
  return {
    world, text: () => words(draw()),
    find: (type, match = {}) => all().find((node) => (node.type === type || node.type?.name === type) && Object.entries(match).every(([key, value]) => node.props[key] === value)),
    order: () => all().flatMap(({ props }) => (props?.part ? [props.part] : [])),
    go: async () => { all().find((node) => node.props?.onClick && words(node) === "This is right, continue").props.onClick(); await settled(); draw(); },
    settle: async () => { draw(); await settled(); draw(); },
  };
}

test("everything a resume says is on the page, in the app's order", () => {
  const page = check();
  assert.deepEqual(page.order(), ["about", "jobs", "internships", "projects", "education", "skills", "certifications", "languages", "more"]);
  assert.match(page.text(), /This is what your resume says\. Change anything that is not right\./);
  assert.doesNotMatch(page.text(), /scor|points|Still needed/i);
});

test("the button saves what was typed first, then approves that draft", async () => {
  const page = check();
  page.find("AboutYou").props.patch({ headline: "Sales" });
  await page.go();
  assert.deepEqual(page.world.content, { full_name: "Meena Kulkarni", headline: "Sales" });
  assert.deepEqual(page.world.calls.filter(([name]) => name !== "state"), [["flush"], ["approve", { expected_updated_at: "r2", __suppressSuccessFeedback: true }]]);
  assert.deepEqual([page.world.approved, page.world.busy], [[STATE], false]);
});

test("only a missing or wrong name stops them", async () => {
  const page = check({ content: { full_name: " " }, state: { ...STATE, missing_fields: [missing("job_title")] } });
  assert.equal(page.find("AboutYou").props.nameError, undefined, "nothing is red before they press");
  await page.go();
  assert.deepEqual([page.find("AboutYou").props.nameError, page.world.focused], ["Enter your full name.", 1]);
  assert.ok(!page.world.calls.some(([name]) => name === "approve"));
  page.find("AboutYou").props.patch({ full_name: "Meena" });
  await page.go();
  assert.equal(page.world.approved.length, 1, "a missing job title does not");
});

test("a salary that cannot be read is opened, never sent as another number", async () => {
  const page = check({ content: { full_name: "Meena", experience: [{ job_title: "Teller", company: "HDFC" }, { job_title: "Clerk", company: "SBI" }] } });
  page.find("WorkSection", { kind: "job" }).props.work.pay(1, "12.5.3", "INR");
  assert.equal(page.find("WorkSection", { kind: "job" }).props.work.typedPay(1), "12.5.3");
  await page.go();
  assert.deepEqual(page.find("WorkSection", { kind: "job" }).props.open, { kind: "job", index: 1 });
  assert.deepEqual([page.world.focused, page.world.approved], [1, []]);
});

test("what employers get is said, and changes as they edit", () => {
  const said = (source, changed = false) => { const page = check({ changed, props: { source } }); return page.text(); };
  assert.match(said("file"), /Your file stays your resume, exactly as it is\./);
  assert.match(said("file", true), /employers get a new resume made from these details, in our layout, and not your file\./);
  assert.match(said("typed", true), /Employers get a resume made from these details, in our layout\./);
  assert.match(said("unknown"), /A file you leave unchanged stays as it is\./);
});

test("what is missing is marked on its own section, asked again after each save, and a failure changes nothing", async () => {
  const page = check({ state: { ...STATE, missing_fields: [missing("job_title", "RESUME", "Job title"), missing("notice_period", "DETAILS", "Notice period"), missing("phone", "RESUME", "Phone")] } });
  assert.equal(words(page.find("WorkSection", { kind: "job" }).props.needed), "Still needed: Job title, Notice period");
  assert.equal(page.find("WorkSection", { kind: "internship" }).props.needed, null);
  assert.match(page.text(), /Still needed: Phone/);
  assert.equal(page.find("FewMoreDetails"), undefined, "a notice period has its box with its job");
  page.world.answers = { state: { status: "FETCH_ERROR" } };
  await page.settle();
  assert.match(page.text(), /Still needed: Phone/);
  page.world.answers = {};
  page.world.state = STATE;
  page.world.at = "r9";
  await page.settle();
  assert.doesNotMatch(page.text(), /Still needed/);
});

test("the profile's own questions are asked last, stay while they are answered, and go with the approval", async () => {
  const page = check({ state: { ...STATE, missing_fields: [missing("job_type", "DETAILS"), missing("expected_salary", "DETAILS")] } });
  assert.match(page.text(), /A few more details/);
  assert.deepEqual(page.find("FewMoreDetails").props.fields.map(({ key }) => key), ["job_type", "expected_salary"]);
  page.find("FewMoreDetails").props.onChange({ job_type: "FULL" });
  page.find("FewMoreDetails").props.onChange({ expected_salary: "" });
  page.world.state = STATE;
  await page.settle();
  assert.deepEqual(page.find("FewMoreDetails").props.fields.map(({ key }) => key), ["job_type", "expected_salary"]);
  await page.go();
  assert.deepEqual(page.world.calls.find(([name]) => name === "approve")[1].details, { job_type: "FULL" }, "an empty one is not an answer");
});

test("one entry is open on the whole page", () => {
  const page = check();
  page.find("StudySection").props.setOpen(0);
  page.find("WorkSection", { kind: "project" }).props.setOpen({ kind: "project", index: 0 });
  assert.equal(page.find("StudySection").props.open, null);
  page.find("StudySection").props.setOpen(0);
  assert.equal(page.find("WorkSection", { kind: "project" }).props.open, null);
});

test("changed on another device is the flow's to say; any other failure keeps them on the page", async () => {
  const other = check({ answers: { approve: { status: 409, data: { code: "draft_changed", title: "x" } } } });
  await other.go();
  assert.deepEqual([other.world.elsewhere, other.world.toasts, other.world.approved], [1, [], []]);

  const away = check({ unsaved: { status: "FETCH_ERROR" } });
  await away.go();
  assert.deepEqual(away.world.toasts, ["Your resume could not be sent. Check your connection and try again. Nothing you typed is lost."]);
  assert.ok(!away.world.calls.some(([name]) => name === "approve"), "an older draft is never approved");
  assert.equal(away.world.busy, false);
});
