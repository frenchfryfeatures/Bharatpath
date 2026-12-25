// The mock interview pages when something is missing: a refresh that did not
// get through, feedback that could not be prepared, sessions not on sale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ENDED = { status: 402, data: { status: 402, code: "subscription_required" } };
const answered = (data, error) => ({
  data, currentData: data, error, isError: Boolean(error), isLoading: false, isFetching: false, refetch() {},
});
const failed = (error) => answered(undefined, error);
/** Query hooks answer with what the test gives them, and mutations do nothing. */
const store = (queries) => new Proxy({}, { get: (_, key) => {
  if (String(key).endsWith("Mutation")) return () => [() => ({ unwrap: async () => ({}) }), { isLoading: false }];
  return () => queries[key] ?? answered(undefined);
} });

const OFFER = {
  onSale: true, priceMinor: 34900, currency: "INR", sessionsAvailable: 0, openSessionId: null,
  requiresAcknowledgement: false, deviceCheckPassed: false, deviceCheckValidUntil: null,
  video: null, videoSessionsAvailable: 0, language: "en",
  agreements: { AUDIO_PRIVACY: "2026-12-24", VIDEO_PRIVACY: "2026-12-24" },
};
const PASSED = { deviceCheckPassed: true, deviceCheckValidUntil: "2999-01-01T00:00:00Z" };
const past = (state, report_status) => ({
  id: `was-${state}`, state, report_status, session_number: 1, question_set_title: "About your work", questions_asked: 6, answers_stored: 6,
});

/** One interview's own code, kept beside the page that draws it. */
function recordingWith(queries) {
  const inner = component("features/student/interview/use-interview-recording.ts", {
    "@/lib/api/error-message": messages, "@/store/student/learning.api": store(queries), "./use-leave-guard": { useLeaveGuard: () => ({}) },
  });
  return { ...inner.exports, useInterviewRecording: (id) => inner.render(() => inner.exports.useInterviewRecording(id)) };
}

/** `choose` is the interview pressed on the list, which offers both before anything else. */
function pageAt(path, queries, choose) {
  const visited = [];
  const page = component(path, {
    "@/features/student/interview/privacy": { AGREEMENT_WORDS: {}, allowInterviewEntry() {} },
    "@/features/student/interview/use-agreements": { useAgree: () => [async () => {}, false] },
    "@/features/student/interview/use-interview-recording": recordingWith(queries),
    "@/features/student/interview/use-photo-server": { usePhotoServer: () => ({}) },
    "next/navigation": { useRouter: () => ({ push: (to) => visited.push(to) }), useParams: () => ({ sessionId: "s1" }) },
    "@/features/student/addons/interview-device-probes": { interviewDeviceScope: () => "this browser" },
    "@/lib/api/error-message": messages,
    "@/lib/format/money": component("lib/format/money.ts", {}).exports,
    "@/store/student": store(queries),
    "@/store/student/learning.api": store(queries),
  }, { setTimeout: (run, ms) => { if (!ms) run(); return 1; }, clearTimeout() {} });
  const draw = () => drawn(page.exports.default());
  page.render(draw); // The list first asks which browser this is.
  let tree = page.render(draw);
  if (choose) {
    nodes(tree).find((node) => node.type === "ModeCards")?.props.onChange(choose);
    tree = page.render(draw);
  }
  return {
    visited,
    text: words(tree).replace(/\s+/g, " "),
    all: (type) => nodes(tree).filter((node) => node.type === type),
    button: (name) => nodes(tree).find((node) => node.type === "button" && words(node).includes(name)),
  };
}
const list = (offer, history = answered([]), choose = "AUDIO") =>
  pageAt("app/(portal)/student/interview/page.tsx", { useGetInterviewOfferQuery: offer, useGetInterviewHistoryQuery: history }, choose);
const interview = (session) =>
  pageAt("app/(portal)/student/interview/[sessionId]/page.tsx", { useGetInterviewSessionQuery: session });
const feedback = (report) =>
  pageAt("app/(portal)/student/interview/[sessionId]/feedback/page.tsx", { useGetInterviewReportQuery: report });

const REPORT = { status: "READY", questions: [], dimensions: [], focus_areas: [], strengths: [], coaching: null, failure_reason: null };

test("a refresh that did not get through leaves the device check, the past interviews and an open report alone", () => {
  const page = list(answered(OFFER, LOST), answered([past("EVALUATED", "READY")], LOST));
  assert.equal(page.all("StudentErrorState").length, 0);
  assert.equal(page.all("InterviewDeviceCheck").length, 1);
  assert.match(page.text, /About your work/);

  const report = feedback(answered(REPORT, LOST));
  assert.equal(report.all("StudentErrorState").length, 0);
  assert.match(report.text, /Your practice feedback/);
});

test("a first load that failed says so and offers another try", () => {
  for (const page of [list(failed(LOST), failed(LOST)), feedback(failed(LOST))]) {
    const errors = page.all("StudentErrorState");
    assert.ok(errors.length > 0);
    for (const box of errors) assert.equal(typeof box.props.onRetry, "function");
  }
});

test("a plan that ends while the page is open leaves nothing to buy on it", () => {
  const page = list(answered({ ...OFFER, ...PASSED }, ENDED), answered([past("EVALUATED", "READY")], ENDED));
  assert.deepEqual(page.all("StudentErrorState").map((box) => box.props.error), [ENDED, ENDED]);
  assert.equal(page.button("Proceed"), undefined);
  assert.doesNotMatch(page.text, /per practice session/);
});

test("an interview whose feedback could not be prepared says so and opens the page that tells why", () => {
  const page = list(answered(OFFER), answered([past("FAILED", "FAILED")]));
  const row = page.button("About your work");
  assert.match(words(row), /Feedback could not be prepared/);
  assert.doesNotMatch(words(row), /not ready yet|View feedback/);
  assert.ok(!row.props.disabled);
  row.props.onClick();
  assert.deepEqual(page.visited, ["/student/interview/was-FAILED/feedback"]);
  assert.match(feedback(answered({ ...REPORT, status: "FAILED", failure_reason: "no_speech" })).text, /Feedback could not be prepared.*could not detect speech/);
});

test("a past interview is described in plain words, and opens only when it has feedback to show", () => {
  const said = (state, report) => {
    const row = list(answered(OFFER), answered([past(state, report)])).button("About your work");
    return [words(row).replace(/\s+/g, " "), Boolean(row.props.disabled)];
  };
  for (const [state, report, label, closed] of [
    ["CREATED", "NOT_COMPLETED", "Not started", true],
    ["IN_PROGRESS", "NOT_COMPLETED", "In progress", true],
    ["ABANDONED", "NOT_COMPLETED", "Abandoned", true],
    ["COMPLETED", "PENDING", "Feedback pending", true],
    ["EVALUATED", "READY", "Feedback ready", false],
  ]) {
    const [text, disabled] = said(state, report);
    assert.ok(text.includes(label), `${state}: ${text}`);
    assert.ok(!text.includes(state) && !text.includes(report), `${state} is the server's word`);
    assert.equal(disabled, closed, state);
  }
});

test("when new sessions are not on sale the page says so, and offers no check and no payment", () => {
  for (const check of [{}, PASSED]) {
    const page = list(answered({ ...OFFER, ...check, onSale: false, priceMinor: null }));
    assert.equal(page.text.split("New interview sessions are not available right now.").length, 2, "said once");
    assert.equal(page.button("Proceed"), undefined);
    assert.equal(page.button("Test device again"), undefined);
    assert.equal(page.all("InterviewDeviceCheck").length, 0);
    assert.equal(page.all("ModeCards").length, 0);
    assert.doesNotMatch(page.text, /payment|device check|What we check/i);
  }
});

test("the price of a session has both paise digits or none", () => {
  const price = (priceMinor) => list(answered({ ...OFFER, ...PASSED, priceMinor })).text.match(/₹\S+/)[0];
  assert.equal(price(31920), "₹319.20");
  assert.equal(price(34900), "₹349");
  const video = (priceMinor) => list(answered({ ...OFFER, video: { priceMinor } }), undefined, null).all("ModeCards")[0].props.prices.VIDEO;
  assert.deepEqual([video(49950), video(49900)], ["₹499.50", "₹499"]);
});

test("a session already paid for, or already open, can be used while new ones are not on sale", () => {
  const offSale = { ...OFFER, onSale: false, priceMinor: null };
  assert.ok(list(answered({ ...offSale, ...PASSED, sessionsAvailable: 1 })).button("Start interview"));
  assert.equal(list(answered({ ...offSale, sessionsAvailable: 1 })).all("InterviewDeviceCheck").length, 1);
  const open = list(answered({ ...offSale, openSessionId: "s1" }));
  open.button("Continue interview").props.onClick();
  assert.deepEqual(open.visited, ["/student/interview/s1"]);
  assert.ok(list(answered({ ...offSale, ...PASSED, videoSessionsAvailable: 1 })).button("Start interview"), "video paid for while video is off is worth an audio one");
});

test("a finished interview is never asked to finish again, whatever became of its feedback", () => {
  for (const state of ["FAILED", "COMPLETED", "EVALUATED"]) {
    const page = interview(answered({
      state, questions_total: 1, questions: [{ index: 0, prompt: "Why this role?" }], answers: [{ question_index: 0, upload_state: "STORED" }],
    }));
    assert.equal(page.all("PillButton").length, 0, `${state}: ${page.text}`);
    assert.match(page.text, /Interview completed/);
    assert.ok(page.all("default").some((node) => node.props.href === "/student/interview/s1/feedback"), state);
  }
});
