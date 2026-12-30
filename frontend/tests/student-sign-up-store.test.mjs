// What the student requests ask for, keep and ask again, on a real store with a
// pretend server. The one that matters most: a save made while typing must ask
// for nothing, because an answer that arrives late replaces what was typed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { after } from "node:test";

import { loader } from "./support/html.mjs";
import { RESUME } from "./support/career.mjs";

const require = createRequire(import.meta.url);
const { configureStore } = require("@reduxjs/toolkit");

const STATE = {
  next_step: "RESUME", resume_state: "NONE", review_version_id: null, quick_step: null, has_access: false,
  through_college: false, profile_percent: 10, missing_fields: [], score_due: false, applications_yesterday: null,
};
const DRAFT = { template_key: "classic", content: RESUME, style: { font: "inter", accent: "navy", show_photo: false }, saved: true, updated_at: "1", photo_available: false };
const LISTS = {
  experience: RESUME.experience, projects: RESUME.projects, education: RESUME.education,
  records: { jobs: [], studies: [] }, team_size_managed: null, study_levels: [], revision: "a", resume: "NONE",
};

// An answer nobody reads any more waits a minute to be dropped, and the test would wait with it.
const stores = [];
after(() => { for (const forget of stores) forget(); });

/** `answers`: what the server says to "METHOD /path", or a function of the body. */
function site(answers = {}) {
  const asked = [];
  const load = loader({
    "@/lib/auth/token": { getStoredToken: () => null },
    "@/lib/auth/handle-session-expired": { handleSessionExpired: () => {} },
    "@/lib/auth/refresh-session": { getFreshToken: async () => null, refreshSession: async () => ({ status: "EXPIRED" }) },
    "@/lib/auth/step-up": { stepUpKind: () => null },
    "@/lib/auth/step-up-host": { stepUp: { run: (send) => send({}) } },
  });
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const text = await request.text();
    const call = { route: `${request.method} ${url.pathname.replace("/api/v1", "")}${url.search}`, body: text ? JSON.parse(text) : undefined };
    asked.push(call);
    const given = answers[call.route] ?? (call.route === "GET /candidate/onboarding" ? STATE : call.route === "GET /candidate/resume-builder/draft" ? DRAFT : {});
    const answer = await (typeof given === "function" ? given(call.body) : given);
    const { status = 200, data = answer } = answer?.status && "data" in answer ? answer : {};
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  };
  const { baseApi } = load("store/api/base-api.ts");
  load("store/student/index.ts");
  load("store/api/payment.api.ts");
  load("features/student/profile/career-api.ts");
  const { readBuilderDraft } = load("store/student/resume-builder.api.ts");
  const store = configureStore({ reducer: { api: baseApi.reducer }, middleware: (own) => own({ serializableCheck: false, immutableCheck: false }).concat(baseApi.middleware) });
  stores.push(() => store.dispatch(baseApi.util.resetApiState()));
  const { endpoints } = baseApi;
  return {
    asked,
    readDraft: () => store.dispatch(readBuilderDraft()),
    run: (name, arg) => store.dispatch(endpoints[name].initiate(arg)),
    kept: (name) => endpoints[name].select(undefined)(store.getState()),
    times: (route) => asked.filter((call) => call.route === route).length,
    sent: (route) => asked.findLast((call) => call.route === route)?.body,
    settle: async () => { for (let i = 0; i < 20; i += 1) await new Promise((done) => setTimeout(done, 0)); },
  };
}

const ONBOARDING = "GET /candidate/onboarding";
const GET_DRAFT = "GET /candidate/resume-builder/draft";
const PUT_DRAFT = "PUT /candidate/resume-builder/draft";

test("a save while typing asks for nothing again, and the next page has what was saved", async () => {
  const web = site({ [PUT_DRAFT]: (body) => ({ ...DRAFT, content: body.content, updated_at: "2" }) });
  await web.run("getBuilderDraft");
  await web.run("getOnboardingState");
  await web.run("getCareerLists");
  const before = web.asked.length;
  await web.run("saveBuilderDraft", { template_key: "classic", content: { ...RESUME, headline: "Store manager" }, expected_updated_at: "1", __suppressSuccessFeedback: true });
  await web.settle();
  assert.deepEqual(web.asked.slice(before).map((call) => call.route), [PUT_DRAFT]);
  assert.equal(web.kept("getBuilderDraft").data.content.headline, "Store manager");
  assert.equal(web.kept("getBuilderDraft").data.updated_at, "2");
  assert.equal("__suppressSuccessFeedback" in web.sent(PUT_DRAFT), false, "the server refuses a field it does not know");
});

test("Back from the comments opens the details, though the comments let go of the same draft", async () => {
  const slow = async () => { await new Promise((done) => setTimeout(done, 30)); return DRAFT; };
  const web = site({ [GET_DRAFT]: slow });
  const comments = web.run("getBuilderDraft");
  await comments;
  // One page closes and the next asks, in the same moment.
  comments.unsubscribe();
  assert.equal((await web.readDraft()).updated_at, "1");
  assert.equal(web.times(GET_DRAFT), 2, "it is the newest");
  await web.settle();
  assert.equal(web.kept("getBuilderDraft").data, undefined, "and nothing is kept once it is read");
});

test("a save that failed leaves the draft that was read", async () => {
  const web = site({ [PUT_DRAFT]: { status: 409, data: { code: "draft_changed" } } });
  await web.run("getBuilderDraft");
  const { error } = await web.run("saveBuilderDraft", { template_key: "classic", content: { ...RESUME, headline: "Lost" }, expected_updated_at: "0" });
  await web.settle();
  assert.equal(error.data.code, "draft_changed");
  assert.equal(web.kept("getBuilderDraft").data.content.headline, RESUME.headline);
  assert.equal(web.times(GET_DRAFT), 1);
});

test("the quick screen and the records are sent only when given, and null is sent as null", async () => {
  const web = site({ [PUT_DRAFT]: DRAFT });
  const body = { template_key: "classic", content: RESUME };
  await web.run("saveBuilderDraft", body);
  assert.deepEqual(Object.keys(web.sent(PUT_DRAFT)).sort(), ["content", "template_key"]);
  const records = { jobs: [{ industry: "Retail" }], studies: [] };
  await web.run("saveBuilderDraft", { ...body, quick_step: null, records });
  assert.equal(web.sent(PUT_DRAFT).quick_step, null);
  assert.deepEqual(web.sent(PUT_DRAFT).records, records);
});

test("a preview never carries a salary", async () => {
  const web = site();
  await web.run("previewBuilder", { template_key: "classic", content: RESUME, style: DRAFT.style, records: { jobs: [], studies: [] }, quick_step: 2 });
  assert.deepEqual(Object.keys(web.sent("POST /candidate/resume-builder/preview")).sort(), ["content", "style", "template_key"]);
});

test("approving and finishing give the next step without asking for it", async () => {
  for (const [name, arg, route] of [
    ["approveResume", { expected_updated_at: "1", details: { gender: "" }, __suppressSuccessFeedback: true }, "POST /candidate/onboarding/approve"],
    ["finishOnboarding", undefined, "POST /candidate/onboarding/finish"],
  ]) {
    const web = site({ [route]: { ...STATE, next_step: "HOME" } });
    await web.run("getOnboardingState");
    await web.run(name, arg);
    await web.settle();
    assert.equal(web.kept("getOnboardingState").data.next_step, "HOME");
    assert.equal(web.times(ONBOARDING), 1);
    if (arg) assert.deepEqual(web.sent(route), { expected_updated_at: "1", details: { gender: "" } });
  }
});

test("an older answer that arrives after approving does not put the old step back", async () => {
  let answerLate;
  const web = site({
    [ONBOARDING]: () => new Promise((done) => { answerLate = () => done(STATE); }),
    "POST /candidate/onboarding/approve": { ...STATE, next_step: "PAYMENT" },
  });
  const reading = web.run("getOnboardingState");
  await web.settle();
  await web.run("approveResume", {});
  await web.settle();
  answerLate();
  await reading;
  await web.settle();
  assert.equal(web.kept("getOnboardingState").data.next_step, "PAYMENT");
  assert.equal(web.kept("getOnboardingState").isError, false);
});

test("a refused approval changes nothing that is on the page", async () => {
  const web = site({ "POST /candidate/onboarding/approve": { status: 409, data: { code: "draft_changed" } } });
  await web.run("getOnboardingState");
  await web.run("getBuilderDraft");
  await web.run("approveResume", { expected_updated_at: "0" });
  await web.settle();
  assert.equal(web.times(GET_DRAFT), 1);
  assert.equal(web.kept("getOnboardingState").data.next_step, "RESUME");
});

test("whatever can move a student on asks for the next step again", async () => {
  const career = { experience_years: 0 };
  for (const [name, arg] of [
    ["updateStudentName", "Meena Kulkarni"],
    ["saveCareerProfile", { details: career, complete: false }],
    ["saveCareerLists", { ...LISTS, expected_revision: "a" }],
    ["submitResumeText", "A resume, typed out"],
    ["openResumeInDraft", { resume_version_id: "v1" }],
    ["resetBuilderDraft", undefined],
    ["pushBuilder", undefined],
    ["checkoutCandidateSubscription", { planCode: "CANDIDATE" }],
    ["linkStudentCollegeByReferral", { code: "CODE" }],
    ["claimReferral", "FRIEND1"],
  ]) {
    const web = site();
    await web.run("getOnboardingState");
    await web.run(name, arg);
    await web.settle();
    assert.equal(web.times(ONBOARDING), 2, name);
  }
});

test("every way to give a resume, and a college's yes or no, names the next step among what it changes", async () => {
  // Their answers are made of more than this test is about, so the tags are read instead.
  const source = ["store/student/resume.api.ts", "store/student/student.api.ts"].map((file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).join("\n");
  for (const name of ["completeResumeUpload", "submitManualResume", "submitResumeDocument", "submitResumeText", "acceptCollegeInvitation", "revokeCollegeConsent", "updateStudentLocation"]) {
    const from = source.indexOf(`${name}: builder.mutation`);
    assert.ok(from >= 0, name);
    const [endpoint] = source.slice(from + name.length + 1).split(/\w+: builder\.(?:mutation|query)/);
    assert.match(endpoint, /id: "ONBOARDING"/, name);
  }
});

test("a payment settled on any page opens the next step", async () => {
  const web = site();
  await web.run("getOnboardingState");
  await web.run("simulatePayment", { paymentId: "p1" });
  await web.settle();
  assert.equal(web.times(ONBOARDING), 2);
});

test("a friend's code is sent as it was typed, and the empty answer is a success", async () => {
  const web = site({ "POST /candidate/referrals/claim": { status: 204, data: null } });
  const result = await web.run("claimReferral", "FRIEND1");
  assert.equal(result.error, undefined);
  assert.deepEqual(web.sent("POST /candidate/referrals/claim"), { code: "FRIEND1" });
});

test("a resume opened in the draft is there for the next page, and one nobody can read leaves the draft alone", async () => {
  const route = "POST /candidate/resume-builder/draft/from-resume";
  const opened = site({ [route]: { readable: true, draft: { ...DRAFT, updated_at: "9" } } });
  await opened.run("getBuilderDraft");
  await opened.run("openResumeInDraft", { resume_version_id: "v1", replace: true, __suppressSuccessFeedback: true });
  await opened.settle();
  assert.deepEqual(opened.sent(route), { resume_version_id: "v1", replace: true });
  assert.equal(opened.kept("getBuilderDraft").data.updated_at, "9");
  assert.equal(opened.times(GET_DRAFT), 1);

  const unreadable = site({ [route]: { readable: false, draft: null } });
  await unreadable.run("getBuilderDraft");
  const { data } = await unreadable.run("openResumeInDraft", { resume_version_id: "v1" });
  await unreadable.settle();
  assert.equal(data.readable, false);
  assert.equal(unreadable.kept("getBuilderDraft").data.updated_at, "1");
});

test("starting again says where from only when it is the profile", async () => {
  const web = site();
  await web.run("resetBuilderDraft");
  await web.run("resetBuilderDraft", { source: "RESUME" });
  await web.run("resetBuilderDraft", { source: "PROFILE" });
  assert.deepEqual(web.asked.map((call) => call.route).filter((route) => route.startsWith("POST")), [
    "POST /candidate/resume-builder/draft/reset",
    "POST /candidate/resume-builder/draft/reset",
    "POST /candidate/resume-builder/draft/reset?source=PROFILE",
  ]);
});

test("the career lists: none on an older server, an error when it failed, and what was saved is kept", async () => {
  const route = "GET /candidate/profile/career";
  assert.equal((await site({ [route]: { status: 404, data: { detail: "Not Found" } } }).run("getCareerLists")).data, null);
  assert.equal((await site({ [route]: { profile: {} } }).run("getCareerLists")).data, null);
  assert.equal((await site({ [route]: { status: 503, data: {} } }).run("getCareerLists")).error.status, 503);

  const profile = { details: { phone: "" }, details_revision: "b", completed_at: null, resume_version_id: null };
  const web = site({ [route]: LISTS, "PUT /candidate/profile/career": { ...LISTS, revision: "b", profile } });
  assert.deepEqual((await web.run("getCareerLists")).data, LISTS);
  const { experience, projects, education, records, team_size_managed } = LISTS;
  const lists = { experience, projects, education, records, team_size_managed };
  await web.run("saveCareerLists", { ...lists, expected_revision: "a", resume_choice: "KEEP" });
  await web.settle();
  assert.deepEqual(web.sent("PUT /candidate/profile/career"), { ...lists, expected_revision: "a", resume_choice: "KEEP" });
  assert.deepEqual(web.kept("getCareerProfile").data, profile);
});

test("being asked which resume should change leaves the form as it is", async () => {
  const web = site({ "GET /candidate/profile/career": LISTS, "PUT /candidate/profile/career": { status: 409, data: { code: "resume_choice_needed" } } });
  await web.run("getCareerLists");
  await web.run("saveCareerLists", { ...LISTS, expected_revision: "a" });
  await web.settle();
  assert.equal(web.times("GET /candidate/profile/career"), 1);
});
