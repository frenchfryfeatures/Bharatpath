// What an employer sees for a job's AI Interviews, and for one applicant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { all, button, drawer, named, textOf } from "./draw.mjs";
import { component } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;

const TERMS = ["6 questions in each interview, up to 2 minutes each.", "25 interview seats for this job.", "You can add Priority questions after payment.", "Unused seats are not refunded."];
const offers = [
  { kind: "AUDIO", seats: 25, price_minor: 249900, tax_inclusive: false, terms: TERMS },
  { kind: "VIDEO", seats: 25, price_minor: 399900, tax_inclusive: false, terms: ["Video: " + TERMS[0], ...TERMS.slice(1)] },
];
const job = (over = {}) => ({
  job_id: "j1", can_buy: true, cannot_buy_reason: null, offers, language: null, seats: null, seats_by_kind: [],
  questions: [], questions_per_interview: 6, answer_seconds: 120, max_priority: 6, price_is_placeholder: true, ...over,
});
const VIDEO_SEATS = { kind: "VIDEO", total: 25, used: 3, reserved: 2, remaining: 20 };
const AUDIO_SEATS = { kind: "AUDIO", total: 50, used: 0, reserved: 0, remaining: 50 };
const bought = (over = {}) => job({
  language: "en", seats: { total: 25, used: 3, reserved: 2, remaining: 20 }, seats_by_kind: [VIDEO_SEATS], ...over,
});
const plain = (value) => JSON.parse(JSON.stringify(value));

function panel({ view = job(), role = "EMPLOYER_OWNER", outcome = null, ...query } = {}) {
  const calls = { bought: [], refetched: 0 };
  const page = drawer("../features/employer/ai-interviews/job-interview-panel.tsx", {
    modules: {
      "@/store/employer/ai-interviews": {
        useGetJobInterviewQuery: () => ({ data: view, isLoading: false, isError: false, refetch: () => { calls.refetched++; }, ...query }),
      },
      "@/lib/api/error-message": messages,
      "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: role } }) },
      "./use-package-payment": {
        usePackagePayment: () => ({ buy: (kind) => calls.bought.push(kind), busy: false, error: null, outcome, checkAgain() {}, dismiss() {}, testPayment: null }),
      },
    },
  });
  return { page, calls };
}

test("a job without interviews offers them, and says what one is", () => {
  const { page } = panel();
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  assert.match(textOf(tree), /6 questions/);
  assert.match(textOf(tree), /2 minutes/);
  button(tree, "See prices").props.onClick();
  const dialog = named(page.again(), "BuyPackageDialog")[0];
  assert.equal(dialog.props.open, true);
  assert.equal(dialog.props.offers.length, 2);
});

test("nothing is drawn while interviews are not on sale", () => {
  const { page } = panel({ view: job({ can_buy: false, cannot_buy_reason: "NOT_OFFERED", offers: [] }) });
  assert.equal(page.draw("JobInterviewPanel", { jobId: "j1" }), null);
});

test("a job that cannot have interviews says why, and offers no way to pay", () => {
  const { page } = panel({ view: job({ can_buy: false, cannot_buy_reason: "APPLIES_ELSEWHERE", offers: [] }) });
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  assert.match(textOf(tree), /another website/);
  assert.equal(button(tree, "See prices"), undefined);
});

test("somebody who can only view is not offered a payment", () => {
  const { page } = panel({ role: "EMPLOYER_VIEWER" });
  assert.equal(page.draw("JobInterviewPanel", { jobId: "j1" }), null, "nothing bought, nothing they can do");
  const paid = panel({ view: bought(), role: "EMPLOYER_VIEWER" }).page.draw("JobInterviewPanel", { jobId: "j1" });
  const [seats, ...others] = named(paid, "KindSeats");
  assert.deepEqual(plain(seats.props.seats), VIDEO_SEATS);
  assert.equal(seats.props.onBuy, undefined);
  assert.equal(others.length, 0, "a kind nobody bought is only there for somebody who can buy it");
  assert.equal(named(paid, "QuestionsEditor")[0].props.readOnly, true);
});

test("a job shows its audio and its video seats apart, with one list of questions", () => {
  const { page } = panel({ view: bought({ seats_by_kind: [AUDIO_SEATS, VIDEO_SEATS] }) });
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  assert.deepEqual(plain(named(tree, "KindSeats").map((node) => node.props.seats)), [AUDIO_SEATS, VIDEO_SEATS]);
  assert.equal(named(tree, "QuestionsEditor").length, 1);
  assert.equal(named(tree, "QuestionsEditor")[0].props.readOnly, false);
});

test("having bought one kind, the other can still be bought", () => {
  const { page } = panel({ view: bought({ seats_by_kind: [AUDIO_SEATS] }) });
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  const [audio, video] = named(tree, "KindSeats");
  assert.deepEqual([audio.props.kind, video.props.kind, video.props.seats], ["AUDIO", "VIDEO", null]);
  assert.equal(named(tree, "BuyPackageDialog").length, 0);
  video.props.onBuy();
  const dialog = named(page.again(), "BuyPackageDialog")[0].props;
  assert.equal(dialog.first, "VIDEO", "the window opens on the kind that was pressed");
  assert.deepEqual(plain(dialog.offers.map((offer) => offer.kind)), ["AUDIO", "VIDEO"]);
  assert.deepEqual(plain(dialog.held), [AUDIO_SEATS]);
});

test("a kind that cannot be bought now is not offered, and seats already bought stay", () => {
  const { page } = panel({ view: bought({ can_buy: false, cannot_buy_reason: "JOB_CLOSED", seats_by_kind: [AUDIO_SEATS] }) });
  const rows = named(page.draw("JobInterviewPanel", { jobId: "j1" }), "KindSeats");
  assert.deepEqual(rows.map((row) => [row.props.kind, row.props.onBuy]), [["AUDIO", undefined]]);
});

test("one kind says what is left and has its own way to buy more", () => {
  const presses = [];
  const page = drawer("../features/employer/ai-interviews/kind-seats.tsx");
  const has = page.draw("KindSeats", { kind: "VIDEO", seats: VIDEO_SEATS, onBuy: () => presses.push("VIDEO") });
  assert.match(textOf(has), /Video interviews.*20 of 25 seats left/s);
  assert.deepEqual(plain(named(has, "SeatMap")[0].props.seats), VIDEO_SEATS);
  button(has, "Buy more video seats").props.onClick();
  assert.deepEqual(presses, ["VIDEO"]);
  const none = page.draw("KindSeats", { kind: "AUDIO", seats: null, onBuy() {} });
  assert.match(textOf(none), /No seats bought yet/);
  assert.equal(named(none, "SeatMap").length, 0);
  assert.ok(button(none, "Buy audio seats"));
  assert.equal(all(page.draw("KindSeats", { kind: "AUDIO", seats: AUDIO_SEATS }), (node) => node.type === "Button").length, 0);
});

test("a failed payment is said, with a way to try again and nothing added", () => {
  const { page, calls } = panel({ outcome: "failed" });
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  const alert = all(tree, (node) => node.props?.role === "alert")[0];
  assert.match(textOf(alert), /did not go through/);
  assert.match(textOf(alert), /No seats were added/);
  button(alert, "Try again").props.onClick();
  assert.equal(named(page.again(), "BuyPackageDialog")[0].props.open, true);
  assert.deepEqual(calls.bought, [], "the price is shown again before any second payment");
});

test("a payment the bank has not confirmed is not called failed", () => {
  const tree = panel({ outcome: "waiting" }).page.draw("JobInterviewPanel", { jobId: "j1" });
  const status = all(tree, (node) => node.props?.role === "status")[0];
  assert.match(textOf(status), /waiting for your bank/i);
  assert.ok(button(status, "Check again"));
});

test("a panel that could not be loaded can be asked for again", () => {
  const { page, calls } = panel({ view: undefined, data: undefined, isError: true, error: { status: 500 } });
  const tree = page.draw("JobInterviewPanel", { jobId: "j1" });
  button(tree, "Try again").props.onClick();
  assert.equal(calls.refetched, 1);
});

test("a server that does not know about interviews yet draws nothing", () => {
  const { page } = panel({ data: undefined, isError: true, error: { status: 404, data: { detail: "Not Found" } } });
  assert.equal(page.draw("JobInterviewPanel", { jobId: "j1" }), null);
});

// --- before payment -----------------------------------------------------------------
function buyDialog(props = {}) {
  const calls = [];
  const page = drawer("../features/employer/ai-interviews/buy-package-dialog.tsx");
  page.draw("BuyPackageDialog", { open: true, offers, held: [], busy: false, error: null, onBuy: (kind) => calls.push(kind), onClose() {}, ...props });
  return { page, calls };
}

test("everything that is bought is on screen before payment, for the kind that is chosen", () => {
  const { page, calls } = buyDialog();
  const choices = all(page.tree, (node) => node.type === "input" && node.props.type === "radio");
  assert.deepEqual(choices.map((node) => node.props.value), ["AUDIO", "VIDEO"]);
  assert.match(textOf(page.tree), /₹2,499/);
  assert.match(textOf(page.tree), /₹3,999/);
  for (const term of offers[0].terms) assert.ok(textOf(page.tree).includes(term), term);

  choices[1].props.onChange();
  page.again();
  assert.ok(textOf(page.tree).includes("Video: 6 questions"));
  button(page.tree, "Pay ₹3,999").props.onClick();
  assert.deepEqual(calls, ["VIDEO"]);
});

test("buying more says what the job has, and starts on the kind that was pressed", () => {
  const { page, calls } = buyDialog({ held: [AUDIO_SEATS], first: "VIDEO" });
  assert.equal(all(page.tree, (node) => node.props?.title === "Buy more interview seats").length, 1);
  assert.equal(textOf(page.tree).match(/This job has 50 left now/g).length, 1, "beside audio, and not beside video");
  button(page.tree, "Pay ₹3,999").props.onClick();
  assert.deepEqual(calls, ["VIDEO"]);
});

test("a refused payment is explained in the window it happened in", () => {
  const { page } = buyDialog({ error: "You can add AI Interviews once your company is verified." });
  assert.match(textOf(all(page.tree, (node) => node.props?.role === "alert")[0]), /verified/);
});

// --- the employer's questions ---------------------------------------------------------
function editor({ questions = [], readOnly = false, fail = null } = {}) {
  const saved = [];
  const page = drawer("../features/employer/ai-interviews/questions-editor.tsx", {
    modules: {
      "@/store/employer/ai-interviews": {
        useSaveInterviewQuestionsMutation: () => [
          (body) => { saved.push(body); return { unwrap: async () => { if (fail) throw fail; } }; },
          { isLoading: false },
        ],
      },
      "@/lib/api/error-message": { getApiErrorMessage: () => "Could not save." },
      "@/features/student/onboarding/constants": { SIGNUP_LOCALES: [{ code: "en", english: "English" }, { code: "hi", english: "Hindi" }] },
    },
  });
  page.draw("QuestionsEditor", { jobId: "j1", questions, language: "en", total: 6, maxPriority: 6, readOnly });
  return { page, saved };
}
const areas = (page) => all(page.tree, (node) => node.type === "textarea");
const boxes = (page) => all(page.tree, (node) => node.type === "input" && node.props.type === "checkbox");

test("a Priority question is written, marked and saved in order", async () => {
  const { page, saved } = editor();
  button(page.tree, "Add a question").props.onClick();
  page.again();
  assert.equal(areas(page).length, 1);
  assert.equal(boxes(page)[0].props.checked, true, "Priority is what they came for");
  areas(page)[0].props.onChange({ target: { value: "Tell us how you close the books." } });
  page.again();
  assert.match(textOf(page.tree), /1 Priority question is always asked. The AI writes the other 5/);
  button(page.tree, "Save questions").props.onClick();
  await page.settle();
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { jobId: "j1", language: "en", questions: [{ text: "Tell us how you close the books.", priority: true }] },
  ]);
});

test("a question the server refuses is marked, and what was typed stays", async () => {
  const fail = { data: { code: "ai_interview_questions_invalid", params: { problems: [{ index: 1, problem: "question_too_personal" }] } } };
  const { page } = editor({ questions: [{ text: "How do you plan a week?", priority: true }, { text: "Are you married?", priority: true }], fail });
  areas(page)[0].props.onChange({ target: { value: "How do you plan a busy week?" } });
  page.again();
  button(page.tree, "Save questions").props.onClick();
  await page.settle();
  assert.equal(areas(page)[0].props["aria-invalid"], false);
  assert.equal(areas(page)[1].props["aria-invalid"], true);
  const reason = all(page.tree, (node) => node.props?.id === areas(page)[1].props["aria-describedby"])[0];
  assert.match(textOf(reason), /Ask about the work/);
  assert.equal(areas(page)[1].props.value, "Are you married?");
});

test("nothing can be saved until something has changed", () => {
  const { page } = editor({ questions: [{ text: "How do you plan a week?", priority: true }] });
  assert.equal(button(page.tree, "Save questions"), undefined);
  boxes(page)[0].props.onChange({ target: { checked: false } });
  page.again();
  assert.ok(button(page.tree, "Save questions"));
});

test("somebody who can only view reads the questions and changes none", () => {
  const { page } = editor({ questions: [{ text: "How do you plan a week?", priority: true }], readOnly: true });
  assert.equal(areas(page).length, 0);
  assert.match(textOf(page.tree), /How do you plan a week\?/);
  assert.match(textOf(page.tree), /Priority/);
  assert.equal(button(page.tree, "Add a question"), undefined);
});

// --- one applicant ---------------------------------------------------------------------
const seats = { total: 25, used: 3, reserved: 2, remaining: 20 };
const seats_by_kind = [VIDEO_SEATS];
const NONE_LEFT = { total: 25, used: 20, reserved: 5, remaining: 0 };
const interview = (state, over = {}) => ({
  id: "i1", state, offered_kind: "VIDEO", kind: null, invited_at: "2026-12-24T06:00:00Z",
  expires_at: "2099-12-31T06:00:00Z", started_at: null, submitted_at: null, ended_at: null, ...over,
});
function applicant({ data, role = "EMPLOYER_OWNER", fail = null } = {}) {
  const calls = { invited: [], cancelled: [], changed: 0, asked: [] };
  const mutation = (list) => () => [
    (id) => { list.push(id); return { unwrap: async () => { if (fail) throw fail; } }; },
    { isLoading: false },
  ];
  const page = drawer("../features/employer/ai-interviews/applicant-interview.tsx", {
    modules: {
      "@/store/employer/ai-interviews": {
        useGetApplicantInterviewQuery: (_, options) => { calls.every = options.pollingInterval; return { data, isError: false, refetch() {} }; },
        useInviteToInterviewMutation: mutation(calls.invited),
        useCancelInterviewInvitationMutation: mutation(calls.cancelled),
      },
      "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: role } }) },
      "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({ confirm: (request) => calls.asked.push(request), dialog: null }) },
      "@/lib/api/error-message": { getApiErrorMessage: () => "No interview seats are left for this job." },
    },
  });
  page.draw("ApplicantInterview", { applicationId: "a1", jobId: "j1", name: "Asha", onChanged: () => { calls.changed++; } });
  return { page, calls };
}

test("a passed applicant is invited after the employer is told what it uses", async () => {
  const { page, calls } = applicant({ data: { interview: null, can_invite: true, cannot_invite_reason: null, seats, seats_by_kind } });
  assert.equal(button(page.tree, "Invite to audio interview"), undefined, "no audio seats were bought");
  button(page.tree, "Invite to video interview").props.onClick();
  assert.equal(calls.invited.length, 0);
  const [question] = calls.asked;
  assert.match(question.title, /a video interview/);
  assert.match(question.description, /one of your 20 video seats/);
  assert.match(question.description, /7 days/);
  assert.match(question.description, /answer in audio instead/);
  await question.onConfirm();
  assert.deepEqual(plain(calls.invited), [{ applicationId: "a1", kind: "VIDEO" }]);
  assert.equal(calls.changed, 1, "the application has moved to Interview");
});

test("with both kinds on the job, the employer chooses which one to invite to", async () => {
  const { page, calls } = applicant({ data: { interview: null, can_invite: true, cannot_invite_reason: null, seats, seats_by_kind: [AUDIO_SEATS, VIDEO_SEATS] } });
  assert.match(textOf(page.tree), /50 of 50 seats left.*20 of 25 seats left/s);
  button(page.tree, "Invite to audio interview").props.onClick();
  assert.match(calls.asked[0].title, /an audio interview/);
  assert.match(calls.asked[0].description, /one of your 50 audio seats/);
  assert.doesNotMatch(calls.asked[0].description, /instead/);
  await calls.asked[0].onConfirm();
  assert.deepEqual(plain(calls.invited), [{ applicationId: "a1", kind: "AUDIO" }]);
});

test("one kind running out blocks only that kind, with the way to more of it", () => {
  const { page } = applicant({ data: { interview: null, can_invite: true, cannot_invite_reason: null, seats, seats_by_kind: [{ kind: "AUDIO", ...NONE_LEFT }, VIDEO_SEATS] } });
  assert.equal(button(page.tree, "Invite to audio interview").props.disabled, true);
  assert.equal(button(page.tree, "Invite to video interview").props.disabled, false);
  const links = all(page.tree, (node) => node.props?.href === "/employer/jobs/j1#ai-interview");
  assert.deepEqual(links.map((link) => textOf(link)), ["Buy more audio seats"]);
});

test("with no seats left of any kind the reason is said", () => {
  const { page } = applicant({ data: { interview: null, can_invite: false, cannot_invite_reason: "NO_SEATS", seats: NONE_LEFT, seats_by_kind: [{ kind: "AUDIO", ...NONE_LEFT }] } });
  assert.equal(button(page.tree, "Invite to audio interview").props.disabled, true);
  assert.match(textOf(page.tree), /No seats are left/);
});

test("somebody who can only view reads the seats and invites nobody", () => {
  const { page } = applicant({ role: "EMPLOYER_VIEWER", data: { interview: null, can_invite: true, cannot_invite_reason: null, seats, seats_by_kind: [AUDIO_SEATS, VIDEO_SEATS] } });
  assert.match(textOf(page.tree), /Audio interviews: 50 of 50 seats left.*Video interviews: 20 of 25 seats left/s);
  assert.equal(all(page.tree, (node) => node.type === "Button").length, 0);
});

test("an applicant who was not passed can be invited to neither", () => {
  const { page } = applicant({ data: { interview: null, can_invite: false, cannot_invite_reason: "NOT_PASSED", seats, seats_by_kind: [AUDIO_SEATS, VIDEO_SEATS] } });
  assert.match(textOf(page.tree), /Shortlist this applicant first/);
  for (const kind of ["audio", "video"]) assert.equal(button(page.tree, `Invite to ${kind} interview`).props.disabled, true);
});

test("a job with no package says nothing beside its applicants", () => {
  const { page } = applicant({ data: { interview: null, can_invite: false, cannot_invite_reason: "NOT_BOUGHT", seats: null, seats_by_kind: [] } });
  assert.equal(page.tree, null);
});

test("an invitation nobody has opened can be taken back", async () => {
  const { page, calls } = applicant({ data: { interview: interview("INVITED"), can_invite: false, cannot_invite_reason: "ALREADY_INVITED", seats, seats_by_kind } });
  assert.equal(named(page.tree, "StatusBadge")[0].props.label, "Invited");
  assert.match(textOf(page.tree), /Video interview\. They can start until/);
  assert.equal(button(page.tree, "Invite to video interview"), undefined);
  button(page.tree, "Cancel invitation").props.onClick();
  await calls.asked[0].onConfirm();
  assert.deepEqual(calls.cancelled, ["a1"]);
});

test("an invitation that ran out can be sent again", () => {
  const { page } = applicant({ data: { interview: interview("EXPIRED"), can_invite: true, cannot_invite_reason: null, seats, seats_by_kind } });
  assert.match(textOf(page.tree), /did not start in time/);
  assert.ok(button(page.tree, "Invite again to video interview"));
});

test("a finished interview opens its recordings, for those allowed to play them", () => {
  const data = { interview: interview("SUBMITTED", { kind: "VIDEO", submitted_at: "2026-12-25T06:00:00Z" }), can_invite: false, cannot_invite_reason: "ALREADY_INVITED", seats, seats_by_kind };
  const { page } = applicant({ data });
  button(page.tree, "Watch the answers").props.onClick();
  assert.equal(named(page.again(), "RecordingsDialog")[0].props.applicationId, "a1");
  const viewer = applicant({ data, role: "EMPLOYER_VIEWER" }).page;
  assert.equal(button(viewer.tree, "Watch the answers"), undefined);
});

test("a refused invitation is said, and nothing is claimed to have moved", async () => {
  const { page, calls } = applicant({ data: { interview: null, can_invite: true, cannot_invite_reason: null, seats, seats_by_kind }, fail: { status: 409 } });
  button(page.tree, "Invite to video interview").props.onClick();
  await calls.asked[0].onConfirm();
  page.again();
  assert.match(textOf(all(page.tree, (node) => node.props?.role === "alert")[0]), /No interview seats/);
  assert.equal(calls.changed, 0);
});

// --- the recordings -------------------------------------------------------------------
const recording = (index, over = {}) => ({
  index, prompt: `Question ${index + 1}?`, priority: index === 1, restarted: false,
  recording: { url: `https://files.test/${index}`, mime: "video/webm", duration_ms: 65000 }, ...over,
});
function recordings(props) {
  const calls = { asked: 0 };
  const page = drawer("../features/employer/ai-interviews/recordings-window.tsx");
  page.draw("RecordingsWindow", { name: "Asha", data: undefined, error: null, onRefresh: () => { calls.asked++; }, onClose() {}, ...props });
  return { page, calls };
}
// Words given to a component as a property, such as a window's description.
const said = (page) => textOf(page.tree) + all(page.tree, (node) => node.props?.description).map((node) => node.props.description).join(" ");
const playable = {
  interview: interview("SUBMITTED", { kind: "VIDEO" }), questions_total: 6, answered: 2,
  questions: [recording(0), recording(1), recording(2, { recording: null })],
  expires_in_seconds: 600, kept_until: "2027-06-22T00:00:00Z",
};

test("each answer is played beside its question, and an unanswered one says so", () => {
  const { page } = recordings({ data: playable });
  assert.match(said(page), /2 of 6 questions answered/);
  assert.match(said(page), /22 Jun 2027/, "the day the recordings are deleted");
  assert.equal(named(page.tree, "AnswerPlayer")[0].props.recording.url, "https://files.test/0");
  const steps = all(page.tree, (node) => node.type === "button" && node.props["aria-current"] !== undefined);
  assert.equal(steps.length, 3);
  steps[1].props.onClick();
  page.again();
  assert.equal(named(page.tree, "AnswerPlayer")[0].props.recording.url, "https://files.test/1");
  assert.match(textOf(page.tree), /Priority/);
  all(page.tree, (node) => node.type === "button" && node.props["aria-current"] !== undefined)[2].props.onClick();
  page.again();
  assert.equal(named(page.tree, "AnswerPlayer").length, 0);
  assert.match(textOf(page.tree), /was not answered/);
});

test("coming back to the tab is not another opening", () => {
  let options;
  const page = drawer("../features/employer/ai-interviews/recordings-dialog.tsx", {
    modules: {
      "@/store/employer/ai-interviews": {
        useGetApplicantRecordingsQuery: (_id, given) => { options = given; return { data: playable, isError: false, refetch() {} }; },
      },
    },
  });
  page.draw("RecordingsDialog", { applicationId: "a1", name: "Asha", onClose() {} });
  assert.equal(options.refetchOnFocus, false);
  assert.equal(options.refetchOnReconnect, false);
});

test("a link that has stopped working is asked for again", () => {
  const { page, calls } = recordings({ data: playable });
  named(page.tree, "AnswerPlayer")[0].props.onStale();
  assert.equal(calls.asked, 1);
});

test("recordings that are gone say so", () => {
  const { page } = recordings({ error: { status: 409, data: { code: "ai_interview_recordings_unavailable", params: { reason: "DELETED" } } } });
  assert.match(textOf(page.tree), /have been deleted/);
});

// --- in the job form ------------------------------------------------------------------
function inForm(props) {
  const calls = { saved: 0 };
  const page = drawer("../features/employer/ai-interviews/job-form-interview.tsx");
  page.draw("JobFormInterview", { jobId: undefined, offers, external: false, saving: false, onSaveDraft: () => { calls.saved++; }, ...props });
  return { page, calls };
}

test("a job nobody has saved is saved first, with the price already said", () => {
  const { page, calls } = inForm({});
  assert.match(textOf(page.tree), /From ₹2,499 \+ GST for 25 seats/);
  assert.match(textOf(page.tree), /up to 2 minutes each/);
  button(page.tree, "Save draft and add it").props.onClick();
  assert.equal(calls.saved, 1);
  assert.equal(named(page.tree, "JobInterviewPanel").length, 0);
});

test("a saved job has its own panel in the form", () => {
  const { page } = inForm({ jobId: "j1" });
  const panelNode = named(page.tree, "JobInterviewPanel")[0];
  assert.equal(panelNode.props.jobId, "j1");
  assert.equal(panelNode.props.framed, false);
});

test("a job that sends applicants to another website is told why not", () => {
  const { page } = inForm({ external: true });
  assert.match(textOf(page.tree), /another website/);
  assert.equal(button(page.tree, "Save draft"), undefined);
});

test("a job that has interviews carries the label in the employer's list and on its page", () => {
  const page = drawer("../features/jobs/ai-interview-label.tsx");
  assert.match(textOf(page.draw("AiInterviewLabel", {})), /^AI Interview$/);
});

// --- the AI feedback ------------------------------------------------------------------
const finished = (feedback_status) => ({
  interview: interview("SUBMITTED", { kind: "VIDEO", submitted_at: "2026-12-30T06:00:00Z" }),
  can_invite: false, cannot_invite_reason: "ALREADY_INVITED", seats, seats_by_kind, feedback_status,
});

test("feedback that is ready opens in a window of its own", () => {
  const { page } = applicant({ data: finished("READY") });
  assert.equal(named(page.tree, "FeedbackDialog")[0].props.open, false, "reading it is recorded, so nothing asks for it early");
  button(page.tree, "Read AI feedback").props.onClick();
  const tree = page.again();
  const { open, applicationId } = named(tree, "FeedbackDialog")[0].props;
  assert.deepEqual([open, applicationId], [true, "a1"]);
  assert.equal(named(tree, "RecordingsDialog").length, 0);
});

test("until then the employer is told where it is, and can still play the answers", () => {
  for (const [status, words] of [["PENDING", /being written/], ["FAILED", /could not be written/], ["NOT_AGREED", /started before it was added/]]) {
    const { page } = applicant({ data: finished(status) });
    assert.match(textOf(page.tree), words, status);
    assert.equal(button(page.tree, "Read AI feedback"), undefined, status);
    assert.ok(button(page.tree, "Watch the answers"), status);
  }
  for (const status of ["OFF", null, undefined]) {
    assert.doesNotMatch(textOf(applicant({ data: finished(status) }).page.tree), /AI feedback/, String(status));
  }
});

test("the page looks again while the feedback is being written, and only then", () => {
  for (const [status, every] of [["PENDING", 30_000], ["READY", 0], ["FAILED", 0], [null, 0]]) {
    const { page, calls } = applicant({ data: finished(status) });
    page.again();
    assert.equal(calls.every, every, String(status));
  }
});

test("the way to an answer takes the keyboard there too", () => {
  const did = [];
  const page = drawer("../features/employer/ai-interviews/feedback-window.tsx", {
    globals: { document: { getElementById: (id) => ({ focus: () => did.push(`focus ${id}`), scrollIntoView: () => did.push("scroll") }) } },
  });
  page.draw("FeedbackWindow", { open: true, name: "Asha", data: written, error: null, onRetry() {}, onClose() {} });
  const [link] = all(page.tree, (node) => node.props?.["aria-label"] === "Go to answer 2");
  link.props.onClick();
  assert.deepEqual(did, ["focus ai-feedback-answer-1", "scroll"]);
  assert.equal(all(page.tree, (node) => node.props?.id === "ai-feedback-answer-1")[0].props.tabIndex, -1);
});

test("somebody who can only view is offered no feedback", () => {
  for (const status of ["READY", "PENDING"]) {
    assert.doesNotMatch(textOf(applicant({ data: finished(status), role: "EMPLOYER_VIEWER" }).page.tree), /AI feedback/);
  }
});

const LEVEL = { code: "RELEVANCE", label: "Answering the question", level: "STRONG" };
const heard = (index, over = {}) => ({
  index, prompt: `Question ${index + 1}?`, priority: index === 1, answered: true, transcript: "I closed the books.",
  comment: "They named each step.", levels: [LEVEL], evidence: "closed the books", strength: "Clear steps.", gap: "No result.",
  what_it_shows: "Practice with month end.", follow_up: "What did it change?",
  star: [{ name: "Situation", status: "Present", observation: "Set out." }],
  role_skills: [{ name: "Reconciliation", level: "FOCUS_AREA", reasoning: "Not described." }], ...over,
});
const NOTHING = { comment: null, levels: [], evidence: null, strength: null, gap: null, what_it_shows: null, follow_up: null, star: [], role_skills: [], transcript: null };
const written = {
  status: "READY", failure_reason: null, interview: interview("SUBMITTED"), summary: "They describe closing the books.",
  areas: [{ ...LEVEL, observation: "Each answer met its question.", questions: [0] }],
  strengths: [{ observation: "Explains steps in order.", questions: [0, 1] }], to_explore: [],
  answers: [heard(0), heard(1), heard(2, { ...NOTHING }), heard(3, { ...NOTHING, answered: false })],
  kept_until: "2027-06-28T00:00:00Z",
};
function feedback(props) {
  const page = drawer("../features/employer/ai-interviews/feedback-window.tsx");
  page.draw("FeedbackWindow", { open: true, name: "Asha", data: undefined, error: null, onRetry() {}, onClose() {}, ...props });
  return page;
}

test("the feedback covers every answer, in words", () => {
  const page = feedback({ data: written });
  const text = textOf(page.tree);
  for (const words of [/They describe closing the books/, /can be wrong/, /before you decide/, /What to explore further/, /What it shows for this job/, /What you could ask next/, /could not hear anything/, /was not answered/, /Your Priority question/]) {
    assert.match(text, words);
  }
  assert.doesNotMatch(text, /score|rating|\d\s*\/\s*\d|recommend/i);
  assert.match(said(page), /28 Jun 2027/);
});

test("feedback that cannot be shown says why", () => {
  assert.match(textOf(feedback({ error: { data: { params: { reason: "DELETED" } } } }).tree), /deleted with the recordings/);
  assert.match(textOf(feedback({}).tree), /Loading/);
  assert.match(textOf(feedback({ data: { ...written, status: "PENDING" } }).tree), /being written/);
});
