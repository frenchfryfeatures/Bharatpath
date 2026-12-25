// The clock of an employer's interview: recording starts and stops by itself,
// and a camera that drops out costs the take, never the question.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawer } from "./draw.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const interview = { id: "i1", questions_total: 2, read_seconds: 30, answer_seconds: 120, questions: [{ index: 0, prompt: "First", state: "ASKED" }] };

function running({ store = () => ({}) } = {}) {
  const calls = [];
  const clock = { now: 0, timers: new Map(), id: 0 };
  const listeners = {};
  const takes = [];
  const rows = plain(interview.questions);
  const answer = (value) => { const p = Promise.resolve().then(() => (typeof value === "function" ? value() : value)); p.unwrap = () => p; return p; };
  const add = (run, ms, every) => { clock.timers.set(++clock.id, { run, at: clock.now + ms, every }); return clock.id; };
  // Like RTK Query's own, each request is the same function on every draw.
  const request = (run) => { const pair = [run]; return () => pair; };
  const requests = {
    useBeginAiInterviewAnswerMutation: request(({ index }) => { calls.push(`begin ${index}`); return answer({}); }),
    useEndAiInterviewAnswerMutation: request(({ index }) => { calls.push(`recorded ${index}`); rows[index].state = "RECORDED"; return answer({}); }),
    useNextAiInterviewQuestionMutation: request(() => answer(() => { rows.push({ index: rows.length, prompt: "Next", state: "ASKED" }); return { questions: plain(rows) }; })),
    useIssueAiInterviewUploadMutation: request(() => answer({ url: "https://files.example/1", max_bytes: 100 })),
    useStoreAiInterviewAnswerMutation: request(({ index, durationMs }) => { calls.push(`stored ${index} ${durationMs}`); return answer(store); }),
  };
  const page = drawer("../features/student/ai-interviews/use-interview-run.ts", {
    modules: {
      "@/store/student/ai-interviews.api": requests,
      "./record-take": {
        recordTake: (_stream, kind, on) => { const take = { kind, on, finish() { on.done({ size: 10, type: "audio/webm" }, 5000); }, discard() { calls.push("discarded"); } }; takes.push(take); return take; },
      },
    },
    globals: {
      performance: { now: () => clock.now },
      setInterval: (run, ms) => add(run, ms, ms), clearInterval: (id) => clock.timers.delete(id),
      setTimeout: (run, ms) => add(run, ms ?? 0), clearTimeout: (id) => clock.timers.delete(id),
      fetch: async (url, init) => { calls.push(`sent ${init.method} ${init.headers["Content-Type"]}`); return { ok: true }; },
      window: { addEventListener: (name, run) => { listeners[name] = run; }, removeEventListener: (name) => { delete listeners[name]; } },
      navigator: {},
    },
  });
  const pass = async (ms) => {
    const until = clock.now + ms;
    for (;;) {
      const due = [...clock.timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, timer] = due;
      clock.now = Math.max(clock.now, timer.at);
      if (timer.every) timer.at += timer.every; else clock.timers.delete(id);
      timer.run();
      await page.settle();
    }
    clock.now = until;
    await page.settle();
  };
  const stream = {};
  const draw = (over = {}) => page.draw("useInterviewRun", { interview, kind: "AUDIO", stream, ready: true, onOver: () => calls.push("over"), ...over });
  return { page, calls, takes, pass, draw, listeners };
}

test("recording starts by itself when the reading time ends", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  assert.equal(it.page.tree.view.phase, "reading");
  await it.pass(29_000);
  assert.equal(it.takes.length, 0);
  await it.pass(1_500);
  assert.equal(it.takes.length, 1);
  assert.equal(it.page.tree.view.phase, "answering");
  assert.ok(it.calls.includes("begin 0"));
});

test("the answer ends by itself after two minutes, is sent, and the next question comes", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  it.page.tree.startNow();
  await it.page.settle();
  await it.pass(119_000);
  assert.equal(it.page.tree.view.question.index, 0);
  await it.pass(1_500);
  assert.equal(it.page.tree.view.question.index, 1);
  assert.equal(it.page.tree.view.phase, "reading");
  assert.ok(it.calls.includes("sent PUT audio/webm"));
  assert.ok(it.calls.includes("stored 0 5000"));
});

test("the reading time waits for the camera and for full screen", async () => {
  const it = running();
  it.draw({ ready: false });
  await it.page.settle();
  await it.pass(60_000);
  assert.equal(it.takes.length, 0);
});

test("a recording that stops by itself brings the question back, with time to read", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  it.page.tree.startNow();
  await it.page.settle();
  it.takes[0].on.failed();
  await it.page.settle();
  assert.equal(it.page.tree.view.phase, "reading");
  assert.equal(it.page.tree.view.question.index, 0);
  assert.ok(!it.calls.some((c) => c.startsWith("stored")));
});

test("an answer cannot be ended before it is long enough to use", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  it.page.tree.startNow();
  await it.page.settle();
  assert.equal(it.page.tree.canFinish, false);
  await it.pass(2_500);
  assert.equal(it.page.tree.canFinish, true);
});

test("the page tells its owner once when everything is sent", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  for (let i = 0; i < 2; i++) { it.page.tree.startNow(); await it.page.settle(); await it.pass(3_000); it.page.tree.finish(); await it.page.settle(); await it.page.settle(); }
  assert.equal(it.page.tree.view.phase, "sent");
  assert.equal(it.calls.filter((c) => c === "over").length, 1);
});

test("closing the page is questioned while an answer is only here", async () => {
  const it = running();
  it.draw();
  await it.page.settle();
  it.page.tree.startNow();
  await it.page.settle();
  let stopped = false;
  it.listeners.beforeunload({ preventDefault() { stopped = true; } });
  assert.equal(stopped, true);
});
