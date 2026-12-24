// Coming back to a tab asks the server again. That must not be visible (launch
// test, flags 45 and 48, 2026-12-23): the company form emptied itself, the
// staff notification editor closed, an open CV closed, and lists went back to
// grey placeholders, so the first click after returning did nothing.
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as toolkit from "@reduxjs/toolkit";
import { component, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };

/** What a query answers. `now` is the answer to what is being asked, `last` the latest answer to anything. */
const answer = (now, { last = now, fetching = false, error } = {}) => ({
  data: last, currentData: now, error, isError: Boolean(error), isLoading: fetching && last === undefined, isFetching: fetching, refetch: async () => ({}),
});
/** Queries answer with what they are given, selectors and actions are names, mutations do nothing. */
const store = (queries) => new Proxy({}, { get(_, key) {
  if (/^useLazy|^use\w*Mutation$/.test(key)) return () => [() => ({ unwrap: async () => ({}) }), { isLoading: false, isFetching: false, reset() {} }];
  if (/^use\w*Query$/.test(key)) return () => queries[key] ?? answer(undefined);
  return key;
} });
const has = (tree, type) => nodes(tree).some((node) => node.type === type);

const pager = { useCursorPagination: () => ({ cursor: undefined, pageSize: 10, currentPage: 1, goToNextPage() {}, goToPreviousPage() {}, setPageSize() {} }) };
const listFilters = { useAdminListFilters: () => ({ params: {}, key: "", searching: false, controls: null, renderControls: () => null }) };
const filters = { bands: [], skills: [], locations: [], experiences: [], search: "", state: "" };

/** The two employer searches share one list, which has its own test below. */
const candidateList = (tree) => { const list = nodes(tree).find((node) => node.type === "CandidateList").props; return { loading: list.loading, rows: list.candidates.length }; };

/** Every list whose rows used to go: where it is, what it asks for, and how to read whether it is loading and what it shows. */
const LISTS = {
  "employer candidates": {
    file: "features/employer/candidates/candidates-page.tsx", query: "useSearchEmployerCandidatesQuery", from: "@/store/employer/candidates",
    page: { items: [{ candidateId: "1", fullName: "Asha" }] },
    modules: {
      "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: (what) => (what === "selectEmployerCandidateFilters" ? filters : 1) },
      "@/lib/hooks/use-page-search": { usePageSearch: () => ["", () => {}] },
      "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value },
      "@/components/layout/header-context": { usePageHeader() {} }, "@/hooks/use-scroll-lock": { useScrollLock() {} },
      "@/features/student/insights/api": store({}), "@/lib/format/labels": { countOf: (n) => `${n} candidates` },
    },
    draw: (page) => page.exports.CandidatesPage(),
    read: candidateList,
  },
  "a search in the employer's own words": {
    file: "features/employer/candidates/ai-search-page.tsx", query: "useCandidateSearchResultsQuery", from: "@/store/employer/candidates/candidates.api",
    page: { items: [{ candidateId: "1", fullName: "Asha" }] },
    others: { useCandidateSearchHistoryQuery: answer([{ id: "s", saved: false, created_at: "2026-12-23T10:00:00Z", filters: { sort: "match" } }]) },
    modules: { "@/components/layout/header-context": { usePageHeader() {} }, "./search-filters": { searchLabels: () => ["Tally in Pune"] } },
    // Nothing is searched until a search is opened, here from the history.
    draw: (page) => {
      const button = nodes(page.exports.AiSearchPage()).find((node) => node.type === "button" && /Tally in Pune/.test(words(node)));
      return button ? button.props.onClick() : undefined;
    },
    again: (page) => page.exports.AiSearchPage(),
    read: candidateList,
  },
  "employer jobs": {
    file: "features/employer/jobs/components/jobs-page.tsx", query: "useGetEmployerJobsQuery", from: "@/store/employer/jobs",
    modules: {
      "next/navigation": { useRouter: () => ({}) },
      "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: (what) => (what === "selectJobsSort" ? "created_desc" : "all") },
      "@/lib/hooks/use-page-search": { usePageSearch: () => ["", () => {}] },
      "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value },
      "@/components/layout/header-context": { usePageHeader() {} },
    },
    draw: (page) => page.exports.JobsPage(),
    read: (tree) => { const table = nodes(tree).find((node) => node.type === "JobsTable").props; return { loading: table.isLoading, rows: table.jobs.length }; },
  },
  "discount codes": {
    file: "features/admin/discount-codes/discount-codes-page.tsx", query: "useGetAdminDiscountCodesQuery", from: "@/store/api/admin-api",
    modules: { "@/features/admin/shared/layout": { useAdminHeader() {} }, "@/features/admin/shared/use-staff": { useMayAct: () => true } },
    draw: (page) => page.exports.DiscountCodesPage(),
    read: (tree) => { const table = nodes(tree).find((node) => node.type === "DataTable").props; return { loading: table.isLoading, rows: table.data.length }; },
  },
  "people waiting to pay": {
    file: "features/admin/users/hooks/use-leads.ts", query: "useGetAdminLeadsQuery", from: "@/store/api/admin-api",
    draw: (page) => page.exports.useLeads("signed_up", true),
    read: (list) => ({ loading: list.isLoading, rows: list.rows.length }),
  },
  "candidates in the console": {
    file: "features/admin/users/hooks/use-users.ts", query: "useGetAdminCandidatesQuery", from: "@/store/api/admin-api",
    page: { items: [{ id: "1", full_name: "Asha", status: "ACTIVE", created_at: "2026-12-01" }] },
    modules: { "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: () => ({}) } },
    draw: (page) => page.exports.useUsers("candidates"),
    read: (list) => ({ loading: list.isLoading, rows: list.users.length }),
  },
  "employers in the console": {
    file: "features/admin/users/hooks/use-users.ts", query: "useGetAdminTenantsQuery", from: "@/store/api/admin-api",
    page: { items: [{ id: "1", name: "Acme", type: "EMPLOYER", status: "ACTIVE", created_at: "2026-12-01" }] },
    modules: { "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: () => ({}) } },
    draw: (page) => page.exports.useUsers("employers"),
    read: (list) => ({ loading: list.isLoading, rows: list.users.length }),
  },
  "a college's students": {
    file: "features/college/students/roster/use-student-roster.ts", query: "useGetCollegeStudentsQuery", from: "@/store/college/students",
    page: { items: [{ candidateId: "1", linkState: "LINKED" }] },
    modules: { "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value } },
    draw: (page) => page.exports.useStudentRoster("", "all"),
    read: (list) => ({ loading: list.isLoadingStudents, rows: list.students.length }),
  },
};

for (const [what, list] of Object.entries(LISTS)) {
  const rows = list.page ?? { items: [{ id: "1" }] };
  const seen = (query) => {
    const from = store({ ...list.others, [list.query]: query });
    const page = component(list.file, { "@/lib/api/error-message": messages, "@/lib/pagination/use-cursor-pagination": pager, "@/features/admin/shared/list-filters": listFilters, ...list.modules, [list.from]: from },
      { window: { matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }) } });
    const tree = page.render(() => list.draw(page));
    return list.read(list.again ? page.render(() => list.again(page)) : tree);
  };
  test(`${what}: the rows stay while the same list is asked for again`, () => {
    assert.deepEqual(seen(answer(rows, { fetching: true })), { loading: false, rows: 1 });
  });
  test(`${what}: a different page or filter waits for its own rows`, () => {
    assert.deepEqual(seen(answer(undefined, { last: rows, fetching: true })), { loading: true, rows: 0 });
  });
}

test("the employer's candidate list: grey rows only while loading, and the cards stay when a refresh fails", () => {
  const list = component("features/employer/candidates/candidate-list.tsx", { "@/store/employer/candidates": store({}), "@/features/student/insights/api": store({}) });
  const drawn = (props) => list.render(() => list.exports.CandidateList({ candidates: [], loading: false, pageSize: 10, emptyMessage: "Nobody yet", ...props }));
  const cards = (tree) => nodes(tree).filter((node) => node.type === "CandidateCard").length;
  const candidates = [{ candidateId: "1", fullName: "Asha" }];
  assert.ok(has(drawn({ loading: true }), "CandidateListSkeleton"));
  assert.equal(cards(drawn({ candidates })), 1);
  const failed = drawn({ candidates, error: LOST });
  assert.deepEqual([cards(failed), has(failed, "EmployerErrorState"), has(failed, "CandidateListSkeleton")], [1, true, false]);
  assert.match(words(drawn({})), /Nobody yet/);
  assert.doesNotMatch(words(drawn({ error: LOST })), /Nobody yet/, "a failure is never called an empty list");
});

test("nothing else is written so that a refresh looks like a first load", () => {
  const files = ["app", "components", "features"].flatMap((folder) =>
    fs.readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true }).map((name) => `${folder}/${name.replaceAll("\\", "/")}`),
  ).filter((name) => /\.tsx?$/.test(name));
  assert.ok(files.length > 300, "found the pages");
  const found = files.flatMap((file) => {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    // `isFetching` is already true on the first load, so `isLoading || isFetching`
    // only ever adds the refreshes.
    return [...source.matchAll(/isLoading\s*\|\|\s*(?:[\w.]+\s*\|\|\s*)*[\w.]*isFetching(?!\s*&&)/g)]
      .map(({ index }) => `${file}:${source.slice(0, index).split("\n").length}`);
  });
  assert.deepEqual(found, []);
});

test("an open application keeps its CV through a refresh, and through one that fails", () => {
  const application = { id: "1", stage: 1, outcome: null, resume: {}, candidate: { id: "c", band: "A", exactScore: 800 } };
  const drawn = (query) => {
    const page = component("features/employer/applications/components/application-drawer.tsx", {
      "@/store/employer/applications/applications.api": store({ useGetEmployerApplicationQuery: query }),
      "@/lib/api/error-message": messages,
      "@/hooks/use-scroll-lock": { useScrollLock() {} },
      "../band": { getScoreBand: () => ({}) },
      "../drawer-data": { APPLICATION_STAGES: [] },
    }, { window: { setInterval() {}, clearInterval() {} } });
    return page.render(() => page.exports.ApplicationDrawer({ application, onClose() {} }));
  };
  const detail = { id: "1", resume: {} };
  assert.ok(has(drawn(answer(detail)), "ResumeShowcase"), "drawn at all");
  assert.ok(has(drawn(answer(detail, { fetching: true })), "ResumeShowcase"), "closed by a refresh");
  assert.ok(has(drawn(answer(detail, { error: LOST })), "ResumeShowcase"), "closed by a refresh that failed");
  assert.equal(has(drawn(answer(undefined, { fetching: true })), "ResumeShowcase"), false, "nothing to show yet");
});

test("the company form keeps what was typed, and still takes what the server changed", () => {
  const slice = component("store/employer/settings/settings-slice.ts", { "@reduxjs/toolkit": toolkit }).exports;
  const saved = { legalName: "Acme", tradeName: "Acme Foods", industry: "FOOD", website: "https://acme.in", about: "Snacks", employeeCountBand: "11_50", kybStatus: "DRAFT" };
  const kyb = (link) => ({ state: "DRAFT", answers: {}, reviews: [], documents: [{ docType: "doc_pan", mime: "application/pdf", uploadedAt: "1", url: link }] });
  let state = slice.default(undefined, { type: "start" });
  let organisation = saved;
  let verification = kyb("https://files.test/1?signature=a");
  const dispatch = (action) => { state = slice.default(state, action); };
  const page = component("features/employer/settings/components/company-tab.tsx", {
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: "EMPLOYER_OWNER" } }) },
    "@/store/hooks": { useAppDispatch: () => dispatch, useAppSelector: (read) => read(state) },
    "@/store/employer/kyb": { useGetEmployerKybQuery: () => answer(verification), useGetEmployerKybFormQuery: () => answer(undefined) },
    "@/store/employer/settings": {
      ...slice, selectCompanyProfile: (all) => all.company, selectPendingTab: (all) => all.pendingTab,
      useGetEmployerOrganisationQuery: () => answer(organisation), useGetEmployerReferenceQuery: () => answer({ industries: [] }),
      useUpdateEmployerOrganisationMutation: () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }],
    },
    "@/features/student/onboarding/constants": { INDIAN_STATES: [] },
    "@/lib/format/labels": { choiceLabel: String, humanizeCode: String },
    "./kyb-changes-panel": { needsVerificationChanges: () => false, useKybDocumentViewer: () => ({}), KybChangesPanel: "KybChangesPanel" },
  }, { localStorage: { removeItem() {} }, document: { addEventListener() {}, removeEventListener() {} } });
  // The tab reads the store it writes to, so draw until it settles.
  const draw = () => { for (let i = 0; i < 3; i++) page.render(() => page.exports.CompanyTab()); };
  draw();
  assert.equal(state.company.about, "Snacks", "filled in at all");

  state = slice.default(state, slice.updateCompanyField({ field: "about", value: "Snacks and sweets since 1984" }));
  verification = kyb("https://files.test/1?signature=b");
  organisation = { ...saved, industry: "RETAIL" };
  draw();
  assert.equal(state.company.about, "Snacks and sweets since 1984", "the typing went");
  assert.equal(state.company.industry, "RETAIL", "a colleague's change is taken");
  assert.equal(state.hasUnsavedChanges, true, "still known to be unsaved");
});

test("staff editing a notification keep it through a refresh, and wait for the saved copy after a save", async () => {
  const item = { code: "saved-job", version: 1 };
  let detail = answer(item);
  let list = answer({ items: [{ code: "saved-job", title: "Still open", body: "Apply today", trigger: "saved" }], destinations: {}, enabled: true });
  let arrive;
  const page = component("features/admin/automation-library.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({
      useAutomationListQuery: () => list,
      useAutomationDetailQuery: () => ({ ...detail, refetch: () => new Promise((done) => { arrive = done; }) }),
    }) } },
  });
  let tree;
  const draw = () => { tree = page.render(() => page.exports.AutomationLibrary({ close() {} })); };
  const editor = () => nodes(tree).find((node) => node.type === page.exports.AutomationEditor);
  draw();
  nodes(tree).find((node) => node.type === "button" && words(node) === "saved-job").props.onClick();
  draw();
  assert.ok(editor(), "opened at all");

  detail = answer(item, { fetching: true });
  draw();
  assert.ok(editor(), "closed by a refresh");
  detail = answer(item, { error: LOST });
  list = { ...list, isError: true, error: LOST };
  draw();
  assert.ok(editor(), "closed by a refresh that failed");

  // The copy on screen is out of date from the moment it is saved.
  editor().props.done("Draft saved.", "saved-job");
  await tick();
  draw();
  assert.equal(editor(), undefined, "typing on the old copy would be lost");
  detail = answer({ ...item, version: 2 });
  arrive({});
  await tick();
  draw();
  assert.equal(editor().props.item.version, 2);
});
