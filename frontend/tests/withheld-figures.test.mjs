// The server withholds a college's figures until enough students share theirs
// (`null`). A withheld figure is unknown. The portal used to print it as 0, so
// a college in its first weeks read "median score 0, hired 0" (flag 19).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, words } from "./support/component.mjs";

const NOTHING = { applicants: null, applications: null, interviews: null, platformHires: null, medianScore: null, scoredStudents: null, scoreDistribution: null };
const small = { connectedStudents: 4, individuallyVisible: 1, minCohortSize: 10, belowFloor: true, ...NOTHING };
/** Enough students linked, too few of them scored. */
const unscored = { connectedStudents: 12, individuallyVisible: 2, minCohortSize: 10, belowFloor: false, applicants: 0, applications: 0, interviews: 0, platformHires: 0, medianScore: null, scoredStudents: 3, scoreDistribution: null };
const full = { connectedStudents: 30, individuallyVisible: 5, minCohortSize: 10, belowFloor: false, applicants: 9, applications: 20, interviews: 3, platformHires: 0, medianScore: 803, scoredStudents: 25, scoreDistribution: { entry: 5, developing: null, solid: 15, strong: 0 } };

const withheld = component("features/college/withheld.tsx", {}).exports;
const query = (data) => () => ({ data, isLoading: false, isFetching: false, isError: false, error: undefined });
const api = (overview, more = {}) => ({
  "@/store/college/analytics/analytics.api": {
    useGetCohortOverviewQuery: query(overview),
    useGetPlacementReportQuery: query(more.placements ?? { belowFloor: overview.belowFloor, totalHires: null, byMonth: [], byLocation: [] }),
    useGetApplicationFunnelQuery: query(more.funnel ?? { belowFloor: overview.belowFloor, totalApplications: null, byStage: {}, reached: {} }),
  },
  "@/store/college/referral-codes": { useGetActiveReferralCodeQuery: query({ code: "ABCD" }) },
  "@/store/college/settings/settings.api": { useGetCollegeSeatsQuery: query({ allocated: 10, used: 4, available: 6, subscriptionActive: true }) },
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/components/layout/header-context": { usePageHeader() {} },
  "@/lib/hooks/use-scroll-to-hash": { useScrollToHash() {} },
  "../../components/college-error-state": { isSubscriptionRequired: () => false },
  "../../seat-stat": { seatStat: () => null },
  "../../withheld": withheld,
  "@/lib/api/error-message": component("lib/api/error-message.ts", { "./errors": { ApiError: Error } }).exports,
});
/** Components written in the same file are drawn too; the rest stay named. */
function drawn(tree) {
  if (Array.isArray(tree)) return tree.map(drawn);
  if (!tree || typeof tree !== "object") return tree;
  if (typeof tree.type === "function") return drawn(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: drawn(tree.props?.children) } };
}
function dashboard(overview) {
  const hook = component("features/college/dashboard/hooks/use-dashboard.ts", api(overview)).exports;
  const page = component("features/college/dashboard/components/college-dashboard.tsx", { ...api(overview), "../hooks/use-dashboard": hook,
    "./score-distribution": component("features/college/dashboard/components/score-distribution.tsx", { "../../withheld": withheld }).exports });
  return page.render(() => drawn(page.exports.CollegeDashboard()));
}
const card = (tree, title) => nodes(tree).find((node) => node.type === "MetricCard" && node.props.title === title).props.value;

test("the dashboard shows a dash, and why, while figures are withheld", () => {
  const page = dashboard(small);
  assert.equal(card(page, "Students linked"), 4);
  assert.equal(card(page, "Median Bharatpath Score"), "—");
  assert.equal(card(page, "Hired via platform"), "—");
  const text = words(page);
  assert.doesNotMatch(text, /(^|\s)0(\s|$)/, "no withheld figure is drawn as zero");
  assert.match(text, /10 students/);
});

test("too few scored students is said, not drawn as four empty bars", () => {
  const page = dashboard(unscored);
  assert.equal(card(page, "Median Bharatpath Score"), "—");
  assert.equal(card(page, "Hired via platform"), 0, "a real zero stays a zero");
  const text = words(page);
  assert.match(text, /10 (of them|students) have a score/i);
  assert.doesNotMatch(text, /0 consenting students/);
});

test("one withheld band is a dash beside the bands that can be shown", () => {
  const page = dashboard(full);
  assert.equal(card(page, "Median Bharatpath Score"), 803);
  assert.match(words(page), /5\s+Entry\s+—\s+Developing\s+15\s+Solid\s+0\s+Strong/);
});

function analytics(overview, more) {
  const hook = component("features/college/analytics/hooks/use-analytics.ts", api(overview, more)).exports;
  const saved = [];
  const header = {};
  const page = component("features/college/analytics/components/analytics-dashboard.tsx", { ...api(overview, more), "../hooks/use-analytics": hook,
    "@/components/layout/header-context": { usePageHeader: (_title, _about, extra) => Object.assign(header, extra) },
    "@/lib/format/labels": component("lib/format/labels.ts", {}).exports,
    "@/lib/csv": { downloadCsv: (...args) => saved.push(args) } });
  return { page: page.render(() => page.exports.AnalyticsDashboard()), action: header.action, saved };
}

test("analytics: withheld is a dash, a real zero is a zero", () => {
  const shown = (overview, more) => Object.fromEntries(nodes(analytics(overview, more).page).filter((node) => node.type === "StatCard").map((node) => [node.props.label, node.props.value]));
  assert.deepEqual(shown(small), { "Median cohort Bharatpath Score": "—", "Applications sent": "—", "Interviews scheduled": "—", "Hired via platform": "—" });
  assert.equal(shown(full)["Hired via platform"], 0);
  const more = {
    funnel: { belowFloor: false, totalApplications: 20, byStage: { SUBMITTED: 9, VIEWED: null, HIRED: 0 }, reached: {} },
    placements: { belowFloor: false, totalHires: 4, byMonth: [{ month: "2026-11", hires: null }, { month: "2026-12", hires: 0 }], byLocation: [{ location: "Pune", hires: 4 }] },
  };
  const { page } = analytics(full, more);
  const stages = nodes(page).find((node) => node.type === "ProgressList").props.items;
  const stage = (label) => stages.find((row) => row.label === label).display;
  assert.deepEqual([stage("Submitted"), stage("Viewed"), stage("Hired")], ["9", "—", "0"]);
  const months = nodes(page).find((node) => node.type === "BarChart").props.items;
  assert.equal(months[0].display, "—");
  assert.notEqual(months[1].display, "—");
});

test("a report is offered only when there is something in it", () => {
  const more = { placements: { belowFloor: false, totalHires: 4, byMonth: [], byLocation: [{ location: "=HYPERLINK(\"http://x\")", hires: 4 }] } };
  assert.equal(analytics(small).action.props.disabled, true);
  const { action, saved } = analytics(full, more);
  assert.equal(action.props.disabled, false);
  action.props.onClick();
  assert.equal(saved.length, 1);
});

test("a spreadsheet never runs what an employer typed", async () => {
  let text;
  const link = { click() {}, remove() {} };
  const csv = component("lib/csv.ts", {}, {
    Blob: class { constructor(parts) { text = parts.join(""); } },
    URL: { createObjectURL: () => "blob:", revokeObjectURL() {} },
    document: { createElement: () => link, body: { appendChild() {} } },
  }).exports;
  csv.downloadCsv("x.csv", ["Location"], [["=HYPERLINK(\"http://x\")"], ["@SUM(A1)"], ["\t=1+1"], ["Pune, Maharashtra"]]);
  const cells = text.replace(/^\uFEFF/, "").split("\r\n").slice(1);
  assert.deepEqual(cells, ["\"'=HYPERLINK(\"\"http://x\"\")\"", "'@SUM(A1)", "'\t=1+1", "\"Pune, Maharashtra\""]);
});

test("hires that are withheld are never called none", () => {
  const tables = (placements) => nodes(analytics(full, { placements }).page).filter((node) => node.type === "PlacementsByLocationTable").length;
  assert.equal(tables({ belowFloor: true, totalHires: null, byMonth: [], byLocation: [] }), 0);
  assert.equal(tables({ belowFloor: false, totalHires: 0, byMonth: [], byLocation: [] }), 1);
});

test("nothing beside the score looks like a speedometer", () => {
  // docs/design-system.md section 1: not a gauge, a dial or a needle, at any size.
  const icon = nodes(dashboard(full)).find((node) => node.props?.title === "Median Bharatpath Score").props.icon;
  assert.doesNotMatch(String(icon), /gauge|speed|dial/i);
});
