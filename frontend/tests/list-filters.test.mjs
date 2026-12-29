// The filters of the three lists, and what a list says while it is asked again (2026-12-29).
// The app's side: mobile-app/tests/bottom-sheet.cjs and job-list-states.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, drawn, nodes, words } from "./support/component.mjs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const app = (path) => read(`../../mobile-app/screens/${path}`);
const MOTION = {
  "@/hooks/use-presence": { usePresence: (open) => ({ mounted: open }), useHeld: (value, live) => held(value, live) },
};
/** React keeps this between renders; here each test page does, in the order of the calls. */
let slots = [];
let at = 0;
const held = (value, live) => { const i = at++; if (live || !(i in slots)) slots[i] = value; return slots[i]; };

const VALUES = component("features/student/jobs/job-filter-values.ts", {}).exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The job filters, open, with what the server says now in `server`. */
function jobFilters({ current = VALUES.NO_JOB_FILTERS, settled = true } = {}) {
  slots = [];
  const server = { count: { data: 12 }, skills: { data: ["Excel", "Tally"] }, settled };
  const said = { applied: [], closed: 0, asked: [] };
  const page = component("features/student/jobs/job-filters-drawer.tsx", {
    ...MOTION,
    "./job-filter-values": VALUES,
    "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => (server.settled ? value : typeof value === "string" && value.startsWith("{") ? "{}" : value) },
    "@/store/student": {
      useGetStudentJobFeedCountQuery: (args) => { said.asked.push(plain(args)); return server.count; },
      useGetStudentJobSkillsQuery: () => server.skills,
    },
  }, { Intl });
  const draw = () => {
    at = 0;
    const tree = page.render(() => drawn(page.exports.JobFiltersDrawer({
      open: true, current, search: "clerk", onClose() { said.closed += 1; }, onApply: (next) => said.applied.push(plain(next)),
    })));
    const all = nodes(tree);
    const panel = all.find((node) => node.type === "FilterPanel").props;
    return {
      ...panel, text: words(tree),
      chips: (title) => nodes(all.find((node) => node.type === "FilterSection" && node.props.title === title)).find((node) => node.type === "FilterChips").props,
      skill: (name) => all.find((node) => node.type === "FilterChip" && node.props.label === name)?.props,
      box: all.find((node) => node.type === "FilterBox").props,
      ticks: all.filter((node) => node.props?.type === "checkbox"),
      titles: all.filter((node) => node.type === "FilterSection").map((node) => node.props.title),
    };
  };
  draw();
  return { draw, server, said };
}

test("the job filters are the app's: the same groups, choices and pay", () => {
  const sheet = app("jobs/JobFiltersSheet.tsx");
  const { titles, chips, text } = jobFilters().draw();
  assert.deepEqual(plain(titles), Array.from(sheet.matchAll(/<FilterSection title="([^"]+)"/g), ([, title]) => title));
  assert.match(text, /BharatPath verified jobs.*Only jobs I qualify for on BharatPath/);
  for (const title of ["Work mode", "Minimum monthly salary"]) {
    for (const { label, value } of chips(title).options) {
      assert.ok(sheet.includes(`'${label}'`), label);
      const written = typeof value === "number" ? String(value).replace(/\B(?=(\d{3})+$)/g, "_?") : `'${value}'`;
      assert.match(sheet, new RegExp(written), `${label} is ${value}`);
    }
    assert.equal(chips(title).clearable, true);
  }
});

test("the count is said twice, and asked with the page's own search", () => {
  const page = jobFilters();
  assert.equal(page.draw().subtitle, "12 jobs match");
  assert.equal(page.draw().apply, "Show 12 jobs");
  assert.equal(page.said.asked[0].q, "clerk");
  page.server.count = { data: 1 };
  assert.equal(page.draw().subtitle, "1 job matches");
  assert.equal(page.draw().apply, "Show 1 job");
  page.server.count = { isError: true };
  assert.equal(page.draw().subtitle, "");
  assert.equal(page.draw().apply, "Show jobs");
});

test("no matches stays said, and pressable, while the next choice is counted", () => {
  const page = jobFilters();
  page.server.count = { data: 0 };
  const none = page.draw();
  assert.deepEqual([none.subtitle, none.apply, none.warn, none.disabled, none.busy], ["No jobs match these filters", "No jobs to show", true, true, false]);
  none.chips("Work mode").onChange("REMOTE");
  page.server.settled = false;
  page.server.count = { data: 0, isFetching: true };
  const counting = page.draw();
  assert.deepEqual([counting.subtitle, counting.apply, counting.warn, counting.busy], ["No jobs match these filters", "No jobs to show", true, true]);
});

test("a chosen pay is taken back by pressing it, and is a month's in paise", () => {
  const page = jobFilters();
  page.draw().chips("Minimum monthly salary").onChange(1_500_000);
  assert.equal(page.draw().chips("Minimum monthly salary").value, 1_500_000);
  page.draw().chips("Minimum monthly salary").onChange(undefined);
  page.draw().onApply();
  assert.deepEqual(page.said, { ...page.said, applied: [], closed: 1 });
});

test("a skill typed and not added yet is applied too", () => {
  const page = jobFilters();
  page.draw().skill("Excel").onPress();
  assert.equal(page.draw().skill("Excel").chosen, true);
  page.draw().box.onChange({ target: { value: "Tally Prime" } });
  page.draw().onApply();
  assert.equal(page.said.applied[0].skill, "Excel, Tally Prime");
});

test("more skills than a search can carry are refused with a reason, and stay typed", () => {
  const page = jobFilters({ current: { ...VALUES.NO_JOB_FILTERS, skill: "s".repeat(290) } });
  page.draw().box.onChange({ target: { value: "Accounting software" } });
  page.draw().onApply();
  const refused = page.draw();
  assert.match(refused.text, /That is as many skills as one search can carry\. Remove one to add another\./);
  assert.equal(refused.box.value, "Accounting software");
  assert.deepEqual([page.said.applied.length, page.said.closed], [0, 0]);
});

test("what was last said about skills stays while the next letter is looked up", () => {
  const page = jobFilters();
  page.server.skills = { data: [] };
  assert.match(page.draw().text, /No live job asks for that skill yet\./);
  page.server.skills = { data: [], isFetching: true };
  assert.match(page.draw().text, /No live job asks for that skill yet\./);
  page.server.skills = { isError: true };
  assert.match(page.draw().text, /Could not load skills\. You can still type one\./);
});

test("Reset clears every choice, and what is typed", () => {
  const page = jobFilters({ current: { verifiedOnly: true, qualifiedOnly: true, workMode: "REMOTE", location: "Pune, Delhi", skill: "Excel", minSalaryMinor: 1_000_000 } });
  page.draw().box.onChange({ target: { value: "Ta" } });
  page.draw().onReset();
  assert.equal(page.draw().box.value, "");
  page.draw().onApply();
  assert.deepEqual(page.said.applied, [plain(VALUES.NO_JOB_FILTERS)]);
});

test("the job list keeps its last words while it is asked again", () => {
  const list = { items: [], isLoading: false, isRefreshing: false, error: null, retry() {} };
  let typed = "";
  const page = component("features/student/jobs/job-feed.tsx", {
    "./job-filter-values": VALUES,
    "@/store/student": { selectJobQualifiedOnly: "qualified", useGetStudentJobFeedCountQuery: () => ({ data: 0 }), useLazyGetStudentJobFeedQuery: () => [() => {}] },
    "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: (pick) => (pick === "qualified" ? false : null) },
    "@/lib/hooks/use-page-search": { usePageSearch: () => [typed, (next) => { typed = next; }] },
    "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value },
    "@/lib/pagination/use-cursor-load-more": { useCursorLoadMore: () => list },
  });
  const draw = () => nodes(page.render(() => drawn(page.exports.JobFeed())));
  const empty = () => draw().find((node) => node.type === "EmptyState")?.props;
  const press = (name) => nodes(empty().action).find((node) => node.type === "button" && words(node).includes(name));

  assert.equal(empty().title, "No jobs match right now");
  assert.equal(press("Reset filters"), undefined, "nothing to reset");
  typed = "welder";
  list.isRefreshing = true;
  assert.equal(empty().title, "No jobs match right now", "not about what is only being asked");
  Object.assign(list, { items: [], isRefreshing: false });
  assert.equal(empty().title, "No results found");
  press("Reset filters").props.onClick();
  assert.equal(typed, "");

  const lost = { status: "FETCH_ERROR" };
  Object.assign(list, { items: [], error: lost });
  assert.equal(draw().find((node) => node.type === "StudentErrorState").props.error, lost);
  Object.assign(list, { error: null, isLoading: true });
  assert.equal(draw().find((node) => node.type === "StudentErrorState").props.error, lost, "and stays while it is tried again");
});

const BOARD = component("features/student/board/board-filters.ts", {}, { Intl }).exports;
function boardForm(current = {}, companies = ["Zed Foods", "Acme"]) {
  const said = { applied: [], closed: 0 };
  const page = component("features/student/board/board-filter-form.tsx", { ...MOTION, "./board-filters": BOARD });
  const draw = () => {
    const tree = page.render(() => drawn(page.exports.BoardFilterForm({
      open: true, current: { ...BOARD.defaults, ...current }, companies, onClose() { said.closed += 1; }, onApply: (next) => said.applied.push(plain(next)),
    })));
    const sections = nodes(tree).filter((node) => node.type === "FilterSection");
    return {
      ...nodes(tree).find((node) => node.type === "FilterPanel").props, text: words(tree),
      titles: sections.map((node) => node.props.title),
      list: nodes(tree).find((node) => node.type === "AppSelect")?.props,
      chips: (title) => nodes(sections.find((node) => node.props.title === title)).find((node) => node.type === "FilterChips").props,
      dates: nodes(tree).filter((node) => node.type === "FilterBox").map((node) => node.props),
    };
  };
  return { draw, said };
}

test("the applications are sorted and filtered in one panel, in the app's order", () => {
  const { titles, chips } = boardForm().draw();
  assert.deepEqual(titles, ["Sort by", "Status", "Applied date", "Company"]);
  assert.deepEqual(plain(chips("Applied date").options.map(({ label }) => label)), ["Any date", "Last 7 days", "Last 30 days", "Last 90 days", "Custom dates"]);
  assert.equal(chips("Status").options[0].label, "All statuses");
  assert.deepEqual(plain(chips("Company").options.map(({ label }) => label)), ["All companies", "Zed Foods", "Acme"]);
  assert.deepEqual(boardForm({ tab: "HIRED" }).draw().titles, ["Sort by", "Hired date", "Company"]);
});

test("many companies are a list to search, and not a wall of choices", () => {
  const form = boardForm({}, Array.from({ length: 30 }, (_, i) => `Company ${i}`));
  const { list } = form.draw();
  assert.deepEqual([list.searchable, list.options.length, list.options[0].label], [true, 31, "All companies"]);
  list.onChange("Company 7");
  form.draw().onApply();
  assert.equal(form.said.applied[0].company, "Company 7");
});

test("Reset keeps the tab and the search, and the same filters again ask for nothing", () => {
  const form = boardForm({ tab: "CLOSED", q: "clerk", sort: "oldest", company: "Acme" });
  form.draw().onApply();
  assert.deepEqual(form.said, { applied: [], closed: 1 });
  form.draw().onReset();
  form.draw().onApply();
  assert.deepEqual(form.said.applied, [{ ...plain(BOARD.defaults), tab: "CLOSED", q: "clerk" }]);
});

test("custom dates have to be right before they are applied", () => {
  const form = boardForm();
  form.draw().chips("Applied date").onChange("custom");
  const open = form.draw();
  assert.equal(open.disabled, true);
  assert.match(open.text, /From[^]*Through[^]*Enter both dates/);
  open.dates[0].onChange({ target: { value: "2026-12-01" } });
  form.draw().dates[1].onChange({ target: { value: "2026-12-24" } });
  assert.equal(form.draw().disabled, false);
});

/** The page itself, over a server the test answers for. */
function board() {
  const answer = {};
  const kept = component("features/student/board/use-kept-board.ts", {});
  const tabs = component("features/student/board/board-tabs.tsx", { "./board-filters": BOARD, "@/store/student/ai-interviews.api": { useGetMyAiInterviewsQuery: () => ({}) } });
  const page = component("features/student/board/application-board.tsx", {
    "./board-tabs": { BoardTabs: (props) => tabs.render(() => tabs.exports.BoardTabs(props)) },
    "./board-filters": BOARD,
    "./use-kept-board": { useKeptBoard: (...args) => kept.render(() => kept.exports.useKeptBoard(...args)) },
    "./board-api": { useStudentBoardInfiniteQuery: (filters) => { answer.asked = filters; return { refetch() {}, fetchNextPage() {}, ...answer.now }; } },
    "@/features/student/formatters": { employerMonogram: () => "AC" },
  }, { window: { location: { href: "https://site.test/student/board" }, history: { state: null, replaceState: (_state, _title, url) => { answer.address = String(url); } } }, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, Intl });
  const draw = () => {
    const tree = page.render(() => drawn(page.exports.ApplicationBoard({})));
    const all = nodes(tree);
    const press = (name) => all.find((node) => node.type === "button" && words(node).includes(name)).props.onClick();
    const section = all.find((node) => node.type === "section");
    return { text: words(tree), press, dim: /opacity-55/.test(section.props.className), rows: all.filter((node) => /^\/student\/board\//.test(node.props?.href)).length, waits: all.some((node) => node.props?.role === "status"), form: all.find((node) => node.type === "BoardFilterForm").props };
  };
  return { draw, answer };
}
const COUNTS = { ACTIVE: 1, ACTION: 2, HIRED: 0, CLOSED: 0, ALL: 3 };
const pageOf = (...ids) => ({ currentData: { pages: [{ items: ids.map((id) => ({ id, jobTitle: "Billing Executive", employerName: "Acme", stage: "SUBMITTED", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" })), counts: COUNTS, companies: ["Acme"], total: ids.length }] } });

test("the applications page says neither how it is sorted nor how many there are", () => {
  const { draw, answer } = board();
  answer.now = { isFetching: true };
  assert.ok(draw().waits);
  answer.now = pageOf("a1");
  const page = draw();
  assert.doesNotMatch(page.text, /Recently updated|1 application/);
  assert.match(page.text, /2\s+awaiting your response/);
  assert.equal(page.form.open, false);
  page.press("Filters");
  assert.equal(draw().form.open, true);
});

test("applications keep their place while another tab is asked for, and go only if it fails", () => {
  const { draw, answer } = board();
  answer.now = pageOf("a1");
  draw().press("Closed");
  answer.now = { isFetching: true };
  const waiting = draw();
  assert.equal(answer.asked.tab, "CLOSED");
  assert.equal(answer.address, "https://site.test/student/board?tab=CLOSED");
  assert.deepEqual([waiting.rows, waiting.dim, waiting.waits], [1, true, false]);
  answer.now = { isError: true };
  const failed = draw();
  assert.equal(failed.rows, 0);
  assert.match(failed.text, /Couldn’t load applications\.\s+Try again/);
  assert.match(failed.text, /Active\s+1/, "the counts are still known");
});

test("an empty list speaks of what was asked, and another tab's empty words are not shown", () => {
  const { draw, answer } = board();
  answer.now = pageOf();
  assert.match(draw().text, /No applications in this tab/);
  draw().form.onApply({ ...answer.asked, company: "Acme" });
  answer.now = { isFetching: true };
  assert.match(draw().text, /No applications in this tab/);
  answer.now = pageOf();
  assert.match(draw().text, /No matching applications[^]*Clear filters/);
  draw().press("Hired");
  answer.now = { isFetching: true };
  assert.ok(draw().waits);
});

const COURSES = component("features/student/courses/course-filters.ts", {}).exports;
const course = (id, more) => ({ id, code: id.toUpperCase(), title: id, priceMinor: 100, currency: "INR", purchased: true, completed: false, locked: false, percentComplete: 0, lessonsCompleted: 0, lessonsTotal: 4, assessmentsTotal: 0, assessmentsPassed: 0, ...more });
const ALL = [
  course("tally basics", { percentComplete: 40, lessonsCompleted: 2, priceMinor: 300 }),
  course("spoken english", { priceMinor: 200 }),
  course("tally advanced", { completed: true, percentComplete: 100, lessonsCompleted: 4 }),
  course("excel", { purchased: false, locked: true, priceMinor: 50 }),
];
const ids = (search, filters) => plain(COURSES.listCourses(ALL, search, { ...COURSES.NO_COURSE_FILTERS, ...filters }).map(({ id }) => id));

test("the course filters and sorts are the app's, by name and by rule", () => {
  const screen = app("courses/CoursesListScreen.tsx");
  const listed = Array.from(screen.matchAll(/\{ value: '(\w+)', label: '([^']+)' \}/g), ([, value, label]) => ({ value, label }));
  assert.deepEqual(plain([...COURSES.STATUS_OPTIONS, ...COURSES.SORT_OPTIONS]), listed);
  assert.deepEqual(ids("", { status: "in_progress" }), ["tally basics"]);
  assert.deepEqual(ids("", { status: "not_started" }), ["spoken english"]);
  assert.deepEqual(ids("", { status: "completed" }), ["tally advanced"]);
  assert.deepEqual(ids("", { status: "locked" }), ["excel"]);
  assert.deepEqual(ids("", { sort: "progress" }), ["tally advanced", "tally basics", "spoken english", "excel"]);
  assert.deepEqual(ids("", { sort: "price_asc" }), ["excel", "tally advanced", "spoken english", "tally basics"]);
  assert.deepEqual(ids("  ADV tally "), ["tally advanced"]);
  assert.deepEqual(plain(COURSES.courseProgress(ALL).map(({ value }) => value)), [1, 1, 6]);
});

test("a search that finds no course says so, and clears with the filters", () => {
  const page = component("app/(portal)/student/courses/page.tsx", {
    "@/features/student/courses/course-filters": COURSES,
    "@/lib/api/error-message": { givesWay: () => false },
    "@/lib/format/money": { formatMinor: String },
    "@/store/student": { useGetStudentCoursesQuery: () => ({ data: ALL, currentData: ALL, isLoading: false }) },
  });
  const draw = () => nodes(page.render(() => drawn(page.exports.default())));
  const text = () => draw().map((node) => (typeof node.props.children === "string" ? node.props.children : "")).join(" ");
  draw().find((node) => node.type === "input").props.onChange({ target: { value: "tally" } });
  assert.match(text(), /2 courses matching "tally"/);
  draw().find((node) => node.type === "CourseFilterPanel").props.onApply({ status: "locked", sort: "price_asc" });
  const empty = draw().find((node) => node.type === "EmptyState").props;
  assert.deepEqual([empty.title, empty.message], ["No matching courses", "Try a different search keyword or reset your filters."]);
  assert.ok(draw().some((node) => node.props?.["aria-label"] === "Remove status filter") && draw().some((node) => node.props?.["aria-label"] === "Remove sort order"));
  empty.action.props.onClick();
  assert.equal(draw().filter((node) => node.props?.href?.startsWith?.("/student/courses/")).length, 4);
});

test("a chosen filter moves nothing beside it, and the three lists use the one panel", () => {
  const page = component("features/student/components/filter-panel.tsx", { "@/features/student/onboarding/components/ui": { fieldClass: "" } });
  const chip = (chosen) => page.exports.FilterChip({ label: "Remote", chosen, onPress() {} });
  const size = (node) => node.props.className.split(" ").filter((name) => !/^(border-\[#|bg-|text-\[#|hover:)/.test(name)).join(" ");
  assert.equal(size(chip(true)), size(chip(false)));
  assert.equal(chip(true).props.children, "Remote");
  const panel = (props) => nodes(page.render(() => drawn(page.exports.FilterPanel({ open: true, onClose() {}, onReset() {}, onApply() {}, ...props }))));
  assert.match(panel({ busy: true }).find((node) => node.type === "Loader2").props.className, /absolute/);
  assert.ok(panel({ subtitle: "" }).some((node) => node.props?.["aria-live"] === "polite"), "its room is kept");
  for (const file of ["jobs/job-filters-drawer", "board/board-filter-form", "courses/course-filter-panel"])
    assert.match(read(`../features/student/${file}.tsx`), /<FilterPanel/);
});

test("the boxes of these forms are the one slim box", () => {
  for (const file of ["jobs/screening-controls", "jobs/job-detail", "courses/assessment-runner", "support/support-page", "jobs/job-filters-drawer"]) {
    const source = read(`../features/student/${file}.tsx`);
    assert.match(source, /import \{[^}]*fieldClass[^}]*\} from "@\/features\/student\/onboarding\/components\/ui"/, file);
    assert.doesNotMatch(source, /const fieldClass|<(?:input|textarea)[^>]*rounded-\[1[24]px\]/, file);
  }
});
