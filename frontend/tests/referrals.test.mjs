import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick, words } from "./support/component.mjs";

test("profile share, copy and QR use the server's invite and rewards use its balance", async () => {
  const data = {
    link: "https://example.org/signup/student/?ref=BP-1234-5678-ABCD", code: "BP-1234-5678-ABCD",
    points: 75, registrations: 4, pending: 1, eligible: 3, paid: 3, points_per_payment: 25,
    history: [{ reference: "abc", registered_at: "2026-12-23", status: "PAID", points: 25 }],
  };
  let shared, copied;
  const view = component("features/student/profile/refer-earn.tsx", {
    "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({
      useMyReferralsQuery: () => ({ currentData: data }),
    }) } },
    "@/lib/api/error-message": { givesWay: () => false },
  }, { navigator: {
    share: async ({ url }) => { shared = url; },
    clipboard: { writeText: async (text) => { copied = text; } },
  } });
  const draw = (rewards = false) => view.render(() => view.exports.ReferEarn({ rewards }));
  const click = async (label) => {
    nodes(draw()).find(n => n.type === "button" && words(n).includes(label)).props.onClick();
    await tick();
  };
  await click("Copy Code");
  assert.equal(copied, data.code);
  await click("Share Link");
  assert.equal(shared, data.link);
  await click("QR Code");
  assert.equal(nodes(draw()).find(n => n.type?.name === "InviteQR").props.link, data.link);
  assert.match(words(draw()), /Paid · \+25 points/);
  assert.match(words(draw(true)), /Rewards Coming Soon.*75.*referral points/);
  assert.ok(nodes(draw(true)).some(n => n.props.href === "/student/profile/refer-earn"));
  data.points_per_payment = 0;
  assert.match(words(draw(true)), /Points are paused/);
});

test("Refer & Earn opens from the same profile actions as Builder", () => {
  const routes = [];
  const read = () => ({});
  const view = component("features/student/profile/student-profile.tsx", {
    "next/navigation": { useRouter: () => ({ push: path => routes.push(path) }) },
    "@/store/hooks": { useAppSelector: () => "Asha" },
    "@/lib/api/error-message": { givesWay: () => false },
    "@/features/student/score/missing-score": { missingScore: () => null },
    "@/store/student": {
      useGetStudentProfileQuery: read, useGetStudentScoreQuery: read,
      useGetStudentApplicationCountQuery: read, useGetStudentCoursesQuery: read,
      useGetCandidateSubscriptionQuery: read,
    },
  }, {
    window: { location: { hash: "" } }, document: { querySelector: () => null },
    sessionStorage: { getItem: () => null }, requestAnimationFrame() {},
  });
  const tree = nodes(view.render(() => view.exports.StudentProfile({})));
  const actions = tree.filter(n => n.type?.name === "ProfileAction");
  assert.ok(actions.some(n => n.props.title === "Bharatpath Builder"));
  assert.ok(!tree.some(n => n.props.role === "tablist" || n.type === "ReferEarn"));
  actions.find(n => n.props.title === "Refer & Earn").props.onClick();
  assert.deepEqual(routes, ["/student/profile/refer-earn"]);
});
