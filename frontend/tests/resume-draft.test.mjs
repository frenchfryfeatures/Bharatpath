// What a student types into their resume draft reaches the server once, in
// order, and is never lost: a lost connection, a closed tab, another phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hook, settled } from "./support/hook.mjs";
import { RESUME } from "./support/career.mjs";

const RECORDS = { experience_years: 3, experience_months: 0, jobs: [], education: [] };
const COPY = "bharatpath:student-resume-draft:v1:";
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ELSEWHERE = { status: 409, data: { code: "draft_changed", title: "A draft was saved elsewhere. Reopen the builder." } };

/** A page with the draft on it, a server, and this browser's storage. */
async function page(t, { person = "u1", server = {}, kept = new Map(), online = true, blocked = false } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = { template_key: "classic", content: RESUME, style: { font: null, accent: null, show_photo: false }, saved: true, updated_at: "r1", profile_revision: "p1", quick_step: 2, records: RECORDS, ...server };
  for (const key of Object.keys(saved)) if (saved[key] === undefined) delete saved[key];
  const world = { saved, puts: [], gets: 0, toasts: [], kept, online, hold: null, refuse: null, revision: 1 };
  const answer = (work) => ({ unwrap: async () => { if (!world.online) throw LOST; return work(); } });
  const endpoints = {
    getBuilderDraft: { initiate: () => answer(() => { world.gets++; return structuredClone(world.saved); }) },
    saveBuilderDraft: { initiate: (body) => answer(async () => {
      world.puts.push(structuredClone(body));
      if (world.hold) await world.hold;
      if (world.refuse) throw world.refuse;
      const draft = Object.fromEntries(Object.entries(structuredClone(body)).filter(([key]) => !key.startsWith("expected_") && !key.startsWith("__")));
      return world.saved = { ...world.saved, ...draft, saved: true, updated_at: `r${++world.revision}` };
    }) },
  };
  const at = {};
  const listen = { addEventListener: (name, run) => { at[name] = run; }, removeEventListener: (name) => { delete at[name]; } };
  const store = { getItem: (key) => kept.get(key) ?? null, setItem(key, value) { if (blocked) throw new Error("full"); kept.set(key, value); }, removeItem: (key) => { kept.delete(key); } };
  const localStorage = new Proxy(store, { ownKeys: () => [...kept.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  const view = { state: "visible" };
  const dispatch = (action) => action;
  const run = hook((load) => load("features/student/onboarding/use-resume-draft.ts").useResumeDraft, {
    "@/store/hooks": { useAppDispatch: () => dispatch, useAppSelector: (pick) => pick({ auth: { user: person ? { id: person } : null } }) },
    "@/store/student/resume-builder.api": { readBuilderDraft: () => endpoints.getBuilderDraft.initiate().unwrap(), studentResumeBuilderApi: { endpoints } },
    "@/lib/feedback/success-feedback": { showErrorFeedback: (words) => world.toasts.push(words) },
  }, { window: { ...listen, localStorage }, document: { ...listen, get visibilityState() { return view.state; } } });
  const draw = () => run.render();
  draw();
  await settled();
  return Object.assign(world, {
    draw, run, at, view,
    type: (words) => draw().update({ content: { ...draw().getLatest().content, summary: words } }),
    pause: async (ms = 700) => { t.mock.timers.tick(ms); await settled(); },
  });
}

test("two quick changes are one save, and the next one names the revision that save answered with", async (t) => {
  const page1 = await page(t);
  page1.type("One");
  await page1.pause(300);
  page1.type("One two");
  await page1.pause(699);
  assert.equal(page1.puts.length, 0, "still typing");
  await page1.pause(1);
  assert.deepEqual(page1.puts.map((put) => [put.content.summary, put.expected_updated_at]), [["One two", "r1"]]);
  assert.equal(page1.puts[0].__suppressSuccessFeedback, true, "no message for each save");
  assert.equal(page1.draw().status, "saved");
  page1.type("Three");
  await page1.pause();
  assert.equal(page1.puts[1].expected_updated_at, "r2");
  assert.equal(page1.draw().revision, "r3");
  await page1.pause(1600);
  assert.equal(page1.draw().status, "idle");
  assert.equal(page1.gets, 1, "what they type is never read back");
});

test("typing during a save stays on the page and goes next", async (t) => {
  const page1 = await page(t);
  let release;
  page1.hold = new Promise((done) => { release = done; });
  page1.type("One");
  await page1.pause();
  page1.type("One two");
  release();
  page1.hold = null;
  await settled();
  assert.equal(page1.draw().draft.content.summary, "One two");
  assert.deepEqual(page1.puts.map((put) => [put.content.summary, put.expected_updated_at]), [["One", "r1"], ["One two", "r2"]]);
  assert.equal(page1.kept.size, 0);
});

test("a server that never spoke of salaries or screens is sent neither", async (t) => {
  const old = await page(t, { server: { records: undefined, quick_step: undefined } });
  old.type("One");
  await old.pause();
  assert.ok(!("records" in old.puts[0]) && !("quick_step" in old.puts[0]));
});
test("the salaries and the end of the quick screens are sent where the server knows them", async (t) => {
  const page1 = await page(t);
  page1.draw().update({ quick_step: null });
  await page1.pause();
  assert.equal(page1.puts[0].quick_step, null);
  assert.deepEqual(page1.puts[0].records, RECORDS);
});

test("once another phone saved, nothing more is sent until that is opened", async (t) => {
  const page1 = await page(t);
  page1.refuse = ELSEWHERE;
  page1.type("One");
  await page1.pause();
  assert.equal(page1.draw().changedElsewhere, true);
  assert.deepEqual(page1.toasts, [], "the page says it");
  page1.type("Two");
  await page1.pause();
  await assert.rejects(page1.draw().flush(), (error) => error === ELSEWHERE);
  assert.equal(page1.puts.length, 1);
  page1.refuse = null;
  page1.saved = { ...page1.saved, content: { ...RESUME, summary: "From the phone" }, updated_at: "r9" };
  await page1.draw().openNewer();
  const now = page1.draw();
  assert.deepEqual([now.draft.content.summary, now.changedElsewhere, now.recovery, now.revision, page1.kept.size], ["From the phone", false, null, "r9", 0]);
  page1.type("Three");
  await page1.pause();
  assert.equal(page1.puts[1].expected_updated_at, "r9");
});

test("a lost connection is said once, the words are kept, and a later save takes the copy away", async (t) => {
  const page1 = await page(t);
  page1.online = false;
  page1.type("One");
  await page1.pause();
  page1.type("Two");
  await page1.pause();
  assert.deepEqual(page1.toasts, ["Your changes could not be saved. They are kept in this browser. Check your connection and retry."]);
  assert.equal(page1.draw().status, "error");
  assert.equal(JSON.parse(page1.kept.get(`${COPY}u1`)).content.summary, "Two");
  page1.online = true;
  await page1.draw().flush();
  assert.equal(page1.kept.size, 0);
  assert.equal(page1.saved.content.summary, "Two");
});
test("a browser that keeps nothing is never said to have kept it", async (t) => {
  const page1 = await page(t, { blocked: true });
  page1.online = false;
  page1.type("One");
  await page1.pause();
  assert.deepEqual(page1.toasts, ["Your changes could not be saved. Check your connection and retry."]);
});

test("what an earlier visit could not save is offered, and put back only when asked", async (t) => {
  const copy = JSON.stringify({ template_key: "classic", content: { ...RESUME, summary: "Typed on the train" }, style: { font: null, accent: null, show_photo: false }, records: RECORDS });
  const page1 = await page(t, { kept: new Map([[`${COPY}u1`, copy]]) });
  assert.equal(page1.draw().draft.content.summary, RESUME.summary);
  assert.equal(page1.draw().recovery.content.summary, "Typed on the train");
  const before = page1.draw().round;
  page1.draw().restore();
  assert.deepEqual([page1.draw().draft.content.summary, page1.draw().recovery, page1.draw().round], ["Typed on the train", null, before + 1]);
  await page1.pause();
  assert.equal(page1.puts[0].content.summary, "Typed on the train");
});
test("another person's copy is never offered, and is deleted", async (t) => {
  const page1 = await page(t, { kept: new Map([[`${COPY}someone-else`, JSON.stringify({ template_key: "classic", content: { ...RESUME, summary: "Not yours" } })]]) });
  assert.equal(page1.draw().recovery, null);
  assert.equal(page1.kept.size, 0);
});
test("a copy that says nothing new, or cannot be read, is not offered", async (t) => {
  const page1 = await page(t, { kept: new Map([[`${COPY}u1`, "{broken"]]) });
  assert.equal(page1.draw().recovery, null);
  const same = JSON.stringify({ template_key: "classic", content: { ...RESUME, projects: [...RESUME.projects, {}] }, style: { font: null, accent: null, show_photo: false }, records: RECORDS });
  t.mock.timers.reset();
  assert.equal((await page(t, { kept: new Map([[`${COPY}u1`, same]]) })).draw().recovery, null, "an empty project says nothing");
});

test("a salary, or an entry left empty, does not change the resume", async (t) => {
  const page1 = await page(t);
  page1.draw().update({ records: { ...RECORDS, experience_years: 5 }, content: { ...RESUME, projects: [...RESUME.projects, {}] } });
  assert.equal(page1.draw().hasChanges(), false);
  page1.type("One");
  assert.equal(page1.draw().hasChanges(), true);
});

test("leaving saves what was typed, and only then", async (t) => {
  const untouched = await page(t, { server: { saved: false, updated_at: null } });
  untouched.at.pagehide();
  untouched.run.leave();
  await settled();
  assert.equal(untouched.puts.length, 0, "looking at a draft does not make one");

  t.mock.timers.reset();
  const page1 = await page(t);
  const asked = () => { let stopped = false; page1.at.beforeunload({ preventDefault() { stopped = true; } }); return stopped; };
  assert.equal(asked(), false);
  page1.type("One");
  assert.equal(asked(), true);
  page1.view.state = "hidden";
  page1.at.visibilitychange();
  await settled();
  assert.deepEqual([page1.puts.length, asked()], [1, false]);
  page1.type("Two");
  page1.run.leave();
  await settled();
  assert.equal(page1.puts[1].content.summary, "Two");
  assert.equal(page1.kept.size, 0);
});

test("a draft that cannot be read says so, and one on the page stays when a second read fails", async (t) => {
  const none = await page(t, { online: false });
  assert.deepEqual([none.draw().failed, none.draw().loading, none.draw().draft], [true, false, null]);
  none.online = true;
  await none.draw().load();
  assert.deepEqual([none.draw().failed, none.draw().draft.content.full_name], [false, RESUME.full_name]);
  none.type("One");
  none.online = false;
  await none.draw().load();
  assert.deepEqual([none.draw().failed, none.draw().draft.content.summary], [true, "One"]);
  none.online = true;
  await none.pause();
  assert.equal(none.puts[0].content.summary, "One", "and is still saved");
});

test("a profile save moves the draft's revision on, and nothing they typed changes", async (t) => {
  const page1 = await page(t);
  page1.type("One");
  page1.saved = { ...page1.saved, updated_at: "r7" };
  await page1.draw().reread();
  assert.equal(page1.draw().draft.content.summary, "One");
  await page1.pause();
  assert.equal(page1.puts[0].expected_updated_at, "r7");
});

test("a phone number the server hid is never sent back as one", async (t) => {
  const page1 = await page(t, { server: { content: { ...RESUME, contacts: { ...RESUME.contacts, phone: "+91 98XXXXXX10" } } } });
  assert.equal(page1.draw().draft.content.contacts.phone, "");
});

test("why a save failed stays on the page until one works", async (t) => {
  const page1 = await page(t);
  page1.refuse = { status: 422, data: { code: "resume_builder_personal_detail", params: { fields: ["interests[0]"] } } };
  page1.type("One");
  await page1.pause();
  assert.match(page1.draw().problem, /marital status/);
  await page1.pause(5000);
  assert.match(page1.draw().problem, /marital status/);
  page1.refuse = null;
  page1.type("Two");
  await page1.pause();
  assert.equal(page1.draw().problem, "");
});

test("discarding puts back and saves the draft as it was opened, a salary included", async (t) => {
  const page1 = await page(t);
  assert.equal(page1.draw().hasUnsaved(), false);
  page1.draw().update({ records: { ...RECORDS, experience_years: 9 } });
  assert.deepEqual([page1.draw().hasUnsaved(), page1.draw().hasChanges()], [true, false], "worth asking about, though the resume is the same");
  page1.type("One");
  await page1.pause();
  const { round } = page1.draw();
  await page1.draw().discardChanges();
  const now = page1.draw();
  assert.deepEqual([page1.saved.content.summary, page1.saved.records, now.hasUnsaved(), now.round], [RESUME.summary, RECORDS, false, round + 1]);
  page1.type("Two");
  await page1.pause();
  page1.refuse = ELSEWHERE;
  await assert.rejects(page1.draw().discardChanges());
});
