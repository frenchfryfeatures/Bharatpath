// The course pages when the server says no: the reason is said, an ended plan
// leads to the plans, and a dropped connection takes nothing off the screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { StudentErrorState } = component("features/student/components/student-error-state.tsx", { "@/lib/api/error-message": messages }).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ENDED = { status: 402, data: { status: 402, code: "subscription_required" } };
const OFF = { status: 503, data: { status: 503, code: "payments_unavailable" } };
const answered = (data, error) => ({ data, currentData: data, error, isLoading: false, isFetching: false, refetch() {} });
/** A mutation as the store has it: a refusal is thrown, and stays on the hook as `error`. */
function refused(error) {
  const state = { isLoading: false };
  return () => [() => ({ unwrap: async () => { state.error = error; throw error; } }), state];
}
const accepted = (result) => () => [() => ({ unwrap: async () => result }), { isLoading: false }];

const MODULES = {
  "next/navigation": { useParams: () => ({ courseId: "c1" }) },
  "@/lib/api/error-message": messages,
  "@/lib/format/labels": { countOf: (count, one) => `${count} ${one}` },
  "@/lib/format/money": component("lib/format/money.ts", {}).exports,
  "@/features/student/components": new Proxy({ StudentErrorState }, { get: (own, name) => own[name] ?? String(name) }),
};
/** What is drawn, drawn again after each thing done on it. */
function view(file, modules, draw) {
  const page = component(file, { ...MODULES, ...modules });
  const show = () => {
    const tree = page.render(() => drawn(draw(page.exports)));
    return {
      text: words(tree).replace(/\s+/g, " "),
      plans: nodes(tree).some((node) => node.props.href === "/student/subscription"),
      button: (name) => nodes(tree).find((node) => /^(button|PillButton)$/.test(node.type) && words(node).includes(name)),
      all: (type) => nodes(tree).filter((node) => node.type === type),
    };
  };
  return { show, async after(act) { show(); act?.(show()); await tick(); return show(); } };
}

const COURSE = {
  title: "Speaking well", price_minor: 31920, currency: "INR", locked: false, completed: false, percent_complete: 0,
  lessons_total: 1, lessons_completed: 0, assessments_total: 0, assessments_passed: 0, course_assessments: [],
  modules: [{ id: "m1", title: "One", assessments: [], lessons: [{ id: "l1", title: "First", duration_seconds: 120, position_seconds: 0, completed: false, media_kind: "UPLOAD", media_url: "https://media.test/1.mp4" }] }],
};
const course = (query, { buy = accepted({}), save = accepted({ completed: false }) } = {}) =>
  view("app/(portal)/student/courses/[courseId]/page.tsx", {
    "@/store/student/learning.api": { useGetCourseDetailQuery: () => query, useCheckoutCourseMutation: buy, useUpdateLessonProgressMutation: save },
  }, (page) => page.default());

test("a course that cannot be bought says why, and an ended plan leads to the plans", async () => {
  const press = (page) => page.button("Unlock for").props.onClick();
  const locked = answered({ ...COURSE, locked: true });

  const closed = await course(locked, { buy: refused(OFF) }).after(press);
  assert.match(closed.text, /Payments are unavailable right now\. Nothing was charged\./);
  assert.doesNotMatch(closed.text, /Checkout is unavailable/);
  assert.equal(closed.plans, false);

  const ended = await course(locked, { buy: refused(ENDED) }).after(press);
  assert.match(ended.text, /Your membership is not active/);
  assert.ok(ended.plans);
  assert.doesNotMatch(ended.text, /try again/i);
});

test("a plan that ends while a course is open leads to the plans, not to another try", async () => {
  const page = course(answered(COURSE, ENDED)).show();
  assert.ok(page.plans);
  assert.equal(page.all("video").length, 0);
  assert.doesNotMatch(page.text, /try again/i);

  let save = refused(ENDED);
  const playing = course(answered(COURSE), { save: () => save() });
  assert.ok((await playing.after()).plans, "a lesson that could not be saved says it too");
  save = accepted({ completed: false });
  const renewed = await playing.after((now) => now.all("video")[0].props.onEnded());
  assert.equal(renewed.plans, false, "and no longer once a lesson is saved again");
});

test("a course that did not load can be tried again, and one on screen stays when a refresh is lost", () => {
  let tried = 0;
  const failed = course({ ...answered(undefined, LOST), refetch() { tried += 1; } }).show();
  assert.match(failed.text, /Course unavailable/);
  failed.button("Try again").props.onClick();
  assert.equal(tried, 1);

  const kept = course(answered(COURSE, LOST)).show();
  assert.equal(kept.all("video").length, 1);
});

const ASSESSMENT = {
  id: "a1", title: "Check yourself", anchor_kind: "MODULE", lesson_id: null, required: true, state: "AVAILABLE",
  pass_percent: 70, attempts_left: 3, available_at: null, best_percent: null, question_count: 1,
};
const ATTEMPT = { attempt_id: "t1", number: 1, questions: [{ key: "q1", type: "NUMBER", prompt: "How many?", options: [], unit: null, marks: 1 }] };
const own = (file) => component(`features/student/courses/${file}`, {}).exports;
function panel({ start = accepted(ATTEMPT), submit = accepted({}) }) {
  const answers = own("assessment-answers.ts");
  const questions = component("features/student/courses/assessment-runner.tsx", { ...MODULES, "@/features/student/onboarding/components/ui": { fieldBorder: String }, "./assessment-answers": answers });
  return view("features/student/courses/assessment-panel.tsx", {
    "@/store/student/learning.api": { useStartAssessmentAttemptMutation: start, useSubmitAssessmentAttemptMutation: submit },
    "./assessment-answers": answers,
    "@/hooks/use-presence": { usePresence: (open) => ({ mounted: open }), useHeld: (value) => value },
    "./assessment-runner": { AssessmentRunner: (props) => questions.render(() => questions.exports.AssessmentRunner(props)) },
    "./submit-guard": own("submit-guard.ts"),
  }, (page) => page.AssessmentPanel({ courseId: "c1", assessment: ASSESSMENT, onChanged() {}, onOpen() {} }));
}
const begin = (page) => page.button("Start").props.onClick();

test("an assessment refused because the plan ended leads to the plans, at the start and at the end", async () => {
  const unopened = await panel({ start: refused(ENDED) }).after(begin);
  assert.ok(unopened.plans);
  assert.doesNotMatch(unopened.text, /try again/i);

  const taking = panel({ submit: refused(ENDED) });
  await taking.after(begin);
  const unsent = await taking.after((page) => page.all("ConfirmModal")[0].props.onConfirm());
  assert.match(unsent.text, /How many\?/);
  assert.ok(unsent.plans);
});

test("an assessment refused for any other reason still says the reason", async () => {
  const locked = { status: 409, data: { status: 409, code: "assessment_locked" } };
  assert.match((await panel({ start: refused(locked) }).after(begin)).text, /Watch the lessons before this assessment first\./);
});

const LISTED = [{ id: "c1", code: "C1", title: "Speaking well", priceMinor: 31920, currency: "INR", purchased: false, locked: true, completed: false, percentComplete: 0, lessonsCompleted: 0, lessonsTotal: 1 }];
const catalogue = (query) => view("app/(portal)/student/courses/page.tsx", {
  "@/features/student/courses/course-filters": component("features/student/courses/course-filters.ts", {}).exports,
  "@/store/student": { useGetStudentCoursesQuery: () => query },
}, (page) => page.default()).show();

test("the course list stays when a refresh is lost, and gives way when the plan has ended", () => {
  assert.match(catalogue(answered(LISTED, LOST)).text, /Speaking well/);
  assert.ok(catalogue(answered(LISTED, ENDED)).plans);
  assert.ok(catalogue(answered(undefined, LOST)).button("Try again"));
});

test("a course price has both paise digits or none, wherever it is shown", () => {
  for (const page of [catalogue(answered(LISTED)), course(answered({ ...COURSE, locked: true })).show()]) {
    assert.match(page.text, /₹319\.20/);
  }
});

test("the course list opens on its counts and search, with no titles over them", () => {
  const page = catalogue(answered(LISTED));
  assert.doesNotMatch(page.text, /Skill Courses|Your progress/);
  for (const label of ["Completed", "In progress", "Lessons done"]) assert.ok(page.text.includes(label), label);
});

test("an empty course list can be asked for again", () => {
  const page = catalogue(answered([]));
  const action = page.all("EmptyState")[0].props.action;
  assert.match(words(action), /Refresh/);
});
