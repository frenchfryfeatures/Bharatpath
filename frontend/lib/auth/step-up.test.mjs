import assert from "node:assert/strict";
import { test } from "node:test";

import { createStepUp, reasonSubject, REASON_HEADER, stepUpKind } from "./step-up.ts";

const refused = (status, code) => ({ error: { status, data: { code } } });
const NEEDS_REASON = refused(403, "access_reason_required");
const NEEDS_SIGN_IN = refused(401, "reauthentication_required");
const NEEDS_MFA = refused(403, "mfa_required");
const OK = { data: "ok" };

/** A server that answers from a script and records the headers each call sent. */
function server(...answers) {
  const sent = [];
  const send = async (headers) => {
    sent.push({ ...headers });
    return answers.length > 1 ? answers.shift() : answers[0];
  };
  return { send, sent };
}

/** A server that wants a reason, then answers. */
function guarded() {
  const sent = [];
  const send = async (headers) => {
    sent.push({ ...headers });
    return headers[REASON_HEADER] ? OK : NEEDS_REASON;
  };
  return { send, sent };
}

function person({ reason = "Checking a complaint", signsIn = true } = {}) {
  const log = { asked: [], signIns: 0, mfa: 0 };
  const ui = {
    askReason: async (request) => {
      log.asked.push(request.subject);
      return reason;
    },
    confirmIdentity: async () => {
      log.signIns += 1;
      return signsIn;
    },
    needAuthenticator: () => {
      log.mfa += 1;
    },
  };
  return { ui, log };
}

const read = (path, who = "u1") => ({ method: "GET", path, who });
const write = (path, who = "u1") => ({ method: "POST", path, who });

test("recognises the three refusals the console can answer", () => {
  assert.equal(stepUpKind(NEEDS_REASON.error), "reason");
  assert.equal(stepUpKind(NEEDS_SIGN_IN.error), "reauth");
  assert.equal(stepUpKind(NEEDS_MFA.error), "mfa");
  assert.equal(stepUpKind({ status: 403, data: { code: "permission_denied" } }), null);
  assert.equal(stepUpKind({ status: 401, data: { code: "account_inactive" } }), null);
  assert.equal(stepUpKind(undefined), null);
});

test("one candidate's records are one subject, and so are the leads", () => {
  assert.equal(reasonSubject("/admin/candidates/abc/resume"), reasonSubject("/admin/candidates/abc/onboarding"));
  assert.notEqual(reasonSubject("/admin/candidates/abc/resume"), reasonSubject("/admin/candidates/xyz/resume"));
  assert.equal(reasonSubject("/admin/leads?limit=10"), reasonSubject("/admin/leads/summary"));
  assert.equal(reasonSubject("/admin/analytics/strips/leads?start=1"), reasonSubject("/admin/leads"));
  assert.equal(reasonSubject("/admin/audit-events?cursor=a"), "/admin/audit-events");
});

test("asks for a reason and sends the request again with it", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  const { send, sent } = guarded();

  const result = await stepUp.run(send, write("/admin/discount-codes"));

  assert.equal(result, OK);
  assert.equal(log.asked.length, 1);
  assert.equal(sent.length, 2);
  assert.equal(sent[1][REASON_HEADER], "Checking%20a%20complaint");
});

test("a reason in Hindi survives the header", async () => {
  const { ui } = person({ reason: "  शिकायत की जाँच  " });
  const { send, sent } = guarded();
  await createStepUp(ui).run(send, write("/admin/discount-codes"));
  assert.equal(decodeURIComponent(sent[1][REASON_HEADER]), "शिकायत की जाँच");
});

test("saying no leaves the refusal as it was, and sends nothing more", async () => {
  const { ui } = person({ reason: null });
  const { send, sent } = guarded();
  assert.equal(await createStepUp(ui).run(send, write("/admin/discount-codes")), NEEDS_REASON);
  assert.equal(sent.length, 1);
});

test("reading the same subject again does not ask twice", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  await stepUp.run(guarded().send, read("/admin/leads?page=1"));
  const second = guarded();
  await stepUp.run(second.send, read("/admin/leads?page=2"));
  assert.equal(log.asked.length, 1);
  assert.equal(second.sent.length, 1);
  assert.ok(second.sent[0][REASON_HEADER]);
});

test("changing something always asks", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  await stepUp.run(guarded().send, write("/admin/tenants/a/suspend"));
  await stepUp.run(guarded().send, write("/admin/tenants/a/suspend"));
  assert.equal(log.asked.length, 2);
});

test("requests that arrive together share one question", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  const results = await Promise.all([
    stepUp.run(guarded().send, read("/admin/leads")),
    stepUp.run(guarded().send, read("/admin/leads/summary")),
    stepUp.run(guarded().send, read("/admin/analytics/strips/leads")),
  ]);
  assert.deepEqual(results, [OK, OK, OK]);
  assert.equal(log.asked.length, 1);
});

test("one person's reason is never sent for another", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  await stepUp.run(guarded().send, read("/admin/leads", "u1"));
  const next = guarded();
  await stepUp.run(next.send, read("/admin/leads", "u2"));
  assert.equal(log.asked.length, 2);
  assert.equal(next.sent[0][REASON_HEADER], undefined);
});

test("a reason goes stale", async () => {
  let time = 0;
  const { ui, log } = person();
  const stepUp = createStepUp(ui, { now: () => time, ttlMs: 1000 });
  await stepUp.run(guarded().send, read("/admin/leads"));
  time = 1001;
  await stepUp.run(guarded().send, read("/admin/leads"));
  assert.equal(log.asked.length, 2);
});

test("signing out forgets reasons", async () => {
  const { ui, log } = person();
  const stepUp = createStepUp(ui);
  await stepUp.run(guarded().send, read("/admin/leads"));
  stepUp.forget();
  await stepUp.run(guarded().send, read("/admin/leads"));
  assert.equal(log.asked.length, 2);
});

test("a stale sign-in is confirmed and the same reason is sent again", async () => {
  const { ui, log } = person();
  const { send, sent } = server(NEEDS_REASON, NEEDS_SIGN_IN, OK);
  const result = await createStepUp(ui).run(send, write("/admin/access/staff"));
  assert.equal(result, OK);
  assert.equal(log.signIns, 1);
  assert.equal(sent.length, 3);
  assert.equal(sent[2][REASON_HEADER], sent[1][REASON_HEADER]);
});

test("declining to confirm sends nothing more", async () => {
  const { ui } = person({ signsIn: false });
  const { send, sent } = server(NEEDS_REASON, NEEDS_SIGN_IN, OK);
  assert.equal(await createStepUp(ui).run(send, write("/admin/access/staff")), NEEDS_SIGN_IN);
  assert.equal(sent.length, 2);
});

test("a server that still says sign in again is not asked for ever", async () => {
  const { ui, log } = person();
  const { send, sent } = server(NEEDS_REASON, NEEDS_SIGN_IN);
  assert.equal(await createStepUp(ui).run(send, write("/admin/access/staff")), NEEDS_SIGN_IN);
  assert.equal(log.signIns, 1);
  assert.equal(sent.length, 3);
});

test("no authenticator: say so, and do not send again", async () => {
  const { ui, log } = person();
  const { send, sent } = server(NEEDS_REASON, NEEDS_MFA);
  assert.equal(await createStepUp(ui).run(send, write("/admin/access/staff")), NEEDS_MFA);
  assert.equal(log.mfa, 1);
  assert.equal(sent.length, 2);
});

test("an ordinary answer passes straight through", async () => {
  const { ui, log } = person();
  const { send, sent } = server(OK);
  assert.equal(await createStepUp(ui).run(send, read("/admin/dashboard")), OK);
  assert.deepEqual([sent.length, log.asked.length, log.signIns, log.mfa], [1, 0, 0, 0]);
});
