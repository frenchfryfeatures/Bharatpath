import assert from "node:assert/strict";
import { test } from "node:test";

import { createSubmitGuard } from "./submit-guard.ts";

test("a second call while busy does not run", async () => {
  const guard = createSubmitGuard();
  let calls = 0;
  let finish;
  const work = () => { calls += 1; return new Promise((resolve) => { finish = resolve; }); };

  const first = guard.run(work);
  assert.equal(guard.busy(), true);
  assert.equal(await guard.run(work), undefined);
  finish("sent");
  assert.equal(await first, "sent");
  assert.equal(calls, 1);
});

test("it is free again after settling and after a throw", async () => {
  const guard = createSubmitGuard();
  assert.equal(await guard.run(async () => 1), 1);
  assert.equal(guard.busy(), false);
  await assert.rejects(guard.run(async () => { throw new Error("offline"); }), /offline/);
  assert.equal(guard.busy(), false);
  await assert.rejects(guard.run(() => { throw new Error("at once"); }), /at once/);
  assert.equal(guard.busy(), false);
  assert.equal(await guard.run(async () => 2), 2);
});
