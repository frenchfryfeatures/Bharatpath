// What leads into the profile's form, and job preferences before the profile is finished.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, drawn, nodes, words } from "./support/component.mjs";
import { answered, FIELDS } from "./support/profile.mjs";

const { profileFieldHref } = component("lib/career/profile-field-href.ts", {}).exports;
const { tabOf } = component("features/student/profile/detail-rows.ts", {}).exports;
const server = fs.readFileSync(new URL("../../backend/app/modules/profile_insights/domain.py", import.meta.url), "utf8");
const KEYS = [...server.split(/^RULES\b/m)[1].split("RULE_KEYS")[0].matchAll(/\(\s*"([a-z_]+)",\s*"/g)].map(([, key]) => key);

/** The completeness card, on the page it is drawn on. */
const strength = (steps) => {
  const page = component("features/student/insights/page.tsx", { "@/lib/career/profile-field-href": { profileFieldHref } });
  return drawn(page.render(() => page.inside("Strength")({ value: { score: 60, next_steps: steps } })));
};

test("every step to complete the profile opens the answer it is about", () => {
  assert.equal(KEYS.length, 10, KEYS.join());
  for (const key of KEYS) {
    const link = nodes(strength([{ key, label: key, benefit: "", gain: 10 }])).find((node) => node.props.href);
    assert.equal(link.props.href, key === "resume" ? "/student/profile/resume" : `/student/profile?field=${key}`, key);
    if (!["resume", "photo", "full_name"].includes(key)) assert.ok(FIELDS.every((field) => field.key !== key) || tabOf(FIELDS, key, true), key);
  }
});

test("completeness is never said to be the score", () => {
  const steps = ["a", "b", "c", "d"].map((key, i) => ({ key, label: key, benefit: "", gain: 10, optional: i === 0 }));
  const text = words(strength(steps));
  assert.match(text, /Not part of your Bharatpath Score\./);
  assert.match(text.replace(/\s+/g, ""), /\+10%/);
  assert.match(text, /Optional/);
  assert.match(text, /Show all 4/);
  assert.doesNotMatch(text, /percentage points|points/);
});

test("job preferences open whether or not the profile is finished", () => {
  for (const more of [{}, { profile_completed: false }]) {
    const page = component("features/student/profile/job-preferences.tsx", {
      "@/lib/api/error-message": { givesWay: () => false },
      "./career-api": { useGetJobPreferencesQuery: () => answered({ updated_at: "1", ...more }), useGetJobPreferenceOptionsQuery: () => answered({}) },
    });
    const tree = page.render(() => page.exports.JobPreferencesForm());
    assert.ok(nodes(tree).some((node) => node.type === page.inside("PreferencesEditor")));
  }
  const source = fs.readFileSync(new URL("../features/student/profile/job-preferences.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /Finish your profile first/);
  assert.match(source, /href=\{profileFieldHref\("notice_period"\)\}/);
});
