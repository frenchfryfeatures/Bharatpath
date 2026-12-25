// The employer's AI Interview screens say these things; the server decides them.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addQuestion,
  buyRefusal,
  canAdd,
  interviewStatus,
  inviteRefusal,
  mixLine,
  moveQuestion,
  packageName,
  paymentOutcome,
  questionProblems,
  rupees,
  sameQuestions,
  seatLine,
  waitForPayment,
} from "../features/employer/ai-interviews/rules.ts";

const NOW = Date.parse("2026-12-24T06:30:00Z");
const interview = (over) => ({
  id: "i1", state: "INVITED", offered_kind: "VIDEO", kind: null,
  invited_at: "2026-12-24T06:00:00Z", expires_at: "2026-12-31T06:00:00Z",
  started_at: null, submitted_at: null, ended_at: null, ...over,
});

test("seats are said as what is left, and none left is said plainly", () => {
  assert.equal(seatLine({ total: 25, used: 3, reserved: 2, remaining: 20 }), "20 of 25 seats left");
  assert.equal(seatLine({ total: 25, used: 24, reserved: 0, remaining: 1 }), "1 of 25 seats left");
  assert.equal(seatLine({ total: 25, used: 20, reserved: 5, remaining: 0 }), "No seats left");
});

test("the mix of questions always adds up to six", () => {
  const priority = (n) => Array.from({ length: n }, (_, i) => ({ text: `Q${i}`, priority: true }));
  assert.equal(mixLine([], 6), "The AI writes all 6 questions from the job and the applicant’s resume.");
  assert.equal(mixLine(priority(1), 6), "1 Priority question is always asked. The AI writes the other 5.");
  assert.equal(mixLine(priority(2), 6), "2 Priority questions are always asked. The AI writes the other 4.");
  assert.equal(mixLine(priority(6), 6), "All 6 questions are yours. The AI writes none.");
  assert.equal(
    mixLine([{ text: "An idea", priority: false }], 6),
    "The AI writes all 6 questions from the job and the applicant’s resume. It may use your other question as an idea.",
  );
});

test("six Priority questions and ten ideas are the most there can be", () => {
  const six = Array.from({ length: 6 }, () => ({ text: "x", priority: true }));
  const ten = Array.from({ length: 10 }, () => ({ text: "x", priority: false }));
  assert.equal(canAdd(six, true, 6), false);
  assert.equal(canAdd(six, false, 6), true);
  assert.equal(canAdd(ten, false, 6), false);
  assert.equal(canAdd(ten, true, 6), true);
  assert.deepEqual(addQuestion([], 6), [{ text: "", priority: true }]);
  assert.deepEqual(addQuestion(six, 6).at(-1), { text: "", priority: false });
});

test("a question moves within the list and never off its ends", () => {
  const list = ["a", "b", "c"].map((text) => ({ text, priority: true }));
  assert.deepEqual(moveQuestion(list, 0, 1).map((q) => q.text), ["b", "a", "c"]);
  assert.deepEqual(moveQuestion(list, 0, -1), list);
  assert.deepEqual(moveQuestion(list, 2, 1), list);
});

test("saving is offered only when something changed", () => {
  const a = [{ text: "Tell us about it.", priority: true }];
  assert.equal(sameQuestions(a, [{ text: "Tell us about it.", priority: true }]), true);
  assert.equal(sameQuestions(a, [{ text: "Tell us about it.", priority: false }]), false);
  assert.equal(sameQuestions(a, []), false);
});

test("the server's reasons land beside the question they are about", () => {
  const error = {
    status: 422,
    data: {
      code: "ai_interview_questions_invalid",
      params: { problems: [
        { index: 0, problem: "question_too_personal" },
        { index: 2, problem: "question_repeated" },
        { index: 3, problem: "something_new" },
      ] },
    },
  };
  const problems = questionProblems(error);
  assert.match(problems[0], /age, gender, marriage, children, religion, caste, health or disability/);
  assert.match(problems[2], /already in the list/);
  assert.ok(problems[3], "a reason this page does not know still marks the question");
  assert.equal(problems[1], undefined);
  assert.deepEqual(questionProblems({ status: 500 }), {});
});

test("every reason a package cannot be bought or an applicant invited has words", () => {
  for (const reason of ["NOT_VERIFIED", "APPLIES_ELSEWHERE", "JOB_CLOSED"]) assert.ok(buyRefusal(reason).length > 20, reason);
  assert.equal(buyRefusal("NOT_OFFERED"), null, "nothing is offered, so nothing is said");
  assert.equal(buyRefusal(null), null);
  for (const reason of ["NOT_PASSED", "ALREADY_INVITED", "NO_SEATS", "JOB_CLOSED"]) assert.ok(inviteRefusal(reason).length > 20, reason);
  assert.match(inviteRefusal("NO_SEATS"), /more seats/);
  assert.equal(inviteRefusal("NOT_BOUGHT"), null);
});

test("an interview's state says what happened and what happens next", () => {
  const invited = interviewStatus(interview({}), NOW);
  assert.equal(invited.label, "Invited");
  assert.match(invited.detail, /31 Dec/);
  assert.equal(interviewStatus(interview({ state: "STARTED", started_at: "2026-12-24T06:10:00Z" }), NOW).label, "In progress");
  assert.equal(interviewStatus(interview({ state: "SUBMITTED", kind: "VIDEO" }), NOW).label, "Ready to watch");
  assert.equal(interviewStatus(interview({ state: "SUBMITTED", kind: "AUDIO" }), NOW).label, "Ready to listen to");
  assert.match(
    interviewStatus(interview({ state: "SUBMITTED", kind: "AUDIO" }), NOW).detail,
    /answered in audio/,
    "a video job's applicant may choose audio, and the employer is told",
  );
  assert.match(interviewStatus(interview({ state: "EXPIRED" }), NOW).detail, /seat is free again/);
  assert.match(interviewStatus(interview({ state: "DECLINED" }), NOW).detail, /seat is free again/);
  assert.match(interviewStatus(interview({ state: "CANCELLED" }), NOW).detail, /seat is free again/);
});

test("a price is whole rupees, grouped as India writes them", () => {
  assert.equal(rupees(249900), "₹2,499");
  assert.equal(rupees(12500000), "₹1,25,000");
  assert.equal(rupees(249950), "₹2,499.50");
});

test("a package is named by how it is answered", () => {
  assert.equal(packageName("AUDIO"), "Audio interviews");
  assert.equal(packageName("VIDEO"), "Video interviews");
});

test("a payment is said to have failed only when it has", () => {
  assert.equal(paymentOutcome({ status: "SUCCEEDED" }), "paid");
  assert.equal(paymentOutcome({ status: "FAILED" }), "failed");
  assert.equal(paymentOutcome({ status: "REFUNDED" }), "failed");
  assert.equal(paymentOutcome({ status: "PENDING" }), "waiting");
});

test("a payment is watched until it settles, and not for ever", async () => {
  const answers = ["PENDING", "PENDING", "SUCCEEDED"];
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  assert.equal(await waitForPayment(async () => ({ status: answers.shift() }), { sleep }), "paid");
  assert.equal(waits.length, 2);

  let asked = 0;
  const never = await waitForPayment(async () => { asked++; return { status: "PENDING" }; }, { sleep, tries: 4 });
  assert.equal(never, "waiting");
  assert.equal(asked, 4);

  let failures = 0;
  const offline = await waitForPayment(async () => { failures++; throw new Error("offline"); }, { sleep, tries: 3 });
  assert.equal(offline, "waiting", "losing the internet is not a failed payment");
  assert.equal(failures, 3);

  let stopped = 0;
  const left = await waitForPayment(async () => { stopped++; return { status: "PENDING" }; }, { sleep, tries: 9, stopped: () => stopped >= 2 });
  assert.equal(left, "waiting");
  assert.equal(stopped, 2, "leaving the page stops the asking");
});
