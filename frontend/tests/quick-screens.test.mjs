// The five quick screens: what each needs before it goes on, and what it hands over.
import assert from "node:assert/strict";
import test from "node:test";

import { given } from "./support/career-boxes.mjs";
import { nodes, words } from "./support/component.mjs";
import { hook, settled } from "./support/hook.mjs";

const JOB = { company: "HDFC Bank", job_title: "Teller", start_date: "2023-02", end_date: "", is_current: true, employment_type: "" };
const DID = "Helped forty customers a day and kept the stock register right.";

/** One screen on a draft it writes to, as the flow holds it. */
function screen(path, name, content, props = {}) {
  const world = { content, records: { jobs: [], education: [] }, went: 0, focused: 0, said: [] };
  const run = hook((files) => files(`features/student/onboarding/quick/${path}.tsx`)[name], {
    ...given(), "@/lib/ui/focus-form-error": { focusFormError: () => { world.focused++; } },
  }, { window: { matchMedia: () => ({ matches: true }), scrollTo() {} }, document: { activeElement: null } });
  const draw = () => run.render({
    content: world.content, records: world.records, notSaved: false, busy: false, onBack() {}, onNext: () => { world.went++; },
    patch: (values, records) => { world.content = { ...world.content, ...values }; if (records) world.records = records; },
    ...props,
  });
  const page = () => draw().props;
  return {
    world, page,
    find: (type) => nodes(draw()).find((node) => node.type === type || node.type?.name === type),
    text: () => words(draw()),
    go: async () => { page().onContinue(); await settled(); draw(); },
  };
}

test("1. a name, and nothing else, is needed to start", async () => {
  const about = screen("about-step", "AboutStep", {});
  assert.equal(about.page().title, "Let’s start with you");
  await about.go();
  assert.deepEqual([about.world.went, about.world.focused, about.find("TextBox").props.error], [0, 1, "Enter your full name."]);
  about.find("TextBox").props.onChange("Meena Kulkarni");
  assert.equal(about.find("TextBox").props.error, undefined);
  nodes(about.page().children).find((node) => node.type === "button" && words(node) === "Pune").props.onClick();
  await about.go();
  assert.deepEqual([about.world.went, about.world.content], [1, { full_name: "Meena Kulkarni", location: "Pune" }]);
});

test("2. their work status is asked, saved before they go on, and not sent again", async () => {
  const saves = [];
  const props = { saved: null, onSave: async (status) => { saves.push(status); return saves.length > 1; } };
  const career = screen("career-step", "CareerStep", {}, props);
  await career.go();
  assert.match(career.text(), /Choose one to go on\./);
  nodes(career.page().children).find((node) => node.props?.value === "FRESHER").props.onChange();
  await career.go();
  assert.equal(career.world.went, 0, "one that was not saved does not go on");
  await career.go();
  assert.deepEqual([saves, career.world.went], [["FRESHER", "FRESHER"], 1]);
  const again = screen("career-step", "CareerStep", {}, { ...props, saved: "EXPERIENCED" });
  await again.go();
  assert.deepEqual([saves.length, again.world.went], [2, 1]);
});

test("3. a fresher can skip, and a working professional needs a job", async () => {
  const fresher = screen("work-step", "WorkStep", {}, { status: "FRESHER", onStatus: async () => true });
  assert.deepEqual(fresher.find("SlidingTabs").props.options.map(({ label }) => label), ["Internship", "Project"]);
  assert.ok(fresher.page().skip);

  const working = screen("work-step", "WorkStep", {}, { status: "EXPERIENCED", onStatus: async () => true });
  assert.equal(working.page().skip, undefined);
  assert.equal(working.find("SlidingTabs").props.selected, "job");
  await working.go();
  assert.equal(working.world.went, 0);
  assert.match(working.text(), /Add at least one job\./);
});

test("3. an entry they started is finished first, on the tab it is on", async () => {
  const work = screen("work-step", "WorkStep", { experience: [{ ...JOB, company: "Reliance", job_title: "", employment_type: "Internship" }] }, { status: "FRESHER", onStatus: async () => true });
  work.find("SlidingTabs").props.onChange("project");
  await work.go();
  assert.deepEqual([work.world.went, work.world.focused], [0, 1]);
  const section = work.find("WorkSection").props;
  assert.deepEqual([section.kind, section.open], ["internship", { kind: "internship", index: 0 }]);
  assert.ok(section.errorsOf("internship", 0).job_title);
});

test("3. a fresher with a job is asked what it was", async () => {
  const content = { experience: [{ ...JOB, bullets: [DID] }] };
  const saves = [];
  const start = () => screen("work-step", "WorkStep", content, { status: "FRESHER", onStatus: async (status) => { saves.push(status); return true; } });
  const yes = start();
  await yes.go();
  const dialog = yes.find("ChoiceDialog").props;
  assert.deepEqual([dialog.open, dialog.title, yes.world.went], [true, "Was this a job?", 0]);
  dialog.first.onPress();
  await settled();
  assert.deepEqual([saves, yes.world.went], [["EXPERIENCED"], 1]);

  const no = start();
  await no.go();
  no.find("ChoiceDialog").props.second.onPress();
  assert.deepEqual([no.world.content.experience[0].employment_type, no.world.went, saves.length], ["Internship", 1, 1]);
});

test("4. the highest study is needed, unless they skip", async () => {
  const study = screen("study-step", "StudyStep", {});
  await study.go();
  assert.deepEqual([study.world.went, study.find("StudySection").props.highestError], [0, "Choose your highest qualification."]);
  study.page().skip();
  assert.equal(study.world.went, 1);
});

test("5. three skills, counting one still in the box as the button is pressed", async () => {
  const skills = screen("skills-step", "SkillsStep", { skills: ["Sales"] });
  assert.equal(skills.page().continueLabel, "Create my resume");
  await skills.go();
  assert.deepEqual([skills.world.went, skills.find("BadgeListField").props.error], [0, "Add 2 more to go on."]);
  const { onContinue } = skills.page();
  // Leaving the box adds what was in it, and the press goes on without waiting for the page to be drawn again.
  skills.find("BadgeListField").props.onChange(["Sales", "Tally", "MS Excel"]);
  onContinue();
  assert.deepEqual([skills.world.went, skills.world.content.skills.length], [1, 3]);
});
