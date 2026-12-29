import { test } from "node:test";
import assert from "node:assert/strict";

import { component, drawn, nodes, tick, words } from "./support/component.mjs";

/* Changing a password ends every session, this one too (2026-12-24). A session
   already open elsewhere outlives a password change, and somebody who changes
   it because they are worried expects the opposite. */

/** The real `lib/auth/password.ts`, with the sign-in service faked. What Cognito itself does is in
    `sign-out-everywhere.test.mjs`; a refusal is an answer here as it is there, not an error. */
function password({ path = "/student/profile", change = async () => {}, everywhere = async () => true } = {}) {
  const log = [];
  const timers = [];
  const page = component("lib/auth/password.ts", {
    "@/lib/auth/cognito": {
      COGNITO_CONFIG: { candidatePoolId: "candidate", businessPoolId: "business" },
      changePasswordCognito: async (...sent) => { log.push(["change", ...sent]); await change(); },
      signOutEverywhereCognito: async () => { log.push(["everywhere"]); return everywhere(); },
      signOutEverywhereAs: async (sent, tooLate) => { log.push(["everywhere as", sent]); return everywhere(tooLate); },
    },
    "@/lib/auth/token": { getStoredToken: () => null, clearBrowserAuthStorage: () => log.push(["cleared"]) },
  }, {
    window: { location: { pathname: path, replace: (url) => log.push(["go", url]) } },
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => {},
  });
  return { log, timers, ...page.exports };
}

test("a changed password signs out every device, then this one, and goes to the right sign-in page", async () => {
  for (const [path, address] of [
    ["/student/profile", "/login?as=student&password=changed"],
    ["/employer/settings", "/login?as=employer&password=changed"],
    ["/college/settings", "/login?as=college&password=changed"],
    // Staff have no sign-in link of their own: the plain page has their choice.
    ["/admin/settings", "/login?password=changed"],
  ]) {
    const page = password({ path });
    await page.changeMyPassword("old one", "new one", "CANDIDATE");
    await page.signOutAfterPasswordChange();
    assert.deepEqual(page.log, [["change", "old one", "new one", "CANDIDATE"], ["everywhere"], ["cleared"], ["go", address]], path);
  }
});

test("this device is signed out even when the others could not be, and the page does not claim they were", async () => {
  for (const everywhere of [async () => false, async () => { throw new Error("no connection"); }]) {
    const refused = password({ everywhere });
    await refused.signOutAfterPasswordChange();
    assert.deepEqual(refused.log, [["everywhere"], ["cleared"], ["go", "/login?as=student&password=changed-here"]]);
  }

  const silent = password({ everywhere: () => new Promise(() => {}) });
  const left = silent.signOutAfterPasswordChange();
  await tick();
  assert.deepEqual(silent.log, [["everywhere"]], "it waits for an answer first");
  silent.timers.forEach((late) => late());
  await left;
  assert.deepEqual(silent.log.slice(1), [["cleared"], ["go", "/login?as=student&password=changed-here"]]);
});

test("a forgotten password that is reset signs out every device too", async () => {
  const sent = { email: "a@b.co", password: "New-one-1", pool: "BUSINESS" };
  const page = password();
  assert.equal(await page.signOutAfterPasswordReset(sent), true);
  assert.deepEqual(page.log, [["everywhere as", sent]]);

  // An authenticator is asked for, or there is no connection: nobody is told it was done.
  for (const everywhere of [async () => false, async () => { throw new Error("no connection"); }]) {
    assert.equal(await password({ everywhere }).signOutAfterPasswordReset(sent), false);
  }
});

test("a reset whose wait is over says so to whatever is still going on", async () => {
  let tooLate;
  const page = password({ everywhere: (late) => { tooLate = late; return new Promise(() => {}); } });
  const done = page.signOutAfterPasswordReset({ email: "a@b.co", password: "New-one-1", pool: "CANDIDATE" });
  await tick();
  assert.equal(tooLate(), false);
  page.timers.forEach((late) => late());
  assert.equal(await done, false);
  assert.equal(tooLate(), true);
});

/** The password window, filled in and sent. */
async function change(changeMyPassword) {
  const calls = [];
  const page = component("components/auth/change-password-modal.tsx", {
    "@/features/auth/hooks/use-signup-flow": { minPasswordLength: () => 8, passwordError: () => null },
    "@/lib/auth/cognito": { formatPasswordError: () => "Your current password is not right." },
    "@/lib/auth/password": {
      currentPasswordPool: () => "CANDIDATE", changeMyPassword,
      signOutAfterPasswordChange: async () => { calls.push("signed out"); },
    },
  });
  const draw = () => drawn(page.render(() => page.exports.ChangePasswordModal({
    open: true, onClose: () => calls.push("closed"), theme: "student", pool: "CANDIDATE",
  })));
  const { description } = nodes(page.render(() => page.exports.ChangePasswordModal({ open: true, onClose() {}, theme: "student", pool: "CANDIDATE" })))[0].props;
  const fields = nodes(page.render(() => page.exports.ChangePasswordModal({ open: true, onClose() {}, theme: "student", pool: "CANDIDATE" })))
    .filter((node) => typeof node.type === "function");
  ["old one", "New-one-1", "New-one-1"].forEach((value, i) => fields[i].props.onChange(value));
  nodes(draw()).find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  await tick();
  return { calls, description, text: words(draw()) };
}

test("the window signs out only once the password has really changed", async () => {
  const done = await change(async () => {});
  assert.deepEqual(done.calls, ["signed out"]);
  assert.doesNotMatch(done.text, /not right/);
  const refused = await change(async () => { throw new Error("no"); });
  assert.deepEqual(refused.calls, []);
  assert.match(refused.text, /Your current password is not right/);
});

test("the window says which device is signed out now, and which ones later", async () => {
  const { description } = await change(async () => {});
  assert.ok(description.endsWith(" You will be signed out on this device. Your other devices will be signed out within an hour."), description);
});

/** The sign-in page as it opens at an address. With `refusal`, every request it makes is refused with that sentence. */
function signInPage(address, refusal) {
  const refuse = async () => { throw new ApiError(refusal); };
  const went = [];
  const page = component("components/auth/login-form.tsx", {
    "@/features/auth/hooks/use-resend-wait": { useResendWait: () => ({ left: 0, start() {} }) },
    "@/lib/auth/sign-in-email": { takeSignInEmail: () => "" },
    "next/navigation": {
      useRouter: () => ({ replace: (url) => went.push(url) }),
      useSearchParams: () => new URL(address, "https://site.test").searchParams,
    },
    "@/store/hooks": { useAppDispatch: () => () => {} },
    "react-hook-form": { useForm: () => ({ register: () => ({}), handleSubmit: (fn) => fn, setValue() {}, watch: () => "", formState: { errors: {}, isSubmitting: false } }) },
    "@hookform/resolvers/zod": { zodResolver: () => undefined },
    "@/config/portal": { PORTAL_TYPES: { STUDENT: "student", EMPLOYER: "employer", COLLEGE: "college", ADMIN: "admin" } },
    "@/lib/api/errors": { ApiError },
    "@/lib/site": { CONTACT_EMAIL: "help@example.org" },
    "@/lib/auth/cognito": { signInWithCognito: refuse, requestPasswordResetCognito: refuse, formatPasswordError: (error) => error.message },
  }, { window: { setTimeout() {}, clearTimeout() {}, location: { origin: "https://site.test" } } });
  const draw = () => drawn(page.render(() => page.exports.LoginForm()));
  draw();
  const all = () => nodes(draw());
  const tree = draw();
  return {
    went, status: words(nodes(tree).filter((node) => node.props?.role === "status")), text: words(tree),
    said: () => all().find((node) => node.type === "ErrorState")?.props.message,
    mail: () => all().filter((node) => node.type === "a" && node.props.href.startsWith("mailto:")),
    press: (label) => all().find((node) => node.type === "button" && words(node).trim() === label).props.onClick(),
    typeEmail: (value) => all().find((node) => node.type === "input" && node.props.type === "email").props.onChange({ target: { value } }),
    async submit() {
      all().find((node) => node.type === "form").props.onSubmit({ email: "a@b.co", password: "x", preventDefault() {} });
      await tick();
    },
  };
}
class ApiError extends Error {}

test("the sign-in page says what happened, once, and keeps the account type", () => {
  const { status, went } = signInPage("/login?as=college&password=changed");
  assert.equal(status.trim(), "Your password is changed. Your other devices will be signed out within an hour. Sign in with your new password.");
  assert.equal(went[0], "/login?as=college", "a reload does not say it again");
});

test("when the other devices could not be signed out, the sign-in page says how to do it", () => {
  const { status, went } = signInPage("/login?password=changed-here");
  assert.equal(status.trim(), "Your password is changed. We could not sign out your other devices. To sign them out, change your password again after you sign in.");
  assert.equal(went[0], "/login");
});

test("an ordinary visit to the sign-in page says nothing about a password", () => {
  for (const address of ["/login", "/login?as=student", "/login?password=<b>x</b>", "/login?password=toString"]) {
    const { status, went } = signInPage(address);
    assert.equal(status.trim(), "");
    assert.deepEqual(went, []);
  }
});

test("an error that sends people to Support says where to write, on the sign-in page and on the reset", async () => {
  for (const refusal of [
    "This account is no longer active. If you think that is a mistake, contact Support.",
    "Something went wrong on our side. If it keeps happening, tell Support this number: 1a2b3c4d.",
  ]) {
    const page = signInPage("/login", refusal);
    assert.deepEqual(page.mail(), [], "not on every visit");
    await page.submit();
    assert.equal(page.said(), refusal);
    const [link, ...more] = page.mail();
    assert.match(link.props.href, /^mailto:help@example\.org(\?|$)/);
    assert.equal(words(link), "help@example.org");
    assert.deepEqual(more, []);
  }

  const reset = signInPage("/login", "The password for this account cannot be reset right now. Please contact Support.");
  reset.press("Forgot password?");
  reset.typeEmail("a@b.co");
  await reset.submit();
  assert.match(reset.said(), /cannot be reset/);
  assert.equal(reset.mail().length, 1);
});

test("any other error at sign-in has no address under it", async () => {
  const page = signInPage("/login", "Incorrect email or password.");
  await page.submit();
  assert.equal(page.said(), "Incorrect email or password.");
  assert.deepEqual(page.mail(), []);
});
