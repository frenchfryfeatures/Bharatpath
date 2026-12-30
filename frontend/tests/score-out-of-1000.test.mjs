// The score is shown out of 1000 everywhere, as in the app. The server's own
// scale stops at 990, and the score page used to print both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, words } from "./support/component.mjs";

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

test("a ready score opens the card directly with the candidate's score", () => {
  const page = component("features/student/score/score-reveal.tsx", {
    "next/navigation": { useRouter: () => ({ push() { assert.fail("unexpected navigation"); } }) },
    "@/lib/api/error-message": { givesWay: () => false },
    "./share-card": { ShareCard: "ShareCard" },
    "@/store/student": {
      useGetStudentScoreQuery: () => ({ data: { status: "READY", value: 830, band: "SOLID" } }),
    },
    "./missing-score": { missingScore: () => ({}) },
    "./use-pending-score": { usePendingScore() {} },
  });
  // Sign-up opens the card in a tab of its own, which has no page behind it.
  const tree = page.render(() => page.exports.ScoreReveal({ backHref: "/student" }));
  assert.equal(tree.type, "ShareCard");
  assert.equal(tree.props.backHref, "/student");
  assert.equal(tree.props.score.value, 830);
  assert.equal(tree.props.score.band, "SOLID");
});
