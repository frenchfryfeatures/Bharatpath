// The first pages of sign-up: the slides, Create your account and the emailed
// code, and signing in with an email that was never confirmed (2026-12-29).
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const names = component("lib/career/full-name.ts", {}).exports;
const rules = component("features/student/onboarding/sign-up-rules.ts", { "@/lib/career/full-name": names }).exports;
const GOOD = { fullName: "Kavya Nair", email: "kavya@example.com", phone: "+919876543210", password: "Password1", confirmPassword: "Password1", agreed: true };

test("one thing is asked for at a time, in the order of the form", () => {
  const wrong = { fullName: "", email: "", phone: "", password: "", confirmPassword: "x", agreed: false };
  const asked = [];
  for (;;) {
    const problem = rules.signUpProblem(wrong);
    if (!problem) break;
    asked.push(problem.field);
    const box = problem.field === "terms" ? "agreed" : problem.field;
    wrong[box] = GOOD[box];
  }
  assert.deepEqual(asked, ["fullName", "email", "phone", "password", "confirmPassword", "terms"]);
});

test("a password needs eight characters, both cases and a number, and no symbol", () => {
  const says = (password) => rules.signUpProblem({ ...GOOD, password, confirmPassword: password })?.message ?? null;
  assert.equal(says("Pass1"), "Password must be at least 8 characters long.");
  for (const password of ["password1", "PASSWORD1", "Passwords"]) assert.match(says(password), /uppercase, lowercase and a number/);
  assert.equal(says("Password1"), null);
});

/** Create your account. `register` answers whether the account was made. */
function account({ register = async () => true, phase = "DETAILS", left = 0, error = null } = {}) {
  const calls = [];
  const flow = {
    phase, email: "kavya@example.com", error, notice: null, busy: false, existingAccount: false,
    register: async (...given) => { calls.push(["register", ...given]); const made = await register(); if (made) flow.phase = "CONFIRM"; return made; },
    confirm: async (code) => { calls.push(["confirm", code]); }, resend: async () => { calls.push(["resend"]); return true; }, back() {},
  };
  const page = component("features/student/onboarding/components/account-steps.tsx", {
    "../sign-up-rules": rules,
    "@/lib/career/full-name": names,
    "@/components/auth/code-boxes": { CODE_LENGTH: 6, CodeBoxes: "CodeBoxes" },
    "@/features/auth/hooks/use-resend-wait": { useResendWait: () => ({ left, start: () => calls.push(["wait"]) }) },
    "@/features/auth/hooks/use-signup-flow": { useSignupFlow: () => flow },
    "@/lib/auth/kept-sign-up": { keepSignUp: (typed) => calls.push(["keep", { ...typed }]) },
    "@/lib/auth/referral": { initialInvite: () => "", clearInvite() {} },
    "@/lib/ui/focus-form-error": { focusFormError: (_, [id]) => calls.push(["focus", id]) },
    "./account-draft": { readAccountDraft: () => ({ fullName: "", email: "", phone: "" }), writeAccountDraft() {}, clearAccountDraft() {} },
    "./ui": { ErrorNote: "ErrorNote", Field: "Field", PillButton: "PillButton", StepHeader: "StepHeader", fieldBorder: () => "", fieldClass: "" },
  });
  const show = () => page.render(() => page.exports.AccountStep({ onBack() {}, onSignedUp() {} }));
  const box = () => nodes(show()).find((node) => node.type === "SignUpTerms").props;
  const fill = (form) => {
    for (const [id, value] of [["signup-full-name", form.fullName], ["signup-email", form.email]]) nodes(show()).find((node) => node.type === "input" && node.props.id === id).props.onChange({ target: { value } });
    nodes(show()).find((node) => node.type === "PhoneNumberInput").props.onChange(form.phone);
    for (const field of ["password", "confirmPassword"]) nodes(show()).find((node) => node.props.field === field).props.onChange(form[field]);
    box().onChange(form.agreed);
  };
  const submit = async () => { nodes(show()).find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} }); await tick(); };
  return { show, fill, submit, calls, box };
}

test("the first wrong answer is said beside its box, and nothing is sent", async () => {
  const page = account();
  page.fill({ ...GOOD, email: "kavya" });
  await page.submit();
  assert.deepEqual(page.calls, [["focus", "signup-email"]]);
  const said = nodes(page.show()).filter((node) => node.type === "Field" && node.props.error).map((node) => [node.props.label, node.props.error]);
  assert.deepEqual(said, [["Email address *", "Please enter a valid email address."]]);
});

test("nobody makes an account without ticking the box, which is just above the button", async () => {
  const page = account();
  page.fill({ ...GOOD, agreed: false });
  await page.submit();
  assert.deepEqual(page.calls, [["focus", "signup-terms"]]);
  assert.equal(page.box().error, "Tick the box to create your account.");
  page.box().onChange(true);
  assert.equal(page.box().error, undefined, "the words go as soon as it is ticked");
  const order = nodes(page.show()).map((node) => node.props.field ?? node.type);
  const at = order.indexOf("SignUpTerms");
  assert.ok(order.lastIndexOf("confirmPassword") < at);
  assert.equal(order[at + 1], "PillButton");
  await page.submit();
  assert.equal(page.calls[1][0], "register");
});

test("the name and the number wait for the account, and the password never does", async () => {
  const page = account();
  page.fill({ ...GOOD, email: " Kavya@Example.com" });
  await page.submit();
  assert.deepEqual(page.calls[0], ["register", "kavya@example.com", "Password1", ""]);
  assert.deepEqual(page.calls[1], ["keep", { email: "kavya@example.com", fullName: "Kavya Nair", phone: "+919876543210" }]);
  assert.deepEqual(page.calls[2], ["wait"]);
  const refused = account({ register: async () => false });
  refused.fill(GOOD);
  await refused.submit();
  assert.deepEqual(refused.calls.map(([name]) => name), ["register"], "nothing is kept for an account that was not made");
});

test("another code can be asked for only after the wait", async () => {
  const waiting = account({ phase: "CONFIRM", left: 12 });
  assert.match(words(waiting.show()), /Resend in\s+12\s*s/);
  assert.doesNotMatch(words(waiting.show()), /Resend Code/);
  const page = account({ phase: "CONFIRM" });
  nodes(page.show()).find((node) => node.type === "button" && /Resend Code/.test(words(node))).props.onClick();
  await tick();
  assert.deepEqual(page.calls, [["resend"], ["wait"]]);
  nodes(page.show()).find((node) => node.type === "CodeBoxes").props.onComplete("123456");
  assert.deepEqual(page.calls.at(-1), ["confirm", "123456"]);
});

test("six digits are sent once, however they arrive", () => {
  const page = component("components/auth/code-boxes.tsx", {});
  let value = ""; const sent = [];
  const box = () => nodes(page.render(() => page.exports.CodeBoxes({ label: "Code", value, onChange: (next) => { value = next; }, onComplete: (code) => sent.push(code) }))).find((node) => node.type === "input");
  const type = (text) => box().props.onChange({ target: { value: text } });
  type("12a34"); assert.equal(value, "1234"); assert.deepEqual(sent, []);
  type("12 34 56 78"); assert.equal(value, "123456"); assert.deepEqual(sent, ["123456"]);
  type("123456"); assert.deepEqual(sent, ["123456"], "the browser says it twice");
  type("12345"); type("123457"); assert.deepEqual(sent, ["123456", "123457"]);
  assert.equal(box().props.autoComplete, "one-time-code");
});

test("the wait counts down by the clock", () => {
  const realNow = Date.now; let now = 1_000_000; let beat;
  Date.now = () => now;
  try {
    const hook = component("features/auth/hooks/use-resend-wait.ts", {}, { Date, window: { setInterval: (fn) => { beat = fn; return 1; }, clearInterval() {} } });
    const read = () => hook.render(() => hook.exports.useResendWait(30));
    read().start();
    assert.equal(read().left, 30);
    now += 12_400; beat();
    assert.equal(read().left, 18);
    now += 60_000; beat();
    assert.equal(read().left, 0);
  } finally { Date.now = realNow; }
});

test("the slides go round, and stop for whoever wants to read", () => {
  const { exports: content } = component("features/student/onboarding/components/welcome-words.ts", {});
  const page = component("features/student/onboarding/components/welcome-slides.tsx", {
    "./welcome-words": content, "./welcome-slides.module.css": { default: { slides: "slides", timer: "timer" }, __esModule: true },
  }, { document: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} } });
  const show = () => drawn(page.render(() => page.exports.WelcomeSlides({})));
  const shown = () => nodes(show()).find((node) => node.props["aria-roledescription"] === "slide" && !node.props["aria-hidden"]).props["aria-label"];
  const press = (label) => nodes(show()).find((node) => node.type === "button" && node.props["aria-label"] === label).props.onClick();
  const timer = () => nodes(show()).find((node) => node.props.onAnimationEnd).props;
  assert.equal(shown(), "Slide 1 of 5");
  timer().onAnimationEnd(); assert.equal(shown(), "Slide 2 of 5");
  press("Previous slide"); press("Previous slide"); assert.equal(shown(), "Slide 5 of 5");
  press("Next slide"); assert.equal(shown(), "Slide 1 of 5");
  assert.equal(timer().style.animationPlayState, undefined);
  press("Pause slides"); assert.equal(timer().style.animationPlayState, "paused");
  press("Play slides"); assert.equal(timer().style.animationPlayState, undefined);
});

/** The sign-in page of an email that was never confirmed. `then`: what signing in answers after the code. */
function signIn(then) {
  const calls = [];
  const answers = [{ status: "CONFIRM_SIGN_UP_REQUIRED" }, then];
  const typed = { email: "kavya@example.com", password: "Password1", pool: "CANDIDATE" };
  const form = component("components/auth/login-form.tsx", {
    "next/navigation": { useRouter: () => ({ replace: (to) => calls.push(["went", to]) }), useSearchParams: () => new URLSearchParams("as=student") },
    "@/config/portal": { PORTAL_TYPES: { STUDENT: "student", EMPLOYER: "employer", COLLEGE: "college", ADMIN: "admin" } },
    "@/features/auth/hooks/use-resend-wait": { useResendWait: () => ({ left: 0, start: () => calls.push(["wait"]) }) },
    "@/features/auth/services/auth.service": { authService: { loginWithToken: async () => ({ user: {}, portal: "student", path: "/student" }) } },
    "@hookform/resolvers/zod": { zodResolver: () => undefined },
    "@/lib/api/errors": { ApiError: Error },
    "@/lib/auth/cognito": {
      signInWithCognito: async ({ password }) => { calls.push(["sign in", password]); const answer = answers.shift(); if (answer instanceof Error) throw answer; return answer; },
      resendSignUpCodeCognito: async (email) => { calls.push(["code", email]); },
      confirmSignUpCognito: async (email, code) => { calls.push(["confirm", email, code]); },
      formatCognitoError: (error) => error.message,
    },
    "@/lib/auth/sign-in-email": { takeSignInEmail: () => typed.email },
    "@/lib/auth/token": { setStoredToken() {} },
    "@/store/api/base-api": { baseApi: { util: { resetApiState() {} } } },
    "@/store/common/slices/auth.slice": { setUser() {} }, "@/store/common/slices/tenant.slice": { setTenant() {} },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "react-hook-form": { useForm: () => ({ register: () => ({}), handleSubmit: (fn) => () => fn(typed), getValues: () => typed, setValue() {}, watch: () => typed.email, formState: { errors: {}, isSubmitting: false } }) },
  });
  const show = () => drawn(form.render(() => form.exports.LoginForm()));
  const code = () => nodes(show()).find((node) => node.type === "EmailedCode");
  return { calls, show, code, submit: async () => { nodes(show()).find((node) => node.type === "form").props.onSubmit(); await tick(); } };
}

test("an email never confirmed gets one code, and is signed in with the password already typed", async () => {
  const page = signIn({ status: "COMPLETE", accessToken: "t" });
  await page.submit();
  assert.deepEqual(page.calls, [["sign in", "Password1"], ["code", "kavya@example.com"], ["wait"]]);
  page.code().props.onCode("123456");
  page.code().props.onSubmit();
  await tick();
  assert.deepEqual(page.calls.slice(3), [["confirm", "kavya@example.com", "123456"], ["sign in", "Password1"], ["went", "/student"]]);
});

test("when that sign-in fails, they are told the email is confirmed and can sign in", async () => {
  const page = signIn(new Error("Cannot reach BharatPath."));
  await page.submit();
  page.code().props.onCode("123456");
  page.code().props.onSubmit();
  await tick();
  assert.equal(page.code(), undefined);
  assert.match(words(page.show()), /Email confirmed\. Sign in to continue\./);
  assert.equal(nodes(page.show()).find((node) => node.type === "ErrorState").props.message, "Cannot reach BharatPath.");
});

test("the website and the app say the same on these pages", () => {
  const app = (file) => fs.readFileSync(new URL(`../../mobile-app/${file}`, import.meta.url), "utf8").replace(/&amp;/g, "&").replace(/&apos;/g, "'");
  const slides = app("screens/onboarding/WelcomeSlides.tsx");
  const { WELCOME_SLIDES } = component("features/student/onboarding/components/welcome-words.ts", {}).exports;
  assert.equal(slides.match(/^ {4}title: '/gm).length, WELCOME_SLIDES.length);
  for (const { title, text, note } of WELCOME_SLIDES) for (const said of [title, text, note]) assert.ok(slides.includes(said), said);

  const form = app("screens/auth/SignUpScreen.tsx");
  for (const wrong of [
    { email: "" }, { email: "kavya" }, { phone: "" }, { password: "x", confirmPassword: "x" },
    { password: "password", confirmPassword: "password" }, { confirmPassword: "x" }, { agreed: false },
  ]) {
    const { message } = rules.signUpProblem({ ...GOOD, ...wrong });
    assert.ok(form.includes(message), message);
  }
  const needs = app("services/profile/onboarding.ts");
  for (const { label } of rules.PASSWORD_RULES) assert.ok(needs.includes(label), label);

  const verify = app("screens/auth/EmailVerificationScreen.tsx");
  for (const said of ["Verify Email", "Check your inbox", "Verify & Continue", "Didn't receive the email?", "Resend Code", "New verification code sent to your email!"]) {
    assert.ok(verify.includes(said), said);
    assert.ok(fs.readFileSync(new URL("../features/student/onboarding/components/account-steps.tsx", import.meta.url), "utf8").replace(/&amp;/g, "&").replace(/&apos;/g, "'").includes(said), said);
  }
});
