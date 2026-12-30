// The resume builder as a student meets it: what it saves, what it sends, what
// it asks before leaving, and where each part of the resume is edited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodes, words } from "./support/component.mjs";
import { boxes, given } from "./support/career-boxes.mjs";
import { RESUME } from "./support/career.mjs";
import { hook, settled } from "./support/hook.mjs";
import { html, loader } from "./support/html.mjs";

const STEP = "features/student/onboarding/components/resume-builder-step.tsx";
const { NEW_JOB } = loader()("lib/career/careerRecords.ts");
const RECORDS = {
  experience_years: 3, experience_months: 0,
  jobs: RESUME.experience.map(({ job_title, company, start_date }, i) => ({ ...NEW_JOB, job_title, company_name: company, employment_start: start_date, annual_salary: i ? null : 654321, industry: "Groceries" })), education: [],
};
const TEMPLATES = [
  { key: "classic", name: "Classic", description: "One clear column.", columns: 1, supports_photo: false, font: "Lora", accent: "navy" },
  { key: "sidebar", name: "Sidebar", description: "Two columns.", columns: 2, supports_photo: true, font: "Inter", accent: "teal" },
];
const DRAFT = {
  template_key: "classic", content: RESUME, style: { font: null, accent: null, show_photo: false }, saved: true, updated_at: "r1", profile_revision: "p1",
  photo_available: false, out_of_date: false, draft_conflicts: [], records: RECORDS,
};
const ELSEWHERE = { status: 409, data: { code: "draft_changed", title: "A draft was saved elsewhere. Reopen the builder." } };
const REFUSED = { status: 422, data: { code: "resume_builder_personal_detail", params: { fields: ["interests[0]"] } } };

/** The builder with a server, run by hand. `sent` is every call in the order it was made. */
async function open(t, { draft = {}, props = {}, answers = {}, wide = false } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const world = { sent: [], toasts: [], left: [], saved: structuredClone({ ...DRAFT, ...draft }), revision: 1, answers, guard: null };
  const call = (name, work = () => ({})) => async (body) => {
    world.sent.push([name, structuredClone(body)]);
    const said = world.answers[name]?.(body);
    if (said?.status) throw said;
    return said ?? work(body);
  };
  const next = (values) => (world.saved = { ...world.saved, ...values, updated_at: `r${++world.revision}` });
  const save = call("save", (body) => next(Object.fromEntries(Object.entries(structuredClone(body)).filter(([key]) => !/^(expected_|__)/.test(key)))));
  const endpoints = {
    getBuilderDraft: { initiate: () => ({ unwrap: async () => structuredClone(world.saved) }) },
    saveBuilderDraft: { initiate: (body) => ({ unwrap: () => save(body) }) },
  };
  const states = {};
  const mutation = (name, work) => () => {
    states[name] ??= { isLoading: false, isError: false };
    return [(body) => ({ unwrap: async () => {
      try { const said = await call(name, work)(body); states[name] = { isLoading: false, isError: false }; return said; }
      catch (error) { states[name] = { isLoading: false, isError: true, error }; throw error; }
    } }), states[name]];
  };
  const dispatch = (action) => action;
  const memory = new Map();
  const element = { click() {}, remove() {} };
  const listen = { addEventListener() {}, removeEventListener() {} };
  const run = hook((load) => load(STEP).ResumeBuilderStep, {
    ...given(),
    "@/store/hooks": { useAppDispatch: () => dispatch, useAppSelector: (pick) => pick({ auth: { user: { id: "u1" } } }) },
    "@/store/student/resume-builder.api": { readBuilderDraft: () => endpoints.getBuilderDraft.initiate().unwrap(), studentResumeBuilderApi: { endpoints } },
    "@/store/student": {
      ...given()["@/store/student"], useGetBuilderTemplatesQuery: () => ({ data: { templates: TEMPLATES, fonts: [], accents: [] } }),
      usePreviewBuilderMutation: mutation("preview", () => ({ mime: "image/png", pages: ["page"] })), useDownloadBuilderMutation: mutation("download", () => ({ url: "blob:x", filename: "Meena.pdf" })),
      usePushBuilderMutation: mutation("push", () => ({ resume_version_id: "v2" })), useResetBuilderDraftMutation: mutation("reset", ({ source }) => next({ content: { ...RESUME, headline: `From ${source}` }, out_of_date: false })),
      useKeepBuilderDraftMutation: mutation("keep"),
    },
    "@/store/api/profile-image-api": { useGetProfileImageQuery: () => ({}) },
    "@/components/profile-image/profile-photo-card": { ProfilePhotoCard: () => null },
    "@/lib/feedback/success-feedback": { showErrorFeedback: (said) => world.toasts.push(said), showSuccessFeedback: (said) => world.toasts.push(said) },
    "@/hooks/use-leave-guard": { useLeaveGuard: (active, { onLeave }) => (world.guard = {
      active, asked: Boolean(world.guard?.asked), ask() { world.guard.asked = true; }, stay() { world.guard.asked = false; }, go() { world.guard.asked = false; onLeave(); },
    }) },
  }, {
    CSS: { escape: (key) => key },
    window: { ...listen, matchMedia: () => ({ matches: wide }), setTimeout: (...args) => setTimeout(...args), clearTimeout: (...args) => clearTimeout(...args),
      localStorage: { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: (key) => memory.delete(key) } },
    document: { ...listen, visibilityState: "visible", getElementById: () => ({ querySelector: () => null }), createElement: () => element, body: { append() {} } },
  });
  const all = { compareWith: { content: RESUME, source: "BUILDER" }, ...props };
  world.draw = () => nodes(run.render({ onBack: () => world.left.push("back"), onSubmitted: (result) => { world.left.push(result.resume_version_id); }, ...all }));
  world.find = (type, match = {}) => world.draw().find((node) => (node.type === type || node.type?.name === type) && Object.entries(match).every(([key, value]) => node.props[key] === value));
  world.words = () => words(world.draw());
  world.wait = async (ms = 0) => { t.mock.timers.tick(ms); await settled(); world.draw(); };
  /** The button called this, by its words or its name. */
  world.press = async (name) => {
    const button = world.draw().find((node) => node.props.onClick && (node.props["aria-label"] === name || words(node).trim() === name));
    assert.ok(button, `no ${name}`);
    button.props.onClick();
    await world.wait();
  };
  world.answer = async (notice, name) => {
    const action = world.draw().filter((node) => node.type?.name === "Notice").flatMap((node) => node.props.actions).find(([label]) => label === name);
    assert.ok(action, `no ${name} under ${notice}`);
    action[1]();
    await world.wait();
  };
  world.edit = (values, records) => { world.find("BasicsBoxes").props.patch(values, records); world.draw(); };
  world.names = () => world.sent.map(([name]) => name);
  world.step = () => world.find("SlidingTabs")?.props.selected;
  world.confirm = (title) => world.find("ConfirmModal", { title });
  world.draw();
  await world.wait();
  await world.wait();
  return world;
}

test("it starts with the templates, and goes through five steps saving each", async (t) => {
  const page = await open(t);
  assert.ok(page.find("TemplatePage") && !page.step());
  await page.press("Continue");
  assert.equal(page.step(), "basics");
  page.edit({ headline: "Sales lead" });
  for (const step of ["work", "education", "skills", "more"]) {
    await page.press("Next Step");
    assert.equal(page.step(), step);
  }
  assert.deepEqual(page.names(), ["save"], "what is typed is saved, and an unchanged step is not");
  await page.press("Save resume");
  assert.deepEqual(page.sent.at(-1), ["push", { resolution: undefined, expected_updated_at: "r2" }]);
  assert.deepEqual(page.left, ["v2"]);
});

test("a link to one section opens the step it is in", async (t) => {
  const places = { about: "basics", contacts: "basics", experience: "work", projects: "work", education: "education", skills: "skills", certifications: "more", languages: "more", "achievements-and-interests": "more", "other-sections": "more" };
  for (const [focusSection, step] of Object.entries(places)) {
    const page = await open(t, { props: { focusSection } });
    assert.equal(page.step(), step, focusSection);
    t.mock.timers.reset();
  }
  const page = await open(t, { props: { focusSection: "languages" } });
  assert.deepEqual(page.find("MoreSections").props.openAt, { section: "languages" });
});

test("salary and the like are saved beside the resume, and never drawn on it", async (t) => {
  const page = await open(t, { wide: true });
  const salary = structuredClone(RECORDS);
  salary.jobs[0].annual_salary = 987654;
  page.edit({}, salary);
  await page.wait(1000);
  const [, saved] = page.sent.find(([name]) => name === "save");
  assert.equal(saved.records.jobs[0].annual_salary, 987654);
  assert.doesNotMatch(JSON.stringify(saved.content), /987654|annual_salary|notice_period/);
  const drawn = page.sent.filter(([name]) => name === "preview");
  assert.ok(drawn.length);
  for (const [, body] of drawn) {
    assert.deepEqual(Object.keys(body).sort(), ["__suppressSuccessFeedback", "content", "style", "template_key"]);
    assert.doesNotMatch(JSON.stringify(body), /654321|987654|annual_salary|notice_period|industry|Groceries/);
  }
});

test("the resume beside the boxes is drawn again once they stop typing, and only where it is seen", async (t) => {
  const page = await open(t, { wide: true });
  const drawn = () => page.names().filter((name) => name === "preview").length;
  assert.equal(drawn(), 1);
  page.edit({ headline: "Sales" });
  await page.wait(500);
  page.edit({ headline: "Sales lead" });
  await page.wait(899);
  assert.equal(drawn(), 1);
  await page.wait(1);
  assert.equal(drawn(), 2);
  assert.equal(page.sent.filter(([name]) => name === "preview").at(-1)[1].content.headline, "Sales lead");
  t.mock.timers.reset();
  const phone = await open(t);
  await phone.wait(2000);
  assert.deepEqual(phone.names(), []);
  await phone.press("Preview resume");
  await phone.wait();
  assert.deepEqual(phone.names(), ["preview"]);
});

test("a preview the server refuses says why, and can be tried again", async (t) => {
  const page = await open(t, { wide: true, answers: { preview: () => REFUSED } });
  assert.match(page.words(), /marital status/);
  page.answers = {};
  await page.press("Retry");
  assert.doesNotMatch(page.words(), /marital status/);
});

test("a detail that cannot be saved says which, and not that the connection failed", async (t) => {
  const page = await open(t, { answers: { save: () => REFUSED } });
  page.edit({ interests: ["Married"] });
  await page.wait(700);
  assert.match(page.words(), /marital status/);
  assert.doesNotMatch(page.words(), /connection/);
  page.answers = {};
  await page.press("Save failed. Click to retry");
  assert.doesNotMatch(page.words(), /marital status/);
  assert.equal(page.saved.content.interests[0], "Married");
});

test("a draft saved on another device takes the place of the page, and opens on one press", async (t) => {
  const page = await open(t, { answers: { save: () => ELSEWHERE } });
  page.edit({ headline: "Typed here" });
  await page.wait(700);
  assert.match(page.words(), /Your answers changed on another device/);
  assert.match(page.words(), /What you typed here since then is not kept\./);
  page.saved = { ...page.saved, updated_at: "r9", content: { ...RESUME, headline: "From the phone" } };
  await page.press("Open the newer one");
  assert.equal(page.find("BasicsBoxes").props.content.headline, "From the phone");
  t.mock.timers.reset();
  const pushed = await open(t, { props: { focusSection: "languages" }, answers: { push: () => ELSEWHERE } });
  await pushed.press("Save resume");
  assert.match(pushed.words(), /Your answers changed on another device/);
  assert.deepEqual(pushed.left, []);
});

test("syncing with the profile asks first, and says so once it is done", async (t) => {
  const page = await open(t);
  await page.press("Sync with your profile");
  assert.deepEqual(page.names(), []);
  const ask = page.confirm("Sync with your profile?");
  assert.deepEqual([ask.props.open, ask.props.cancelLabel, ask.props.confirmLabel], [true, "Keep my draft", "Sync now"]);
  ask.props.onConfirm();
  await page.wait();
  assert.deepEqual(page.sent, [["reset", { source: "PROFILE", __suppressSuccessFeedback: true }]]);
  assert.equal(page.find("BasicsBoxes").props.content.headline, "From PROFILE");
  assert.deepEqual(page.toasts, ["Synced with your profile."]);
});

test("a newer resume can fill the draft again, or the draft is kept", async (t) => {
  const page = await open(t, { draft: { out_of_date: true } });
  assert.match(page.words(), /This draft was not filled from it\./);
  await page.answer("newer", "Refill");
  assert.deepEqual(page.sent, [["reset", { source: "RESUME", __suppressSuccessFeedback: true }]]);
  assert.deepEqual(page.toasts, ["Filled in from your new resume."]);
  t.mock.timers.reset();
  const kept = await open(t, { draft: { out_of_date: true } });
  await kept.answer("newer", "Keep my draft");
  assert.deepEqual(kept.names(), ["keep"]);
  assert.doesNotMatch(kept.words(), /not filled from it/);
});

test("a download is of what they just typed", async (t) => {
  const page = await open(t);
  page.edit({ headline: "Sales lead" });
  await page.press("Download resume PDF");
  assert.deepEqual(page.names(), ["save", "download"]);
});

test("leaving with changes asks: save them, discard them or stay", async (t) => {
  const calm = await open(t);
  await calm.press("Cancel and leave the resume builder");
  assert.deepEqual([calm.left, calm.guard.active], [["back"], false], "nothing changed, nothing to ask");
  t.mock.timers.reset();

  const page = await open(t);
  page.edit({ headline: "Sales lead" });
  await page.press("Cancel and leave the resume builder");
  assert.deepEqual([page.left, page.guard.active], [[], true]);
  const ask = () => page.confirm("Leave Resume Builder?").props;
  assert.deepEqual([ask().open, ask().confirmLabel, ask().cancelLabel], [true, "Save and exit", "Discard changes"]);
  ask().onClose();
  assert.deepEqual([ask().open, page.left], [false, []]);
  await page.press("Cancel and leave the resume builder");
  ask().onCancel();
  await page.wait();
  assert.equal(page.saved.content.headline, RESUME.headline, "the draft is as they found it");
  assert.deepEqual(page.left, ["back"]);
});

test("changes that cannot be saved are not lost by leaving", async (t) => {
  const page = await open(t, { answers: { save: () => ({ status: "FETCH_ERROR" }) } });
  page.edit({ headline: "Sales lead" });
  await page.press("Back");
  const ask = () => page.confirm("Leave Resume Builder?").props;
  assert.match(ask().description, /could not be saved\. Retry before leaving/);
  assert.deepEqual([ask().open, ask().confirmLabel, ask().cancelLabel, page.left], [true, "Retry", "Leave without saving", []]);
  page.answers = {};
  ask().onConfirm();
  await page.wait();
  assert.equal(page.saved.content.headline, "Sales lead");
  assert.deepEqual(page.left, ["back"]);
});

test("sections changed in two places are chosen between before anything is sent", async (t) => {
  const page = await open(t, { props: { focusSection: "languages" }, draft: { draft_conflicts: ["skills"] } });
  assert.match(page.words(), /Both versions changed in\s+skills/);
  await page.press("Save resume");
  assert.deepEqual([page.names(), page.toasts], [[], ["Choose the profile or draft for the conflicting sections first."]]);
  await page.answer("both", "Use draft");
  await page.press("Save resume");
  assert.equal(page.sent.at(-1)[1].resolution, "draft");
});

test("details hidden by an older builder can be shown again, in the order they were in", async (t) => {
  const page = await open(t, { draft: { style: { ...DRAFT.style, hidden_sections: ["skills"], hidden_projects: ["Shop billing app"], section_order: ["skills", "summary"] } } });
  assert.match(page.words(), /Some details are hidden on this resume\./);
  await page.answer("hidden", "Show them");
  assert.doesNotMatch(page.words(), /are hidden/);
  const { style } = page.find("TemplatePage").props.draft;
  assert.deepEqual([style.hidden_sections, style.hidden_projects, style.section_order], [[], [], ["skills", "summary"]]);
});

test("a project renamed while it is hidden stays hidden", async (t) => {
  const page = await open(t, { draft: { style: { ...DRAFT.style, hidden_projects: ["Shop billing app"] } } });
  page.edit({ projects: [{ ...RESUME.projects[0], name: "Billing app" }] });
  assert.deepEqual(page.find("TemplatePage").props.draft.style.hidden_projects, ["Billing app"]);
});

test("a step with a mistake is not left, and saving opens the step that has one", async (t) => {
  const page = await open(t, { props: { focusSection: "about" } });
  page.edit({ full_name: " " });
  await page.press("Next Step");
  assert.deepEqual([page.step(), page.toasts], ["basics", ["Enter your full name."]]);
  assert.equal(page.find("BasicsBoxes").props.errors.full_name, "Enter your full name.");
  page.find("SlidingTabs").props.onChange("more");
  await page.press("Save resume");
  assert.equal(page.step(), "basics");
  assert.ok(!page.names().includes("push"));
});

const { validateReviewedResume: check, issuesInWords } = loader(given())("features/student/onboarding/components/resume-review-validation.ts");
const said = (changes) => check({ ...RESUME, ...changes }).map(({ message }) => message);
test("only what is missing or half said stops a resume", () => {
  assert.deepEqual(said({}), []);
  const nothing = { experience: [], education: [], projects: [], skills: [] };
  assert.deepEqual(said({ ...nothing, projects: RESUME.projects }), [], "a project alone is enough");
  assert.deepEqual(said(nothing), ["Add a job, an internship, a project, a course or a skill first."]);
  assert.deepEqual(said({ ...nothing, experience: [{ ...RESUME.experience[0], job_title: "", company: "", start_date: "", is_current: false, highlights: [], skills_used: [] }] }).length, 1, "an empty job is not a job");
  assert.deepEqual(said({ contacts: { ...RESUME.contacts, email: "meena" } }), ["Enter a valid email address."]);
  assert.equal(said({ contacts: { ...RESUME.contacts, phone: "12" } }).length, 1);
  assert.deepEqual(said({ skills: ["a".repeat(301)] }), ["Keep each skill under 300 characters."]);
  assert.match(said({ certifications: [...RESUME.certifications, { name: "", issuer: "ICAI" }] })[0], /^Certification 2: /);
  assert.equal(issuesInWords([1, 2, 3, 4, 5].map((n) => ({ path: [], message: `${n}.` }))), "1. 2. 3. And 2 more to fix.");
});

/* The boxes and the look, drawn for real. */
const real = loader({
  ...given(), "@/store/api/profile-image-api": { useGetProfileImageQuery: () => ({}) }, "@/components/profile-image/profile-photo-card": { ProfilePhotoCard: () => null },
});
const { BasicsBoxes, EntryBoxes, SkillsBoxes } = real("features/student/onboarding/components/resume-builder-boxes.tsx");
const { TemplatePage } = real("features/student/onboarding/components/resume-builder-look.tsx");
const { changeRenderer } = real("features/student/onboarding/components/resume-draft-changes.tsx");
const { draftChanges } = real("lib/resume/draft-changes.ts");
const plain = { content: RESUME, patch() {}, changes: [] };

test("the basics are asked in the app's order, and the links stay closed until asked for", () => {
  const basics = { ...plain, errors: {}, setLinks() {}, linkAt: null };
  const closed = html(BasicsBoxes, { ...basics, links: null });
  assert.deepEqual(boxes(closed), ["full_name", "headline", "email", "phone", "location", "summary"]);
  assert.match(closed, /Show professional &amp; social links/);
  const open = html(BasicsBoxes, { ...basics, links: true });
  assert.deepEqual(boxes(open).slice(6), ["linkedin", "github", "website", "behance", "instagram", "tiktok", "pinterest", "x_twitter", "medium", "dev_to", "stack_overflow"]);
  assert.match(open, /Hide professional &amp; social links/);
});

test("work and education open on the part asked for, with the other step kept", () => {
  const entries = (step, firstKind) => html(EntryBoxes, { ...plain, records: RECORDS, step, firstKind, wrongRef: { current: null } });
  assert.match(entries("work", "job"), /Reliance Retail/);
  assert.match(entries("work", "internship"), /Zomato/);
  assert.match(entries("education"), /Highest qualification/);
  // The other step is there but hidden, so what is half typed in it stays.
  assert.match(entries("education"), /id="builder-work"[^>]*hidden=""/);
});

test("skills are explained, and suggested by name", () => {
  const skills = html(SkillsBoxes, plain);
  assert.match(skills, /Add skills that reflect your experience\. Separate several skills with commas\./);
  assert.match(skills, /Tally/);
});

test("the template page says what each layout is, keeps the order of sections closed, and offers no way to hide one", () => {
  const page = html(TemplatePage, { draft: DRAFT, catalogue: { data: { templates: TEMPLATES, fonts: [], accents: [] } }, changes: [], disabled: false, onChange() {}, onAddPhoto() {}, about: ["Pick a layout."] });
  assert.match(page, /Choose your template/);
  assert.match(page, /One column/);
  assert.match(page, /Two column/);
  assert.match(page, /One clear column\./);
  assert.match(page, /<details(?![^>]*\bopen\b)[^>]*><summary[^>]*>Section order/);
  assert.doesNotMatch(page, /Include|Hidden/);
  assert.match(page, /Add a profile photo/);
});

test("what changed is said under the entry it is about, an internship after two jobs included", () => {
  const content = structuredClone(RESUME);
  content.experience[2].end_date = "2020-07";
  content.skills.push("Excel");
  const changes = draftChanges({ content: RESUME, source: "BUILDER" }, { content, templateKey: "classic", style: DRAFT.style, photoAvailable: false }, TEMPLATES);
  const render = changeRenderer(changes);
  const drawn = (place) => { const node = render(place); return node ? html(() => node) : null; };
  assert.match(drawn({ section: "Experience", index: 2, key: "end_date" }), /2020-06[\s\S]*2020-07/);
  assert.equal(drawn({ section: "Experience", index: 0, key: "end_date" }), null);
  assert.equal(drawn({ section: "Experience", index: 2, key: "job_title" }), null);
  assert.match(html(SkillsBoxes, { ...plain, content, changes }), /Current draft/);
});

test("the pictures of the templates are drawn three at a time, the chosen one first, and each only once", async () => {
  const { pageOf } = real("features/student/onboarding/components/template-preview.tsx");
  const asked = [];
  const draw = (key, first = false) => pageOf(key, "7", first, () => new Promise((answer, refuse) => asked.push({ key, answer: () => answer({ mime: "image/png", pages: [key] }), refuse })));
  const pages = ["a", "b", "c", "d", "e"].map((key) => draw(key));
  const chosen = draw("chosen", true);
  assert.equal(draw("a"), pages[0], "it is not asked for again");
  await settled();
  assert.deepEqual(asked.map(({ key }) => key), ["a", "b", "c"]);
  asked[0].answer();
  assert.equal(await pages[0], "data:image/png;base64,a");
  await settled();
  assert.equal(asked[3].key, "chosen");
  asked[1].refuse(new Error("busy"));
  await assert.rejects(pages[1]);
  assert.notEqual(draw("b"), pages[1], "one that failed can be asked for again");
  for (let i = 2; i < 7; i++) { asked[i].answer(); await settled(); }
  await Promise.all([chosen, ...pages.slice(2)]);
  assert.deepEqual(asked.map(({ key }) => key), ["a", "b", "c", "chosen", "d", "e", "b"]);
});
