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
const gate = (answers, user) => {
  const check = (data) => (_, { skip }) => skip
    ? { isLoading: false, isError: false, refetch() { throw new Error("Cannot refetch a query that has not been started yet."); } }
    : { data, isLoading: false, isError: false, refetch() {} };
  return behindSignIn("features/student/shell/student-onboarding-gate.tsx", {
    "@/features/student/onboarding/onboarding-status": component("features/student/onboarding/onboarding-status.ts", {}).exports,
    "@/features/student/profile/career-api": { useGetCareerProfileQuery: check({ completed: true }) },
    "@/store/student": { useGetStudentProfileQuery: check({ fullName: "Kavya Nair" }), useGetResumeVersionsQuery: check([{ current: true }]) },
  }, (page) => page.exports.StudentOnboardingGate({ children: "the page they asked for" }), answers, user);
};
const tryAgain = (tree) => nodes(tree).find((node) => node.type === "button" && /Try again/.test(words(node)))?.props.onClick();

test("the student portal says it could not check, and checks again when asked", async () => {
  for (const user of [null, justSignedUp("STUDENT")]) {
    const { show, went } = gate([LOST, STUDENT], user);
    const tree = await show();
    assert.deepEqual(went, []);
    assert.match(words(tree), /Could not check your onboarding progress\./);
    tryAgain(tree);
    assert.match(words(await show()), /the page they asked for/);
    assert.deepEqual(went, []);
  }
});

test("the student portal still turns away someone signed out, or with another kind of account", async () => {
  for (const answer of [SIGNED_OUT, PEOPLE.employer]) {
    const { show, went } = gate([answer]);
    assert.doesNotMatch(words(await show()), /the page they asked for|Could not check/);
    assert.deepEqual([...new Set(went)], ["/login"]);
  }
});

/** `saved` is what the server holds: the details, and the resumes. */
function signUp(answers, saved = { career: { completed: true, details: {}, resume_version_id: null }, versions: [] }) {
  const went = [];
  const router = { replace: (to) => went.push(to) };
  const query = (value) => () => [() => ({ unwrap: async () => value })];
  const nothing = () => [() => ({ unwrap: async () => ({}) }), {}];
  const page = component("features/student/onboarding/components/student-signup.tsx", {
    "@/lib/auth/referral": { captureInvite() {} },
    "next/navigation": { useRouter: () => router },
    "@/config/portal": { PORTAL_TYPES: {} },
    "@/features/auth/services/auth.service": { authService: { me: server(answers) } },
    "@/lib/api/error-message": messages,
    "@/store/common/slices/auth.slice": { setUser() {} }, "@/store/common/slices/tenant.slice": { setTenant() {} },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "@/store/student": {
      studentApi: { endpoints: { getStudentProfile: { useLazyQuery: query({ fullName: "Kavya Nair" }) }, updateStudentName: { useMutation: nothing } } },
      useLazyGetResumeVersionsQuery: query(saved.versions), useCompleteResumeUploadMutation: nothing, useLinkStudentCollegeByReferralMutation: nothing,
    },
    "./account-draft": { readAccountDraft: () => ({}) }, "../use-student-access": { useStudentHasAccess: () => ({ hasAccess: false }) },
    "@/features/student/profile/career-api": {
      useGetCareerProfileQuery: () => ({}), useLazyGetCareerProfileQuery: query(saved.career),
      useSaveCareerProfileMutation: nothing, useIntakeCareerResumeMutation: nothing,
    },
    "../onboarding-status": component("features/student/onboarding/onboarding-status.ts", {}).exports,
  }, { window: { location: { search: "" }, scrollTo() {} } });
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
    assert.match(words(tree), /Could not load your onboarding progress\./);
    tryAgain(tree);
  }
  assert.ok(drawsStep(await show(), "ResumeRequiredStep"), "carries on where they were");
});

test("nobody is asked to pay before their resume has a file", async () => {
  // The name is kept from the moment a file is chosen, even when the upload then failed.
  const versions = [{ resumeVersionId: "v1", superseded: false }];
  const career = { completed: true, details: {}, resume_version_id: "v1", resume_file_id: null, resume_filename: "kavya.pdf" };
  assert.ok(drawsStep(await signUp([STUDENT], { career, versions })(), "ResumeRequiredStep"));
  assert.ok(drawsStep(await signUp([STUDENT], { career: { ...career, resume_file_id: "f1" }, versions })(), "SubscriptionStep"));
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
