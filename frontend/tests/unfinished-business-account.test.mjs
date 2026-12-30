// A business that signed up but never named its organisation. Signing in, or
// coming back to the sign-up page, must open the step it stopped at. It used to
// be asked for a new account with the same email, which is refused, or sent to
// a dashboard where nothing can load (launch test, flag 20).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick } from "./support/component.mjs";

const shows = (tree, name) => nodes(tree).some((node) => node.type === name);

const STAFF = component("lib/auth/staff-access.ts", {}).exports;
const access = component("lib/auth/route-access.ts", { "@/lib/auth/staff-access": STAFF }).exports;
const PORTAL_TYPES = { STUDENT: "student", EMPLOYER: "employer", COLLEGE: "college", ADMIN: "admin" };
const store = {
  "@/config/portal": { PORTAL_TYPES },
  "@/lib/auth/token": { setStoredToken() {}, clearStoredToken() {} },
  "@/store/hooks": { useAppDispatch: () => () => {} },
  "@/store/api/base-api": { baseApi: { util: { resetApiState: () => ({}) } } },
  "@/store/common/slices/auth.slice": { setUser: (value) => value, clearUser: () => ({}) },
  "@/store/common/slices/tenant.slice": { setTenant: (value) => value, clearTenant: () => ({}) },
};
const unfinished = {
  user: { id: "", email: "hr@acme.test", name: "hr@acme.test", role: "EMPLOYER" },
  portal: "employer", path: "/employer", backendRole: "NO_ACTIVE_MEMBERSHIP", needsOrganisation: true,
};
const owner = { ...unfinished, user: { ...unfinished.user, id: "1" }, backendRole: "EMPLOYER_OWNER", needsOrganisation: false };

async function returnTo(identity) {
  const page = component("features/employer/onboarding/components/employer-signup.tsx", {
    ...store, "@/features/auth/services/auth.service": { authService: { me: async () => identity } },
  });
  page.render(() => page.exports.EmployerSignup());
  await tick();
  return page.render(() => page.exports.EmployerSignup());
}

test("coming back to the employer sign-up opens the organisation step", async () => {
  const tree = await returnTo(unfinished);
  assert.ok(shows(tree, "OrganisationStep"));
  assert.ok(!shows(tree, "AccountStep"), "never asked for a second account");
});

test("an owner still goes on to business verification", async () => {
  assert.equal((await returnTo(owner)).type, "KybWizard");
});

test("a college that landed on the employer step is shown the way to its own", async () => {
  const links = nodes(await returnTo(unfinished)).map((node) => node.props?.href);
  assert.ok(links.includes("/signup/college"));
});

async function signIn(as, result) {
  const went = [];
  const signedOut = [];
  const page = component("components/auth/login-form.tsx", {
    "@/features/auth/hooks/use-resend-wait": { useResendWait: () => ({ left: 0, start() {} }) },
    "@/lib/auth/sign-in-email": { takeSignInEmail: () => "" },
    ...store,
    "next/navigation": { useRouter: () => ({ replace: (to) => went.push(to) }), useSearchParams: () => new URLSearchParams(as === "admin" ? "" : `as=${as}`) },
    "react-hook-form": { useForm: () => ({
      register: () => ({}), setValue() {}, clearErrors() {}, getValues: () => "", watch: () => "",
      handleSubmit: (fn) => () => fn({ email: "hr@acme.test", password: "secret" }), formState: { errors: {}, isSubmitting: false },
    }) },
    "@hookform/resolvers/zod": { zodResolver: () => ({}) },
    "@/lib/api/errors": { ApiError: class ApiError extends Error {} },
    "@/lib/auth/cognito": { signInWithCognito: async () => ({ status: "COMPLETE", accessToken: "token" }), formatCognitoError: () => "" },
    "@/lib/auth/backend-auth": { backendBaseUrl: () => "" },
    "@/lib/auth/route-access": access,
    "@/features/auth/services/auth.service": { authService: { loginWithToken: async () => result, logout: async () => { signedOut.push(true); } } },
    "@/features/auth/hooks/use-signup-flow": { minPasswordLength: () => 8, passwordError: () => null },
  });
  const show = () => page.render(() => page.exports.LoginForm());
  if (as === "admin") nodes(show()).find((node) => node.props?.onClick && /admin/i.test(JSON.stringify(node.props))).props.onClick();
  await nodes(show()).find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await tick();
  return { went, signedOut: signedOut.length, page: show() };
}

test("signing in with an unfinished account opens its own sign-up", async () => {
  assert.deepEqual((await signIn("employer", unfinished)).went, ["/signup/employer"]);
  assert.deepEqual((await signIn("college", unfinished)).went, ["/signup/college"]);
});

test("signing in with a finished account opens the portal", async () => {
  assert.deepEqual((await signIn("employer", owner)).went, ["/employer"]);
});

test("the portal does not open for an account with no organisation", () => {
  const user = { ...unfinished.user, backendRole: "NO_ACTIVE_MEMBERSHIP" };
  assert.equal(access.canAccessPortalPath(user, "employer", "/employer"), false);
  assert.equal(access.homeForUser(user, "employer"), "/signup/employer");
  assert.equal(access.homeForUser(user, "college"), "/signup/college");
  const member = { ...user, backendRole: "EMPLOYER_VIEWER" };
  assert.equal(access.canAccessPortalPath(member, "employer", "/employer/jobs"), true);
  assert.equal(access.homeForUser(member, "admin"), "/employer");
});

test("the staff tab refuses an account with no staff access, and says so", async () => {
  const { went, signedOut, page } = await signIn("admin", unfinished);
  assert.deepEqual(went, []);
  assert.equal(signedOut, 1, "nobody is left half signed in");
  const error = nodes(page).find((node) => node.type === "ErrorState");
  assert.match(error?.props.message ?? "", /no staff access/i);
});
