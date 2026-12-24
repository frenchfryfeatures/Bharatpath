import assert from "node:assert/strict";
import { test } from "node:test";

import { blocksOnboarding } from "./onboarding-status.ts";

const ok = { isError: false };
const failed = (status) => ({ isError: true, error: { status } });

test("a failed background refresh keeps a verified student's quiz mounted offline", () => {
  assert.equal(blocksOnboarding(true, [ok, failed("FETCH_ERROR"), ok]), false);
  assert.equal(blocksOnboarding(true, [failed("TIMEOUT_ERROR"), failed("FETCH_ERROR"), ok]), false);
});

test("a server that is busy or restarting keeps it mounted too", () => {
  for (const status of [408, 429, 502, 503, 504]) {
    assert.equal(blocksOnboarding(true, [ok, failed(status), ok]), false, String(status));
    assert.equal(blocksOnboarding(false, [ok, failed(status), ok]), true, `${status}, nothing saved yet`);
  }
});

test("missing or incomplete onboarding still blocks when offline", () => {
  assert.equal(blocksOnboarding(false, [failed("FETCH_ERROR"), ok, ok]), true);
});

test("an HTTP refusal or unexpected error still blocks even alongside a network error", () => {
  for (const failure of [failed(401), failed(403), failed(500), failed("PARSING_ERROR"), { isError: true }]) {
    assert.equal(blocksOnboarding(true, [ok, failed("FETCH_ERROR"), failure]), true);
  }
});
