import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_LESSON_SECONDS, fromSeconds, toSeconds } from "./lesson-length.ts";

// The server requires `duration_seconds` on a new lesson: a whole number from
// 1 to 14,400 (`CreateCourseLessonRequest`).

test("minutes and seconds become the server's seconds", () => {
  assert.equal(toSeconds("9", "56"), 596);
  assert.equal(toSeconds("11", ""), 660);
  assert.equal(toSeconds("", "45"), 45);
  assert.equal(toSeconds("240", "0"), MAX_LESSON_SECONDS);
});

test("a length the server would refuse is not sent", () => {
  assert.equal(toSeconds("", ""), null);
  assert.equal(toSeconds("0", "0"), null);
  assert.equal(toSeconds("240", "1"), null);
  assert.equal(toSeconds("1", "60"), null);
  assert.equal(toSeconds("-1", "30"), null);
  assert.equal(toSeconds("1.5", "0"), null);
  assert.equal(toSeconds("ten", "0"), null);
});

test("a saved length is shown back as it was typed", () => {
  assert.deepEqual(fromSeconds(596), { minutes: "9", seconds: "56" });
  assert.deepEqual(fromSeconds(660), { minutes: "11", seconds: "0" });
  assert.equal(toSeconds(fromSeconds(14_399).minutes, fromSeconds(14_399).seconds), 14_399);
});
