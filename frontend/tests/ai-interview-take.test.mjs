// Recording one answer: the file the server accepts, never a second one, and a
// device that stops is told apart from a finished answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordTake } from "../features/student/ai-interviews/record-take.ts";

function browser(supported) {
  const made = [];
  class MediaRecorder {
    static isTypeSupported = (type) => supported.includes(type);
    constructor(stream, options) { Object.assign(this, { stream, options, state: "inactive", mimeType: options.mimeType }); made.push(this); }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["x".repeat(2000)], { type: this.mimeType }) });
      this.onstop?.();
    }
  }
  globalThis.MediaRecorder = MediaRecorder;
  return made;
}
const track = () => { const heard = {}; return { heard, addEventListener: (name, run) => { heard[name] = run; }, removeEventListener: (name) => { delete heard[name]; } }; };
const streamOf = (...tracks) => ({ getTracks: () => tracks });

test("a video answer is recorded in a type the server accepts, small enough to send", () => {
  const made = browser(["video/webm;codecs=vp8,opus", "video/mp4"]);
  const done = [];
  const take = recordTake(streamOf(track()), "VIDEO", { done: (clip, ms) => done.push([clip.type, ms]), failed: assert.fail });
  assert.equal(made[0].options.mimeType, "video/webm;codecs=vp8,opus");
  // Two minutes of this is about 11 MB; the server refuses more than 60.
  assert.ok((made[0].options.videoBitsPerSecond + made[0].options.audioBitsPerSecond) * 120 / 8 < 14_000_000);
  take.finish();
  assert.equal(done.length, 1);
  assert.equal(done[0][0], "video/webm", "without the codecs, which storage does not expect");
});

test("an audio answer never records a picture", () => {
  const made = browser(["audio/mp4"]);
  recordTake(streamOf(track()), "AUDIO", { done() {}, failed: assert.fail });
  assert.equal(made[0].options.mimeType, "audio/mp4");
  assert.equal(made[0].options.videoBitsPerSecond, undefined);
});

test("finishing twice gives one answer", () => {
  browser(["audio/webm"]);
  let count = 0;
  const take = recordTake(streamOf(track()), "AUDIO", { done: () => { count++; }, failed: assert.fail });
  take.finish();
  take.finish();
  assert.equal(count, 1);
});

test("a camera or microphone that stops is a failure, not a short answer", () => {
  browser(["video/mp4"]);
  const camera = track();
  let failed = 0;
  recordTake(streamOf(camera, track()), "VIDEO", { done: assert.fail, failed: () => { failed++; } });
  camera.heard.ended();
  assert.equal(failed, 1);
});

test("leaving the page throws the take away in silence", () => {
  const made = browser(["audio/webm"]);
  const take = recordTake(streamOf(track()), "AUDIO", { done: assert.fail, failed: assert.fail });
  take.discard();
  assert.equal(made[0].state, "inactive");
});

test("a recording is asked for at a size that suits it, a practice camera as before", async () => {
  const { drawer } = await import("./draw.mjs");
  const asked = [];
  const navigator = { mediaDevices: { getUserMedia: async (wanted) => { asked.push(JSON.parse(JSON.stringify(wanted))); return { getTracks: () => [], getVideoTracks: () => [] }; } } };
  for (const options of [undefined, { sound: true }, { picture: false, sound: true }]) {
    drawer("../features/student/interview/use-camera.ts", { globals: { navigator, window: { isSecureContext: true } } }).draw("useCamera", options);
  }
  assert.deepEqual(asked[0], { video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  assert.deepEqual([asked[1].video.width.ideal, asked[1].video.height.ideal, asked[1].audio], [960, 540, true]);
  assert.deepEqual(asked[2], { video: false, audio: true });
});

test("a browser that cannot record says so before anything is asked", () => {
  browser([]);
  assert.throws(() => recordTake(streamOf(track()), "VIDEO", { done() {}, failed() {} }), /cannot record/);
});
