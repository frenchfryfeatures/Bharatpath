// The student's side of an employer's AI Interview: the invitation, agreeing to
// be recorded, getting ready, and answering.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, button, drawer, named, textOf } from "./draw.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const press = (tree, words) => { const found = button(tree, words) ?? all(tree, (n) => /Button$/.test(n.type) && textOf(n).includes(words))[0]; assert.ok(found, `a button saying ${words}`); return found; };
const consents = [
  { kind: "VIDEO", version: "video-1", statements: ["The camera and the microphone record you while you answer."], confirmations: ["I am 18 or older.", "I agree to being recorded."] },
  { kind: "AUDIO", version: "audio-1", statements: ["The microphone records you while you answer."], confirmations: ["I agree to being recorded."] },
];
const interview = (over = {}) => ({
  id: "i1", state: "INVITED", offered_kind: "VIDEO", kind: null, job_id: "j1", job_title: "Accounts executive", employer_name: "Sharma Traders", employer_logo_url: null,
  invited_at: "2026-12-24T10:00:00Z", expires_at: "2099-12-31T10:00:00Z", finish_by: null, submitted_at: null, consents,
  questions_total: 6, answer_seconds: 120, read_seconds: 30, finish_hours: 24, can_continue: false, questions: [], resume_at: null, ...over,
});
const later = (data) => { const p = Promise.resolve(data); p.unwrap = () => p; return p; };
const monogram = { "@/features/student/formatters": { employerMonogram: (name) => (name ?? "").slice(0, 2) } };
const refused = (code, params) => { const p = { unwrap: () => Promise.reject({ status: 409, data: { code, params } }) }; return p; };

// --- the invitation ---------------------------------------------------------------------
function invitation(view, { start, decline } = {}) {
  const calls = { started: [], declined: 0, refetched: 0, went: [] };
  const now = { view };
  const page = drawer("../features/student/ai-interviews/interview-page.tsx", {
    modules: {
      ...monogram,
      "next/navigation": { useRouter: () => ({ push: (to) => calls.went.push(to) }) },
      "@/store/student/ai-interviews.api": {
        useGetMyAiInterviewQuery: () => ({ data: now.view, isError: false, refetch: () => { calls.refetched++; return later({ data: now.view }); } }),
        useStartAiInterviewMutation: () => [(args) => { calls.started.push(plain(args)); return start?.() ?? later({ ...now.view, state: "STARTED", can_continue: true, kind: args.kind }); }, {}],
        useDeclineAiInterviewMutation: () => [() => { calls.declined++; return decline?.() ?? later({}); }, { isLoading: false }],
      },
      "@/lib/api/error-message": { getApiErrorCode: (e) => e?.data?.code, getApiErrorMessage: (_, words) => words, givesWay: () => false },
    },
  });
  page.draw("AiInterviewPage", { id: "i1" });
  return { page, calls, now };
}

test("the invitation says who is asking, for what, until when, and the rules", () => {
  const { page } = invitation(interview());
  const words = textOf(page.tree);
  assert.match(words, /Sharma Traders/);
  assert.match(words, /Accounts executive/);
  assert.match(words, /31 Dec/);
  assert.match(words, /cannot record it again/);
});

test("declining asks once, and says the application is safe", async () => {
  const { page, calls } = invitation(interview());
  press(page.tree, "Decline").props.onClick();
  const ask = named(page.again(), "ConfirmModal")[0];
  assert.equal(ask.props.open, true);
  assert.match(ask.props.description, /application/);
  assert.equal(calls.declined, 0);
  ask.props.onConfirm();
  await page.settle();
  assert.equal(calls.declined, 1);
});

function atConsent(options) {
  const it = invitation(interview(), options);
  press(it.page.tree, "Get ready").props.onClick();
  it.page.again();
  return it;
}

test("the company's own consent is shown, and nothing is ticked beforehand", () => {
  const { page } = atConsent();
  const step = named(page.tree, "ConsentStep")[0];
  assert.equal(step.props.consent.version, "video-1");
  assert.equal(step.props.canChooseAudio, true);
});

test("a student who cannot use a camera can answer in audio, under the audio words", () => {
  const { page } = atConsent();
  named(page.tree, "ConsentStep")[0].props.onChooseAudio();
  const step = named(page.again(), "ConsentStep")[0];
  assert.equal(step.props.consent.version, "audio-1");
  assert.equal(step.props.canChooseAudio, false);
});

test("nothing starts until the camera and microphone are ready", async () => {
  const { page, calls } = atConsent();
  named(page.tree, "ConsentStep")[0].props.onAgree();
  const room = named(page.again(), "InterviewRoom")[0];
  assert.equal(room.props.kind, "VIDEO");
  assert.deepEqual(calls.started, []);
  const opened = await room.props.onStart();
  assert.deepEqual(calls.started, [{ id: "i1", kind: "VIDEO", consent_version: "video-1" }]);
  assert.equal(opened.state, "STARTED");
});

test("new consent words are shown again before anything starts", async () => {
  const { page, now } = atConsent({ start: () => refused("ai_interview_consent_changed") });
  named(page.tree, "ConsentStep")[0].props.onAgree();
  const room = named(page.again(), "InterviewRoom")[0];
  now.view = interview({ consents: [{ ...consents[0], version: "video-2" }, consents[1]] });
  assert.equal(await room.props.onStart(), null);
  await page.settle();
  const step = named(page.tree, "ConsentStep")[0];
  assert.equal(step.props.consent.version, "video-2");
  assert.match(step.props.notice, /changed/);
});

test("a camera that will not work leads to the audio consent, never to a dead end", () => {
  const { page } = atConsent();
  named(page.tree, "ConsentStep")[0].props.onAgree();
  named(page.again(), "InterviewRoom")[0].props.onUseAudio();
  assert.equal(named(page.again(), "ConsentStep")[0].props.consent.version, "audio-1");
});

test("an interview already started goes on without agreeing again", async () => {
  const started = interview({ state: "STARTED", kind: "VIDEO", can_continue: true, finish_by: "2099-12-25T10:00:00Z", questions: [{ index: 0, prompt: "Q", state: "STORED" }], resume_at: null });
  const { page, calls } = invitation(started);
  assert.match(textOf(page.tree), /1 of 6/);
  press(page.tree, "Continue").props.onClick();
  const room = named(page.again(), "InterviewRoom")[0];
  assert.equal(room.props.onUseAudio, undefined, "how it is answered was settled at the start");
  assert.equal((await room.props.onStart()).id, "i1");
  assert.deepEqual(calls.started, []);
});

test("once it is over the server is asked where it stands, and says it is sent", () => {
  const started = interview({ state: "STARTED", kind: "AUDIO", can_continue: true });
  const { page, calls, now } = invitation(started);
  press(page.tree, "Continue").props.onClick();
  named(page.again(), "InterviewRoom")[0].props.onOver();
  assert.equal(calls.refetched, 1);
  now.view = interview({ state: "SUBMITTED", kind: "AUDIO", submitted_at: "2026-12-24T12:00:00Z", questions: Array.from({ length: 6 }, (_, index) => ({ index, prompt: "", state: "STORED" })) });
  page.again();
  assert.equal(named(page.tree, "InterviewRoom").length, 0);
  assert.match(textOf(page.tree), /sent to Sharma Traders/);
});

test("an interview cut short says how much was sent", () => {
  const { page } = invitation(interview({ state: "SUBMITTED", kind: "AUDIO", submitted_at: "2026-12-24T12:00:00Z", questions: [{ index: 0, prompt: "", state: "STORED" }, { index: 1, prompt: "", state: "ASKED" }] }));
  assert.match(textOf(page.tree), /1 of 6 questions/);
});

// --- consent ----------------------------------------------------------------------------
function consentStep(over = {}) {
  const calls = { agreed: 0, audio: 0 };
  const page = drawer("../features/student/ai-interviews/consent-step.tsx", { globals: { document: { getElementById: () => null } } });
  page.draw("ConsentStep", { consent: consents[0], company: "Sharma Traders", canChooseAudio: true, notice: null, onAgree: () => { calls.agreed++; }, onChooseAudio: () => { calls.audio++; }, onBack() {}, ...over });
  return { page, calls };
}
const ticks = (tree) => all(tree, (n) => n.type === "input" && n.props.type === "checkbox");

test("every box has to be ticked, and a missing one is pointed at", () => {
  const { page, calls } = consentStep();
  assert.equal(ticks(page.tree).length, 2);
  assert.ok(ticks(page.tree).every((box) => box.props.checked === false));
  press(page.tree, "Agree and continue").props.onClick();
  assert.equal(calls.agreed, 0);
  assert.match(textOf(page.again()), /Tick every box/);
  for (const n of [0, 1]) { ticks(page.tree)[n].props.onChange({ target: { checked: true } }); page.again(); }
  press(page.tree, "Agree and continue").props.onClick();
  assert.equal(calls.agreed, 1);
});

// --- getting ready ----------------------------------------------------------------------
function ready(over = {}) {
  const calls = { started: 0 };
  const page = drawer("../features/student/ai-interviews/get-ready.tsx");
  page.draw("GetReady", { kind: "VIDEO", stream: {}, resuming: false, busy: false, error: null, onStart: () => { calls.started++; }, onBack() {}, ...over });
  return { page, calls };
}

test("an interview cannot start with a microphone nobody can hear", () => {
  const { page, calls } = ready();
  assert.match(textOf(page.tree), /Say hello/);
  press(page.tree, "Start interview").props.onClick();
  assert.equal(calls.started, 0);
  named(page.tree, "Voice")[0].props.onHeard();
  page.again();
  assert.match(textOf(page.tree), /We can hear you/);
  press(page.tree, "Start interview").props.onClick();
  assert.equal(calls.started, 1);
});

// --- answering --------------------------------------------------------------------------
const running = (over = {}) => ({
  view: { phase: "reading", question: { index: 1, prompt: "Tell me about a busy day.", state: "ASKED" }, turn: 1, redo: false, stored: 1, unsent: [], waiting: false },
  leftMs: 24_000, wholeMs: 30_000, startNow() {}, finish() {}, canFinish: true, ...over,
});
function answering(run, over = {}) {
  const page = drawer("../features/student/ai-interviews/question-stage.tsx", { real: ["time-ring.tsx"] });
  page.draw("QuestionStage", { run, interview: interview({ state: "STARTED", kind: "VIDEO" }), kind: "VIDEO", stream: {}, onLeave() {}, ...over });
  return page;
}

test("while reading, the question and the time left are on screen", () => {
  let started = 0;
  const page = answering(running({ startNow: () => { started++; } }));
  const words = textOf(page.tree);
  assert.match(words, /Question 2 of 6/);
  assert.match(words, /Tell me about a busy day/);
  assert.match(words, /0:24/);
  assert.match(words, /Recording starts by itself/);
  press(page.tree, "Start answering now").props.onClick();
  assert.equal(started, 1);
});

test("while answering, there is one way on and no way to record again", () => {
  let finished = 0;
  const view = { ...running().view, phase: "answering" };
  const page = answering(running({ view, leftMs: 101_000, wholeMs: 120_000, finish: () => { finished++; } }));
  const words = textOf(page.tree);
  assert.match(words, /1:41/);
  assert.match(words, /Recording/);
  assert.doesNotMatch(words, /again|retake|pause/i);
  press(page.tree, "I have finished").props.onClick();
  assert.equal(finished, 1);
  assert.equal(named(page.tree, "QuestionVoice").length, 0, "the interviewer never talks over an answer");
});

test("the last half minute is said, once", () => {
  const view = { ...running().view, phase: "answering" };
  assert.match(textOf(answering(running({ view, leftMs: 29_000, wholeMs: 120_000 })).tree), /Less than 30 seconds left/);
  assert.doesNotMatch(textOf(answering(running({ view, leftMs: 31_000, wholeMs: 120_000 })).tree), /Less than/);
});

test("without internet, a student hears their answers are safe", () => {
  const words = textOf(answering(running({ view: { ...running().view, unsent: [0], waiting: true } })).tree);
  assert.match(words, /Answer 1 has not reached us/);
  assert.match(words, /safe/);
});

test("a recording that could not be used is explained when its question comes back", () => {
  assert.match(textOf(answering(running({ view: { ...running().view, redo: true } })).tree), /could not be used/);
});

test("after the last question they are asked to stay until it is sent", () => {
  const page = answering(running({ view: { phase: "sending", question: null, turn: 6, redo: false, stored: 4, unsent: [4, 5], waiting: false } }));
  assert.match(textOf(page.tree), /Keep this page open/);
  assert.equal(named(page.tree, "GlassButton").length, 0);
});

test("nothing during the interview mentions photos, frames or a score", () => {
  const phases = ["preparing", "reading", "answering", "sending"].map((phase) => textOf(answering(running({ view: { ...running().view, phase, question: phase === "reading" || phase === "answering" ? running().view.question : null } })).tree));
  assert.doesNotMatch(phases.join(" "), /photo|frame|image|picture|snapshot|score/i);
});

// --- the room ---------------------------------------------------------------------------
function room(run, over = {}) {
  const calls = { full: 0, left: 0, back: 0 };
  const page = drawer("../features/student/ai-interviews/interview-room.tsx", {
    modules: {
      "@/features/student/interview/use-camera": { useCamera: () => ({ stream: {}, state: "on", retry() {} }) },
      "@/features/student/interview/use-full-screen": {
        goFullScreen: async () => { calls.full++; }, leaveFullScreen: () => { calls.left++; },
        useFullScreen: () => ({ needed: false, entered: true, enter() {} }),
      },
      "./record-take": { recordingType: () => "video/webm" },
      "./use-interview-run": { useInterviewRun: () => run },
    },
  });
  const started = interview({ state: "STARTED", kind: "VIDEO", can_continue: true, finish_by: "2099-12-25T10:00:00Z" });
  page.draw("InterviewRoom", { interview: interview(), kind: "VIDEO", error: null, onStart: async () => started, onBack: () => { calls.back++; }, onOver() {}, ...over });
  return { page, calls };
}
async function leaving(run) {
  const { page } = room(run);
  named(page.tree, "GetReady")[0].props.onStart();
  await page.settle();
  named(page.tree, "QuestionStage")[0].props.onLeave();
  return named(page.again(), "ConfirmModal")[0].props;
}

test("leaving says what is lost: an answer being recorded, or nothing", async () => {
  const answering = await leaving(running({ view: { ...running().view, phase: "answering" } }));
  assert.equal(answering.open, true);
  assert.match(answering.description, /this answer is lost/i);
  assert.match(answering.description, /Sharma Traders can see/);
  const reading = await leaving(running());
  assert.doesNotMatch(reading.description, /lost|can see/);
  assert.match(reading.description, /come back until/);
  const unsent = await leaving(running({ view: { ...running().view, unsent: [0] } }));
  assert.match(unsent.description, /Answer 1 .*not been sent/);
});

test("an interview that did not start gives the screen back", async () => {
  const { page, calls } = room(running(), { onStart: async () => null });
  named(page.tree, "GetReady")[0].props.onStart();
  await page.settle();
  assert.deepEqual([calls.full, calls.left], [1, 1]);
  assert.equal(named(page.tree, "QuestionStage").length, 0);
});

// --- the list ---------------------------------------------------------------------------
test("the list opens each interview, those waiting for an answer first", () => {
  const items = [interview({ id: "old", state: "SUBMITTED", submitted_at: "2026-12-20T10:00:00Z" }), interview({ id: "new" })];
  const page = drawer("../features/student/ai-interviews/my-interviews.tsx", {
    modules: { ...monogram, "@/lib/api/error-message": { givesWay: () => false }, "@/store/student/ai-interviews.api": { useGetMyAiInterviewsQuery: () => ({ data: items, isLoading: false, isError: false }) } },
  });
  page.draw("MyAiInterviews");
  const links = all(page.tree, (n) => typeof n.props?.href === "string" && n.props.href.startsWith("/student/ai-interviews/"));
  assert.deepEqual(plain(links.map((n) => n.props.href)), ["/student/ai-interviews/new", "/student/ai-interviews/old"]);
});

test("the page's name is said once, by the header above it", () => {
  const page = drawer("../features/student/ai-interviews/my-interviews.tsx", {
    modules: { ...monogram, "@/lib/api/error-message": { givesWay: () => false }, "@/store/student/ai-interviews.api": { useGetMyAiInterviewsQuery: () => ({ data: [], isLoading: false, isError: false }) } },
  });
  page.draw("MyAiInterviews");
  assert.equal(named(page.tree, "StudentTopBar").length, 0);
});

test("with no invitations, the list says how one comes", () => {
  const page = drawer("../features/student/ai-interviews/my-interviews.tsx", {
    modules: { ...monogram, "@/lib/api/error-message": { givesWay: () => false }, "@/store/student/ai-interviews.api": { useGetMyAiInterviewsQuery: () => ({ data: [], isLoading: false, isError: false }) } },
  });
  page.draw("MyAiInterviews");
  assert.match(named(page.tree, "EmptyState")[0].props.message, /shortlist/);
});

// --- ways in ----------------------------------------------------------------------------
function wayIn(name, items, props = {}) {
  const page = drawer("../features/student/ai-interviews/ways-in.tsx", {
    modules: { "@/store/student/ai-interviews.api": { useGetMyAiInterviewsQuery: () => ({ data: items }) } },
  });
  page.draw(name, props);
  return page;
}
const links = (tree) => plain(all(tree, (n) => typeof n?.props?.href === "string").map((n) => n.props.href));

test("an application opens its own interview, the newest one when invited twice", () => {
  const items = [
    interview({ id: "other", job_id: "j9" }),
    interview({ id: "again", invited_at: "2026-12-24T10:00:00Z" }),
    interview({ id: "first", state: "EXPIRED", invited_at: "2026-12-10T10:00:00Z" }),
  ];
  const { tree } = wayIn("ApplicationInterview", items, { jobId: "j1" });
  assert.deepEqual(links(tree), ["/student/ai-interviews/again"]);
  assert.match(textOf(tree), /AI Interview/);
});

test("an application without an interview says nothing about one", () => {
  assert.equal(wayIn("ApplicationInterview", [interview({ job_id: "j9" })], { jobId: "j1" }).tree, null);
  assert.equal(wayIn("ApplicationInterview", undefined, { jobId: "j1" }).tree, null);
});

test("Board links to AI Interviews and counts only interviews awaiting a response", () => {
  const page = drawer("../features/student/board/board-tabs.tsx", {
    real: ["@/features/student/ai-interviews/interview-words"],
    modules: {
      "./board-api": {},
      "@/store/student/ai-interviews.api": {
        useGetMyAiInterviewsQuery: () => ({ data: [interview(), interview({ state: "DECLINED" })] }),
      },
    },
  });
  const tree = page.draw("BoardTabs", { selected: "ACTIVE", onChange() {} });
  assert.deepEqual(links(tree), ["/student/ai-interviews"]);
  assert.match(textOf(tree), /AI Interviews1 awaiting response/);
  const list = page.draw("BoardTabs", { selected: "AI_INTERVIEWS" });
  assert.equal(all(list, (n) => n.props?.["aria-current"] === "page")[0].props.href, "/student/ai-interviews");
  assert.ok(links(list).includes("/student/board?tab=CLOSED"));
});
