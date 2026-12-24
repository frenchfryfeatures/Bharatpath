import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { component, drawn, nodes, tick, words } from "./support/component.mjs";

/* What a person reads when the server says no (2026-12-24): what happened, what
   is safe, and what to do next. 154 of the server's codes had no words, so they
   read as "Some of the details provided are not valid." The app's side, and that
   both say the same, is mobile-app/tests/same-error-words.cjs. */
const messages = component("lib/api/error-message.ts", {
  "./errors": { ApiError: class ApiError extends Error {} },
  "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
}).exports;
const { getApiErrorMessage, messageForCode } = messages;
const said = (status, code, title, more = {}) => getApiErrorMessage({ status, data: { status, code, title, ...more } });

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
/** Every code the website has a sentence for. */
const worded = [...new Set([...read("lib/api/error-message.ts").matchAll(/^ {2}([a-z_]+):/gm)].map(([, code]) => code))]
  .filter((code) => messageForCode(code));

/** Every code the server's own refusals carry, from its source. */
function serverCodes() {
  const root = new URL("../../backend/app/", import.meta.url);
  const codes = new Set();
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!String(file).endsWith(".py")) continue;
    const source = fs.readFileSync(new URL(String(file).split(path.sep).join("/"), root), "utf8").replaceAll("\r\n", "\n");
    // `code = "..."` in an error's class, and `SomeError(code="...")` where it is raised.
    for (const [, body] of source.matchAll(/^class \w+\((?:\w*Error)\):\n((?: {4}.*\n|\s*\n)*)/gm)) {
      for (const [, code] of body.matchAll(/^ {4}code(?:: \w+)? = "([a-z_]+)"/gm)) codes.add(code);
    }
    for (const [, code] of source.matchAll(/\w+Error\(\s*(?:title=[^,]+,\s*)?code="([a-z_]+)"/g)) codes.add(code);
  }
  return codes;
}

/** Codes no customer is told about, and why. */
const NOT_FOR_PEOPLE = new Set([
  // Said by the status: these carry nothing of their own.
  "conflict", "internal_error", "invalid_token", "not_found", "permission_denied", "unauthenticated",
  "validation_error",
  // The server's own title is the reason, a different one each time.
  "invalid_listing",
  // `view_cap_reached` has two sentences, one for an hour and one for a day.
  "view_cap_reached",
  // Settings of ours that are wrong: a failure to whoever meets it.
  "analytics_floors_invalid", "application_expiry_rules_invalid", "assistant_match_threshold_invalid",
  "course_nudge_rules_invalid", "discovery_limits_invalid", "integrity_thresholds_invalid", "kyb_config_invalid",
  "match_weights_invalid", "nudge_rules_invalid", "renewal_policy_invalid", "resume_scoring_interval_invalid", "streak_rules_invalid",
  // Nobody is there to read it.
  "caller_gone",
  // Answers to other machines, and to our own background work.
  "callback_malformed", "callback_provider_unknown", "callback_signature_invalid", "callback_too_large",
  "course_completion_not_writable", "course_not_complete", "interview_evaluation_unavailable", "score_not_found",
  "score_replay_mismatch", "scoring_extraction_failed", "scoring_extraction_invalid", "scoring_extraction_unavailable",
  "timezone_required",
]);

test("every refusal a person can meet has a sentence", () => {
  const codes = serverCodes();
  assert.ok(codes.size > 250, `${codes.size} codes found in the server`);
  const silent = [...codes].filter((code) => !NOT_FOR_PEOPLE.has(code) && !messageForCode(code)).sort();
  assert.deepEqual(silent, [], "add words here, and in the app too when a student can meet the code");
});

test("a sentence is short, plain and says what to do", () => {
  assert.ok(worded.length > 250, `${worded.length} sentences`);
  for (const code of worded) {
    const sentence = messageForCode(code);
    assert.match(sentence, /^[A-Z].*\.$/, code);
    assert.ok(sentence.length <= 190, `${code}: ${sentence.length} letters`);
    assert.ok(sentence.split(/[.?] /).length <= 3, `${code}: three sentences at most`);
    assert.doesNotMatch(sentence, /!|\b(credit|loan|cibil|underwriting)/i, code);
    assert.doesNotMatch(sentence, /\b(server|backend|api|http|invalid|payload|cursor|parameter|null|undefined|token|sorry|oops|failed)\b/i, code);
  }
});

test("auto-renew that is only started still asks for the approval in the UPI app", () => {
  // The server answers the same whether or not the bank has approved it.
  const sentence = said(409, "mandate_exists", "Auto-renew is already set up");
  assert.match(sentence, /approve it there/);
  assert.doesNotMatch(sentence, /plan page/, "no page has that name");
  assert.doesNotMatch(sentence, /nothing more to do|already (switched )?on\b/);
});

test("a score is never explained by a refusal", () => {
  for (const code of worded) assert.doesNotMatch(messageForCode(code), /\b[7-9]\d\d\b|threshold|minimum score|points/i, code);
});

test("a refusal nobody has worded falls back to the server's own reason, never its general title", () => {
  assert.equal(said(409, "brand_new", "This seat is taken"), "This seat is taken");
  assert.equal(said(422, "brand_new", "Choose a parent first."), "Choose a parent first.");
  for (const [status, title] of [
    [403, "Permission denied"], [404, "Resource not found"], [409, "Resource state conflict"],
    [422, "Request failed validation"], [401, "Authentication required"], [401, "Invalid or expired token"],
    [429, "Too many requests"], [422, "Reminder rules are misconfigured"],
  ]) {
    const sentence = said(status, "brand_new", title);
    assert.doesNotMatch(sentence, new RegExp(title, "i"));
    assert.match(sentence, /\.$/, title);
  }
  assert.equal(said(401, "brand_new", "Invalid or expired token"), "Your session has expired. Please sign in again.");
});

test("a failure of ours ends with a short number for Support, when there is one", () => {
  const request_id = "3f9a1c2e-0d0b-4c55-9a51-1f2e3d4c5b6a";
  const ending = " If it keeps happening, tell Support this number: 3f9a1c2e.";
  for (const [status, code] of [[500, "internal_error"], [500, "streak_rules_invalid"], [503, "brand_new"], [504, undefined]]) {
    const sentence = said(status, code, "Internal error", { request_id });
    assert.ok(sentence.endsWith(ending), sentence);
    assert.equal(said(status, code, "Internal error"), sentence.slice(0, -ending.length));
  }
  // Refusals, and failures we have words for, need no number.
  for (const [status, code] of [[409, "conflict"], [404, "not_found"], [422, "validation_error"], [503, "payments_unavailable"]]) {
    assert.doesNotMatch(said(status, code, "Resource state conflict", { request_id }), /3f9a1c2e|this number/, code);
  }
});

test("a proxy's own page, when BharatPath is down, is not a mystery", () => {
  const page = { status: "PARSING_ERROR", originalStatus: 502, data: "<html>Bad gateway</html>", error: "SyntaxError" };
  assert.match(getApiErrorMessage(page), /temporarily unavailable/);
});

test("too many tries says how long to wait", () => {
  const wait = (seconds) => said(429, "rate_limited", "Too many requests", { params: { retry_after_seconds: seconds } });
  assert.match(wait(4), /in a few seconds\.$/);
  assert.match(wait(290), /in about 5 minutes\.$/);
  assert.match(wait(3550), /in about an hour\.$/);
  assert.match(said(429, "rate_limited", "Too many requests"), /wait a minute, then try again\.$/);
  assert.match(said(429, "brand_new", "Too many of these today", { params: { retry_after_seconds: 7200 } }), /in about 2 hours\.$/);
});

test("staff sending messages read why one was refused, not our code for it", async () => {
  const refused = (code) => ({ status: 403, data: { status: 403, code, title: "Permission denied" } });
  const unfinished = { status: 422, data: { detail: [{ loc: ["body", "translations", "hi", "body"], type: "string_too_long" }] } };

  const explanation = component("features/admin/communications.tsx", {
    "@/lib/api/error-message": messages, "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } },
  }).inside("explanation");
  assert.equal(explanation(refused("independent_approval_required")), messageForCode("independent_approval_required"));
  assert.match(explanation(unfinished), /^Could not complete this action\. Check the details/);

  let refusal = refused("independent_review");
  const page = component("features/admin/automation-library.tsx", {
    "@/lib/api/error-message": messages,
    "./shared/use-staff": { useMayAct: () => true },
    "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({
      useChangeAutomationMutation: () => [() => ({ unwrap: () => Promise.reject(refusal) }), {}],
    }) } },
  }, { window: { confirm: () => true } });
  const draft = { trigger: "saved", days: [1], windows: [1], ttl: 30, priority: 5, cooldown: 3, copies: { en: { title: "Still open", body: "Apply today" } } };
  const item = { code: "saved-job", version: 1, draft, live: null, versions: [] };
  const draw = () => drawn(page.render(() => page.exports.AutomationEditor({ item, destinations: {}, back() {}, done() {} })));
  const approve = async () => {
    nodes(draw()).find((node) => node.type === "button" && /Approve draft/.test(words(node))).props.onClick();
    await tick();
    return words(draw());
  };
  assert.ok((await approve()).includes(messageForCode("independent_review")));
  refusal = unfinished;
  assert.match(await approve(), /Unable to update\. Check permissions, translations/);
});

test("an address that cannot be added never says whose account it is", () => {
  assert.doesNotMatch(messageForCode("identity_cannot_add_member"), /account|candidate|student|employer/i);
  assert.match(messageForCode("identity_cannot_add_member"), /cannot be added.*spelling.*different/);
});
