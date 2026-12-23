import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addOption,
  addQuestion,
  averageWeight,
  changeType,
  fromDefinition,
  issueText,
  issues,
  moveQuestion,
  nextKey,
  removeOption,
  setCorrect,
  shares,
  toDefinition,
  unsavable,
} from "./assessment-form.ts";

const single = (over = {}) => ({
  key: "q1", type: "SINGLE", prompt: "Pick one", marks: null, reason: "",
  options: [{ key: "o1", text: "Left" }, { key: "o2", text: "Right" }],
  correct: ["o2"], value: "", tolerance: "", toleranceKind: "ABSOLUTE", unit: "", ...over,
});
const number = (over = {}) => single({ key: "q3", type: "NUMBER", options: [], correct: [], value: "12.50", tolerance: "0.5", unit: "kg", ...over });

test("a key is not reused after a delete", () => {
  assert.equal(nextKey(["q1", "q3"], "q"), "q4");
  assert.equal(nextKey([], "o"), "o1");
  const [, added] = addQuestion([single({ key: "q3" })], "MULTI");
  assert.equal(added.key, "q4");
  assert.equal(added.options.length, 2, "a choice question starts with two blank options");
});

test("removing the correct option clears it and flags the question", () => {
  const question = removeOption(single({ options: [...single().options, { key: "o3", text: "Up" }] }), "o2");
  assert.deepEqual(question.correct, []);
  assert.deepEqual(issues([question], "AUTOMATIC"), ["no_correct_answer"]);
});

test("changing type clears the answer but keeps the options between choice types", () => {
  const multi = changeType(single(), "MULTI");
  assert.deepEqual([multi.type, multi.correct, multi.options.length], ["MULTI", [], 2]);
  const toNumber = changeType(single(), "NUMBER");
  assert.deepEqual([toNumber.options, toNumber.correct, toNumber.value], [[], [], ""]);
  const back = changeType(number(), "SINGLE");
  assert.deepEqual([back.value, back.tolerance, back.unit, back.options.length], ["", "", "", 2]);
});

test("one option is right in SINGLE, several can be in MULTI", () => {
  assert.deepEqual(setCorrect(single(), "o1", true).correct, ["o1"]);
  const multi = single({ type: "MULTI", correct: ["o1"] });
  assert.deepEqual(setCorrect(multi, "o2", true).correct, ["o1", "o2"]);
  assert.deepEqual(setCorrect(multi, "o1", false).correct, []);
});

test("reordering keeps every key", () => {
  const list = [single(), single({ key: "q2" }), number()];
  assert.deepEqual(moveQuestion(list, 0, 2).map((q) => q.key), ["q2", "q3", "q1"]);
  assert.equal(moveQuestion(list, 0, -1), list, "off the end changes nothing");
});

test("marks are asked for only when they are set by hand, and are kept either way", () => {
  const list = [single(), number({ marks: 101 })];
  assert.deepEqual(issues(list, "AUTOMATIC"), []);
  assert.deepEqual(issues(list, "MANUAL"), ["manual_marks_missing", "marks_out_of_range"]);
  assert.equal(list[1].marks, 101);
});

test("the reasons it cannot be published are the server's own codes", () => {
  assert.deepEqual(issues([], "AUTOMATIC"), ["no_questions"]);
  const cases = [
    [single({ prompt: "  " }), "text_missing"],
    [single({ options: [{ key: "o1", text: "" }, { key: "o2", text: "Right" }] }), "text_missing"],
    [single({ options: [{ key: "o2", text: "Right" }] }), "question_needs_two_options"],
    [single({ options: [{ key: "o2", text: "a" }, { key: "o2", text: "b" }] }), "duplicate_option_key"],
    [single({ correct: [] }), "no_correct_answer"],
    [number({ tolerance: "-1" }), "number_tolerance_negative"],
  ];
  for (const [question, code] of cases) {
    assert.deepEqual(issues([question], "AUTOMATIC"), [code]);
    assert.notEqual(issueText(code), code, `${code} needs words`);
  }
  assert.deepEqual(issues([single(), single()], "AUTOMATIC"), ["duplicate_question_key"]);
});

test("a draft can be half finished, but not hold a number that is not one", () => {
  assert.equal(unsavable([single({ prompt: "", correct: [] })]), null);
  for (const value of ["", "twelve", "1e5", "1,2,3", "."]) {
    assert.match(unsavable([single(), number({ value })]), /Question 2/);
  }
  assert.match(unsavable([number({ tolerance: "abc" })]), /Question 1/);
  assert.equal(unsavable([number({ value: "-3.25", tolerance: "" })]), null);
});

test("the document survives a round trip and a number keeps its text", () => {
  const list = [
    single({ marks: 2, reason: "Because" }),
    single({ key: "q2", type: "MULTI", correct: ["o1", "o2"] }),
    number({ toleranceKind: "PERCENT" }),
  ];
  const definition = toDefinition("MANUAL", list);
  assert.equal(definition.questions[0].correct, "o2");
  assert.deepEqual(definition.questions[1].correct, ["o1", "o2"]);
  assert.deepEqual(definition.questions[2], {
    key: "q3", type: "NUMBER", prompt: "Pick one", marks: null, reason: null,
    value: "12.50", tolerance: "0.5", tolerance_kind: "PERCENT", unit: "kg",
  });
  assert.deepEqual(fromDefinition(definition), { mode: "MANUAL", questions: list });
});

test("a new option gets the next key, and ten is the most", () => {
  const grown = addOption(single());
  assert.equal(grown.options[2].key, "o3");
  const full = single({ options: Array.from({ length: 10 }, (_, i) => ({ key: `o${i + 1}`, text: "x" })) });
  assert.equal(addOption(full), full);
});

test("weights are shares of each other", () => {
  assert.deepEqual(shares([1, 3]), [25, 75]);
  assert.deepEqual(shares([1, 1, 1]), [33.3, 33.3, 33.3]);
  assert.deepEqual(shares([]), []);
  assert.deepEqual(shares([0, 0]), [0, 0]);
  assert.equal(averageWeight([2, 4]), 3);
  assert.equal(averageWeight([1, 2]), 2, "half rounds up, as the server does");
  assert.equal(averageWeight([]), 1);
});
