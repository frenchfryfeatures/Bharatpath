import assert from "node:assert/strict";
import { test } from "node:test";

import { toPaise } from "./course-price.ts";

// The server takes a whole number of paise from 100 to 10,000,000
// (`CreateCourseRequest.price_minor`).

test("rupees become paise, exactly", () => {
  assert.equal(toPaise("499"), 49_900);
  assert.equal(toPaise(" 499.5 "), 49_950);
  assert.equal(toPaise("19.99"), 1_999);
  assert.equal(toPaise("1,499"), 149_900);
  assert.equal(toPaise("1"), 100);
  assert.equal(toPaise("100000"), 10_000_000);
});

test("a price the server would refuse is not sent", () => {
  for (const text of ["", "0", "0.99", "100001", "-5", "4.999", "free", "1e3"]) {
    assert.equal(toPaise(text), null, text);
  }
});
