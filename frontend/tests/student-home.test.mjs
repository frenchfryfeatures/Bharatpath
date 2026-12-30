// Home and the profile page say only what is true now (2026-12-24).
//
// Home showed "₹349" for a mock interview that was not on sale and "₹499" for
// courses it had no price for: both numbers were typed into the page. And a
// page left open while the membership ended kept the score from before, which
// the app hides (mobile-app/tests/missing-score.cjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ENDED = { status: 402, data: { status: 402, code: "subscription_required" } };
const answered = (data, error) => ({ data, currentData: data, error, isError: error !== undefined, isLoading: false, refetch() {} });

const SCORE = { status: "READY", value: 827, band: "SOLID", computedAt: "2026-12-20T00:00:00Z" };
const OFFER = { onSale: true, priceMinor: 34900, currency: "INR", sessionsAvailable: 0, openSessionId: null };
const COURSE = { id: "c1", priceMinor: 49900, currency: "INR", purchased: false, completed: false, percentComplete: 0, lessonsCompleted: 0 };

const shared = {
  "@/lib/api/error-message": component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports,
  "@/lib/format/money": component("lib/format/money.ts", {}).exports,
  "@/features/student/score/missing-score": component("features/student/score/missing-score.ts", {}).exports,
  "@/features/student/formatters": { bandLabel: () => "Solid", firstName: () => "Asha" },
  "@/store/hooks": { useAppSelector: () => "asha" },
  "@/features/student/onboarding/reveal-mark": { getRevealMark: () => "seen", setRevealMark() {} },
  "@/features/student/score/use-pending-score": { usePendingScore() {} },
  "@/store/student/onboarding.api": { useGetOnboardingStateQuery: () => answered(undefined), useFinishOnboardingMutation: () => [() => {}] },
  "./use-score-change": { useScoreChange: (_user, score) => (score ? 12 : null) },
};

/** The page as a student reads it, and where pressing its score card goes. */
function open(file, name, part, { score = answered(SCORE), offer = answered(OFFER), courses = answered([COURSE]) } = {}) {
  const went = [];
  const navigation = { useRouter: () => ({ push: (to) => went.push(to) }) };
  const page = component(file, {
    ...shared,
    "next/navigation": navigation,
    "./use-home-setup": component("features/student/home/use-home-setup.ts", { ...shared, "next/navigation": navigation }).exports,
    "@/store/student": {
      useGetStudentScoreQuery: () => score,
      useGetInterviewOfferQuery: () => offer,
      useGetStudentCoursesQuery: () => courses,
      useGetStudentScoreScaleQuery: () => answered({}),
      useGetStudentProfileQuery: () => answered({ fullName: "Asha" }),
      useGetStudentApplicationCountQuery: () => answered({ count: 2 }),
      useGetCandidateSubscriptionQuery: () => answered(undefined),
    },
  }, { window: { location: { hash: "" } }, sessionStorage: { getItem: () => null }, requestAnimationFrame() {}, cancelAnimationFrame() {} });
  const tree = page.render(() => drawn(part(page.exports[name]({}))));
  return {
    tree,
    prices: nodes(tree).filter((node) => node.type === "CommerceBadge").map((node) => words(node)),
    pressScore() {
      nodes(tree).find((node) => node.type === "button" && /Bharatpath Score/.test(words(node))).props.onClick();
      return went.at(-1);
    },
  };
}
const home = (answers) => open("features/student/home/student-home.tsx", "StudentHome", (tree) => tree, answers);
const profile = (answers) => open("features/student/profile/student-profile.tsx", "StudentProfile",
  (tree) => nodes(tree).find((node) => node.type === "CareerOverview").props.summaryStats, answers);

test("Home shows the prices the server gave, paise included", () => {
  assert.deepEqual(home({ offer: answered({ ...OFFER, priceMinor: 31920 }) }).prices, ["₹319.20", "₹499"]);
});

test("Home shows no price for a mock interview that is not on sale", () => {
  assert.deepEqual(home({ offer: answered({ ...OFFER, onSale: false }) }).prices, ["₹499"]);
  assert.deepEqual(home({ offer: answered({ ...OFFER, priceMinor: null }) }).prices, ["₹499"]);
});

test("Home shows no price it was never given", () => {
  assert.deepEqual(home({ offer: answered(undefined, LOST), courses: answered(undefined, LOST) }).prices, []);
  assert.deepEqual(home({ courses: answered([]) }).prices, ["₹349"], "no course to sell");
});

for (const [where, page] of [["Home", home], ["the profile page", profile]]) {
  test(`${where} hides the score from before once the membership has ended`, () => {
    const ended = page({ score: answered(SCORE, ENDED) });
    assert.doesNotMatch(words(ended.tree), /827|1000|Solid/);
    assert.match(words(ended.tree), /Your membership is not active/);
    assert.equal(ended.pressScore(), "/student/subscription");
  });

  test(`${where} keeps the score when a refresh cannot reach the server`, () => {
    const lost = page({ score: answered(SCORE, LOST) });
    assert.match(words(lost.tree), /827/);
    assert.doesNotMatch(words(lost.tree), /unavailable|not active/);
    assert.equal(lost.pressScore(), "/student/score");
  });
}
