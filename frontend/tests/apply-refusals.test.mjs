// An application that is refused says why, and where to go (2026-12-24).
//
// The apply window stayed open without a word when the profile was still being
// checked or the job asked for more. A resume replaced elsewhere was refused
// too, and the window went on showing the old one. In the chat, a membership
// that had ended offered "Try again" and "Retry", which could never work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const messages = component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports;
const { classifyApplyError } = component("features/student/jobs/screening-controls.tsx", { "@/lib/api/error-message": messages }).exports;
const { StudentErrorState } = component("features/student/components/student-error-state.tsx", { "@/lib/api/error-message": messages }).exports;
const { SCORE_NEEDED_LABEL } = component("features/student/score/missing-score.ts", {}).exports;

const refused = (code, status = 409) => ({ status, data: { status, code, title: code } });
const ENDED = refused("subscription_required", 402);
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const plansLink = (tree) => nodes(tree).find((node) => node.props?.href === "/student/subscription");
const button = (tree, label) => nodes(tree).find((node) => /button/i.test(node.type) && label.test(words(node)));

/** A job's page with its apply window open. `onApply` is the server. */
function applyWindow(onApply, { job, versions } = {}) {
  const sent = [];
  let error;
  const resumes = [{ resumeVersionId: "v1", filename: "asha-2025.pdf", current: true }];
  const answered = (data) => ({ data, currentData: data, isLoading: false, refetch() {} });
  const page = component("features/student/jobs/job-detail.tsx", {
    "next/navigation": { useParams: () => ({ id: "j1" }), useRouter: () => ({ push() {} }) },
    "@/lib/api/error-message": messages,
    "@/features/jobs": { candidateDetailsWithDefaults: () => ({ application: {} }) },
    "@/features/student/components": { StudentErrorState, PillButton: "PillButton" },
    "@/features/student/formatters": { formatSalary: () => "" },
    "@/features/student/score/missing-score": { scoreForJob: () => ({}) },
    "./screening-controls": { classifyApplyError },
    "@/store/student": {
      useGetStudentJobQuery: () => job ?? answered({ id: "j1", title: "Billing Executive", eligibility: "ELIGIBLE", skills: [] }),
      useGetRelatedJobsQuery: () => answered({ items: [] }),
      useGetStudentScoreQuery: () => answered(undefined),
      useGetStudentApplicationsQuery: () => answered({ items: [] }),
      useGetResumeVersionsQuery: () => versions ?? ({ ...answered([...resumes]), refetch() { resumes[0] = { resumeVersionId: "v2", filename: "asha-2026.pdf", current: true }; } }),
      useRenderResumeDocumentMutation: () => [() => {}, {}],
      useSetStudentJobSavedMutation: () => [() => {}, {}],
      useApplyToStudentJobMutation: () => [(request) => ({ unwrap: async () => { sent.push(request); error = onApply(request); if (error) throw error; } }), { isLoading: false, error }],
    },
  });
  const draw = () => page.render(() => drawn(page.exports.JobDetail()));
  if (job) return draw();
  button(draw(), /Apply now/).props.onClick();
  const shown = () => nodes(draw()).find((node) => node.type === "Modal");
  return {
    sent,
    read: () => words(shown()),
    press: (label) => button(shown(), label).props.onClick(),
    async confirm() {
      button(shown(), /Confirm and apply/).props.onClick();
      await tick();
    },
  };
}

test("a job that did not load can be tried again, and one that has closed cannot", () => {
  let asked = 0;
  const failed = (error) => ({ data: undefined, currentData: undefined, error, isLoading: false, refetch() { asked += 1; } });
  const lost = applyWindow(null, { job: failed(LOST) });
  assert.doesNotMatch(words(lost), /unavailable|closed/i);
  button(lost, /Try again/).props.onClick();
  assert.equal(asked, 1);
  const closed = applyWindow(null, { job: failed(refused("job_not_found", 404)) });
  assert.match(words(closed), /Job unavailable/);
  assert.ok(!button(closed, /Try again/));
});

test("a resume that could not be read is not called missing", () => {
  let asked = 0;
  const window = applyWindow(null, { versions: { data: undefined, currentData: undefined, error: LOST, isError: true, isLoading: false, refetch() { asked += 1; } } });
  assert.doesNotMatch(window.read(), /Save your primary resume/);
  assert.match(window.read(), /Could not reach the server/);
  window.press(/Try again/);
  assert.equal(asked, 1);
});

const REASONS = {
  application_unavailable: /still being checked/,
  score_pending: /need a Bharatpath Score/,
  experience_requirement: /asks for more experience/,
  eligibility_below_threshold: /does not meet this employer/,
};
for (const [code, reason] of Object.entries(REASONS)) {
  test(`the apply window says why it was refused: ${code}`, async () => {
    const page = applyWindow(() => refused(code));
    await page.confirm();
    assert.match(page.read(), reason);
  });
}

test("a resume replaced elsewhere is shown before it can be sent", async () => {
  const page = applyWindow(({ expectedResumeVersionId }) => (expectedResumeVersionId === "v1" ? refused("primary_resume_changed") : undefined));
  assert.match(page.read(), /asha-2025\.pdf/);
  await page.confirm();
  assert.match(page.read(), /Your resume changed/);
  assert.match(page.read(), /asha-2026\.pdf/, "the window still shows the old one");
  await page.confirm();
  assert.equal(page.sent.at(-1).expectedResumeVersionId, "v2");
});

const JOBS = [{ id: "j1", title: "Billing Executive" }, { id: "j2", title: "Accounts Assistant" }]
  .map((job) => ({ ...job, employerName: "Deccan Retail", eligibility: "ELIGIBLE", applicationStage: null, matchedSkills: [], details: { application: { method: "IN_APP" } }, screening: { version: "v1", questions: [] } }));
/** An answer with two jobs to tick, and one of them ready to confirm. */
const ANSWER = {
  reply: "", action: "APPLY", jobs: JOBS, job: null, hasMore: false, applications: [], suggestions: [], state: "s",
  apply: { jobId: "j1", jobTitle: "Billing Executive", employerName: "Deccan Retail", inApp: true },
};

/** The chat, open and with one message sent. Each handler is the server. */
async function chat({ onSend = () => ANSWER, onRead = (id) => JOBS.find((job) => job.id === id), onApply = () => ({ id: "a1" }) } = {}) {
  const call = (work) => (...args) => ({ unwrap: async () => work(...args) });
  const shared = {
    "@/lib/api/error-message": messages,
    "@/features/jobs/apply-batch": component("features/jobs/apply-batch.ts", {}).exports,
    "@/features/jobs/screening": component("features/jobs/screening.ts", {}).exports,
    "@/features/student/formatters": { formatSalary: () => "", workModeLabel: () => "", stageLabel: () => "" },
    "@/features/student/jobs/screening-controls": { classifyApplyError },
    "@/features/student/score/missing-score": { SCORE_NEEDED_LABEL },
    "@/hooks/use-scroll-lock": { useScrollLock() {} },
    "@/store/hooks": { useAppSelector: (pick) => pick({ auth: { user: { id: "asha" } } }) },
    "@/store/student": { useApplyToStudentJobMutation: () => [call(onApply)], useLazyGetStudentJobQuery: () => [call(onRead)] },
    "@/store/student/assistant.api": { useSendAssistantMessageMutation: () => [call(onSend)] },
  };
  const window = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, matchMedia: () => ({ matches: true }),
    setTimeout: (run) => { run(); return 0; }, clearTimeout() {}, requestAnimationFrame() {},
  };
  const batch = component("components/assistant/saathi-batch.tsx", shared, { window });
  const portal = component("components/assistant/portal-assistant.tsx", { ...shared, "./saathi-batch": batch.exports }, { window });
  let tree;
  const draw = async () => {
    for (let i = 0; i < 4; i++) {
      tree = batch.render(() => portal.render(() => portal.exports.PortalAssistant()));
      await tick();
    }
  };
  const last = (name) => nodes(tree).filter((node) => node.type?.name === name).at(-1);
  const press = async (work) => { work(); await draw(); };
  await draw();
  await press(nodes(tree).find((node) => node.props?.["aria-label"] === "Open BharatPath Saathi").props.onClick);
  await press(nodes(tree).find((node) => String(node.props?.className).includes("bp-assistant-starter")).props.onClick);
  return {
    portal, last, press,
    alert: () => nodes(tree).find((node) => node.props?.role === "alert"),
    isOpen: () => nodes(tree).some((node) => node.props?.role === "dialog"),
    /** The last card of this kind, as the student reads it. */
    card: (name) => drawn(last(name)),
    async applyToBoth() {
      for (const job of JOBS) await press(() => last("AssistantAnswer").props.selection.onToggle(job.id));
      await press(last("SelectionBar").props.onApply);
    },
  };
}

/** The way on is the plans page, and the chat does not stay open on top of it. */
async function leadsToThePlans(page, shown) {
  assert.doesNotMatch(words(shown), /Try again|Retry/);
  assert.match(words(plansLink(shown)), /See membership plans/);
  await page.press(plansLink(shown).props.onClick);
  assert.equal(page.isOpen(), false);
}

test("chat: a question asked after the membership ended leads to the plans", async () => {
  const page = await chat({ onSend: () => { throw ENDED; } });
  assert.match(words(page.alert()), /You need an active membership to ask Saathi/);
  await leadsToThePlans(page, page.alert());
});

test("chat: a question that did not get through can be sent again", async () => {
  const page = await chat({ onSend: () => { throw LOST; } });
  assert.match(words(page.alert()), /Try again/);
  assert.equal(plansLink(page.alert()), undefined);
});

test("chat: Confirm after the membership ended leads to the plans", async () => {
  const page = await chat({ onApply: () => { throw ENDED; } });
  await page.press(page.last("AssistantAnswer").props.onApply);
  const offer = page.card("AssistantAnswer");
  assert.match(words(offer), /Membership is required to apply\./);
  await leadsToThePlans(page, offer);
});

test("chat: any other refusal of Confirm says why, and offers no plans", async () => {
  const page = await chat({ onApply: () => { throw refused("application_unavailable"); } });
  await page.press(page.last("AssistantAnswer").props.onApply);
  assert.match(words(page.card("AssistantAnswer")), /still being checked/);
  assert.equal(plansLink(page.card("AssistantAnswer")), undefined);
});

for (const [when, server] of Object.entries({ "reading a job": { onRead: () => { throw ENDED; } }, "sending an application": { onApply: () => { throw ENDED; } } })) {
  test(`chat: several jobs refused for want of a membership lead to the plans (${when})`, async () => {
    const page = await chat(server);
    await page.applyToBoth();
    assert.match(words(page.card("BatchJobStatusCard")), /Membership is required to apply\./);
    await leadsToThePlans(page, page.card("BatchSummary"));
  });
}

test("chat: applications that did not get through can still be retried", async () => {
  const page = await chat({ onApply: () => { throw LOST; } });
  await page.applyToBoth();
  assert.match(words(page.card("BatchSummary")), /Retry failed jobs/);
  assert.equal(plansLink(page.card("BatchSummary")), undefined);
});

test("chat: a job that needs a score says so, not that one is pending", async () => {
  const { portal } = await chat();
  const card = drawn(portal.inside("AssistantJobCard")({ job: { ...JOBS[0], eligibility: "SCORE_PENDING" }, selection: { selected: [] } }));
  assert.ok(words(card).includes(SCORE_NEEDED_LABEL));
  assert.doesNotMatch(words(card), /pending/i);
});
