import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadSource(path, imports = {}, globals = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = {
    exports: {}, atob, process: { env: {} }, ...globals,
    require(name) {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  };
  vm.runInNewContext(compiled, context);
  return context.exports;
}

const { ApiError } = loadSource("../lib/api/errors.ts");
const messages = loadSource("../lib/api/error-message.ts", {
  "./errors": { ApiError }, "@/lib/format/labels": loadSource("../lib/format/labels.ts"),
});
const backendAuth = loadSource("../lib/auth/backend-auth.ts");
const tokenFor = (pool) => `header.${Buffer.from(JSON.stringify({
  iss: `https://cognito-idp.ap-south-1.amazonaws.com/${pool}`,
})).toString("base64url")}.signature`;
const candidateToken = tokenFor("candidate-pool");
const businessToken = tokenFor("business-pool");
const { poolOfToken } = loadSource("../lib/auth/refresh-session.ts", {
  "aws-amplify/auth": {},
  "@/lib/auth/cognito": { COGNITO_CONFIG: { candidatePoolId: "candidate-pool", businessPoolId: "business-pool" } },
  "@/lib/auth/token": {},
  "@/lib/auth/token-expiration": {},
});

function sessionService(token, responses, renewedToken = token, renewed = { status: "OK", token: renewedToken }) {
  return loadSource("../features/auth/services/auth.service.ts", {
    "@/lib/api/errors": { ApiError },
    "@/lib/api/error-message": messages,
    "@/lib/auth/staff-access": loadSource("../lib/auth/staff-access.ts"),
    "@/lib/auth/backend-auth": backendAuth,
    "@/lib/auth/referral": loadSource("../lib/auth/referral.ts", { "./backend-auth": backendAuth }),
    "@/lib/auth/handle-session-expired": {},
    "@/lib/auth/cognito": {},
    "@/lib/auth/refresh-session": {
      getFreshToken: async () => token,
      poolOfToken,
      refreshSession: async () => renewed,
    },
    "@/lib/auth/token": { setStoredToken() {} },
    "@/lib/auth/session": {},
  }, {
    fetch: async () => {
      const next = responses.shift();
      assert.ok(next, "unexpected extra backend call");
      return new Response(JSON.stringify(next.body), { status: next.status });
    },
  }).authService;
}

test("invite survives a reload and email verification without duplicating a click", async () => {
  const tags = { utm_source: "campus", utm_medium: "qr", utm_campaign: "winter", utm_content: "flyer", utm_term: "course" };
  const code = "BP-1234-5678-9ABC";
  const calls = [];
  const stored = new Map();
  const window = {
    location: new URL("https://example.org/signup/student/?" + new URLSearchParams({ ref: code, ...tags, step: "one" })),
    history: { replaceState(_state, _unused, url) { window.location = url; } },
  };
  const load = () => loadSource("../lib/auth/referral.ts", { "./backend-auth": backendAuth }, {
    window, URL, URLSearchParams, AbortSignal,
    sessionStorage: { getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v), removeItem: k => stored.delete(k) },
    fetch: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return Response.json({ journey_id: "journey" });
    },
  });
  const referral = load();
  referral.captureInvite();
  referral.captureInvite();
  assert.equal(window.location.search, "?step=one");
  assert.equal(referral.initialInvite(), code);
  await referral.beginInvite(code, "Asha@example.org");
  assert.deepEqual(calls, [
    { ...tags, code, event: "click" },
    { ...tags, code, event: "start", journey_id: "journey" },
  ]);
  const restored = load();
  assert.equal(restored.pendingInvite("someone@example.org"), undefined);
  assert.equal(restored.pendingInvite("asha@example.org"), "journey");
  restored.clearInvite();
  assert.equal(load().initialInvite(), "");
});

const noMembership = () => ({ status: 403, body: { code: "no_active_membership" } });

test("business session hydration preserves organisation onboarding instead of becoming a student", async () => {
  const result = await sessionService(businessToken, [noMembership()]).me();
  assert.equal(result.user.role, "EMPLOYER");
  assert.equal(result.path, "/employer");
  assert.equal(result.backendRole, "NO_ACTIVE_MEMBERSHIP");
});

test("a forbidden candidate session is rejected rather than sent to student signup", async () => {
  await assert.rejects(sessionService(candidateToken, [noMembership()]).me(),
    (error) => error instanceof ApiError && error.code === "no_active_membership");
});

test("business pool-role mismatches are not treated as onboarding", async () => {
  await assert.rejects(sessionService(businessToken, [
    { status: 403, body: { code: "pool_role_mismatch" } },
  ]).me(), (error) => error instanceof ApiError && error.code === "pool_role_mismatch");
});

test("renewed business tokens retain their pool", async () => {
  const result = await sessionService(businessToken, [
    { status: 401, body: { code: "invalid_token" } }, noMembership(),
  ]).me();
  assert.equal(result.user.role, "EMPLOYER");
});

test("a sign-in that could not be renewed for want of a connection is not called signed out", async () => {
  const expired = [{ status: 401, body: { code: "invalid_token" } }];
  await assert.rejects(sessionService(candidateToken, expired, candidateToken, { status: "UNAVAILABLE" }).me(), (error) => error.status === 503);
});

for (const [role, path] of [
  ["PLATFORM_ADMIN", "/admin"], ["EMPLOYER_OWNER", "/employer"],
  ["COLLEGE_ADMIN", "/college"], ["CANDIDATE", "/student"],
]) {
  test(`a backend ${role} membership selects ${path}`, async () => {
    const result = await sessionService(role === "CANDIDATE" ? candidateToken : businessToken, [
      { status: 200, body: { user_id: "test-user", role } },
    ]).me();
    assert.equal(result.path, path);
    assert.equal(result.backendRole, role);
  });
}

// A refused sign-in used to say "Your account does not have access to this
// portal. Contact support." whatever the server's reason was (2026-12-24).
for (const [token, status, code, said] of [
  [candidateToken, 403, "account_contact_in_use", "This email is already used for an employer or college account. Use a different email for your candidate account."],
  [businessToken, 403, "account_contact_in_use", "This email is already used by a candidate account. Use a different email for your business."],
  [candidateToken, 403, "account_email_unverified"],
  [candidateToken, 503, "sign_in_unavailable"],
  [businessToken, 403, "pool_role_mismatch"],
  [businessToken, 429, "rate_limited"],
  [businessToken, 403, "a_code_of_tomorrow", "Your account does not have access to this portal. Contact support."],
]) {
  test(`a sign-in refused with ${code} (${status}) says why`, async () => {
    const words = said ?? messages.messageForCode(code);
    assert.ok(words, `${code} has a sentence`);
    await assert.rejects(sessionService(token, [{ status, body: { code } }]).me(),
      (error) => error.message === words && error.status === status && error.code === code);
  });
}

// The answer carries how long to wait and the number Support can look up. Both
// used to be dropped here, so a person at the sign-in page was told neither.
test("a sign-in the server is too busy for says how long to wait", async () => {
  const busy = { status: 429, body: { code: "rate_limited", params: { retry_after_seconds: 200 } } };
  await assert.rejects(sessionService(candidateToken, [busy]).me(), /Please try again in about 4 minutes\./);
});

test("a sign-in that fails on our side gives the number Support can look up", async () => {
  const broken = { status: 500, body: { code: "internal_error", request_id: "3f9a1c2e77aa" } };
  await assert.rejects(sessionService(candidateToken, [broken]).me(), /tell Support this number: 3f9a1c2e\./);
});
