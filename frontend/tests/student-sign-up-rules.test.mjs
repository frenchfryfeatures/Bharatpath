// The small rules sign-up and the profile stand on: which page comes next, what
// is missing, what a browser keeps, and how a resume is read back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";

import { component } from "./support/component.mjs";
import { loader } from "./support/html.mjs";
import { LEVELS, RESUME } from "./support/career.mjs";

/** A browser's storage; `refuses` is one that keeps nothing. */
function browser({ refuses = false } = {}) {
  const kept = new Map();
  const no = () => { throw new Error("storage is off"); };
  return {
    kept,
    window: { localStorage: refuses ? { getItem: no, setItem: no, removeItem: no } : {
      getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); }, removeItem: (key) => { kept.delete(key); },
    } },
  };
}

const step = loader()("features/student/onboarding/onboarding-step.ts");

test("the server's answer names one page", () => {
  const at = (next_step, resume_state = "NONE", quick_step = null) => step.stepFor({ next_step, resume_state, quick_step });
  assert.equal(at("RESUME"), "your-resume");
  assert.equal(at("RESUME", "NONE", 3), "quick");
  assert.equal(at("REVIEW", "WAITING", 3), "check-details");
  assert.equal(at("PAYMENT", "SAVED"), "subscribe");
  assert.equal(at("HOME", "WAITING"), "home");
  // A member adding a resume from Home.
  assert.equal(step.resumeStep({ next_step: "HOME", resume_state: "WAITING", quick_step: null }), "check-details");
  assert.equal(step.resumeStep({ next_step: "HOME", resume_state: "NONE", quick_step: null }), "your-resume");
});

test("the pages open before Home exist, and Home, jobs and privacy are not among them", () => {
  for (const page of step.OPEN_BEFORE_HOME) readFileSync(new URL(`../app/(portal)${page}/page.tsx`, import.meta.url));
  for (const page of ["/student", "/student/jobs", "/student/privacy", "/student/score"]) assert.equal(step.OPEN_BEFORE_HOME.includes(page), false, page);
});

test("a lost connection or a busy server says nothing about the person", () => {
  for (const status of ["FETCH_ERROR", "TIMEOUT_ERROR", 0, 408, 429, 500, 503]) assert.equal(step.isTemporaryFailure({ status }), true, status);
  assert.equal(step.isTemporaryFailure({ status: "PARSING_ERROR", originalStatus: 502 }), true);
  for (const error of [{ status: 401 }, { status: 402 }, { status: 404 }, { status: "PARSING_ERROR", originalStatus: 404 }, { name: "AbortError" }, null, undefined]) {
    assert.equal(step.isTemporaryFailure(error), false);
  }
});

test("what was typed on Create account waits for its owner only", () => {
  const { window, kept } = browser();
  const load = () => loader({}, { window })("lib/auth/kept-sign-up.ts");
  load().keepSignUp({ email: " Meena@Example.test ", fullName: "Meena Kulkarni", phone: "9000000001", password: "never" });
  assert.equal([...kept.values()].join().includes("never"), false);
  // Another tab, another spelling.
  assert.deepEqual({ ...load().claimSignUp("MEENA@example.test") }, { email: "meena@example.test", fullName: "Meena Kulkarni", phone: "9000000001" });
  assert.equal(load().claimSignUp("ravi@example.test"), null);
  assert.equal(kept.size, 0);
  assert.equal(load().claimSignUp("meena@example.test"), null);
});

test("signing out deletes what was typed, and keeps that the score was seen", () => {
  const { window, kept } = browser();
  loader({}, { window })("lib/auth/kept-sign-up.ts").keepSignUp({ email: "a@b.test", fullName: "A", phone: "" });
  loader({}, { window })("features/student/onboarding/reveal-mark.ts").setRevealMark("0b2f", "seen");
  const storage = { ...window.localStorage };
  const live = new Proxy(storage, { ownKeys: () => [...kept.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  loader({}, { window: { localStorage: live, sessionStorage: {} }, document: { cookie: "" } })("lib/auth/token.ts").clearBrowserAuthStorage();
  assert.deepEqual([...kept.keys()], ["score-reveal:0b2f"]);
});

test("a browser that keeps nothing still has it until the page goes, and never fails", () => {
  const { window } = browser({ refuses: true });
  const typed = loader({}, { window })("lib/auth/kept-sign-up.ts");
  typed.keepSignUp({ email: "a@b.test", fullName: "A", phone: "1" });
  assert.equal(typed.claimSignUp("a@b.test").fullName, "A");
  typed.clearSignUp();
  assert.equal(typed.claimSignUp("a@b.test"), null);
  const mark = loader({}, { window })("features/student/onboarding/reveal-mark.ts");
  mark.setRevealMark("u", "waiting");
  assert.equal(mark.getRevealMark("u"), null);
});

test("the reveal is remembered for each account", () => {
  const mark = loader({}, browser())("features/student/onboarding/reveal-mark.ts");
  assert.equal(mark.getRevealMark("one"), null);
  mark.setRevealMark("one", "waiting");
  mark.setRevealMark(undefined, "seen");
  assert.equal(mark.getRevealMark("one"), "waiting");
  assert.equal(mark.getRevealMark("two"), null);
  mark.setRevealMark("one", "seen");
  assert.equal(mark.getRevealMark("one"), "seen");
});

// The profile's own rules, without the requests beside them.
const careerApi = component("features/student/profile/career-api.ts", {
  "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } },
}).exports;
const progress = loader({ "@/features/student/profile/career-api": careerApi })("lib/career/profile-progress.ts");
const { fields, cases } = JSON.parse(readFileSync(new URL("../../backend/tests/fixtures/profile_progress.json", import.meta.url), "utf8"));

test("the profile is counted as the server counts it", () => {
  assert.ok(cases.length > 5);
  for (const { why, details, name, percent, missing } of cases) {
    const found = progress.profileProgress(fields, details, name);
    assert.equal(found.percent, percent, why);
    assert.deepEqual(found.missing.map(({ key }) => key).sort(), missing, why);
  }
});

test("a missing answer is named as the form names its box", () => {
  const labels = (details) => Object.fromEntries(progress.profileProgress(fields, details, "").missing.map(({ key, label }) => [key, label]));
  const experienced = labels({ work_status: "EXPERIENCED", currently_employed: "NO" });
  assert.equal(experienced.full_name, "Full name");
  assert.equal(experienced.experience_years, "Total work experience");
  assert.equal(experienced.company_name, "Previous Company");
  assert.equal(labels({ work_status: "EXPERIENCED", currently_employed: "YES" }).company_name, "Current Company");
});

test("a box on the profile has one address", () => {
  const { profileFieldHref } = loader()("lib/career/profile-field-href.ts");
  assert.equal(profileFieldHref("notice_period"), "/student/profile?field=notice_period");
});

const resume = loader()("lib/career/structuredResume.ts");
const EMPTY = { ...RESUME, headline: "", summary: "", experience: [], projects: [], education: [], skills: [], certifications: [], languages: [] };

test("every part of a resume is there, and the empty ones say so", () => {
  const parts = resume.everySection(RESUME, LEVELS);
  assert.deepEqual(parts.map(({ heading }) => heading), ["Basics", "Summary", "Experience", "Internships", "Projects", "Education", "Skills", "Certifications", "Languages", "Achievements", "Interests"]);
  assert.deepEqual(parts.filter(({ filled }) => !filled).map(({ heading }) => heading), ["Achievements", "Interests"]);
  assert.equal(parts.find(({ key }) => key === "internships").group.entries.length, 1);
  assert.deepEqual(resume.everySection(EMPTY).filter(({ filled }) => filled).map(({ key }) => key), ["basics"]);
});

test("a resume's own heading takes the place of the same one when that is empty", () => {
  const own = [{ heading: "Achievements", items: ["Won the state quiz"] }, { heading: "Volunteering", items: ["Taught on Sundays"] }, { heading: "Empty", items: [" "] }];
  const parts = resume.everySection({ ...RESUME, other_sections: own }, LEVELS);
  assert.deepEqual(parts.map(({ heading }) => heading).slice(-3), ["Achievements", "Interests", "Volunteering"]);
  assert.deepEqual(parts.find(({ heading }) => heading === "Achievements").items, ["Won the state quiz"]);
  const both = resume.everySection({ ...RESUME, achievements: ["Best seller"], other_sections: own.slice(0, 1) }, LEVELS);
  assert.equal(both.filter(({ heading }) => heading === "Achievements").length, 2);
});

test("the highest study is read first, with its own level", () => {
  const typed = { ...RESUME, education: [...RESUME.education].reverse() };
  const { group } = resume.everySection(typed, [...LEVELS].reverse()).find(({ key }) => key === "education");
  assert.deepEqual(group.entries.map(({ row, level }) => [row.qualification, level]), [["M.Com", LEVELS[0]], ["B.Com", LEVELS[1]]]);
  // One level nobody knows: the student's own order.
  assert.equal(resume.everySection(typed, ["", LEVELS[0]]).find(({ key }) => key === "education").group.entries[0].row.qualification, "B.Com");
});

test("saves wait for the typing to stop, go one at a time and end with the latest", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { DraftQueue } = loader({}, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout })("lib/resume/draft-queue.ts");
    const sent = [];
    const said = [];
    let answer;
    const queue = new DraftQueue("saved", true, (value) => { sent.push(value); return new Promise((resolve, reject) => { answer = { resolve, reject }; }); }, (state) => said.push(state));
    const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

    queue.update("a");
    mock.timers.tick(699);
    queue.update("ab");
    mock.timers.tick(699);
    assert.deepEqual(sent, []);
    mock.timers.tick(1);
    assert.deepEqual(sent, ["ab"]);

    queue.update("abc");
    mock.timers.tick(700);
    assert.deepEqual(sent, ["ab"], "a second save never runs beside the first");
    answer.resolve();
    await settle();
    assert.deepEqual(sent, ["ab", "abc"]);

    answer.reject(new Error("offline"));
    await settle();
    assert.equal(said.at(-1), "error");
    assert.equal(queue.dirty, true);
    assert.equal(queue.value, "abc");

    const again = queue.flush();
    answer.resolve();
    await again;
    assert.equal(queue.dirty, false);
    assert.equal(said.at(-1), "saved");
    await queue.flush();
    assert.equal(sent.length, 3, "nothing new, nothing sent");

    queue.update("later");
    queue.dispose();
    mock.timers.tick(5_000);
    assert.equal(sent.length, 3);
    const refused = queue.flush();
    answer.reject(new Error("offline"));
    await assert.rejects(refused, /offline/);
  } finally {
    mock.timers.reset();
  }
});
