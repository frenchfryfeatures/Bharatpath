// Who may open which page of the student portal, and the menu around it
// (2026-12-29). Before Home only a few pages are open, and nobody is moved by an
// answer that is old or never came.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const steps = component("features/student/onboarding/onboarding-step.ts", {}).exports;
const LOST = { status: "FETCH_ERROR" };
const PAGE = "the page they asked for";

/** `answers`: what the server says each time it is asked. `age` is how old the first answer is. */
function gate(answers, { pathname = "/student", age = 0, user = { id: "u1", role: "STUDENT", backendRole: "CANDIDATE" } } = {}) {
  const went = [];
  const seen = { asked: 0 };
  const at = { pathname };
  let answer = answers.shift();
  let told = Date.now() - age;
  const query = (_, { skip }) => {
    if (skip) return { isError: false, isFetching: false, refetch() { throw new Error("Cannot refetch a query that has not been started yet."); } };
    return {
      // What was answered last is kept when asking again fails.
      data: answer.data, isError: Boolean(answer.error), isFetching: false, fulfilledTimeStamp: told,
      refetch() { seen.asked++; const next = answers.shift(); if (next) { answer = { data: answer.data, ...next }; told = Date.now(); } },
    };
  };
  const page = component("features/student/shell/student-onboarding-gate.tsx", {
    "next/navigation": { useRouter: () => ({ replace: (to) => went.push(to) }), usePathname: () => at.pathname },
    "@/features/student/onboarding/onboarding-step": steps,
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user, isResolving: false, isUnreachable: false }) },
    "@/store/student/onboarding.api": { useGetOnboardingStateQuery: query },
    "./unfinished-sign-up": { UnfinishedSignUp: "UnfinishedSignUp" },
    "./use-student-logout": { useStudentLogout: () => () => {} },
  });
  const show = async () => {
    let tree;
    for (let i = 0; i < 4; i++) { tree = page.render(() => page.exports.StudentOnboardingGate({ children: PAGE })); await tick(); }
    return tree;
  };
  return { show, went, at, seen, lose: () => { answer = { data: answer.data, error: LOST }; } };
}
const says = (next_step) => ({ data: { next_step } });
const isOpen = (tree) => words(tree) === PAGE;
const menu = (tree) => nodes(tree).find((node) => node.type === "UnfinishedSignUp")?.props.value;

test("Home opens every page, with the whole menu", async () => {
  for (const pathname of ["/student", "/student/jobs", "/student/subscription", "/student/support"]) {
    const { show, went } = gate([says("HOME")], { pathname });
    const tree = await show();
    assert.ok(isOpen(tree), pathname);
    assert.equal(menu(tree), null);
    assert.deepEqual(went, []);
  }
});

for (const step of ["RESUME", "REVIEW", "PAYMENT"]) {
  test(`at ${step} the college, help and policy pages are open, and every other one leads to sign-up`, async () => {
    for (const pathname of ["/student/college", "/student/support", "/student/support/42", "/student/profile/privacy-policy"]) {
      const { show, went } = gate([says(step)], { pathname });
      const tree = await show();
      assert.ok(isOpen(tree), pathname);
      assert.equal(menu(tree), step);
      assert.deepEqual(went, []);
    }
    // The plans are a page of sign-up until Home is open.
    for (const pathname of ["/student", "/student/jobs", "/student/profile", "/student/supporters", "/student/subscription", "/student/score/share"]) {
      const { show, went } = gate([says(step)], { pathname });
      assert.ok(!isOpen(await show()), pathname);
      assert.ok(went.length && went.every((to) => to === "/signup/student"), pathname);
    }
  });
}

test("an old answer is asked for again before anybody is moved", async () => {
  const paid = gate([says("PAYMENT"), says("HOME")], { age: 60_000 });
  assert.ok(isOpen(await paid.show()));
  assert.equal(paid.seen.asked, 1);
  assert.deepEqual(paid.went, []);
  const still = gate([says("PAYMENT"), says("PAYMENT")], { age: 60_000 });
  await still.show();
  assert.equal(still.seen.asked, 1);
  assert.ok(still.went.includes("/signup/student"));
});

test("nobody is moved when the server did not answer, and they can try again", async () => {
  const { show, went } = gate([{ error: LOST }, { error: undefined, ...says("HOME") }]);
  const problem = nodes(await show()).find((node) => node.type === "CouldNotLoad");
  assert.ok(problem);
  assert.deepEqual(went, []);
  problem.props.onRetry();
  assert.ok(isOpen(await show()));

  const stale = gate([says("PAYMENT"), { error: LOST }], { age: 60_000 });
  assert.ok(nodes(await stale.show()).some((node) => node.type === "CouldNotLoad"));
  assert.deepEqual(stale.went, []);
});

test("help is open even when the server cannot be asked", async () => {
  const { show } = gate([{ error: LOST }], { pathname: "/student/support" });
  assert.ok(isOpen(await show()));
});

test("a page once open is never taken away", async () => {
  const page = gate([says("HOME")]);
  assert.ok(isOpen(await page.show()));
  page.lose();
  page.at.pathname = "/student/interview/1";
  assert.ok(isOpen(await page.show()));
  assert.equal(page.seen.asked, 0);
  assert.deepEqual(page.went, []);
});

/** One piece of the frame, drawn for somebody at `step`. */
function frame(file, name, step, props = {}) {
  const nav = component("features/student/shell/nav-items.ts", {}).exports;
  const page = component(file, {
    "next/navigation": { usePathname: () => "/student/support" },
    "./nav-items": nav,
    "./unfinished-sign-up": { useUnfinishedSignUp: () => step },
    "@/store/student": { useGetStudentProfileQuery: (_, { skip }) => { assert.equal(skip, step !== null); return {}; } },
    "@/store/api/profile-image-api": { useGetProfileImageQuery: () => ({}) },
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { id: "u1", email: "k@example.com" } }), identityDisplayLabel: () => "Kavya", identityInitials: () => "K" },
    "./use-student-logout": { useStudentLogout: () => () => {} },
    "@/hooks/use-scroll-lock": { useScrollLock() {} },
  });
  return drawn(page.render(() => page.exports[name](props)));
}

test("the menu before Home has only what is open", () => {
  const side = (step) => nodes(frame("features/student/shell/student-sidebar.tsx", "StudentSidebarContent", step, { collapsed: false, onLogout() {} }))
    .filter((node) => node.props.href).map((node) => node.props.href);
  assert.deepEqual([...new Set(side("PAYMENT"))].sort(), ["/signup/student", "/student/college", "/student/profile/privacy-policy", "/student/support"]);
  assert.ok(side(null).includes("/student/jobs"));
  const text = (step) => words(frame("features/student/shell/student-sidebar.tsx", "StudentSidebarContent", step, { collapsed: false, onLogout() {} }));
  assert.match(text("PAYMENT"), /Choose a plan/);
  assert.match(text("RESUME"), /Continue sign-up/);
  assert.match(text("RESUME"), /Log out/);
});

test("nothing that needs a plan is asked for before there is one", () => {
  const header = (step) => nodes(frame("features/student/shell/student-header.tsx", "StudentHeader", step, { onMenu() {} })).map(({ type }) => type);
  assert.ok(!header("PAYMENT").includes("StudentStreak"));
  assert.ok(!header("PAYMENT").includes("NotificationCenter"));
  assert.ok(header(null).includes("StudentStreak"));
  const shell = (step) => nodes(frame("features/student/shell/student-app-shell.tsx", "StudentAppShell", step, { children: PAGE })).map(({ type }) => type);
  assert.ok(!shell("PAYMENT").includes("PortalAssistant"));
  assert.ok(shell(null).includes("PortalAssistant"));
});
