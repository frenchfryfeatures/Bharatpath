// Taking an employer's AI Interview: which question is next, and what happens to
// an answer when the internet goes, a recording is refused or the time is up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRun } from "../features/student/ai-interviews/interview-run.ts";

const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const q = (index, state = "ASKED") => ({ index, prompt: `Question ${index}`, state });
const fail = (trouble) => Object.assign(new Error(trouble), { trouble });

/** A server that keeps the rules of the real one, and can be cut off. */
function server(asked = [], { total = 6 } = {}) {
  const rows = asked.map((row) => ({ ...row }));
  const calls = [];
  const it = {
    rows, calls, online: true, refuse: new Set(), over: false, slowUploads: null,
    check() { if (!it.online) throw fail("again"); if (it.over) throw fail("closed"); },
    async begin(index) { it.check(); calls.push(`begin ${index}`); rows[index].state = "ASKED"; },
    async recorded(index) {
      it.check(); calls.push(`recorded ${index}`);
      if (rows[index].state === "STORED") throw fail("stored");
      rows[index].state = "RECORDED";
    },
    async next() {
      it.check(); calls.push("next");
      if (rows.length < total && !rows.some((row) => row.state === "ASKED")) rows.push(q(rows.length));
      return rows.map((row) => ({ ...row }));
    },
    async send(take) {
      it.check(); calls.push(`send ${take.index}`);
      if (it.slowUploads) await it.slowUploads;
      it.check();
      if (it.refuse.delete(take.index)) throw fail("redo");
      rows[take.index].state = "STORED";
    },
    why: (error) => error.trouble,
  };
  return it;
}

function run(asked, options = {}) {
  const far = server(asked, options);
  const waits = [];
  const mine = createRun({
    total: options.total ?? 6, asked: far.rows.map((row) => ({ ...row })), server: far, changed() {},
    // Time passes only when a test says so.
    wait: (ms) => new Promise((resolve) => waits.push({ ms, resolve })),
  });
  const pass = async () => { waits.splice(0).forEach((w) => w.resolve()); await settle(); };
  return { far, mine, waits, pass, view: () => mine.view() };
}

async function answer({ mine }, file = "clip") {
  mine.began();
  await settle();
  mine.took(file, 60_000);
  await settle();
}

test("the first question is asked for, then read before it is answered", async () => {
  const it = run([]);
  it.mine.start();
  assert.equal(it.view().phase, "preparing");
  await settle();
  assert.equal(it.view().phase, "reading");
  assert.equal(it.view().question.index, 0);
  it.mine.began();
  assert.equal(it.view().phase, "answering");
});

test("six answers in a row end the interview, each sent once", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  for (let i = 0; i < 6; i++) { assert.equal(it.view().question.index, i); await answer(it); }
  assert.equal(it.view().phase, "sent");
  assert.equal(it.view().stored, 6);
  assert.deepEqual(it.far.calls.filter((c) => c.startsWith("send")), [0, 1, 2, 3, 4, 5].map((i) => `send ${i}`));
});

test("the next question waits a little for the last answer to arrive, then goes on without it", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  let arrive;
  it.far.slowUploads = new Promise((resolve) => { arrive = resolve; });
  await answer(it);
  assert.equal(it.view().phase, "preparing", "the answer can be followed up only once it has arrived");
  await it.pass();
  assert.equal(it.view().phase, "reading");
  assert.equal(it.view().question.index, 1);
  assert.deepEqual(it.view().unsent, [0]);
  arrive();
  await settle();
  assert.deepEqual(it.view().unsent, []);
});

test("an answer recorded without internet is kept, and sent when it is back", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  it.mine.began();
  await settle();
  it.far.online = false;
  it.mine.took("clip", 60_000);
  await settle();
  assert.equal(it.view().waiting, true);
  assert.deepEqual(it.view().unsent, [0]);
  await it.pass();
  assert.deepEqual(it.view().unsent, [0], "still held after another failed try");
  it.far.online = true;
  it.mine.wake();
  await settle();
  await it.pass();
  assert.deepEqual(it.view().unsent, []);
  assert.equal(it.view().waiting, false);
  assert.equal(it.view().question.index, 1);
});

test("it tries again less and less often, and never gives up", async () => {
  const it = run([]);
  it.far.online = false;
  it.mine.start();
  await settle();
  const seen = [];
  for (let i = 0; i < 8; i++) { seen.push(it.waits[0].ms); await it.pass(); }
  assert.deepEqual(seen, [2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]);
});

test("coming back goes on where they left, and never asks a finished question again", async () => {
  const it = run([q(0, "STORED"), q(1, "STORED"), q(2)]);
  it.mine.start();
  await settle();
  assert.equal(it.view().question.index, 2);
  assert.ok(!it.far.calls.includes("next"));
});

test("an answer lost with the page is asked again before anything new", async () => {
  // Question 1 was recorded and still being sent when the page closed.
  const it = run([q(0, "STORED"), q(1, "RECORDED"), q(2)]);
  it.mine.start();
  await settle();
  assert.equal(it.view().question.index, 1);
  await answer(it);
  assert.equal(it.view().question.index, 2);
});

test("a recording that cannot be used is asked again, and says so", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  it.far.refuse.add(0);
  await answer(it);
  assert.equal(it.view().question.index, 0);
  assert.equal(it.view().redo, true);
  await answer(it);
  assert.equal(it.view().question.index, 1);
  assert.equal(it.view().redo, false);
});

test("a refusal that comes late waits until the question on screen is answered", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  let arrive;
  it.far.slowUploads = new Promise((resolve) => { arrive = resolve; });
  it.far.refuse.add(0);
  await answer(it);
  await it.pass();
  it.mine.began();
  arrive();
  await settle();
  assert.equal(it.view().question.index, 1);
  assert.equal(it.view().phase, "answering");
  it.mine.took("clip", 60_000);
  await settle();
  assert.equal(it.view().question.index, 0);
});

test("a camera that stops throws the take away and asks the same question", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  const before = it.view().turn;
  it.mine.began();
  it.mine.lost();
  assert.equal(it.view().phase, "reading");
  assert.equal(it.view().question.index, 0);
  assert.notEqual(it.view().turn, before, "the time to read starts again");
  assert.deepEqual(it.view().unsent, []);
});

test("time running out on the server ends it here", async () => {
  const it = run([]);
  it.mine.start();
  await settle();
  it.far.over = true;
  await answer(it);
  assert.equal(it.view().phase, "closed");
  assert.equal(it.waits.length, 0, "nothing is tried again");
});

test("the last answer is waited for before it says it is sent", async () => {
  const it = run([q(0, "STORED"), q(1)], { total: 2 });
  it.mine.start();
  await settle();
  it.mine.began();
  await settle();
  it.far.online = false;
  it.mine.took("clip", 60_000);
  await settle();
  assert.equal(it.view().phase, "sending");
  it.far.online = true;
  it.mine.wake();
  await it.pass();
  assert.equal(it.view().phase, "sent");
});

test("leaving the page stops the trying", async () => {
  const it = run([]);
  it.far.online = false;
  it.mine.start();
  await settle();
  it.mine.stop();
  it.far.online = true;
  await it.pass();
  assert.deepEqual(it.far.calls, []);
});

test("a slow start of recording is never told after its end", async () => {
  // Told late, it would put the question back to unanswered on the server.
  const it = run([]);
  it.mine.start();
  await settle();
  let told;
  const begin = it.far.begin;
  it.far.begin = async (index) => { await new Promise((resolve) => { told = resolve; }); return begin(index); };
  it.mine.began();
  it.mine.took("clip", 60_000);
  await settle();
  assert.ok(!it.far.calls.includes("recorded 0"));
  told();
  await settle();
  assert.deepEqual(it.far.calls.slice(1, 3), ["begin 0", "recorded 0"]);
});
