import assert from "node:assert/strict";
import { test } from "node:test";

import { moveTo } from "./order.ts";

test("dragged down it lands after the row it is dropped on, dragged up before it", () => {
  assert.deepEqual(moveTo(["a", "b", "c"], "a", 2), ["b", "c", "a"]);
  assert.deepEqual(moveTo(["a", "b", "c"], "c", 0), ["c", "a", "b"]);
  assert.deepEqual(moveTo(["a", "b", "c"], "a", 1), ["b", "a", "c"]);
});

test("nothing is saved when nothing moves", () => {
  assert.equal(moveTo(["a", "b"], "a", 0), null);
  assert.equal(moveTo(["a", "b"], "a", -1), null, "already first");
  assert.equal(moveTo(["a", "b"], "b", 2), null, "already last");
  assert.equal(moveTo(["a", "b"], "from another module", 0), null);
});
