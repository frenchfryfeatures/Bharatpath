// Nobody is treated as signed out because the server did not answer. A reload
// while the site was being updated sent people to the login page, or showed a
// student in the middle of signing up an empty form for a new account, though
// their sign-in was still good.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick, words } from "./support/component.mjs";

const errors = component("lib/api/errors.ts", {}).exports;
const messages = component("lib/api/error-message.ts", { "./errors": errors }).exports;
const access = component("lib/auth/route-access.ts", { "@/lib/auth/staff-access": { canSeeAdminPath: () => true, staffHome: () => "/admin" } }).exports;
const routes = component("lib/auth/session-routes.ts", {}).exports;

const LOST = new errors.ApiError("The authentication service is unavailable.", 502);
const SIGNED_OUT = new errors.ApiError("You are not signed in.", 401);
const SUSPENDED = new errors.ApiError("Your organisation's access is suspended.", 403);
const person = (role, backendRole) => ({ user: { id: "1", name: "Kavya Nair", role }, backendRole });
const STUDENT = person("STUDENT", "CANDIDATE");
const PEOPLE = { student: STUDENT, employer: person("EMPLOYER", "EMPLOYER_OWNER"), college: person("COLLEGE", "COLLEGE_ADMIN"), admin: person("ADMIN", "PLATFORM_ADMIN") };
/** Left in the page by sign-up: the account is not read as finished yet. */
const justSignedUp = (role) => ({ id: "", role, backendRole: "NO_ACTIVE_MEMBERSHIP" });

/** What the server says each time it is asked who this is, in order. */
const server = (answers) => async () => {
  const answer = answers.shift();
  if (answer.status) throw answer;
  return answer;
};

/** A page behind the real sign-in hook: what is drawn, and where the visitor is sent. */
function behindSignIn(file, modules, draw, answers, user = null) {
  const store = { user };
  const went = [];
  const router = { replace: (to) => went.push(to) };
  const hook = component("lib/auth/use-session-identity.ts", {
    "@/features/auth/services/auth.service": { authService: { me: server(answers) } },
    "@/lib/api/error-message": messages,
    "@/store/common/slices/auth.slice": { setUser: (value) => value },
    "@/store/hooks": { useAppDispatch: () => (value) => { store.user = value; }, useAppSelector: (pick) => pick({ auth: store }) },
  });
  const page = component(file, {
    "next/navigation": { useRouter: () => router, usePathname: () => modules.pathname },
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => hook.render(() => hook.exports.useSessionIdentity()) },
    ...modules,
  });
  const show = async () => {
    let tree;
    // Drawn again for each answer, as the browser does.
    for (let i = 0; i < 4; i++) { tree = page.render(() => draw(page)); await tick(); }
    return tree;
  };
  return { show, went };
}

const portal = (name, answers, user) => behindSignIn("components/auth/portal-access-guard.tsx", {
  pathname: `/${name}`, "@/lib/auth/route-access": access, "@/lib/auth/session-routes": routes,
}, (page) => page.exports.PortalAccessGuard({ portal: name, children: "the page they asked for" }), answers, user);

const NOT_REACHED = "We could not reach BharatPath. Your sign-in is safe.";

for (const [name, who] of Object.entries(PEOPLE)) {
  test(`reloading the ${name} portal while the server is away keeps the sign-in and offers to try again`, async () => {
    const { show, went } = portal(name, [LOST, who]);
    const error = nodes(await show()).find((node) => node.type === "ErrorState");
    assert.deepEqual(went, []);
    assert.equal(error?.props.message, NOT_REACHED);
    error.props.onRetry();
    assert.match(words(await show()), /the page they asked for/);
    assert.deepEqual(went, []);
  });
}

test("someone who has just signed up can try again too, and is not sent back to sign-up", async () => {
  // Sign-up leaves a student with no role on the page yet, and a business with no organisation.
  for (const [name, user] of [["student", { id: "1", role: "STUDENT" }], ["employer", justSignedUp("EMPLOYER")]]) {
    const { show, went } = portal(name, [LOST, PEOPLE[name]], user);
    const error = nodes(await show()).find((node) => node.type === "ErrorState");
    assert.deepEqual(went, []);
    error.props.onRetry();
    assert.match(words(await show()), /the page they asked for/);
  }
});

test("someone who is signed out, or turned away, still goes to the login page", async () => {
  for (const answer of [SIGNED_OUT, SUSPENDED]) {
    const { show, went } = portal("employer", [answer]);
    assert.ok(!nodes(await show()).some((node) => node.type === "ErrorState"));
    assert.deepEqual([...new Set(went)], ["/login"]);
  }
});

/** The page around the student portal. Like the real ones, a check that was never started cannot be asked again. */
const gate = (answers, user) => behindSignIn("features/student/shell/student-onboarding-gate.tsx", {
  pathname: "/student",
  "@/features/student/onboarding/onboarding-step": component("features/student/onboarding/onboarding-step.ts", {}).exports,
  "@/store/student/onboarding.api": { useGetOnboardingStateQuery: (_, { skip }) => skip
    ? { isError: false, refetch() { throw new Error("Cannot refetch a query that has not been started yet."); } }
    : { data: { next_step: "HOME" }, isError: false, isFetching: false, refetch() {} } },
  "./use-student-logout": { useStudentLogout: () => () => {} },
}, (page) => page.exports.StudentOnboardingGate({ children: "the page they asked for" }), answers, user);
/** The page a student sees when the server did not answer: "Could not load your account". */
const problem = (tree) => nodes(tree).find((node) => node.type === "CouldNotLoad");

test("the student portal says it could not check, and checks again when asked", async () => {
  for (const user of [null, justSignedUp("STUDENT")]) {
    const { show, went } = gate([LOST, STUDENT], user);
    const tree = await show();
    assert.deepEqual(went, []);
    assert.ok(problem(tree));
    problem(tree).props.onRetry();
    assert.match(words(await show()), /the page they asked for/);
    assert.deepEqual(went, []);
  }
});

test("the student portal still turns away someone signed out, or with another kind of account", async () => {
  for (const answer of [SIGNED_OUT, PEOPLE.employer]) {
    const { show, went } = gate([answer]);
    const tree = await show();
    assert.doesNotMatch(words(tree), /the page they asked for/);
    assert.equal(problem(tree), undefined);
    assert.deepEqual([...new Set(went)], ["/login"]);
  }
});

/** Sign-up, for somebody the server has at `state` (`GET /candidate/onboarding`). */
function signUp(answers, state = { next_step: "RESUME", resume_state: "NONE", quick_step: null, review_version_id: null }) {
  const query = (value) => () => [() => ({ unwrap: async () => value })];
  const page = component("features/student/onboarding/components/student-signup.tsx", {
    "next/navigation": { useRouter: () => ({ replace() {} }), useSearchParams: () => new URLSearchParams() },
    "@/config/portal": { PORTAL_TYPES: {} },
    "@/features/auth/services/auth.service": { authService: { me: server(answers) } },
    "@/features/student/profile/career-api": { useLazyGetCareerProfileQuery: query({ details: {} }), useSaveCareerProfileMutation: query({}) },
    "@/features/student/shell/use-student-logout": { useStudentLogout: () => () => {} },
    "@/lib/api/error-message": messages,
    "@/lib/auth/kept-sign-up": { claimSignUp: () => null },
    "@/lib/auth/referral": { captureInvite() {}, initialInvite: () => "" },
    "@/store/common/slices/auth.slice": { setUser() {} }, "@/store/common/slices/tenant.slice": { setTenant() {} },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/student": { useUpdateStudentNameMutation: query({}) },
    "@/store/student/onboarding.api": { useLazyGetOnboardingStateQuery: query(state) },
    "@/store/student/student.api": { studentApi: { endpoints: { getStudentScore: { useLazyQuery: query({ value: null }) } } } },
    "../onboarding-step": component("features/student/onboarding/onboarding-step.ts", {}).exports,
    "./account-draft": { readAccountDraft: () => ({}) },
  }, { window: { scrollTo() {} } });
  return async () => {
    const draw = () => page.render(() => page.exports.StudentSignup());
    draw(); await tick();
    return draw();
  };
}
const drawsStep = (tree, step) => nodes(tree).some((node) => node.type === step);

test("a student in the middle of signing up is not asked for a new account when the server is away", async () => {
  const show = signUp([LOST, LOST, STUDENT]);
  for (let tries = 0; tries < 2; tries++) {
    const tree = await show();
    assert.ok(!drawsStep(tree, "AccountStep"));
    assert.ok(problem(tree));
    problem(tree).props.onRetry();
  }
  assert.ok(drawsStep(await show(), "YourResumeStep"), "carries on where they were");
});

test("nobody is asked to pay before they have checked a resume", async () => {
  // The server says which: what a browser remembers of a file proves nothing.
  const at = (next_step, resume_state) => signUp([STUDENT], { next_step, resume_state, quick_step: null, review_version_id: null })();
  assert.ok(drawsStep(await at("RESUME", "NONE"), "YourResumeStep"));
  assert.ok(drawsStep(await at("REVIEW", "WAITING"), "ResumeFlowStep"));
  assert.ok(drawsStep(await at("PAYMENT", "SAVED"), "PlansStep"));
});

for (const [kind, step] of [["employer", "OrganisationStep"], ["college", "InstitutionStep"]]) {
  test(`a business in the middle of its ${kind} sign-up is not asked for a new account when the server is away`, async () => {
    const unfinished = { user: { id: "", email: "hr@acme.test" }, portal: kind, path: `/${kind}`, backendRole: "NO_ACTIVE_MEMBERSHIP" };
    const name = kind === "employer" ? "EmployerSignup" : "CollegeSignup";
    const page = component(`features/${kind}/onboarding/components/${kind}-signup.tsx`, {
      "@/config/portal": { PORTAL_TYPES: { EMPLOYER: "employer", COLLEGE: "college" } },
      "@/features/auth/services/auth.service": { authService: { me: server([LOST, unfinished]) } },
      "@/lib/api/error-message": messages,
      "@/store/common/slices/auth.slice": { setUser() {} }, "@/store/common/slices/tenant.slice": { setTenant() {} },
      "@/store/hooks": { useAppDispatch: () => () => {} },
    });
    const show = async () => { page.render(() => page.exports[name]()); await tick(); return page.render(() => page.exports[name]()); };
    const tree = await show();
    assert.ok(!drawsStep(tree, "AccountStep"));
    const error = nodes(tree).find((node) => node.type === "ErrorState");
    assert.equal(error?.props.message, NOT_REACHED);
    error.props.onRetry();
    assert.ok(drawsStep(await show(), step), "carries on where they were");
  });
}

test("a new visitor still gets the create-account form", async () => {
  assert.ok(drawsStep(await signUp([SIGNED_OUT])(), "AccountStep"));
});
