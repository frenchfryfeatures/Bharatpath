// The score is shown out of 1000 everywhere, as in the app. The server's own
// scale stops at 990, and the score page used to print both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const formatters = component("features/student/formatters.ts", {}).exports;
/** What `GET /candidate/score/scale` answers. */
const SCALE = {
  lowest: 700, highest: 990,
  bands: [
    { band: "ENTRY", lowest: 700, highest: 769 }, { band: "DEVELOPING", lowest: 770, highest: 819 },
    { band: "SOLID", lowest: 820, highest: 864 }, { band: "STRONG", lowest: 865, highest: 990 },
  ],
};
const { ScoreBandBar } = component("features/student/components/score-band-bar.tsx", { "@/features/student/formatters": formatters }).exports;

test("the last band ends at 1000, and the others where the server ends them", () => {
  const text = words(drawn(ScoreBandBar({ scale: SCALE, band: "SOLID", value: 830, showLabels: true }))).replace(/\s+/g, "");
  assert.match(text, /Entry700–769Developing770–819Solid820–864Strong865–1000$/);
});

test("the score page has one top score on it, and it is 1000", () => {
  const page = component("features/student/score/score-reveal.tsx", {
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/lib/api/error-message": { givesWay: () => false, getApiErrorMessage: () => "" },
    "@/features/student/formatters": formatters,
    "@/features/student/components": new Proxy({ ScoreBandBar }, { get: (known, key) => known[key] ?? String(key) }),
    "@/features/student/components/score-ring": { ScoreRing: "ScoreRing" },
    "@/store/student": {
      useGetStudentScoreQuery: () => ({ data: { status: "READY", value: 830, band: "SOLID", computedAt: "2026-12-01T05:00:00Z" } }),
      useGetStudentScoreScaleQuery: () => ({ data: SCALE }),
    },
    "./missing-score": { missingScore: () => ({}) },
    "./use-pending-score": { usePendingScore() {} },
  });
  const tree = page.render(() => drawn(page.exports.ScoreReveal()));
  assert.equal(nodes(tree).find((node) => node.type === "ScoreRing").props.max, 1000);
  assert.match(words(tree), /1000/);
  assert.doesNotMatch(words(tree), /990/);
  assert.doesNotMatch(words(tree), /point-by-point|Last computed|Continue to dashboard|Bharatpath Score details|Update your resume/i);
});
