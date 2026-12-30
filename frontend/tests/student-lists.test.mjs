// A student's lists when the server cannot be reached, or the membership has
// ended (2026-12-24). A dropped connection keeps what is on screen, under a
// line to try again. An ended membership leads to the plans: "Try again" could
// never work there. The app's side is mobile-app/tests/kept-on-refresh.cjs and
// ended-membership.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { StudentErrorState } = component("features/student/components/student-error-state.tsx", { "@/lib/api/error-message": messages }).exports;

const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const refused = (status, code) => ({ status, data: { status, code, title: code } });
const ENDED = refused(402, "subscription_required");
let asked = 0;
const again = () => { asked += 1; };
const answered = (data, error) => ({ data, currentData: data, error, isError: error !== undefined, isLoading: false, refetch: again });

/** Presses "Try again", if there is one: whether the server was asked again. */
function canTryAgain(tree) {
  const before = asked;
  nodes(tree).find((node) => node.type === "button" && /Try again/.test(words(node)))?.props.onClick();
  return asked > before;
}
/** No "Try again", and a link to the plans in its place. */
function leadsToThePlans(tree) {
  assert.doesNotMatch(words(tree), /Try again/);
  assert.match(words(nodes(tree).find((node) => node.props?.href === "/student/subscription")), /See membership plans/);
}

function jobPage(list) {
  const page = component("features/student/jobs/job-feed.tsx", {
    "@/store/student": { selectJobQualifiedOnly: "qualified", useGetStudentJobFeedCountQuery: () => ({ data: 1 }), useLazyGetStudentJobFeedQuery: () => [() => {}] },
    "./job-filter-values": component("features/student/jobs/job-filter-values.ts", {}).exports,
    "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: (pick) => (pick === "qualified" ? false : null) },
    "@/lib/hooks/use-page-search": { usePageSearch: () => ["", () => {}] },
    "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value },
    "@/lib/pagination/use-cursor-load-more": { useCursorLoadMore: () => ({ items: [], isLoading: false, retry: again, ...list }) },
    "@/features/student/components": { StudentErrorState, JobCard: "JobCard", EmptyState: "EmptyState" },
  });
  return () => page.render(() => drawn(page.exports.JobFeed()));
}
const jobList = (list) => jobPage(list)();
const JOBS = [{ id: "j1" }, { id: "j2" }];
const jobsOnScreen = (tree) => nodes(tree).filter((node) => node.type === "JobCard").length;

test("jobs that never loaded can be tried again", () => {
  assert.ok(canTryAgain(jobList({ error: LOST })));
});

test("jobs on screen stay when they cannot be updated, and can be tried again", () => {
  const page = jobList({ items: JOBS, error: LOST });
  assert.equal(jobsOnScreen(page), 2);
  assert.match(words(page), /Could not update jobs\. Your last results are shown\./);
  assert.ok(canTryAgain(page));
});

test("jobs on screen when the membership ends lead to the plans", () => {
  const page = jobList({ items: JOBS, error: ENDED });
  assert.equal(jobsOnScreen(page), 2);
  leadsToThePlans(page);
});

test("an empty job list promises no place, and opens the filters, whether or not one is set", () => {
  const draw = jobPage({});
  const said = () => {
    const { title, message, action } = nodes(draw()).find((node) => node.type === "EmptyState").props;
    assert.match(words(action), /Change filters/);
    return `${title}. ${message}`;
  };
  // The app says the same (mobile-app/tests/job-list-states.cjs).
  assert.equal(said(), "No jobs match right now. Change your filters, or check back soon.");
  nodes(nodes(draw()).find((node) => node.type === "EmptyState").props.action).find((node) => node.type === "button").props.onClick();
  const drawer = nodes(draw()).find((node) => node.type === "JobFiltersDrawer").props;
  assert.equal(drawer.open, true);
  drawer.onApply({ verifiedOnly: false, qualifiedOnly: false, workMode: null, location: "Pune", skill: "", minSalaryMinor: null });
  assert.equal(said(), "No jobs match these filters. Try clearing a filter.");
});

function courseList(courses) {
  const page = component("app/(portal)/student/courses/page.tsx", {
    "@/lib/api/error-message": messages,
    "@/features/student/courses/course-filters": component("features/student/courses/course-filters.ts", {}).exports,
    "@/lib/format/money": { formatMinor: () => "₹499" },
    "@/store/student": { useGetStudentCoursesQuery: () => courses },
    "@/features/student/components": { StudentErrorState, StatusChip: "StatusChip" },
  });
  return page.render(() => drawn(page.exports.default()));
}
const COURSES = [{ id: "c1", title: "Tally basics", purchased: true, percentComplete: 0, lessonsTotal: 1, lessonsCompleted: 0 }];

test("courses can be tried again when they did not load, and stay when a refresh is lost", () => {
  assert.ok(canTryAgain(courseList(answered(undefined, LOST))));
  const kept = courseList(answered(COURSES, LOST));
  assert.match(words(kept), /Could not refresh courses\. Your last results are shown\..*Tally basics/);
  assert.ok(canTryAgain(kept));
});

test("the course list leads to the plans once the membership has ended", () => {
  leadsToThePlans(courseList(answered(undefined, ENDED)));
  leadsToThePlans(courseList(answered(COURSES, ENDED)));
});

function invitations(inbox) {
  const page = component("features/student/invites/invites-page.tsx", {
    "@/lib/api/error-message": messages,
    "@/features/student/components/student-error-state": { StudentErrorState },
    "@/features/student/formatters": { employerMonogram: () => "DR", formatDate: () => "24 Dec" },
    "@/store/shortlist/shortlist.api": { useStudentInviteInboxQuery: () => inbox, useAnswerStudentInvitationMutation: () => [() => {}, {}] },
  });
  return page.render(() => drawn(page.exports.InvitesPage()));
}
const INVITES = [{ id: "i1", job_id: "j1", job_title: "Billing Executive", employer_name: "Deccan Retail", status: "INVITED", created_at: "2026-12-24T00:00:00Z" }];

test("invitations stay when a refresh cannot reach the server, under a line to try again", () => {
  const page = invitations(answered(INVITES, LOST));
  assert.match(words(page), /Billing Executive/);
  assert.ok(canTryAgain(page));
  const order = nodes(page).map((node) => node.props?.role ?? node.type);
  assert.ok(order.indexOf("alert") < order.indexOf("article"), "the line is above the list");
});

test("invitations that never loaded, or are refused, are an error and no list", () => {
  for (const inbox of [answered(undefined, LOST), answered(INVITES, refused(403, "forbidden"))]) {
    assert.match(words(invitations(inbox)), /Unable to load invites/);
    assert.doesNotMatch(words(invitations(inbox)), /Billing Executive|No invitations yet/);
  }
  assert.match(words(invitations(answered([]))), /No invitations yet/);
});

test("what went wrong with the invitations stays on screen while they are asked for again", () => {
  // The data library clears isError then, and keeps the error itself.
  const page = (invites) => invitations({ ...answered(invites, LOST), isError: false });
  assert.match(words(page(undefined)), /Unable to load invites/);
  assert.match(words(page(INVITES)), /Could not reach the server.*Billing Executive/);
});

function appliedJob(error) {
  const page = component("features/student/board/application-detail.tsx", {
    "@/store/student": { useGetStudentJobQuery: () => answered(undefined, error) },
    "@/features/student/components": { StudentErrorState },
  });
  return page.render(() => drawn(page.inside("AppliedJobDescription")({ jobId: "j1" })));
}

test("the job under an application leads to the plans once the membership has ended", () => {
  leadsToThePlans(appliedJob(ENDED));
});

test("the job under an application can be tried again when it did not load, and not when it has closed", () => {
  const lost = appliedJob(LOST);
  assert.match(words(lost), /The job description could not be loaded\./);
  assert.ok(canTryAgain(lost));
  const closed = appliedJob(refused(404, "job_not_found"));
  assert.match(words(closed), /no longer published/);
  assert.doesNotMatch(words(closed), /Try again/);
});
