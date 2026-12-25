import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { component } from "./support/component.mjs";

/* A new password ends the sessions of every other device, and the page says so
   only when Cognito did it. The sign-in library here is the real one: it keeps
   a refusal of its own sign-out to itself, and the stand-in it had in these
   tests did not (2026-12-24). Only the network and the browser are played. */

/** What a browser keeps. `written` has every name that was ever put in it. */
class Storage {
  static written = [];
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) { this[key] = String(value); if (this === stored) Storage.written.push(key); }
  removeItem(key) { delete this[key]; }
}
const stored = new Storage();
globalThis.document = { cookie: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = { document, localStorage: stored, sessionStorage: new Storage() };
const library = {
  "aws-amplify": await import("aws-amplify"),
  "aws-amplify/auth": await import("aws-amplify/auth"),
  "aws-amplify/auth/cognito": await import("aws-amplify/auth/cognito"),
  "aws-amplify/utils": await import("aws-amplify/utils"),
};

const EMAIL = "asha@example.com";
const OLD = "Monsoon-2026";
const NEW = "Harvest-2027";
const refused = (type) => () => [400, { __type: type, message: "no" }];
const noConnection = () => { throw new TypeError("Failed to fetch"); };

/** Cognito, as far as these calls go: whose sessions can still be renewed. */
function cognito() {
  const server = { registered: EMAIL, refresh: new Set(), asked: [], on: {} };
  let issued = 0;
  const part = (claims) => Buffer.from(JSON.stringify(claims)).toString("base64url");
  server.signIn = () => {
    const n = ++issued;
    const now = Math.floor(Date.now() / 1000);
    const token = (more) => `${part({ alg: "RS256" })}.${part({ sub: "u1", jti: `${n}`, origin_jti: `${n}`, iat: now, exp: now + 1800, ...more })}.signed`;
    server.refresh.add(`refresh-${n}`);
    return { AccessToken: token({ username: "u1" }), IdToken: token({ "cognito:username": "u1" }), RefreshToken: `refresh-${n}`, ExpiresIn: 1800 };
  };
  const answers = {
    InitiateAuth: ({ AuthParameters: { USERNAME } }) => USERNAME !== server.registered ? refused("NotAuthorizedException")() : [200, {
      ChallengeName: "PASSWORD_VERIFIER",
      ChallengeParameters: { SRP_B: "b".repeat(700), SALT: "5a17".repeat(8), SECRET_BLOCK: "c2VjcmV0", USER_ID_FOR_SRP: "u1", USERNAME: "u1" },
    }],
    RespondToAuthChallenge: () => [200, { AuthenticationResult: server.signIn() }],
    ChangePassword: () => [200, {}],
    ForgotPassword: () => [200, {}],
    GlobalSignOut: () => { server.refresh.clear(); return [200, {}]; },
    RevokeToken: ({ Token }) => { server.refresh.delete(Token); return [200, {}]; },
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://cognito-idp.ap-south-1.amazonaws.com/");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("content-type"), "application/x-amz-json-1.1");
    const action = headers.get("x-amz-target").split(".")[1];
    server.asked.push(action);
    const [status, body] = await server.on[action]?.() ?? answers[action](JSON.parse(init.body));
    return new Response(JSON.stringify(body), { status });
  };
  return server;
}

/** The website's own files over that library, in one tab. */
function tab(pathname = "/login") {
  const went = [];
  const waiting = [];
  window.location = { pathname, replace: (url) => went.push(url) };
  const own = {
    window, document, atob, fetch: (...sent) => fetch(...sent),
    setTimeout: (late) => waiting.push(late), clearTimeout() {},
  };
  const email = component("lib/auth/email.ts", {}, own).exports;
  const signIn = component("lib/auth/cognito.ts", { ...library, "./email": email }, own).exports;
  const token = component("lib/auth/token.ts", {}, own).exports;
  const password = component("lib/auth/password.ts", { "@/lib/auth/cognito": signIn, "@/lib/auth/token": token }, own).exports;
  return { ...signIn, ...password, went, waitIsOver: () => waiting.splice(0).forEach((late) => late()) };
}
const mine = (name) => stored.getItem(Object.keys(stored).find((key) => key.endsWith(`.${name}`)) ?? "");
const pause = () => new Promise((resolve) => setTimeout(resolve, 60));
const until = async (there) => {
  for (let i = 0; !there(); i++) { assert.ok(i < 100, "it never came"); await pause(); }
};

beforeEach(() => {
  Object.keys(stored).forEach((key) => stored.removeItem(key));
  Storage.written = [];
});

for (const [what, answer, done] of [
  ["Cognito did it", undefined, true],
  ["Cognito refused", refused("NotAuthorizedException"), false],
  ["Cognito was too busy", refused("TooManyRequestsException"), false],
  ["the connection dropped", noConnection, false],
]) {
  test(`a changed password, when ${what}: the page says where the other devices stand`, async () => {
    const server = cognito();
    const elsewhere = server.signIn().RefreshToken;
    const page = tab("/student/profile");
    await page.signInWithCognito({ email: EMAIL, password: OLD, pool: "CANDIDATE" });
    await page.changeMyPassword(OLD, NEW, "CANDIDATE");
    const here = mine("refreshToken");
    assert.ok(server.refresh.has(here));
    server.on.GlobalSignOut = answer;
    await page.signOutAfterPasswordChange();

    assert.deepEqual(page.went, [`/login?as=student&password=${done ? "changed" : "changed-here"}`]);
    assert.equal(server.refresh.has(elsewhere), !done);
    assert.ok(!server.refresh.has(here), "this one is signed out either way");
    assert.deepEqual(Object.keys(stored), []);
  });

  test(`a reset password, when ${what}: the page knows, and this browser was given no session`, async () => {
    const server = cognito();
    const elsewhere = server.signIn().RefreshToken;
    server.on.GlobalSignOut = answer;
    assert.equal(await tab().signOutAfterPasswordReset({ email: EMAIL, password: NEW, pool: "BUSINESS" }), done);
    assert.deepEqual([...server.refresh], done ? [] : [elsewhere]);
    assert.deepEqual(Storage.written, []);
  });
}

test("once Cognito has answered, nothing slower changes what is said", async () => {
  const server = cognito();
  const page = tab("/employer/settings");
  await page.signInWithCognito({ email: EMAIL, password: OLD, pool: "BUSINESS" });
  server.on.RevokeToken = () => new Promise(() => {});
  await page.signOutAfterPasswordChange();
  assert.deepEqual(page.went, ["/login?as=employer&password=changed"]);
});

test("a reset for an account with an authenticator ends nothing, and says so", async () => {
  const server = cognito();
  const elsewhere = server.signIn().RefreshToken;
  server.on.RespondToAuthChallenge = () => [200, { ChallengeName: "SOFTWARE_TOKEN_MFA", ChallengeParameters: {}, Session: "code" }];
  assert.equal(await tab().signOutAfterPasswordReset({ email: EMAIL, password: NEW, pool: "BUSINESS" }), false);
  assert.ok(server.refresh.has(elsewhere));
});

test("a reset finds an account that was registered with capitals", async () => {
  const server = cognito();
  server.registered = "Asha@Example.com";
  assert.equal(await tab().signOutAfterPasswordReset({ email: "Asha@Example.com", password: NEW, pool: "CANDIDATE" }), true);
});

/** A reset whose sign-in is answered only when the test says so, after the page has stopped waiting for it. */
async function slowReset(pool) {
  const server = cognito();
  const elsewhere = server.signIn().RefreshToken;
  let answer;
  server.on.InitiateAuth = () => new Promise((resolve) => { answer = resolve; });
  const page = tab();
  const reset = page.signOutAfterPasswordReset({ email: EMAIL, password: NEW, pool });
  await until(() => answer);
  delete server.on.InitiateAuth;
  page.waitIsOver();
  assert.equal(await reset, false);
  return { server, page, elsewhere, answer };
}

test("a reset on a slow connection leaves nothing in this browser, however late the answer is", async () => {
  const { server, page, elsewhere, answer } = await slowReset("BUSINESS");
  // Asking for another code sets the library up again, for the browser's own storage.
  await page.requestPasswordResetCognito(EMAIL, "BUSINESS");
  answer();
  await until(() => server.asked.includes("RespondToAuthChallenge"));
  await pause();
  assert.deepEqual(Storage.written, []);
  // Nobody was told that the others are out, so they stay.
  assert.ok(!server.asked.includes("GlobalSignOut"));
  assert.ok(server.refresh.has(elsewhere));
  // The library is back on the browser's own storage for whoever comes next.
  await library["aws-amplify/auth"].signIn({ username: EMAIL, password: NEW });
  assert.ok(server.refresh.has(mine("refreshToken")));
});

for (const pool of ["BUSINESS", "CANDIDATE"]) {
  test(`somebody who signs in (${pool}) before a slow reset is answered keeps that session`, async () => {
    const { server, page, answer } = await slowReset("BUSINESS");
    const again = page.signInWithCognito({ email: EMAIL, password: NEW, pool });
    await pause();
    answer();
    const { status, accessToken } = await again;
    await pause();
    assert.equal(status, "COMPLETE");
    assert.equal(mine("accessToken"), accessToken);
    assert.ok(server.refresh.has(mine("refreshToken")), "it can still be renewed");
    assert.equal(Object.keys(stored).filter((key) => key.endsWith(".refreshToken")).length, 1);
    assert.ok(!server.asked.includes("GlobalSignOut"));
  });
}
