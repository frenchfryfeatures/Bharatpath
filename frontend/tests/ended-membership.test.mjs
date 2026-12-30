// A candidate whose plan has ended is not looking at a fault. Every page that
// needs a membership answered 402, and the website drew a red "Jobs
// unavailable" box with "Try again", or with nothing, and no way to renew
// (flag 43). The app's side is mobile-app/tests/ended-membership.cjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const ended = { status: 402, data: { status: 402, code: "subscription_required", title: "An active subscription is required" } };
const broken = { status: 503, data: { status: 503, code: "service_unavailable", title: "Down" } };
const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;

function box(props) {
  const view = component("features/student/components/student-error-state.tsx", { "@/lib/api/error-message": messages });
  return view.render(() => drawn(view.exports.StudentErrorState(props)));
}
const plansLink = (page) => nodes(page).find((node) => node.props?.href === "/student/subscription");

for (const variant of ["block", "inline"]) {
  test(`an ended membership is offered plans, not another try (${variant})`, () => {
    const page = box({ error: ended, title: "Jobs unavailable", fallback: "Could not load jobs.", variant, onRetry() {} });
    assert.match(words(page), /Your membership is not active/);
    assert.doesNotMatch(words(page), /Try again|Jobs unavailable|Could not load/);
    assert.match(words(plansLink(page)), /See membership plans/);
  });

  test(`any other failure still says what failed and offers another try (${variant})`, () => {
    const page = box({ error: broken, title: "Jobs unavailable", variant, onRetry() {} });
    assert.match(words(page), /temporarily unavailable/);
    assert.match(words(page), /Try again/);
    assert.equal(plansLink(page), undefined);
  });
}

function recommended(name, props, error) {
  const result = () => ({ data: undefined, isLoading: false, error, refetch() {} });
  const view = component("features/student/jobs/recommended-jobs.tsx", {
    "@/lib/api/error-message": messages,
    "@/store/student": { useGetJobsMatchingProfileQuery: result, useGetJobsSimilarToAppliedQuery: result, studentApi: { useGetStudentJobFeedQuery: () => ({ refetch() {} }) } },
  });
  return view.render(() => drawn(view.exports[name](props)));
}
const errorBoxes = (page) => nodes(page).filter((node) => node.type === "StudentErrorState");

for (const name of ["SimilarToAppliedJobs", "MatchingProfileJobs"]) {
  test(`${name} on its own page hands the error to the shared box`, () => {
    assert.equal(errorBoxes(recommended(name, { fullPage: true }, ended))[0].props.error, ended);
  });
}

// Similar jobs are not on Home at all without jobs: similar-jobs.test.mjs.
test("Home: jobs for the profile wait for the membership, which the score card above them sells", () => {
  const page = recommended("MatchingProfileJobs", {}, ended);
  assert.match(words(page), /when your membership is active/);
  assert.equal(errorBoxes(page).length, 0);
});

test("Home: jobs for the profile still report a real failure", () => {
  assert.equal(errorBoxes(recommended("MatchingProfileJobs", {}, broken)).length, 1);
});

test("the jobs page does not say \"0 jobs\" above the offer to renew", () => {
  const heading = (list, total) => {
    const view = component("features/student/jobs/job-feed.tsx", {
      "@/store/student": { useGetStudentJobFeedCountQuery: () => ({ data: total }), useLazyGetStudentJobFeedQuery: () => [() => {}] },
      "./job-filter-values": component("features/student/jobs/job-filter-values.ts", {}).exports,
      "@/store/hooks": { useAppDispatch: () => () => {}, useAppSelector: () => null },
      "@/lib/hooks/use-page-search": { usePageSearch: () => ["", () => {}] },
      "@/lib/hooks/use-debounced-value": { useDebouncedSearch: (value) => value },
      "@/lib/pagination/use-cursor-load-more": { useCursorLoadMore: () => ({ items: [], isLoading: false, ...list }) },
    }, { Intl });
    return words(nodes(view.render(() => view.exports.JobFeed())).find((node) => node.type === "span" && /uppercase/.test(node.props.className ?? "")));
  };
  assert.equal(heading({ error: ended }).trim(), "");
  assert.equal(heading({ items: [{ id: "1" }] }, 1).trim(), "1 job");
  assert.equal(heading({ items: [{ id: "1" }] }, 612).trim(), "612 jobs");
});
