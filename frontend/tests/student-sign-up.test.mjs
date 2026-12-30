// Sign-up follows the server (`GET /candidate/onboarding`), as the app does:
// the account, the resume, the check, the comments, the plans, the score, the
// notifications, Home (2026-12-29). A reload opens the step the server names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick } from "./support/component.mjs";

const errors = component("lib/api/errors.ts", {}).exports;
const messages = component("lib/api/error-message.ts", { "./errors": errors }).exports;
const steps = component("features/student/onboarding/onboarding-step.ts", {}).exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

const KAVYA = { backendRole: "CANDIDATE", user: { id: "u1", email: "kavya@example.com", name: "" } };
const NEW = { next_step: "RESUME", resume_state: "NONE", review_version_id: null, quick_step: null, has_access: false, score_due: false };
const PAYMENT = { ...NEW, next_step: "PAYMENT", resume_state: "SAVED" };
const HOME = { ...PAYMENT, next_step: "HOME", has_access: true };
const LOST = { status: "FETCH_ERROR" };

/** `states`: what the server answers each time it is asked; the last one stays. An Error or a refusal is thrown. */
function signUp(states, { me = [KAVYA], url = "", kept = null, score = null, scoreFails = false, mark = null, draft = {}, invite = "" } = {}) {
  const went = [];
  const saved = [];
  const marks = [];
  const tabs = [];
  let typed = kept;
  let cleared = 0;
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  const ask = (list, fails = (value) => value?.status !== undefined || value instanceof Error) => async () => {
    const value = next(list);
    if (fails(value)) throw value;
    return value;
  };
  const lazy = (answer) => () => [() => ({ unwrap: answer })];
  const params = new URLSearchParams(url);
  const page = component("features/student/onboarding/components/student-signup.tsx", {
    "next/navigation": { useRouter: () => ({ replace: (to) => went.push(to), push: (to) => { went.push(to); params.set("step", "signup"); } }), useSearchParams: () => params },
    "@/config/portal": { PORTAL_TYPES: { STUDENT: "student" } },
    "@/features/auth/services/auth.service": { authService: { me: ask(me) } },
    "@/features/student/profile/career-api": {
      useLazyGetCareerProfileQuery: lazy(async () => ({ details: { phone: "", gender: "Woman" } })),
      useSaveCareerProfileMutation: () => [(body) => ({ unwrap: async () => { saved.push(body); } })],
    },
    "@/features/student/shell/use-student-logout": { useStudentLogout: () => async () => { went.push("logged out"); } },
    "@/lib/api/error-message": messages,
    "@/lib/auth/kept-sign-up": {
      claimSignUp: (email) => (typed?.email === email ? typed : null),
      clearSignUp: () => { typed = null; cleared++; },
    },
    "@/lib/auth/referral": { captureInvite() {}, initialInvite: () => invite },
    "@/store/api/base-api": { baseApi: { util: { resetApiState: () => ({}) } } },
    "@/store/api/notification-api": { notificationApi: { util: { resetApiState: () => ({}) } } },
    "@/store/common/slices/auth.slice": { setUser: () => ({}) }, "@/store/common/slices/tenant.slice": { setTenant: () => ({}) },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/student": { useUpdateStudentNameMutation: () => [(name) => ({ unwrap: async () => { saved.push(name); } })] },
    "@/store/student/onboarding.api": { useLazyGetOnboardingStateQuery: lazy(ask(states)) },
    "@/store/student/student.api": { studentApi: { endpoints: { getStudentScore: { useLazyQuery: lazy(async () => { if (scoreFails) throw LOST; return { value: score }; }) } } } },
    "../onboarding-step": steps,
    "../reveal-mark": { getRevealMark: () => mark, setRevealMark: (id, mark) => marks.push([id, mark]) },
    "./account-draft": { readAccountDraft: () => ({ fullName: "", email: "", phone: "", ...draft }) },
  }, { window: { scrollTo() {}, open: (to) => tabs.push(to) } });
  const show = async () => {
    let tree;
    for (let i = 0; i < 3; i++) { tree = page.render(() => page.exports.StudentSignup()); await tick(); }
    return tree;
  };
  const find = (tree, type) => nodes(tree).find((node) => node.type === type);
  /** Presses one of a page's buttons, by the name of what it calls, and shows what comes next. */
  const act = async (type, name, ...given) => {
    const node = find(await show(), type);
    assert.ok(node, `${type} is not open`);
    await node.props[name](...given);
    await tick();
    return show();
  };
  return { show, act, find, went, saved, marks, tabs, cleared: () => cleared };
}
const opens = async (page, type) => {
  const tree = await page.show();
  const node = page.find(tree, type);
  assert.ok(node, `${type} is not open: ${nodes(tree).map(({ type: name }) => name)}`);
  return node;
};

test("a reload opens the page the server names", async () => {
  for (const [state, step, start] of [
    [NEW, "YourResumeStep"],
    [{ ...NEW, quick_step: 3 }, "ResumeFlowStep", "quick"],
    [{ ...NEW, next_step: "REVIEW", resume_state: "WAITING", review_version_id: "v1" }, "ResumeFlowStep", "check"],
    [PAYMENT, "PlansStep"],
  ]) {
    const page = signUp([state]);
    const node = await opens(page, step);
    if (start) assert.equal(node.props.start, start);
    assert.deepEqual(page.went, []);
  }
  const member = signUp([HOME]);
  await member.show();
  assert.deepEqual(member.went, ["/student"]);
});

test("the resume waiting to be checked is the one that opens", async () => {
  const page = signUp([{ ...NEW, next_step: "REVIEW", resume_state: "WAITING", review_version_id: "v7" }]);
  assert.equal((await opens(page, "ResumeFlowStep")).props.versionId, "v7");
  await page.act("ResumeFlowStep", "onOpened");
  assert.equal((await opens(page, "ResumeFlowStep")).props.versionId, undefined, "opening it twice would undo what they changed");
});

test("the whole way: resume, check, comments, plans, scoring, score, notifications, Home", async () => {
  const review = { ...NEW, next_step: "REVIEW", resume_state: "WAITING", review_version_id: "v1" };
  const page = signUp([NEW, review]);
  await page.act("YourResumeStep", "onUpload", { name: "cv.pdf" });
  assert.equal((await opens(page, "ReadingStep")).props.source.file.name, "cv.pdf");
  await page.act("ReadingStep", "onReady", "v1");
  assert.equal((await opens(page, "ResumeFlowStep")).props.start, "check");
  await page.act("ResumeFlowStep", "onChecked", PAYMENT);
  await page.act("CommentsStep", "onContinue");
  await page.act("PlansStep", "onSubscribed");
  await page.act("ScoringStep", "onReady");
  await page.act("FirstScoreStep", "onShare");
  assert.deepEqual(page.tabs, ["/student/score/share"], "in a tab of its own, so the page after this one is not lost");
  await page.act("FirstScoreStep", "onContinue");
  await page.act("NotificationsStep", "onDone");
  assert.deepEqual(page.went, ["/student"]);
});

test("Back goes to the page before, and never out of a paid one", async () => {
  const page = signUp([PAYMENT]);
  await page.act("PlansStep", "onBack");
  await page.act("CommentsStep", "onBack");
  await page.act("ResumeFlowStep", "onBack");
  await opens(page, "YourResumeStep");
  const paid = signUp([PAYMENT]);
  const tree = await paid.act("PlansStep", "onSubscribed");
  assert.equal(paid.find(tree, "BrowserBack"), undefined);
  assert.ok(paid.find(tree, "ScoringStep"));
});

test("a file that was not read leaves nothing behind", async () => {
  const page = signUp([NEW]);
  await page.act("YourResumeStep", "onPaste", "Kavya Nair, Pune");
  await page.act("ReadingStep", "onWithoutCv");
  await page.act("YourResumeStep", "onBuild");
  const node = await opens(page, "ResumeFlowStep");
  assert.equal(node.props.start, "quick");
  assert.equal(node.props.versionId, undefined);
});

test("the path beside the page follows the five questions into the check", async () => {
  const page = signUp([NEW]);
  await page.act("YourResumeStep", "onBuild");
  const frame = async () => { const { step, counted } = page.find(await page.show(), "SignupFrame").props; return [step, counted]; };
  assert.deepEqual(await frame(), ["resume", false], "they count their own five");
  await page.act("ResumeFlowStep", "onPart", "check");
  assert.deepEqual(await frame(), ["check", true]);
  await page.act("ResumeFlowStep", "onBack");
  assert.deepEqual(await frame(), ["resume", true]);
});

test("a new student has no way back from Your resume, unless one is waiting to be checked", async () => {
  assert.equal((await opens(signUp([NEW]), "YourResumeStep")).props.onBack, undefined);
  const waiting = signUp([{ ...NEW, next_step: "REVIEW", resume_state: "WAITING" }]);
  await waiting.act("ResumeFlowStep", "onBack");
  await waiting.act("YourResumeStep", "onBack");
  await opens(waiting, "ResumeFlowStep");
});

test("a member who adds a resume from Home goes back there, and is not asked to pay", async () => {
  const member = { ...HOME, resume_state: "NONE" };
  const page = signUp([member], { url: "step=resume", score: 780 });
  const node = await opens(page, "YourResumeStep");
  assert.equal(node.props.member, true);
  const frame = page.find(await page.show(), "SignupFrame");
  assert.equal(frame.props.onSignOut, undefined);
  node.props.onBack();
  assert.deepEqual(page.went, ["/student"]);

  const done = signUp([member], { url: "step=resume", score: 780 });
  await done.act("YourResumeStep", "onBuild");
  await done.act("ResumeFlowStep", "onApproved", HOME);
  assert.deepEqual(done.went, ["/student"]);

  const saved = signUp([HOME], { url: "step=resume" });
  await saved.show();
  assert.deepEqual(saved.went, ["/student"], "their resume is saved already");
});

test("someone with access and no score yet sees their first one", async () => {
  const seat = { ...NEW, next_step: "REVIEW", resume_state: "WAITING", has_access: true };
  const page = signUp([seat]);
  await page.act("ResumeFlowStep", "onApproved", HOME);
  await opens(page, "ScoringStep");
  assert.deepEqual(page.marks, [["u1", "waiting"]]);
  // Done with the check, and still signing up: the path and Log out stay.
  const checked = signUp([seat]);
  await checked.act("ResumeFlowStep", "onChecked", HOME);
  const frame = checked.find(await checked.show(), "SignupFrame").props;
  assert.equal(frame.step, "check");
  assert.equal(typeof frame.onSignOut, "function");
  const unknown = signUp([seat], { scoreFails: true });
  await unknown.act("ResumeFlowStep", "onApproved", HOME);
  assert.deepEqual(unknown.went, ["/student"]);
  assert.deepEqual(unknown.marks, []);
});

test("a first score that came while they were on Home is shown once", async () => {
  const page = signUp([HOME], { url: "step=score", mark: "waiting" });
  await page.act("FirstScoreStep", "onContinue");
  await opens(page, "NotificationsStep");
  const seen = signUp([HOME], { url: "step=score", mark: "seen" });
  await seen.show();
  assert.deepEqual(seen.went, ["/student"]);
  await opens(signUp([PAYMENT], { url: "step=score", mark: "waiting" }), "PlansStep");
});

test("access from a college goes where the server says", async () => {
  const page = signUp([PAYMENT]);
  await page.act("PlansStep", "onAccess", { ...NEW, next_step: "REVIEW", resume_state: "WAITING", has_access: true });
  assert.equal((await opens(page, "ResumeFlowStep")).props.start, "check");
});

test("nobody is moved, or asked for a second account, when the server did not answer", async () => {
  for (const options of [{ states: [NEW], me: [new errors.ApiError("Away", 502), KAVYA] }, { states: [LOST, NEW] }]) {
    const page = signUp(options.states, options);
    const problem = await opens(page, "CouldNotLoad");
    assert.deepEqual(page.went, []);
    problem.props.onRetry();
    await opens(page, "YourResumeStep");
  }
  const page = signUp([LOST]);
  (await opens(page, "CouldNotLoad")).props.onLogOut();
  assert.deepEqual(page.went, ["logged out"]);
});

test("a sign-in that ended meanwhile goes to sign in", async () => {
  const page = signUp([{ status: 401 }]);
  await page.show();
  assert.deepEqual(page.went, ["/login?as=student"]);
});

test("what was typed before the account existed is saved once, then forgotten", async () => {
  const kept = { email: "kavya@example.com", fullName: "Kavya Nair", phone: "+919876543210" };
  const page = signUp([NEW], { kept });
  await opens(page, "YourResumeStep");
  assert.deepEqual(plain(page.saved), ["Kavya Nair", { details: { phone: "+919876543210", gender: "Woman" }, resume_version_id: null, complete: false }]);
  assert.equal(page.cleared(), 1);
  const other = signUp([NEW], { kept: { ...kept, email: "somebody@example.com" } });
  await opens(other, "YourResumeStep");
  assert.deepEqual(other.saved, []);
});

test("a visitor sees the slides first, and the form at once when they came to use it", async () => {
  const signedOut = { me: [new errors.ApiError("Not signed in", 401)] };
  const page = signUp([NEW], signedOut);
  assert.equal((await opens(page, "WelcomeFrame")).props.form, false);
  (await opens(page, "WelcomeFrame")).props.onCreate();
  assert.deepEqual(page.went, ["/signup/student?step=signup"], "its own address, so Back in the browser returns to the slides");
  assert.equal((await opens(page, "WelcomeFrame")).props.form, true);
  for (const more of [{ url: "step=signup" }, { invite: "ABCD2345" }, { draft: { email: "k@example.com" } }]) {
    assert.equal((await opens(signUp([NEW], { ...signedOut, ...more }), "WelcomeFrame")).props.form, true);
  }
});

test("someone signed in with another kind of account gets the form, not their own account's steps", async () => {
  const page = signUp([NEW], { me: [{ ...KAVYA, backendRole: "EMPLOYER_OWNER" }] });
  await opens(page, "AccountStep");
});

test("a new account goes straight on to its resume", async () => {
  const page = signUp([NEW], { me: [new errors.ApiError("Not signed in", 401)] });
  await page.act("AccountStep", "onSignedUp", KAVYA, "kavya@example.com");
  await opens(page, "YourResumeStep");
});
