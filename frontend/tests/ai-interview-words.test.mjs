// What a student is told about an AI Interview from an employer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { facts, minutesInAll, standing, timeLeft, whyFailed } from "../features/student/ai-interviews/interview-words.ts";

const NOW = Date.parse("2026-12-24T10:00:00Z");
const interview = (over = {}) => ({
  state: "INVITED", offered_kind: "VIDEO", kind: null, job_title: "Accounts executive", employer_name: "Sharma Traders",
  expires_at: "2026-12-31T10:00:00Z", finish_by: null, submitted_at: null, ...over,
});
const said = (view) => `${view.title}. ${view.body}`;

test("an open invitation can be answered, and says until when", () => {
  const view = standing(interview(), NOW);
  assert.equal(view.next, "answer");
  assert.match(said(view), /31 Dec/);
  assert.equal(view.tone, "info");
  assert.equal(standing(interview({ expires_at: "2026-12-25T09:00:00Z" }), NOW).tone, "warning", "the last day stands out");
});

test("a started interview can be continued until its time is up", () => {
  const started = interview({ state: "STARTED", kind: "VIDEO", finish_by: "2026-12-25T08:00:00Z" });
  const view = standing(started, NOW);
  assert.equal(view.next, "continue");
  assert.match(said(view), /25 Dec/);
  const late = standing(started, Date.parse("2026-12-25T08:00:01Z"));
  assert.equal(late.next, null);
  assert.match(said(late), /answers you recorded/);
});

test("an interview the server says cannot go on is not offered again", () => {
  const view = standing(interview({ state: "STARTED", finish_by: "2026-12-25T08:00:00Z", can_continue: false }), NOW);
  assert.equal(view.next, null);
});

test("a sent interview is confirmed by the company's name", () => {
  const view = standing(interview({ state: "SUBMITTED", kind: "AUDIO", submitted_at: "2026-12-24T09:00:00Z" }), NOW);
  assert.match(said(view), /sent to Sharma Traders/);
  assert.equal(view.next, null);
  assert.equal(view.tone, "success");
});

test("an invitation that ended says how, without blaming the student", () => {
  for (const [state, words] of [["DECLINED", /You declined/], ["CANCELLED", /closed/], ["EXPIRED", /ended on 31 Dec/]]) {
    const view = standing(interview({ state }), NOW);
    assert.match(said(view), words);
    assert.equal(view.next, null);
  }
  assert.match(said(standing(interview({ state: "SUBMITTED", employer_name: null }), NOW)), /sent to the employer/);
});

const sizes = { questions_total: 6, read_seconds: 30, answer_seconds: 120, finish_hours: 24 };

test("before starting, a student knows the rules that cannot be undone", () => {
  const all = facts(sizes, "VIDEO").join(" ");
  assert.match(all, /6 questions/);
  assert.match(all, /30 seconds to read/);
  assert.match(all, /2 minutes to answer/);
  assert.match(all, /cannot record it again/);
  assert.match(all, /24 hours/);
  assert.match(all, /internet/);
  assert.match(all, /camera/);
  assert.doesNotMatch(facts(sizes, "AUDIO").join(" "), /camera/);
  assert.equal(minutesInAll(sizes), 15);
});

test("nothing a student reads mentions photos, frames or a score of theirs", () => {
  const everything = [
    ...facts(sizes, "VIDEO"), ...facts(sizes, "AUDIO"),
    ...["INVITED", "STARTED", "SUBMITTED", "DECLINED", "CANCELLED", "EXPIRED"].map((state) => said(standing(interview({ state, finish_by: "2026-12-25T08:00:00Z" }), NOW))),
  ].join(" ");
  assert.doesNotMatch(everything, /photo|frame|image|picture|snapshot/i);
});

test("the time left counts down to nothing and never past it", () => {
  assert.equal(timeLeft(180_000), "3:00");
  assert.equal(timeLeft(59_001), "1:00", "never shows a second less than there is");
  assert.equal(timeLeft(9_000), "0:09");
  assert.equal(timeLeft(-50), "0:00");
});

test("every refusal leads somewhere", () => {
  const why = (status, code) => whyFailed({ status, data: code ? { code } : undefined });
  assert.equal(why("FETCH_ERROR"), "again");
  assert.equal(why("TIMEOUT_ERROR"), "again");
  assert.equal(why(503, "interview_question_unavailable"), "again");
  assert.equal(why(409, "ai_interview_answer_not_uploaded"), "again");
  assert.equal(why(409, "ai_interview_not_open"), "closed");
  assert.equal(why(404, "ai_interview_not_found"), "closed");
  assert.equal(why(404, "ai_interview_question_not_found"), "closed");
  assert.equal(why(409, "ai_interview_answer_already_stored"), "stored");
  for (const code of ["answer_too_small", "answer_too_large", "answer_not_video", "answer_not_audio", "answer_duration_out_of_range"]) {
    assert.equal(why(422, code), "redo");
  }
  assert.equal(whyFailed(new TypeError("Failed to fetch")), "again");
});
