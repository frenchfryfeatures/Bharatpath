import assert from "node:assert/strict";
import { test } from "node:test";
import { searchLabels } from "./search-filters.ts";

const filters = {
  skills: ["React", "AWS"],
  cities: ["Gurgaon", "Delhi"],
  bands: [],
  badges: [],
  min_months: 36,
  max_months: null,
  max_salary_inr: 1200000,
  top: 10,
};

test("the history summary preserves inclusive limits and city alternatives", () => {
  assert.deepEqual(searchLabels(filters), [
    "React",
    "AWS",
    "Gurgaon or Delhi",
    "At least 3 yr",
    "Expected pay up to 12 LPA",
    "Top 10",
  ]);
});

test("a pay limit is named by the end of its step", () => {
  const pay = (min_salary_inr, max_salary_inr) =>
    searchLabels({ ...filters, min_salary_inr, max_salary_inr }).filter((l) => l.includes("pay"));
  assert.deepEqual(pay(1000001, 1500000), ["Expected pay over 10 LPA", "Expected pay up to 15 LPA"]);
  assert.deepEqual(pay(1000001, null), ["Expected pay over 10 LPA"]);
  assert.deepEqual(pay(1, null), ["Expected pay stated in rupees"]);
  assert.deepEqual(pay(1, 200000), ["Expected pay up to 2 LPA"]);
  assert.deepEqual(pay(null, null), []);
});

test("a match shows only card facts and the requested pay threshold", () => {
  const labels = searchLabels(filters, {
    location: "Gurugram · HR",
    band: "SOLID",
    experienceYears: 4,
    phone: "private",
    email: "private",
    score: 940,
  });
  assert.deepEqual(labels, [
    "React",
    "AWS",
    "Gurugram · HR",
    "4 full years of experience",
    "Expected pay up to 12 LPA",
    "solid band",
  ]);
});
