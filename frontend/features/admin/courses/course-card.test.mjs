import assert from "node:assert/strict";
import { test } from "node:test";

import { assessmentsFor, courseCardFacts, durationLabel, marksItems, money } from "./course-card.ts";

const lesson = (id, over = {}) => ({ id, title: id, active: true, media_ready: true, duration_seconds: 600, weight: null, ...over });
const assessment = (id, over = {}) => ({ id, title: id, active: true, required: true, status: "PUBLISHED", anchor_kind: "COURSE", lesson_id: null, module_id: null, weight: null, ...over });
const course = (over = {}) => ({ code: "C", title: "Course", price_minor: 49900, modules: [], assessments: [], ...over });
const section = (id, lessons, over = {}) => ({ id, title: id, active: true, lessons, ...over });

test("inactive modules, lessons and assessments are not counted", () => {
  const facts = courseCardFacts(course({
    modules: [
      section("m1", [lesson("a"), lesson("b", { active: false })]),
      section("m2", [lesson("c")], { active: false }),
    ],
    assessments: [assessment("x"), assessment("y", { active: false })],
  }));
  assert.deepEqual(facts, { modules: 1, lessons: 1, ready: 1, assessments: 1, seconds: 600 });
});

test("ready counts only the videos a student can play", () => {
  const facts = courseCardFacts(course({ modules: [section("m", [lesson("a"), lesson("b", { media_ready: false })])] }));
  assert.equal(facts.lessons, 2);
  assert.equal(facts.ready, 1);
});

test("an empty course is all zeros", () => {
  assert.deepEqual(courseCardFacts(course()), { modules: 0, lessons: 0, ready: 0, assessments: 0, seconds: 0 });
});

test("a length reads in minutes, then hours", () => {
  assert.equal(durationLabel(0), "0 min");
  assert.equal(durationLabel(59), "1 min");
  assert.equal(durationLabel(600), "10 min");
  assert.equal(durationLabel(3900), "1h 5m");
});

test("a price shows paise only when it has them", () => {
  assert.equal(money(49900), "₹499");
  assert.equal(money(49950), "₹499.50");
});

test("each assessment is listed under the one thing it follows", () => {
  const all = [
    assessment("afterLesson", { anchor_kind: "LESSON", lesson_id: "l1" }),
    assessment("afterModule", { anchor_kind: "MODULE", module_id: "m1" }),
    assessment("final"),
    assessment("off", { active: false }),
  ];
  const ids = (anchor) => assessmentsFor(course({ assessments: all }), anchor).map((item) => item.id);
  assert.deepEqual(ids({ kind: "LESSON", id: "l1" }), ["afterLesson"]);
  assert.deepEqual(ids({ kind: "LESSON", id: "l2" }), []);
  assert.deepEqual(ids({ kind: "MODULE", id: "m1" }), ["afterModule"]);
  assert.deepEqual(ids({ kind: "COURSE" }), ["final", "off"], "a switched-off one can still be switched back on");
});

test("marks go to videos and required assessments, and count once a student can reach them", () => {
  const items = marksItems(course({
    modules: [section("m", [lesson("a", { weight: 3 }), lesson("b", { media_ready: false }), lesson("gone", { active: false })])],
    assessments: [assessment("x", { weight: 5 }), assessment("draft", { status: "DRAFT" }), assessment("optional", { required: false })],
  }));
  assert.deepEqual(items.map(({ id, kind, weight, live }) => [id, kind, weight, live]), [
    ["a", "lesson", 3, true],
    ["b", "lesson", null, false],
    ["x", "assessment", 5, true],
    ["draft", "assessment", null, false],
  ]);
});
