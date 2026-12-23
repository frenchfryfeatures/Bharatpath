import assert from "node:assert/strict";
import { test } from "node:test";

import { inactivityText, passRate, statusLabel } from "./course-learners.ts";

test("every status has words", () => {
  assert.deepEqual(
    ["NOT_STARTED", "IN_PROGRESS", "STALLED", "INACTIVE", "COMPLETED"].map(statusLabel),
    ["Not started", "In progress", "Stalled", "Inactive", "Completed"],
  );
});

test("time away is said in days, and a finished learner is not away", () => {
  assert.equal(inactivityText(0, "IN_PROGRESS"), "Active today");
  assert.equal(inactivityText(1, "IN_PROGRESS"), "Inactive 1 day");
  assert.equal(inactivityText(9, "STALLED"), "Inactive 9 days");
  assert.equal(inactivityText(45, "INACTIVE"), "Inactive 45 days");
  assert.equal(inactivityText(90, "COMPLETED"), "Finished");
});

test("someone who never opened it is counted from the day they bought it", () => {
  assert.equal(inactivityText(0, "NOT_STARTED"), "Never opened, bought today");
  assert.equal(inactivityText(1, "NOT_STARTED"), "Never opened, bought 1 day ago");
  assert.equal(inactivityText(12, "NOT_STARTED"), "Never opened, bought 12 days ago");
});

test("a pass rate is of the people who tried, and nothing when nobody did", () => {
  assert.equal(passRate(3, 4), "75%");
  assert.equal(passRate(0, 4), "0%");
  assert.equal(passRate(0, 0), "–");
});
