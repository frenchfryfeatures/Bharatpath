// BharatPath Saathi's chat on the web: two faults found on 2026-12-23.
//
// Flag 46: "Confirm application" on a job with screening questions sent no
// answers. The server refused it, and the chat said "This job's screening
// questions have changed": untrue, and no way on. "Apply to selected jobs"
// already asked the same questions, one by one.
//
// Flag 47: an interrupted batch was kept in the browser without its owner and
// outlived a sign-out. The next person on a shared computer was shown somebody
// else's jobs, saw them marked "Applied", and could "Resume" them as their
// own. The app had this fixed already (BP-02).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { classifyApplyError } = component("features/student/jobs/screening-controls.tsx", { "@/lib/api/error-message": messages }).exports;
const applyBatch = component("features/jobs/apply-batch.ts", {}).exports;
const screening = component("features/jobs/screening.ts", {}).exports;

/** The browser's own store: what was saved is a key, as `Object.keys` sees it. */
class Shelf {
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) { this[key] = String(value); }
  removeItem(key) { delete this[key]; }
}

const QUESTION = { id: "q1", question: "Have you prepared GST returns before?", type: "YES_NO", options: ["Yes", "No"], mandatory: true };
const job = (questions) => ({ id: "j1", title: "Billing Executive", applicationStage: null, eligibility: "ELIGIBLE", details: { application: { method: "IN_APP" } }, screening: { version: "v1", questions } });
const OFFER = {
  reply: "Shall I apply?", action: "APPLY", jobs: [], job: null, hasMore: false, applications: [], suggestions: [], state: "s",
  apply: { jobId: "j1", jobTitle: "Billing Executive", employerName: "Deccan Retail", inApp: true },
};
const refuse = (code) => { throw { status: 409, data: { status: 409, code, title: code } }; };
/** The server's rule: a job with questions takes no application without answers. */
const wantsAnswers = (request) => (typeof request === "string" ? refuse("screening_questions_changed") : { id: "a1" });

/** The real chat and the real batch behind it, for one signed-in person. */
async function chat({ user = "asha", localStorage = new Shelf(), questions = [], onApply = () => ({ id: "a1" }) } = {}) {
  const sent = [];
  const call = (work) => (...args) => ({ unwrap: async () => work(...args) });
  const shared = {
    "@/lib/api/error-message": messages,
    "@/features/jobs/apply-batch": applyBatch,
    "@/features/jobs/screening": screening,
    "@/features/student/jobs/screening-controls": { classifyApplyError },
    "@/hooks/use-scroll-lock": { useScrollLock() {} },
    "@/store/hooks": { useAppSelector: (pick) => pick({ auth: { user: { id: user } } }) },
    "@/store/student": {
      useApplyToStudentJobMutation: () => [call((request) => { sent.push(request); return onApply(request); })],
      useLazyGetStudentJobQuery: () => [call(() => job(questions))],
    },
    "@/store/student/assistant.api": { useSendAssistantMessageMutation: () => [call(() => OFFER)] },
  };
  const window = { localStorage, matchMedia: () => ({ matches: true }), setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {} };
  const batch = component("components/assistant/saathi-batch.tsx", shared, { window });
  const portal = component("components/assistant/portal-assistant.tsx", { ...shared, "./saathi-batch": batch.exports }, { window });
  let tree;
  const draw = async () => {
    for (let i = 0; i < 4; i++) {
      tree = batch.render(() => portal.render(() => portal.exports.PortalAssistant()));
      await tick();
    }
  };
  const all = (name) => nodes(tree).filter((node) => (node.type?.name ?? node.type) === name);
  const click = async (label) => {
    nodes(tree).find((node) => node.type === "button" && node.props["aria-label"] === label).props.onClick();
    await draw();
  };
  await draw();
  await click("Open BharatPath Saathi");
  return {
    sent, draw, all, localStorage,
    offer: () => all("AssistantAnswer").at(-1),
    /** Ask for a job, then press Confirm on the offer that comes back. */
    async confirm() {
      if (!all("AssistantAnswer").length) {
        nodes(tree).find((node) => String(node.props?.className).includes("bp-assistant-starter")).props.onClick();
        await draw();
      }
      this.offer().props.onApply();
      await draw();
    },
    async answer(response) {
      const step = all("ScreeningChatStep").at(-1);
      step.props.onAnswer(step.props.entry.token, response);
      await draw();
    },
  };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test("Confirm asks a job's screening questions, then applies with the answers", async () => {
  const page = await chat({ questions: [QUESTION], onApply: wantsAnswers });
  await page.confirm();
  assert.ok(!page.offer().props.applyError, `nothing has gone wrong: ${page.offer().props.applyError}`);
  const [step] = page.all("ScreeningChatStep");
  assert.ok(step?.props.active, "the question is asked in the chat");
  assert.equal(step.props.entry.request.screening.questions[0].question, QUESTION.question);
  assert.equal(page.offer().props.applyStatus, "loading", "Confirm cannot be pressed twice meanwhile");

  await page.answer({ kind: "submit", answers: { q1: "Yes" } });
  assert.deepEqual(plain(page.sent.at(-1)), { jobId: "j1", screening: { version: "v1", answers: [{ question_id: "q1", value: "Yes" }] } });
  assert.equal(page.offer().props.applyStatus, "done");
});

test("skipping the questions leaves Confirm to be pressed again", async () => {
  const page = await chat({ questions: [QUESTION], onApply: wantsAnswers });
  await page.confirm();
  await page.answer({ kind: "skip" });
  assert.ok(!["loading", "done"].includes(page.offer().props.applyStatus));
  await page.confirm();
  assert.equal(page.all("ScreeningChatStep").at(-1).props.active, true);
});

test("Confirm on a job without questions applies at once", async () => {
  const page = await chat();
  await page.confirm();
  assert.deepEqual(plain(page.sent), ["j1"]);
  assert.equal(page.offer().props.applyStatus, "done");
  assert.equal(page.all("ScreeningChatStep").length, 0);
});

test("a refusal still says why", async () => {
  const page = await chat({ onApply: () => refuse("application_unavailable") });
  await page.confirm();
  assert.match(page.offer().props.applyError, /still being checked/);
  assert.equal(page.all("ScreeningChatStep").length, 0);
});

/** Asha is asked a question and closes the tab without answering. */
async function interrupted() {
  const page = await chat({ user: "asha", questions: [QUESTION], onApply: wantsAnswers });
  await page.confirm();
  return page.localStorage;
}

test("an interrupted batch is offered back to the person who started it", async () => {
  const page = await chat({ user: "asha", localStorage: await interrupted() });
  assert.equal(page.all("BatchSummary")[0]?.props.entry.jobs[0].title, "Billing Executive");
});

test("an interrupted batch is never shown to the next person on the computer", async () => {
  const localStorage = await interrupted();
  const page = await chat({ user: "ravi", localStorage });
  assert.equal(page.all("BatchSummary").length, 0);
  assert.doesNotMatch(JSON.stringify({ ...localStorage }), /Billing Executive/);
});

test("signing out forgets an interrupted batch", async () => {
  const localStorage = await interrupted();
  assert.match(JSON.stringify({ ...localStorage }), /Billing Executive/);
  component("lib/auth/token.ts", {}, {
    window: { localStorage, sessionStorage: new Shelf(), location: { pathname: "/student", hostname: "site.test" } },
    document: { cookie: "" },
  }).exports.clearBrowserAuthStorage();
  assert.doesNotMatch(JSON.stringify({ ...localStorage }), /Billing Executive/);
});
