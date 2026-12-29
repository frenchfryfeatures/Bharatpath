// The full Terms, Pricing, Refunds and Delete account pages. Razorpay and the
// app stores read them, so they may not go live with a blank or an old price.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { COMPANY, LEGAL_PUBLISHED, PUBLISH_LEGAL_PAGES } from "../lib/legal/company.ts";
import { COLLEGE_PLANS, EMPLOYER_PLANS, INTERVIEW_PRACTICE, STUDENT_PLANS } from "../lib/legal/prices.ts";
import { INTRO, PARTS, SUMMARY } from "../lib/legal/terms.ts";

test("the pricing page shows the server's prices", () => {
  const catalogue = fs.readFileSync(new URL("../../backend/app/modules/subscriptions/catalogue.py", import.meta.url), "utf8");
  const price = (code) => {
    const plan = new RegExp(`PlanEntry\\("${code}", "\\w+", "\\w+", ([\\d_]+)`).exec(catalogue);
    const product = code === "INTERVIEW_SESSION" && /ProductEntry\("INTERVIEW_SESSION", ([\d_]+)/.exec(catalogue);
    return Number((plan ?? product)[1].replaceAll("_", ""));
  };
  const shown = [...STUDENT_PLANS, ...EMPLOYER_PLANS, ...COLLEGE_PLANS, INTERVIEW_PRACTICE];
  for (const row of shown) assert.equal(row.minor, price(row.code), row.code);
  // Every plan on sale is on the page.
  assert.deepEqual(
    [...catalogue.matchAll(/PlanEntry\("([A-Z0-9_]+)"/g)].map((m) => m[1]).sort(),
    [...STUDENT_PLANS, ...EMPLOYER_PLANS, ...COLLEGE_PLANS].map((row) => row.code).sort(),
  );
});

test("every brace in the Terms can be filled", () => {
  const sections = PARTS.flatMap((part) => part.sections);
  const keys = new Set(sections.map((section) => section.key));
  const words = JSON.stringify([INTRO, SUMMARY, PARTS]);
  for (const [, name] of words.matchAll(/\{([A-Za-z][\w:]*)\}/g)) {
    const [, key] = name.split(":");
    if (key) assert.ok(keys.has(key), name);
    else assert.ok(name === "email" || name in COMPANY, name);
  }
});

test("the pages cannot be published with a blank", () => {
  const complete = Object.values(COMPANY).every((value) => value.trim() !== "");
  assert.equal(LEGAL_PUBLISHED, PUBLISH_LEGAL_PAGES && complete);
});
