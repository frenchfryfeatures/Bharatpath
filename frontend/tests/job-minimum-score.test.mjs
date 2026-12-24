// A new job asks for no minimum score unless the employer chooses one. It used
// to start at 750, so most candidates could not apply and nobody had decided
// that (launch test, flag 17).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component } from "./support/component.mjs";

const threshold = component("features/employer/jobs/create/threshold.ts", {}).exports;
const details = component("features/jobs/job-details.ts", { "./posting": component("features/jobs/posting.ts", {}).exports }).exports;
const form = component("features/employer/jobs/create/job-form-values.ts", { "./threshold": threshold, "@/features/jobs/job-details": details }).exports;

test("a new job has no minimum score", () => {
  assert.equal(threshold.thresholdForApi(form.initialJobFormValues().minScore), null);
});

test("the slider ends at the highest score a resume can earn", () => {
  const scoring = fs.readFileSync(new URL("../../backend/app/modules/scoring/domain.py", import.meta.url), "utf8");
  const number = (name) => Number(scoring.match(new RegExp(`^${name}: Final = (\\d+)`, "m"))[1]);
  const highest = number("BASE_SCORE") + number("MAX_RESUME_POINTS");
  assert.equal(threshold.sliderMax(threshold.THRESHOLD_MIN), highest);
  assert.equal(threshold.sliderMax(800), highest);
});

test("a job that already asks for more keeps its number until it is changed", () => {
  assert.equal(threshold.sliderMax(threshold.thresholdFromApi(950)), 950);
  assert.equal(threshold.thresholdForApi(950), 950);
});

test("the estimate speaks of a score only when one is asked for", () => {
  const few = { fewer_than_ten: true, approximate_count: null };
  const some = { fewer_than_ten: false, approximate_count: 40 };
  const none = threshold.THRESHOLD_MIN;
  assert.equal(threshold.reachSentence(few, 800), "Fewer than 10 candidates have this score, the minimum experience and the primary or first required skill. This is an estimate.");
  assert.equal(threshold.reachSentence(some, none), "About 40 candidates have the minimum experience and the primary or first required skill. This is an estimate.");
});
