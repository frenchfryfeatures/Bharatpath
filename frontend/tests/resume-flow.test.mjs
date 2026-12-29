// "Check your details" and the quick screens open one draft: what is asked
// first, and exactly what the server is sent for each answer.
import assert from "node:assert/strict";
import test from "node:test";

import { hook, settled } from "./support/hook.mjs";

const LOST = { status: "FETCH_ERROR", error: "Failed to fetch" };
const refused = (status, code, title = "No") => ({ status, data: { code, title } });
const ONBOARDING = { next_step: "REVIEW", resume_state: "WAITING", missing_fields: [], quick_step: null };
const FULL = { full_name: "Meena", skills: ["Sales"] };

/** The page, with a server that remembers what it was asked. `world` is changed by the test as it goes. */
function flow(given = {}) {
  const world = { calls: [], toasts: [], told: [], parts: [], draft: { content: FULL, quick_step: null, updated_at: "r1" }, profile: { work_status: "FRESHER", phone: "9" }, ...given };
  const server = (name, answer) => (body) => ({
    unwrap: async () => {
      world.calls.push(body === undefined ? [name] : [name, body]);
      const given = world.answers?.[name];
      const said = typeof given === "function" ? given(body) : given ?? answer?.(body);
      if (said?.status) throw said;
      return said;
    },
  });
  const mutation = (name, answer) => () => [server(name, answer), {}];
  const builder = {
    get draft() { return world.draft; }, round: 1, status: "idle", loading: false, recovery: null, changedElsewhere: false,
    getLatest: () => world.draft, hasChanges: () => false,
    update: (patch) => { world.calls.push(["update", patch]); world.draft = { ...world.draft, ...patch }; },
    flush: async () => { world.calls.push(["flush"]); if (world.unsaved) throw world.unsaved; },
    reread: async () => { world.calls.push(["reread"]); }, load: async () => { world.calls.push(["load"]); }, openNewer: async () => { world.calls.push(["openNewer"]); },
    restore: () => { world.calls.push(["restore"]); }, dismissRecovery: () => { world.calls.push(["dismiss"]); },
    ...given.builder,
  };
  const named = (...names) => Object.fromEntries(names.map((name) => [name, Object.assign(() => null, { displayName: name, as: name })]));
  const page = hook((files) => {
    const { ResumeFlowStep } = files("features/student/onboarding/components/resume-flow-step.tsx");
    return (props) => { const tree = ResumeFlowStep(props); return tree?.type?.name === "DraftFlow" ? tree.type(tree.props) : tree; };
  }, {
    "@/features/student/profile/career-api": {
      useLazyGetCareerProfileQuery: mutation("profile", () => ({ details: world.profile })), useSaveCareerProfileMutation: mutation("saveProfile", () => ({})),
    },
    "@/store/student": { useLazyGetResumeVersionQuery: mutation("version", () => ({ source: "UPLOAD", resumeNameNotice: "Not your name" })) },
    "@/store/student/onboarding.api": { useApproveResumeMutation: mutation("approve", () => ONBOARDING), useLazyGetOnboardingStateQuery: mutation("state", () => ONBOARDING) },
    "@/store/student/resume-builder.api": { useKeepBuilderDraftMutation: mutation("keep", () => ({})), useOpenResumeInDraftMutation: mutation("open", () => ({ readable: true, draft: {} })) },
    "@/lib/feedback/success-feedback": { showErrorFeedback: (words) => world.toasts.push(words) },
    "../use-resume-draft": { useResumeDraft: () => builder },
    "../use-browser-back": { useBrowserBack: (back) => { world.browserBack = back; } },
    "../check/check-details": named("CheckDetails"),
    "../quick/about-step": named("AboutStep"), "../quick/career-step": named("CareerStep"), "../quick/work-step": named("WorkStep"),
    "../quick/study-step": named("StudyStep"), "../quick/skills-step": named("SkillsStep"),
    "./ui": named("PillButton"),
  }, { window: {} });
  const props = { start: "check", versionId: "v1", state: ONBOARDING };
  for (const name of ["onBack", "onOpened", "onBuilt", "onChecked", "onApproved"]) props[name] = (value) => { world.told.push(value === undefined ? name : [name, value]); };
  // Which part is open, for "Your path" beside it.
  props.onPart = (part) => { if (world.parts.at(-1) !== part) world.parts.push(part); };
  Object.assign(props, given.props);
  const draw = () => page.render(props);
  const show = async () => { for (let i = 0; i < 4; i++) { draw(); await settled(); } return draw(); };
  return { world, show, press: async (label) => {
    const { answers, busy } = draw().props;
    assert.ok(!busy, "nothing can be pressed twice");
    answers.find((answer) => answer.label === label).onPress();
    return show();
  }, asked: (name) => world.calls.filter(([call]) => call === name).map(([, body]) => body) };
}
const name = (tree) => tree.type.as ?? tree.type.name;
const OPEN = { resume_version_id: "v1", __suppressSuccessFeedback: true };

test("the resume is opened once and shown, with what was said about its name", async () => {
  const { show, world, asked } = flow();
  const page = await show();
  assert.equal(name(page), "CheckDetails");
  assert.deepEqual([page.props.source, page.props.nameNotice], ["file", "Not your name"]);
  assert.deepEqual(asked("open"), [OPEN]);
  assert.deepEqual(world.told, ["onOpened"]);
  assert.deepEqual(asked("approve"), [], "looking at it approves nothing");
});

test("its details are only a help: without them the page opens, and claims nothing about the file", async () => {
  const { show } = flow({ answers: { version: LOST } });
  const page = await show();
  assert.equal(name(page), "CheckDetails");
  assert.equal(page.props.source, "unknown");
});

test("typed answers and a file: they say which is kept", async () => {
  const both = { answers: { open: (body) => (body.replace ? { readable: true, draft: {} } : refused(409, "draft_has_answers")) } };
  const file = flow(both);
  const page = await file.show();
  assert.equal(page.props.title, "Which one should we use?");
  assert.deepEqual(page.props.answers.map(({ label }) => label), ["Use my file", "Keep what I typed"]);
  assert.deepEqual(file.world.told, []);
  assert.equal(name(await file.press("Use my file")), "CheckDetails");
  assert.deepEqual(file.asked("open"), [OPEN, { resume_version_id: "v1", replace: true, __suppressSuccessFeedback: true }]);

  const typed = flow(both);
  await typed.show();
  assert.equal(name(await typed.press("Keep what I typed")), "CheckDetails");
  assert.deepEqual([typed.asked("keep").length, typed.asked("open").length, typed.world.told], [1, 1, ["onOpened"]]);

  const away = flow({ answers: { ...both.answers, keep: LOST } });
  await away.show();
  assert.equal((await away.press("Keep what I typed")).props.title, "Which one should we use?");
  assert.deepEqual(away.world.toasts, ["Your answer could not be saved. Check your connection and try again."]);
});

test("a file we cannot sort can be used as it is, which is the approval", async () => {
  const { show, press, world, asked } = flow({ answers: { open: { readable: false, draft: null } } });
  const page = await show();
  assert.equal(page.props.title, "Your file is saved");
  assert.deepEqual(page.props.answers.map(({ label }) => label), ["Use my file as it is", "Build one instead", "Choose another file"]);
  assert.deepEqual(world.told, [], "the draft does not hold it");
  await press("Use my file as it is");
  assert.deepEqual(asked("approve"), [{ resume_version_id: "v1", __suppressSuccessFeedback: true }]);
  assert.deepEqual(world.told, [["onApproved", ONBOARDING]]);
});

test("or they build one instead, from the first screen", async () => {
  const { show, press, asked } = flow({ answers: { open: { readable: false, draft: null } }, draft: { content: {}, quick_step: null, updated_at: "r1", out_of_date: true } });
  await show();
  assert.equal(name(await press("Build one instead")), "AboutStep");
  assert.equal(asked("keep").length, 1, "the file is not what opens next time");
  assert.deepEqual(asked("update"), [{ quick_step: 1 }]);
});

test("a resume that will not open is said so, and tried again", async () => {
  const { show, press, world } = flow({ answers: { open: LOST } });
  assert.equal((await show()).props.title, "Your resume could not be opened");
  world.answers = {};
  assert.equal(name(await press("Try again")), "CheckDetails");
});

test("a draft with no file to open shows the page it belongs to", async () => {
  const at = async (draft, state = ONBOARDING) => { const page = await flow({ props: { versionId: undefined, state }, draft: { updated_at: "r1", ...draft } }).show(); return page.props.title ?? name(page); };
  assert.equal(await at({ content: FULL, quick_step: 4 }), "StudyStep");
  assert.equal(await at({ content: FULL, quick_step: null }), "CheckDetails");
  assert.equal(await at({ content: {}, quick_step: null }), "AboutStep");
  assert.equal(await at({ content: {}, quick_step: null }, { ...ONBOARDING, resume_state: "SAVED" }), "Your file is your resume, as it is");
});

test("the five screens: each is saved with where they are, and Back goes one back", async () => {
  const { show, world, asked } = flow({ props: { start: "quick", versionId: undefined }, draft: { content: {}, quick_step: null, updated_at: "r1" } });
  let page = await show();
  assert.equal(name(page), "AboutStep");
  assert.deepEqual(asked("open"), [], "typing one never opens a file");
  page.props.patch({ full_name: "Meena" });
  assert.deepEqual(asked("update").at(-1), { content: { full_name: "Meena" }, quick_step: 1 });
  page.props.onNext();
  assert.equal(name(page = await show()), "CareerStep");
  world.browserBack();
  assert.equal(name(page = await show()), "AboutStep");
  page.props.onBack();
  assert.deepEqual(world.told, ["onBack"]);
});

test("their work status goes with the rest of the profile, and the draft catches up", async () => {
  const { show, world, asked } = flow({ props: { start: "quick", versionId: undefined }, draft: { content: {}, quick_step: 2, updated_at: "r1" } });
  const page = await show();
  assert.equal(page.props.saved, "FRESHER");
  assert.equal(await page.props.onSave("EXPERIENCED"), true);
  assert.deepEqual(asked("saveProfile"), [{ details: { work_status: "EXPERIENCED", phone: "9" }, resume_version_id: null, complete: false }]);
  assert.deepEqual(world.calls.slice(-4).map(([call]) => call), ["flush", "profile", "saveProfile", "reread"]);
  world.answers = { saveProfile: LOST };
  assert.equal(await (await show()).props.onSave("FRESHER"), false);
  assert.deepEqual(world.toasts, ["Your answer could not be saved. Check your connection and try again."]);
});

test("the last screen finishes the draft and shows it to be checked: nothing is approved yet", async () => {
  const { show, world, asked } = flow({ props: { start: "quick", versionId: undefined }, draft: { content: FULL, quick_step: 5, updated_at: "r1" } });
  let page = await show();
  world.unsaved = LOST;
  page.props.onNext();
  assert.equal(name(page = await show()), "SkillsStep", "a draft that was not saved is not finished");
  assert.equal(world.draft.quick_step, 5);
  assert.deepEqual([world.toasts, world.told], [["Your resume could not be saved. Check your connection and try again."], []]);
  world.unsaved = null;
  page.props.onNext();
  page = await show();
  assert.equal(name(page), "CheckDetails");
  assert.equal(page.props.source, "typed");
  assert.equal(world.draft.quick_step, null);
  assert.deepEqual([world.told, asked("approve")], [["onBuilt"], []]);
  assert.deepEqual(world.parts, ["quick", "check"], "the path beside it moves on with them");
});

test("a file used as it is has nothing to check: Go on asks where they are", async () => {
  const as = { props: { versionId: undefined, state: { ...ONBOARDING, resume_state: "SAVED" } }, draft: { content: {}, quick_step: null, updated_at: "r1" } };
  const { show, press, world } = flow({ ...as, answers: { state: LOST } });
  await show();
  await press("Go on");
  assert.deepEqual([world.toasts, world.told], [["We could not go on. Check your connection and try again."], []]);
  world.answers = {};
  await press("Go on");
  assert.deepEqual(world.told, [["onApproved", ONBOARDING]]);
});

test("changed somewhere else, not loaded and not saved are each said, with a way on", async () => {
  const quick = { start: "quick", versionId: undefined };
  const elsewhere = flow({ props: quick, builder: { changedElsewhere: true } });
  assert.equal((await elsewhere.show()).props.title, "Your answers changed somewhere else");
  await elsewhere.press("Open the newer one");
  assert.equal(elsewhere.asked("openNewer").length, 1);

  const away = flow({ props: quick, answers: { profile: LOST } });
  assert.equal((await away.show()).props.title, "Your answers could not be loaded");
  away.world.answers = {};
  assert.notEqual((await away.press("Try again")).props.title, "Your answers could not be loaded");

  const kept = flow({ props: quick, builder: { recovery: { content: FULL } } });
  const page = await kept.show();
  assert.equal(page.props.title, "Some answers were not saved");
  assert.match(page.props.words, /in this browser/);
  assert.deepEqual(kept.asked("update"), [], "nothing is written over them before they choose");
  await kept.press("Use them");
  await kept.press("Leave them out");
  assert.deepEqual(kept.world.calls.map(([call]) => call).filter((call) => ["restore", "dismiss"].includes(call)), ["restore", "dismiss"]);
});
