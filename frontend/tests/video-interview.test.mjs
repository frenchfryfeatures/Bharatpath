// The video interview on the student website (2026-12-23). What is drawn at real
// widths is checked by eye; this checks the rules: nobody is photographed or
// charged before agreeing, a photo can never cost an answer, and nothing about a
// face leaves the browser except the photos that were agreed to.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const root = new URL("../", import.meta.url);
const FEATURE = "features/student/interview/";
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Anything not given is a stand-in whose parts are their own names. */
const standIn = () => new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : String(key)) });

function load(path, modules = {}, globals = {}) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Intl, URL, ...globals,
    // The shared hook under the interview's own guard is the thing tested, so it is the real one.
    require: (name) => modules[name] ?? (name === "@/hooks/use-leave-guard" ? load("hooks/use-leave-guard.ts", modules, globals) : standIn()),
  });
  return exports;
}

/** Just enough of React to press buttons: state, refs, and effects run once. */
function stage(path, name, props, modules, globals = {}, drawn = (component) => component) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  let changed = false;
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => {
        const value = typeof next === "function" ? next(slots[i].value) : next;
        changed ||= value !== slots[i].value;
        slots[i].value = value;
      }];
    },
    useRef(initial) { return (slots[cursor++] ??= { current: initial }); },
    useEffect(run, needs) {
      const i = cursor++;
      const before = slots[i];
      if (before && needs && !needs.some((need, n) => need !== before.needs[n])) return;
      const mine = (slots[i] = { needs });
      effects.push(() => { before?.undo?.(); mine.undo = run(); });
    },
    useCallback(run) { return run; },
    useSyncExternalStore(_, value) { return value(); },
  };
  const jsx = (type, given) => ({ type, props: given ?? {} });
  const component = drawn(load(path, { react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" }, ...modules }, {
    setTimeout: (run) => { run(); return 1; }, clearTimeout() {}, document: { getElementById: () => null },
    window: { location: { assign() {} } }, ...globals,
  })[name]);
  const screen = {
    tree: null,
    /** What the page does when React takes it away. */
    leave() { slots.forEach((slot) => slot?.undo?.()); },
    render() {
      for (let again = true, times = 0; again; times++) {
        assert.ok(times < 50, "it settles");
        cursor = 0;
        changed = false;
        screen.tree = component(props);
        const due = effects;
        effects = [];
        due.forEach((run) => run());
        again = changed;
      }
    },
    async settle() { for (let i = 0; i < 20; i++) await Promise.resolve(); screen.render(); },
    find: (matches) => all(screen.tree, matches),
    text: () => textOf(screen.tree),
    async press(label) {
      const node = all(screen.tree, (one) => one.props.onClick && textOf(one) === label)[0];
      assert.ok(node, `there is a "${label}" to press`);
      node.props.onClick();
      await screen.settle();
    },
  };
  screen.render();
  return screen;
}

function all(node, matches, found = []) {
  if (!node || typeof node !== "object") return found;
  if (Array.isArray(node)) { node.forEach((child) => all(child, matches, found)); return found; }
  if (matches(node)) found.push(node);
  all(node.props?.children, matches, found);
  return found;
}
function textOf(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return node && typeof node === "object" ? textOf(node.props?.children) : "";
}

test("privacy requires a fresh choice, links to the policy and identifies the recording mode", async () => {
  for (const video of [false, true]) {
    let continued = false;
    const privacy = stage(`${FEATURE}privacy-step.tsx`, "PrivacyStep",
      { video, onContinue: () => { continued = true; } }, { "./privacy": load(`${FEATURE}privacy.ts`) });
    const box = () => privacy.find((node) => node.type === "input")[0].props;
    assert.equal(box().checked, false);
    assert.equal(privacy.find((node) => node.props.href === "/student/profile/privacy-policy").length, 1);
    assert.equal(privacy.text().includes("Your camera stays off"), !video);
    await privacy.press("Continue");
    assert.equal(continued, false);
    box().onChange({ target: { checked: true } });
    await privacy.settle();
    await privacy.press("Continue");
    assert.equal(continued, true);
  }
});

test("a direct URL cannot start the camera and an agreement only opens its intended route once", () => {
  const privacy = load(`${FEATURE}privacy.ts`);
  const redirects = [];
  const router = { replace: (url) => redirects.push(url) };
  const enter = (target) => stage(`${FEATURE}interview-entry.tsx`, "InterviewEntry", { target, children: "opened" },
    { "./privacy": privacy, "next/navigation": { useRouter: () => router } }).tree;
  assert.equal(enter("video"), null);
  privacy.allowInterviewEntry("session");
  assert.equal(enter("different"), null);
  assert.equal(enter("session"), "opened");
  assert.equal(enter("session"), null);
  assert.deepEqual(redirects, Array(3).fill("/student/interview"));
});

// ---- the face finder ---------------------------------------------------------

const { FACE_FINDER_VERSION, middleOf, seenFace } = load(`${FEATURE}face-finder.ts`);

/** The points of a face that are used, in the pixels of a wide laptop picture.
 * Angles in degrees; `eyes` is where they point against the head. */
function face({ at = 640, size = 1, turn = 0, tilt = 0, bow = 0, eyes = 0, lids = 0.3, irises = true } = {}) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const points = Array.from({ length: irises ? 478 : 468 }, () => ({ x: at, y: 360, z: 0 }));
  const put = (index, across, down, away = 0) => {
    const [x, z] = [across * Math.cos(rad(turn)) - away * Math.sin(rad(turn)), across * Math.sin(rad(turn)) + away * Math.cos(rad(turn))];
    points[index] = {
      x: at + size * (x * Math.cos(rad(tilt)) - down * Math.sin(rad(tilt))),
      y: 360 + size * (x * Math.sin(rad(tilt)) + down * Math.cos(rad(tilt))),
      z: size * (z + (down * Math.sin(rad(bow))) / Math.cos(rad(bow))),
    };
  };
  put(10, 0, -120); put(152, 0, 120); put(234, -90, 0); put(454, 90, 0);
  for (const [from, to, iris, upper, lower, middle] of [[33, 133, 468, 159, 145, -40], [362, 263, 473, 386, 374, 40]]) {
    put(from, middle - 15, -30); put(to, middle + 15, -30);
    put(upper, middle, -30 - lids * 15); put(lower, middle, -30 + lids * 15);
    if (irises) put(iris, middle + 12 * Math.sin(rad(eyes)), -30);
  }
  return points;
}

test("the face finder that is asked for is the one that is installed and copied", () => {
  const { dependencies, scripts } = JSON.parse(read("package.json"));
  assert.equal(dependencies["@mediapipe/face_mesh"], FACE_FINDER_VERSION, "an exact version, no ^");
  assert.equal(require("@mediapipe/face_mesh/package.json").version, FACE_FINDER_VERSION);
  for (const step of ["predev", "prebuild"]) assert.match(scripts[step], /copy-face-detection\.mjs/);
  const files = [...read("scripts/copy-face-detection.mjs").matchAll(/^ {2}"(face_mesh[^"]+)"/gm)].map((found) => found[1]);
  assert.ok(files.length >= 9);
  for (const file of files) assert.ok(fs.existsSync(new URL(`node_modules/@mediapipe/face_mesh/${file}`, root)), file);
});

test("the face finder is served from our own site and nobody else's", () => {
  for (const file of fs.readdirSync(new URL(FEATURE, root))) {
    assert.doesNotMatch(read(FEATURE + file), /https?:\/\/|tasks-vision["']/, file);
  }
});

const seen = (over) => seenFace(face(over), 1280, 720);

test("a wide picture is judged by its middle square, a tall one whole", () => {
  assert.deepEqual(plain(middleOf(1280, 720)), { left: 280, width: 720, height: 720 });
  assert.deepEqual(plain(middleOf(480, 640)), { left: 0, width: 480, height: 640 });
  const middle = seen();
  assert.ok(Math.abs(middle.x + middle.width / 2 - 0.5) < 1e-9);
  assert.ok(Math.abs(middle.width - 180 / 720) < 1e-9);
  assert.ok(seen({ at: 256 }).x < 0, "outside the square is outside the frame");
});

test("a turned head is told from a tilted one", () => {
  assert.ok(Math.abs(seen().yaw) < 1 && Math.abs(seen().roll) < 1);
  assert.ok(Math.abs(seen({ turn: 30 }).yaw - 30) < 1);
  assert.ok(Math.abs(seen({ turn: -30 }).yaw + 30) < 1);
  const tilted = seen({ tilt: 20 });
  assert.ok(Math.abs(tilted.yaw) < 1, "a tilted head still faces the camera");
  assert.ok(Math.abs(tilted.roll - 20) < 1);
});

test("the eyes are told from the head", () => {
  assert.equal(seen().eyesAway, false);
  assert.equal(seen({ eyes: 15 }).eyesAway, false, "reading a question off a wide screen");
  assert.equal(seen({ eyes: 40 }).eyesAway, true, "a second screen, with the head still");
  assert.equal(seen({ eyes: -40 }).eyesAway, true);
  assert.equal(seen({ eyes: 40, tilt: 20 }).eyesAway, true, "a tilted head hides nothing");
  assert.equal(seen({ turn: 24, eyes: -24 }).eyesAway, false, "a turned head with the eyes on the lens");
  assert.equal(seen({ turn: 24, eyes: 24 }).eyesAway, true);
});

test("reading from the desk is a bowed head with lowered eyes, never narrow eyes alone", () => {
  assert.equal(seen({ bow: 30, lids: 0.15 }).eyesAway, true);
  assert.equal(seen({ lids: 0.12 }).eyesAway, false);
  assert.equal(seen({ bow: 30, lids: 0.35 }).eyesAway, false, "a laptop below eye level");
  assert.equal(seen({ irises: false, eyes: 40 }).eyesAway, null, "eyes that were not found are not judged");
});

/** The finder in a room. Like the real one (measured 2026-12-25), it misses a
 * face that is small in what it is given, and makes a whole face of one that is
 * cut off. `people` are `face()` settings; `brightness` is the picture's, for
 * what is over the eyes. */
function room(people, brightness = () => 150) {
  const canvas = () => {
    const made = { width: 0, height: 0, left: 0 };
    made.getContext = () => ({
      fillRect() {},
      drawImage: (_, x) => { made.left = -x; },
      getImageData: (x0, y0, width, height) => {
        const data = new Uint8Array(width * height * 4);
        for (let i = 0; i < width * height; i++) data.fill(brightness(x0 + (i % width), y0 + Math.floor(i / width)), i * 4, i * 4 + 3);
        return { data, width, height };
      },
    });
    return made;
  };
  const now = { people, views: new Map() };
  class FaceMesh {
    setOptions(options) { now.options = options; }
    onResults(listener) { this.tell = listener; }
    async initialize() {}
    async send({ image }) {
      now.views.set(this, (now.views.get(this) ?? new Set()).add(`${image.left} ${image.width}`));
      const inside = (x) => Math.max(image.left, Math.min(image.left + image.width, x));
      const seen = now.people.map((person) => face(person)).filter((points) => {
        const [from, to] = [Math.min(...points.map((point) => point.x)), Math.max(...points.map((point) => point.x))];
        return to - from > 0.128 * image.width && inside(to) - inside(from) > 0.6 * (to - from);
      }).map((points) => points.map((point) => ({ ...point, x: inside(point.x) })));
      this.tell({ multiFaceLandmarks: seen.map((points) => points.map(({ x, y, z }) => ({ x: (x - image.left) / image.width, y: y / image.height, z: z / image.width }))) });
    }
  }
  const { findFaces, readyFaceFinder } = load(`${FEATURE}face-finder.ts`, { "./camera-checks": load(`${FEATURE}camera-checks.ts`) }, {
    window: { FaceMesh }, document: { createElement: canvas }, setTimeout: () => 1, clearTimeout() {},
  });
  return {
    now,
    async look(width = 1280, height = 720) {
      await readyFaceFinder();
      return findFaces(Object.assign(canvas(), { width, height }));
    },
  };
}
const across = (faces) => plain(faces).map((one) => Math.round((one.x + one.width / 2) * 720 + 280)).sort((a, b) => a - b);

// The client's own picture: somebody behind them that the wide picture never showed.
test("somebody else is seen wherever they stand, at every look from the third", async () => {
  for (const at of [120, 420, 860, 1160]) {
    const { look } = room([{}, { at, size: 0.5 }]);
    await look();
    await look();
    for (let i = 0; i < 4; i++) assert.deepEqual(across(await look()), [640, at].sort((a, b) => a - b), `standing at ${at}`);
  }
});

test("one person is counted once, wherever the squares meet", async () => {
  for (const at of [130, 300, 380, 400, 520, 640, 760, 860, 980, 1150]) {
    const { look } = room([{ at }]);
    for (let i = 0; i < 4; i++) assert.ok((await look()).length <= 1, `at ${at}`);
    assert.equal((await look()).length, 1, `at ${at}`);
  }
});

test("somebody who has left is not remembered", async () => {
  const { now, look } = room([{}, { at: 120, size: 0.5 }]);
  for (let i = 0; i < 3; i++) await look();
  now.people = [{}];
  for (let i = 0; i < 2; i++) await look();
  assert.deepEqual(across(await look()), [640]);
  now.people = [];
  for (let i = 0; i < 2; i++) await look();
  assert.deepEqual(plain(await look()), []);
});

// Given one view and then another, the real finder lost the student in one look out of four.
test("the finder that follows the student is never shown anything else", async () => {
  const { now, look } = room([{}]);
  for (let i = 0; i < 6; i++) await look();
  const views = [...now.views.values()].map((seen) => [...seen].filter((view) => !view.startsWith("0 128")));
  assert.deepEqual(views.map((seen) => seen.length), [1, 3]);
  assert.deepEqual(views[0], ["280 720"]);
});

test("a tall picture is looked at whole", async () => {
  const { look } = room([{ at: 240 }]);
  assert.equal((await look(480, 720)).length, 1);
});

test("a hand over the eyes is seen in the picture itself", async () => {
  // Dark where `face()` puts the irises, light around them.
  const eyes = (x, y) => ([600, 680].some((iris) => Math.hypot(x - iris, y - 330) < 6) ? 50 : 150);
  assert.equal((await room([{}], eyes).look())[0].eyesHidden, false);
  assert.equal((await room([{}], () => 150).look())[0].eyesHidden, true);
  const far = room([{ size: 0.39 }], () => 150);
  await far.look();
  assert.equal((await far.look())[0].eyesHidden, null, "too far away to say");
});

// ---- sending the photos ------------------------------------------------------

const PHOTOS = [0, 1, 2, 3].map((n) => ({ uri: `blob:${n}`, size: 1000 + n }));

function sender({ refuse = {}, storage = () => true } = {}) {
  const log = { links: [], put: [], finished: [], forgotten: [], off: 0 };
  const answer = (what) => {
    const error = refuse[what]?.shift();
    if (error) throw error;
  };
  const server = {
    async links(index, sizes) { log.links.push(plain(sizes)); answer("links"); return { urls: sizes.map((_, n) => `https://storage/${index}/${n}`) }; },
    async finished(index, seconds) { log.finished.push([index, seconds]); answer("finished"); },
    async cameraOff() { log.off += 1; answer("cameraOff"); },
    codeOf: (error) => error.code,
  };
  const code = load(`${FEATURE}send-photos.ts`, {}, {
    Set, Promise, Array, Error,
    setTimeout: (run) => queueMicrotask(run),
    URL: { revokeObjectURL: (uri) => log.forgotten.push(uri) },
    fetch: async (url, init) => {
      if (!init) return { blob: async () => url };
      log.put.push(url);
      return { ok: storage(url, log.put.filter((one) => one === url).length) };
    },
  });
  return { log, server, ...code };
}
const lost = () => new Error("offline");
const refused = (code) => Object.assign(new Error(code), { code });
const forgotten = PHOTOS.map((photo) => photo.uri);

test("the photos of an answer are sent, counted and dropped from the browser", async () => {
  const { log, server, sendAnswerPhotos } = sender();
  await sendAnswerPhotos(server, "s", 2, PHOTOS, 7);
  assert.deepEqual(log.links, [[1000, 1001, 1002, 1003]]);
  assert.equal(log.put.length, 4);
  assert.deepEqual(log.finished, [[2, 7]]);
  assert.deepEqual(log.forgotten, forgotten);
});

test("a weak connection sends again only what did not arrive", async () => {
  const { log, server, sendAnswerPhotos } = sender({
    refuse: { links: [lost()] }, storage: (url, time) => !url.endsWith("/1") || time > 1,
  });
  await sendAnswerPhotos(server, "s", 0, PHOTOS, 0);
  assert.equal(log.put.filter((url) => url.endsWith("/0")).length, 1);
  assert.equal(log.put.filter((url) => url.endsWith("/1")).length, 2);
  assert.equal(log.finished.length, 1);
});

test("it gives up quietly: it never throws, and no photo stays behind", async () => {
  const broken = sender({ storage: () => false });
  await broken.sendAnswerPhotos(broken.server, "s", 0, PHOTOS, 0);
  assert.deepEqual(broken.log.forgotten, forgotten);
  assert.equal(broken.log.finished.length, 1, "what did arrive is still reviewed");

  const closed = sender({ refuse: { links: [refused("interview_camera_not_in_use")] } });
  await closed.sendAnswerPhotos(closed.server, "s", 0, PHOTOS, 0);
  assert.equal(closed.log.links.length, 1, "a final answer is not asked for twice");
  assert.deepEqual(closed.log.put, []);
  assert.deepEqual(closed.log.forgotten, forgotten);
});

test("an answer with no photos still says so", async () => {
  const { log, server, sendAnswerPhotos } = sender();
  await sendAnswerPhotos(server, "s", 1, [], 40);
  assert.deepEqual(log.links, []);
  assert.deepEqual(log.finished, [[1, 40]]);
});

test("once the camera is turned off nothing more is sent", async () => {
  const { log, server, sendAnswerPhotos, withdrawCamera } = sender();
  assert.equal(await withdrawCamera(server, "s"), true);
  await sendAnswerPhotos(server, "s", 0, PHOTOS, 0);
  assert.deepEqual([log.links, log.put, log.finished], [[], [], []]);
  assert.deepEqual(log.forgotten, forgotten);
});

test("a camera-off the server never heard is not called done", async () => {
  const unheard = sender({ refuse: { cameraOff: [lost(), lost(), lost()] } });
  assert.equal(await unheard.withdrawCamera(unheard.server, "s"), false);
  assert.equal(unheard.log.off, 3);
  const second = sender({ refuse: { cameraOff: [lost()] } });
  assert.equal(await second.withdrawCamera(second.server, "s"), true);
});

// ---- choosing ----------------------------------------------------------------

const OFFER = {
  requiresAcknowledgement: false, deviceCheckPassed: true, deviceCheckValidUntil: "2999-01-01T00:00:00Z",
  sessionsAvailable: 0, videoSessionsAvailable: 0, openSessionId: null, onSale: true,
  priceMinor: 34900, currency: "INR", video: { priceMinor: 49900 }, agreements: {},
};

/** What was saved when a box was ticked and the student went ahead. */
function keeping(calls, answers) {
  const accept = () => [(body) => {
    calls.kept.push(plain(body));
    const error = answers.shift();
    return { unwrap: async () => { if (error) throw error; } };
  }, { isLoading: false }];
  return {
    hook: accept,
    module: load(`${FEATURE}use-agreements.ts`, {
      "@/lib/api/error-message": {
        ...load("lib/api/error-message.ts", { "./errors": load("lib/api/errors.ts") }),
        getApiErrorCode: (error) => error.code,
      },
      "@/store/student/learning.api": { useAcceptInterviewAgreementMutation: accept },
    }),
  };
}

function choosing(offer, keep = []) {
  const calls = { went: [], checkout: [], started: [], kept: [] };
  const query = (data) => () => ({ data, isLoading: false, isError: false, refetch: async () => ({ data }) });
  const mutation = (log, result) => () => [(body) => { log.push(plain(body)); return { unwrap: async () => result }; }, { isLoading: false }];
  const screen = stage("app/(portal)/student/interview/page.tsx", "default", {}, {
    "@/lib/api/error-message": { givesWay: () => false },
    "@/lib/format/money": load("lib/format/money.ts"),
    "next/navigation": { useRouter: () => ({ push: (path) => calls.went.push(path), replace: (path) => calls.went.push(path) }) },
    "@/features/student/addons/interview-device-probes": { interviewDeviceScope: () => "scope" },
    "@/features/student/interview/privacy": load(`${FEATURE}privacy.ts`),
    "@/features/student/interview/use-agreements": keeping(calls, keep).module,
    "@/store/student": { useGetInterviewOfferQuery: query({ ...OFFER, ...offer }) },
    "@/store/student/learning.api": {
      useCheckoutInterviewMutation: mutation(calls.checkout, { payment_id: "p", redirect_url: null }),
      useCompleteInterviewMutation: mutation(calls.started, {}),
      useFinishInterviewEarlyMutation: mutation(calls.started, {}),
      useStartInterviewMutation: mutation(calls.started, { id: "s1" }),
      useGetInterviewHistoryQuery: query([]),
      useGetInterviewRecordingsQuery: query([]),
      useGetInterviewReportQuery: query(undefined),
    },
  }, { setTimeout: (fn, ms) => { if (!ms) fn(); return 1; } });
  return { calls, screen, cards: () => screen.find((node) => node.type === "ModeCards") };
}

test("unavailable video remains visible and disabled, and can't start an audio purchase", async () => {
  const { screen, cards } = choosing({ video: null });
  const props = cards()[0].props;
  const tree = stage(`${FEATURE}mode-cards.tsx`, "ModeCards", props, {}).tree;
  assert.match(textOf(tree), /Currently unavailable/);
  assert.equal(all(tree, (node) => node.type === "input" && node.props.value === "VIDEO")[0].props.disabled, true);
  props.onChange("VIDEO");
  await screen.settle();
  assert.doesNotMatch(screen.text(), /Proceed|Set up video/);
});

async function acceptPrivacy(screen) {
  screen.find((node) => node.type === "PrivacyStep")[0].props.onContinue();
  await screen.settle();
}

test("only confirmed purchases have a separate row and setup still requires privacy", async () => {
  const empty = choosing({});
  const rows = (screen) => screen.find((node) => node.props["aria-label"] === "Paid interviews");
  assert.equal(rows(empty.screen).length, 0);
  for (const video of [true, false]) {
    const { screen, calls } = choosing({ sessionsAvailable: 2, videoSessionsAvailable: 1 });
    const paid = rows(screen)[0];
    assert.equal(all(paid, (node) => node.type === "li").length, 2);
    assert.match(textOf(paid), /2 sessions · Not started/);
    assert.match(textOf(paid), /1 session · Not started/);
    await screen.press(video ? "Set up video" : "Set up audio");
    assert.equal(screen.find((node) => node.type === "PrivacyStep")[0].props.video, video);
    await acceptPrivacy(screen);
    assert.deepEqual(calls.checkout, []);
    assert.deepEqual(calls.started, []);
    if (!video) await screen.press("Start interview");
    assert.deepEqual(calls.checkout, []);
    assert.deepEqual(calls.went, [video ? "/student/interview/video" : "/student/interview/s1"]);
  }
});

test("an open interview keeps other paid sessions visible without a second start", () => {
  const { screen } = choosing({ openSessionId: "open", openSessionMode: "AUDIO", answersSaved: 0, questionsTotal: 6, videoSessionsAvailable: 1 });
  assert.match(screen.text(), /Audio interview · In progress/);
  assert.match(screen.text(), /0 of 6/);
  assert.match(screen.text(), /Available after your current interview/);
  assert.doesNotMatch(screen.text(), /Set up video/);
});

test("the student chooses before checks, even with a video session paid for", async () => {
  const { screen, cards } = choosing({ deviceCheckPassed: false, deviceCheckValidUntil: null, videoSessionsAvailable: 1 });
  assert.equal(cards()[0].props.value, null);
  const checks = () => screen.find((node) => node.type === "InterviewDeviceCheck");
  assert.equal(checks().length, 0);
  assert.doesNotMatch(screen.text(), /Proceed|Start interview|What we check/);
  cards()[0].props.onChange("AUDIO");
  await screen.settle();
  assert.equal(checks().length, 0);
  await acceptPrivacy(screen);
  assert.equal(checks().length, 1);
});

// The client, 2026-12-24: the room comes straight after privacy, and a box ticked
// once is not shown again.
test("the room comes straight after privacy, whatever the device check says", async () => {
  for (const deviceCheckPassed of [true, false]) {
    const { calls, screen, cards } = choosing({ deviceCheckPassed, requiresAcknowledgement: true });
    cards()[0].props.onChange("VIDEO");
    await screen.settle();
    assert.deepEqual([calls.went, calls.kept], [[], []]);
    await acceptPrivacy(screen);
    assert.deepEqual(calls.kept, [{ kind: "VIDEO_PRIVACY", version: "privacy-2" }]);
    assert.deepEqual(calls.went, ["/student/interview/video"]);
    assert.equal(screen.find((node) => node.type === "InterviewDeviceCheck").length, 0, "nothing shows in between");
  }
});

const privacyOn = (screen) => screen.find((node) => node.type === "PrivacyStep").length > 0;

test("privacy agreed to once is not shown again", async () => {
  const video = choosing({ agreements: { VIDEO_PRIVACY: "privacy-2" } });
  video.cards()[0].props.onChange("VIDEO");
  await video.screen.settle();
  assert.equal(privacyOn(video.screen), false);
  assert.deepEqual([video.calls.went, video.calls.kept], [["/student/interview/video"], []]);

  const audio = choosing({ sessionsAvailable: 1, agreements: { AUDIO_PRIVACY: "privacy-1" } });
  audio.cards()[0].props.onChange("AUDIO");
  await audio.screen.settle();
  assert.equal(privacyOn(audio.screen), false);
  await audio.screen.press("Start interview");
  assert.deepEqual(audio.calls.went, ["/student/interview/s1"]);

  const other = choosing({ agreements: { AUDIO_PRIVACY: "privacy-1" } });
  other.cards()[0].props.onChange("VIDEO");
  await other.screen.settle();
  assert.equal(privacyOn(other.screen), true, "agreeing to audio is not agreeing to the camera");
});

test("an interview is continued without agreeing again, or after agreeing once", async () => {
  const open = { openSessionId: "open", openSessionMode: "VIDEO", answersSaved: 1, questionsTotal: 6 };
  const agreed = choosing({ ...open, agreements: { VIDEO_PRIVACY: "privacy-2" } });
  await agreed.screen.press("Continue interview ");
  assert.deepEqual(agreed.calls.went, ["/student/interview/open"]);

  const first = choosing(open);
  await first.screen.press("Continue interview ");
  assert.deepEqual(first.calls.went, []);
  await acceptPrivacy(first.screen);
  assert.deepEqual(first.calls.kept, [{ kind: "VIDEO_PRIVACY", version: "privacy-2" }]);
  assert.deepEqual(first.calls.went, ["/student/interview/open"]);
});

test("nobody goes on until the tick is saved, except on a page older than the words", async () => {
  const lost = choosing({}, [refused("network")]);
  lost.cards()[0].props.onChange("VIDEO");
  await lost.screen.settle();
  await acceptPrivacy(lost.screen);
  assert.deepEqual(lost.calls.went, []);
  assert.ok(lost.screen.find((node) => node.type === "PrivacyStep")[0].props.error);
  await acceptPrivacy(lost.screen);
  assert.deepEqual(lost.calls.went, ["/student/interview/video"]);

  const old = choosing({}, [refused("interview_agreement_changed")]);
  old.cards()[0].props.onChange("VIDEO");
  await old.screen.settle();
  await acceptPrivacy(old.screen);
  assert.deepEqual(old.calls.went, ["/student/interview/video"]);

  // The website goes out before the server. One that cannot keep the tick yet
  // must not stop an interview; a refusal with a reason still does.
  const early = choosing({}, [{ status: 404, data: { detail: "Not Found" } }]);
  early.cards()[0].props.onChange("VIDEO");
  await early.screen.settle();
  await acceptPrivacy(early.screen);
  assert.deepEqual(early.calls.went, ["/student/interview/video"]);
  const no = choosing({}, [{ status: 404, code: "not_found", data: { title: "Not found", code: "not_found" } }]);
  no.cards()[0].props.onChange("VIDEO");
  await no.screen.settle();
  await acceptPrivacy(no.screen);
  assert.deepEqual(no.calls.went, []);
});

test("an existing interview shows saved progress and requires confirmation to finish early", async () => {
  const { screen, cards, calls } = choosing({ openSessionId: "in-progress", answersSaved: 2, questionsTotal: 6 });
  assert.equal(cards().length, 0);
  assert.match(screen.text(), /Continue interview/);
  assert.match(screen.text(), /2 of 6 questions answered/);
  await screen.press("Finish interview");
  assert.deepEqual(calls.started, []);
  const modal = screen.find((node) => node.type === "ConfirmModal")[0];
  assert.ok(modal.props.open);
  modal.props.onConfirm();
  await screen.settle();
  assert.deepEqual(calls.started, [{ id: "in-progress", saved: 2 }]);
  assert.doesNotMatch(screen.text(), /Proceed|Set up video/);
});

test("a paid audio session starts only after explicitly choosing audio", async () => {
  const { calls, screen, cards } = choosing({ sessionsAvailable: 1 });
  assert.doesNotMatch(screen.text(), /Start interview/);
  cards()[0].props.onChange("AUDIO");
  await screen.settle();
  await acceptPrivacy(screen);
  await screen.press("Start interview");
  assert.deepEqual(calls.went, ["/student/interview/s1"]);
  assert.deepEqual(calls.checkout, []);
});

test("choosing Video goes to its own steps, and nothing is bought on the way", async () => {
  const { calls, screen, cards } = choosing({});
  const { onChange } = cards()[0].props;
  onChange("VIDEO");
  await screen.settle();
  await acceptPrivacy(screen);
  assert.deepEqual(calls.went, ["/student/interview/video"]);
  assert.deepEqual([calls.checkout, calls.started], [[], []]);
});

// ---- getting ready -----------------------------------------------------------

const TERMS = {
  version: "terms-9", statements: ["You are recorded."], confirmations: ["I am 18 or older", "I agree"],
};

function settingUp({ offer = {}, start = [], pay = [], keep = [] } = {}) {
  const calls = { went: [], checkout: [], started: [], kept: [] };
  const kept = keeping(calls, keep);
  const shown = [];
  const live = { ...OFFER, ...offer };
  const router = { push: (path) => calls.went.push(path), replace: (path) => calls.went.push(path) };
  const consent = { data: TERMS, isError: false, refetch: async () => {} };
  const screen = stage(`${FEATURE}video-setup.tsx`, "VideoSetup", {}, {
    "next/navigation": { useRouter: () => router },
    "@/features/student/addons/interview-device-probes": { interviewDeviceScope: () => "scope" },
    "@/lib/api/error-message": { getApiErrorCode: (error) => error.code, getApiErrorMessage: (_, words) => words, givesWay: () => false },
    "@/lib/format/money": load("lib/format/money.ts"),
    "./privacy": load(`${FEATURE}privacy.ts`),
    "./use-agreements": kept.module,
    "./use-camera": { useCamera: () => ({ state: "on", video: null }) },
    "./use-full-screen": {
      goFullScreen: async () => { shown.push(`full screen after ${calls.started.length} starts`); return true; },
      leaveFullScreen: () => shown.push("given back"),
    },
    "./use-live-camera": {
      useLiveTipsSwitch: () => [true, () => {}],
      useLiveCamera: () => ({ view: { camera: "on", checks: [], problems: [] }, tip: null }),
    },
    "@/store/student": { useGetInterviewOfferQuery: () => ({ data: live, isError: false, refetch: async () => {} }) },
    "@/store/student/learning.api": {
      useGetVideoConsentQuery: () => consent,
      useCheckoutInterviewMutation: () => [(body) => {
        calls.checkout.push(plain(body));
        const error = pay.shift();
        return { unwrap: async () => {
          if (error) throw error;
          return { payment_id: "p1", redirect_url: "https://stub-payments.invalid/x", amount_minor: 49900, currency: "INR" };
        } };
      }],
      useAcceptInterviewAgreementMutation: kept.hook,
      useStartInterviewMutation: () => [(body) => {
        calls.started.push(plain(body));
        const error = start.shift();
        // The offer is read again as soon as an interview opens.
        return { unwrap: async () => { if (error) throw error; live.openSessionId = "s1"; return { id: "s1" }; } };
      }],
    },
  });
  const framing = () => screen.find((node) => "onAction" in node.props)[0];
  const box = (label) => screen.find((node) => "on" in node.props && node.props.label === label)[0];
  return {
    calls, shown, screen, live, framing, box,
    async tick(label) { box(label).props.onChange(true); await screen.settle(); },
    async toFrame() {
      await screen.press("I am ready");
      for (const line of TERMS.confirmations) { box(line).props.onChange(true); await screen.settle(); }
      await screen.press(live.videoSessionsAvailable ? "Turn on the camera" : "Pay ₹499 to continue");
    },
  };
}

test("the camera is not asked for until both boxes are ticked", async () => {
  const { calls, screen, framing, box, tick } = settingUp({ offer: { videoSessionsAvailable: 1 } });
  await screen.press("I am ready");
  assert.ok(TERMS.confirmations.every((line) => box(line).props.on === false), "neither box is ticked beforehand");

  await screen.press("Turn on the camera");
  assert.equal(framing(), undefined);
  assert.ok(screen.text().includes("Tick every box to continue."));

  await tick("I am 18 or older");
  await screen.press("Turn on the camera");
  assert.equal(framing(), undefined, "one is not both");
  assert.equal(box("I agree").props.missing, true, "and the empty one is marked");

  assert.deepEqual(calls.kept, [], "nothing is saved for an empty box");
  await tick("I agree");
  await screen.press("Turn on the camera");
  assert.ok(framing());
  assert.deepEqual(calls.kept, [{ kind: "VIDEO_RECORDING", version: "terms-9" }]);
});

// ---- never the same boxes twice ----------------------------------------------

const AGREED = { VIDEO_PRIVACY: "privacy-2", VIDEO_RECORDING: "terms-9" };

test("with everything agreed to before, the room leads to the camera or to payment", async () => {
  const paid = settingUp({ offer: { videoSessionsAvailable: 1, agreements: AGREED } });
  assert.match(paid.screen.text(), /Get your room ready/);
  await paid.screen.press("Turn on the camera");
  paid.framing().props.onAction();
  await paid.screen.settle();
  assert.deepEqual(paid.calls.started, [{ scope: "scope", choice: { mode: "VIDEO", consent_version: "terms-9" } }]);
  assert.deepEqual(paid.calls.kept, []);

  const unpaid = settingUp({ offer: { agreements: AGREED } });
  await unpaid.screen.press("Pay ₹499 to continue");
  assert.deepEqual(unpaid.calls.checkout, [
    { scope: "scope", acknowledge_no_score_increase: false, mode: "VIDEO", consent_version: "terms-9" },
  ]);
  assert.doesNotMatch(unpaid.screen.text(), /What you are agreeing to/);
});

test("terms withdrawn in another tab are asked for, never skipped", async () => {
  const { calls, screen, live, box } = settingUp({ offer: { videoSessionsAvailable: 1, agreements: AGREED } });
  live.agreements = {};
  screen.render();
  await screen.press("Turn on the camera");
  assert.equal(box("I agree").props.on, false);
  assert.deepEqual(calls.started, []);
});

test("a device not checked yet is checked after the room, and only then", async () => {
  const { screen, live, framing } = settingUp({
    offer: { videoSessionsAvailable: 1, deviceCheckPassed: false, agreements: AGREED },
  });
  const checks = () => screen.find((node) => node.type === "InterviewDeviceCheck");
  assert.match(screen.text(), /Get your room ready/);
  assert.equal(checks().length, 0);
  await screen.press("I am ready");
  assert.equal(checks().length, 1);
  const onward = () => screen.find((node) => node.type === "PillButton")[0];
  assert.equal(onward().props.disabled, true);

  live.deviceCheckPassed = true;
  checks()[0].props.onPassed();
  screen.render();
  assert.equal(onward().props.disabled, false);
  await screen.press("Turn on the camera");
  assert.ok(framing());
});

test("a device check that ran out is asked for here, and nothing is lost", async () => {
  const { calls, screen, live } = settingUp({
    offer: { agreements: AGREED }, pay: [refused("interview_device_check_required")],
  });
  live.deviceCheckPassed = true;
  await screen.press("Pay ₹499 to continue");
  live.deviceCheckPassed = false;
  screen.render();
  assert.equal(screen.find((node) => node.type === "InterviewDeviceCheck").length, 1);
  assert.deepEqual(calls.went, []);
});

const SCORE = "I understand this session won’t change my Bharatpath Score.";

test("the score box is ticked once, and after that it is only said", async () => {
  const first = settingUp({ offer: { requiresAcknowledgement: true, agreements: AGREED } });
  await first.screen.press("I am ready");
  assert.equal(first.box("I agree"), undefined, "what was agreed to before is not asked");
  await first.screen.press("Pay ₹499 to continue");
  assert.deepEqual([first.calls.checkout, first.calls.kept], [[], []]);
  await first.tick(SCORE);
  await first.screen.press("Pay ₹499 to continue");
  assert.deepEqual(first.calls.kept, [{ kind: "SCORE_NOTICE", version: "score-1" }]);
  assert.equal(first.calls.checkout[0].acknowledge_no_score_increase, true);

  const again = settingUp({ offer: { requiresAcknowledgement: true, agreements: { ...AGREED, SCORE_NOTICE: "score-1" } } });
  assert.match(again.screen.text(), /This session won’t change your Bharatpath Score\./);
  await again.screen.press("Pay ₹499 to continue");
  assert.equal(again.calls.checkout[0].acknowledge_no_score_increase, true);
});

test("a score that stops counting after the page opened is said before any payment", async () => {
  const { calls, screen, box } = settingUp({
    offer: { agreements: AGREED }, pay: [refused("interview_no_score_increase_unacknowledged")],
  });
  await screen.press("Pay ₹499 to continue");
  assert.equal(calls.checkout[0].acknowledge_no_score_increase, false, "never claimed on their behalf");
  assert.equal(box(SCORE).props.on, false);
});

test("the picture stays up while the interview opens", async () => {
  const { screen, framing, toFrame } = settingUp({ offer: { videoSessionsAvailable: 1 } });
  await toFrame();
  framing().props.onAction();
  await screen.settle();
  assert.ok(framing(), "not the terms again for a moment");
});

// ---- the language (2026-12-25) -------------------------------------------------

test("a video interview starts in the language chosen in the room", async () => {
  const { calls, screen, framing, toFrame } = settingUp({ offer: { videoSessionsAvailable: 1, language: "hi" } });
  const picker = () => screen.find((node) => node.type === "LanguagePicker")[0];
  assert.equal(picker().props.value, "hi", "their last choice is selected first");
  picker().props.onChange("hi-Latn");
  await screen.settle();
  assert.equal(picker().props.value, "hi-Latn");
  await toFrame();
  framing().props.onAction();
  await screen.settle();
  assert.deepEqual(calls.started, [{ scope: "scope", choice: { mode: "VIDEO", consent_version: "terms-9", language: "hi-Latn" } }]);
});

test("an audio interview has the same choice", async () => {
  const { calls, screen, cards } = choosing({ sessionsAvailable: 1, language: "en" });
  const picker = () => screen.find((node) => node.type === "LanguagePicker")[0];
  assert.equal(picker(), undefined, "asked once a format is chosen");
  cards()[0].props.onChange("AUDIO");
  await screen.settle();
  await acceptPrivacy(screen);
  picker().props.onChange("hi");
  await screen.settle();
  await screen.press("Start interview");
  assert.deepEqual(calls.started, [{ scope: "scope", choice: { mode: "AUDIO", language: "hi" } }]);
});

test("a choice left alone is still said, and a video purchase used for audio keeps it", async () => {
  const { calls, screen, cards } = choosing({ onSale: false, video: null, videoSessionsAvailable: 1, language: "hi" });
  cards()[0].props.onChange("AUDIO");
  await screen.settle();
  await acceptPrivacy(screen);
  await screen.press("Start interview");
  assert.deepEqual(calls.started, [{ scope: "scope", choice: { mode: "AUDIO", use_video_purchase: true, language: "hi" } }]);
});

test("a server that does not know about languages is not asked for one", async () => {
  const { calls, screen, framing, toFrame } = settingUp({ offer: { videoSessionsAvailable: 1 } });
  assert.equal(screen.find((node) => node.type === "LanguagePicker").length, 0);
  await toFrame();
  framing().props.onAction();
  await screen.settle();
  assert.deepEqual(calls.started[0].choice, { mode: "VIDEO", consent_version: "terms-9" });
});

test("the language is one small dropdown of three", () => {
  const languages = load(`${FEATURE}languages.ts`);
  const picked = [];
  const drawn = (busy) => stage(`${FEATURE}language-picker.tsx`, "LanguagePicker",
    { value: "hi", busy, onChange: (code) => picked.push(code) },
    { "./languages": languages, "@/components/ui/dropdown": { Dropdown: "Dropdown" } });
  const screen = drawn(false);
  const lists = screen.find((node) => node.type === "Dropdown");
  assert.equal(lists.length, 1);
  assert.equal(screen.find((node) => node.type === "input").length, 0, "no cards to choose from");
  const { value, options, disabled, ariaLabel, onChange } = lists[0].props;
  assert.equal(value, "hi");
  assert.deepEqual([...options].map((one) => [one.value, one.label]), [["en", "English"], ["hi", "Hindi"], ["hi-Latn", "Hinglish"]]);
  assert.equal(disabled, false);
  assert.equal(ariaLabel, "Interview language, Hindi", "a screen reader hears what is chosen");
  assert.ok(screen.text().includes(languages.LANGUAGE_HEADING) && screen.text().includes(languages.LANGUAGE_NOTE));
  onChange("hi-Latn");
  assert.deepEqual(picked, ["hi-Latn"]);
  assert.equal(drawn(true).find((node) => node.type === "Dropdown")[0].props.disabled, true);
});

test("video payment is confirmed before preview, and starting is a separate choice", async () => {
  const { calls, shown, screen, live, framing, toFrame } = settingUp();
  await toFrame();
  assert.equal(framing(), undefined);
  assert.deepEqual(calls.checkout, [{ scope: "scope", acknowledge_no_score_increase: false, mode: "VIDEO", consent_version: "terms-9" }]);
  const sheet = () => screen.find((node) => node.type === "SimulatedPaymentDialog")[0];
  assert.equal(sheet().props.amountMinor, 49900);
  assert.deepEqual(calls.started, []);

  live.videoSessionsAvailable = 1;
  await sheet().props.onComplete();
  sheet().props.onClose();
  await screen.settle();
  assert.equal(framing(), undefined);
  await screen.press("Turn on the camera");
  assert.equal(framing().props.action, "Start interview");
  framing().props.onAction();
  await screen.settle();
  assert.deepEqual(calls.started, [{ scope: "scope", choice: { mode: "VIDEO", consent_version: "terms-9" } }]);
  assert.deepEqual(calls.went, ["/student/interview/s1"]);
  // A browser allows it only inside the press itself, so nothing is waited for first.
  assert.deepEqual(shown, ["full screen after 0 starts"]);
});

test("closing the payment sheet unpaid starts nothing", async () => {
  const { calls, screen, framing, toFrame } = settingUp();
  await toFrame();
  screen.find((node) => node.type === "SimulatedPaymentDialog")[0].props.onClose();
  await screen.settle();
  assert.deepEqual([calls.started, calls.went], [[], []]);
  assert.equal(framing(), undefined);
});

test("new terms mean agreeing again, and the payment is not lost", async () => {
  const { calls, shown, screen, framing, toFrame, box } = settingUp({
    offer: { videoSessionsAvailable: 1 }, start: [refused("interview_video_consent_required")],
  });
  await toFrame();
  assert.equal(framing().props.action, "Start interview");
  framing().props.onAction();
  await screen.settle();
  assert.equal(framing(), undefined);
  assert.ok(TERMS.confirmations.every((line) => box(line).props.on === false));
  assert.deepEqual([calls.checkout, calls.went], [[], []]);
  assert.equal(shown.at(-1), "given back", "an interview that did not start does not keep the screen");
});

// The client, 2026-12-24.
test("students are told they are recorded, never of photos, and are not offered audio on the way", async () => {
  const { screen, framing, toFrame } = settingUp({ offer: { videoSessionsAvailable: 1 } });
  const seen = [screen.text()];
  await screen.press("I am ready");
  seen.push(screen.text());
  const layout = screen.find((node) => node.type === "SetupLayout")[0];
  const header = stage(`${FEATURE}setup-layout.tsx`, "SetupLayout", layout.props, {});
  assert.equal(header.find((node) => node.props["aria-current"] === "step").length, 1);
  await header.find((node) => node.props["aria-label"] === "Go back")[0].props.onClick();
  await screen.settle();
  await toFrame();
  const page = framing().type(framing().props);
  seen.push(textOf(page));
  assert.match(seen[0], /You are recorded while you answer/);
  assert.match(seen[2], /Preview checks stay on your device/);
  assert.doesNotMatch(seen.join("\n"), /photo|audio|leave something out/i);
  assert.equal(page.props.onUseAudio, undefined);
  page.props.onBack();
  await screen.settle();
  assert.match(screen.text(), /What you are agreeing to/, "a camera that fails leads back");
});

test("nobody reaches these steps when video is not offered", () => {
  assert.deepEqual(settingUp({ offer: { video: null } }).calls.went, ["/student/interview"]);
  assert.deepEqual(settingUp({ offer: { openSessionId: "open" } }).calls.went, ["/student/interview"]);
});

// ---- the interview -----------------------------------------------------------

const node = (type, props) => ({ type, props: props ?? {} });
function interviewing({ camera = {}, interview = {}, fullScreen = {}, view = {} } = {}) {
  const log = [];
  const screen = stage(`${FEATURE}video-interview.tsx`, "VideoInterview", {
    interview: {
      id: "s1", current: { index: 0, prompt: "Tell me about your work.", answer_seconds: 120 }, recording: false,
      clip: { url: "blob:a", durationMs: 9000 }, busy: false, error: "", total: 6, storedCount: 0, allStored: false, elapsed: 0,
      send: async (stored) => { log.push("answer sent"); log.stored = stored; },
      retake: () => log.push("retake"),
      leaving: { asked: false, ask: () => log.push("asked about leaving"), stay() {}, go() {} }, ...interview,
    },
    camera: { photo_interval_seconds: 5, max_photos: 24, max_photo_bytes: 409600 },
    photos: { tips: async () => [] }, onCameraOff: () => log.push("camera off"),
  }, {
    "next/navigation": { useRouter: () => ({ push: (path) => log.push(path) }) },
    "./use-camera": { useCamera: () => ({ state: "on", video: null, ...camera }) },
    "./use-full-screen": { useFullScreen: () => ({ needed: false, entered: true, enter: async () => log.push("full screen"), ...fullScreen }) },
    "./use-live-camera": {
      useLiveTipsSwitch: () => [true, () => {}],
      useLiveCamera: (_, settings) => {
        log.settings = settings;
        return {
          view: { camera: "on", checks: [], problems: [], ...view }, tip: null,
          handOver: async () => { log.push("photos taken over"); return { photos: PHOTOS, cameraOffSeconds: 3 }; },
          discard: () => log.push("photos dropped"),
        };
      },
    },
    "./full-screen-notice": load(`${FEATURE}full-screen-notice.tsx`, { "react/jsx-runtime": { jsx: node, jsxs: node, Fragment: "fragment" } }),
    "./use-interview-recording": { clock: String },
    "./send-photos": { sendAnswerPhotos: async (_, id, index, photos, seconds) => { log.push(`photos sent ${id} ${index} ${photos.length} ${seconds}`); } },
  });
  return { log, screen };
}

test("the answer is stored before any photo is touched", async () => {
  const { log, screen } = interviewing();
  await screen.press("Save answer");
  assert.deepEqual([...log], ["answer sent"], "an answer that was not stored sends no photo");
  log.stored(0);
  await screen.settle();
  assert.deepEqual([...log], ["answer sent", "photos taken over", "photos sent s1 0 4 3"]);
});

test("recording again drops the photos of the first try", async () => {
  const { log, screen } = interviewing();
  await screen.press("Record again");
  assert.deepEqual([...log], ["photos dropped", "retake"]);
});

test("photos are taken only while an answer is being recorded, as often as the server says", () => {
  assert.equal(interviewing().log.settings.running, "look", "between answers it only looks");
  assert.equal(interviewing({ camera: { state: "lost" } }).log.settings.running, null);
  const { settings } = interviewing({ interview: { recording: true, clip: null } }).log;
  assert.deepEqual([settings.running, settings.everyMs, settings.maxPhotos], ["answer", 5000, 24]);
  assert.equal(typeof settings.reviewTips, "function");
});

test("a camera that fails still leaves the answer in hand to be saved", () => {
  const { screen } = interviewing({ camera: { state: "lost" } });
  assert.equal(screen.find((node) => node.type === "CameraStage")[0].props.keepOpen, true);
  assert.ok(screen.text().includes("Save answer"));
});

// The client, 2026-12-24.
test("the camera cannot be turned off, and the student sees a recording, not photos", () => {
  const { log, screen } = interviewing({ interview: { recording: true, clip: null } });
  assert.match(screen.text(), /Recording/);
  assert.doesNotMatch(screen.text(), /photo/i);
  const named = screen.find((node) => node.props.onClick || node.props.onConfirm)
    .map((node) => `${node.props["aria-label"] ?? ""} ${node.props.title ?? ""} ${textOf(node)}`).join("\n");
  assert.doesNotMatch(named, /camera/i);

  // A camera that fails is the one way to audio, and what it saw goes with it.
  screen.find((node) => node.type === "CameraStage")[0].props.onUseAudio();
  assert.deepEqual([...log], ["photos dropped", "camera off"]);
});

// 2026-12-24: a student who had left the picture between two answers kept four ticks.
test("somebody who leaves between answers is noticed, and an answer starts nothing afresh", () => {
  const loops = [];
  const video = { current: null };
  const options = { running: "look", everyMs: 5000, maxPhotos: 24, maxBytes: 1, sessionId: "s1", tipsOn: true };
  const hook = stage(`${FEATURE}use-live-camera.ts`, "useLiveCamera", null, {
    "./camera-checks": load(`${FEATURE}camera-checks.ts`),
    "./face-finder": { readyFaceFinder: async () => {} },
    "./live-photo": { lookThrough: () => "looked", takeLivePicture: () => "kept" },
    "./photo-loop": { createPhotoLoop: (made) => {
      const loop = { ...made, log: [], start: (keep) => loop.log.push(keep), stop: () => loop.log.push("stopped"), discard() {}, wentAway() {} };
      loops.push(loop);
      return loop;
    } },
  }, { document: { addEventListener() {}, removeEventListener() {}, hidden: false }, setInterval() {}, clearInterval() {} }, (use) => () => use(video, options));
  const [keeping, looking] = loops;
  assert.deepEqual([keeping.take(), looking.take(), looking.everyMs], ["kept", "looked", 1000]);
  assert.deepEqual([keeping.log, looking.log], [[], [false]], "nothing is kept between answers");

  const sees = (faces) => { looking.onReading({ picture: "ok", faces, light: { picture: 130, face: 130 }, facingDown: null }); hook.render(); };
  const states = () => Object.fromEntries(hook.tree.view.checks.map((check) => [check.code, check.state]));
  const there = [{ x: 0.3, y: 0.3, width: 0.4, height: 0.25, yaw: 0, roll: 0, eyesAway: false }];
  for (let i = 0; i < 4; i++) sees(there);
  assert.deepEqual(states(), { IN_FRAME: "ok", FACING: "ok", LIGHT: "ok", ALONE: "ok" });
  sees([]);
  assert.ok(!Object.values(states()).includes("ok"), "one look later, no tick is left");
  sees([]);
  assert.equal(states().IN_FRAME, "fix");

  options.running = "answer";
  hook.render();
  assert.deepEqual([keeping.log, looking.log], [[true], [false]], "the looking goes on through it");
  options.running = null;
  hook.render();
  assert.equal(looking.log.at(-1), "stopped");
  assert.ok(Object.values(states()).every((state) => state === "waiting"), "nobody looking, nothing claimed");
});

// The client, 2026-12-25: a tip every minute or two, and what the review saw as well.
test("tips keep coming through an interview: what is wrong now, what was seen before, then coaching", async () => {
  const checks = load(`${FEATURE}camera-checks.ts`);
  const clock = { now: 1_000_000, every: [], after: [] };
  let reviewed = [{ code: "SLOUCHING", text: "You were slouching earlier." }];
  let asked = 0;
  let looking;
  const video = { current: null };
  const options = {
    running: "answer", everyMs: 5000, maxPhotos: 24, maxBytes: 1, sessionId: "tips", tipsOn: true,
    reviewTips: async () => { asked++; if (!reviewed) throw new Error("offline"); return reviewed; },
  };
  const hook = stage(`${FEATURE}use-live-camera.ts`, "useLiveCamera", null, {
    "./camera-checks": checks,
    "./face-finder": { readyFaceFinder: async () => {} },
    "./live-photo": {},
    "./photo-loop": { createPhotoLoop: (made) => { looking = made; return { start() {}, stop() {}, discard() {}, wentAway() {} }; } },
  }, {
    document: { addEventListener() {}, removeEventListener() {}, hidden: false }, Date: { now: () => clock.now },
    setTimeout: (run, ms) => clock.after.push({ run, ms }), clearTimeout() {},
    setInterval: (run, ms) => clock.every.push({ run, ms }), clearInterval() {},
  }, (use) => () => use(video, options));
  await hook.settle();
  assert.equal(asked, 1, "asked as the answer starts");
  assert.deepEqual(clock.every.map((one) => one.ms), [30_000], "and every half a minute of it");

  const there = { x: 0.3, y: 0.3, width: 0.4, height: 0.25, yaw: 0, roll: 0, eyesAway: false };
  const seconds = (n, faces) => {
    const heard = [];
    for (let i = 0; i < n; i++) {
      clock.now += 1000;
      looking.onReading({ picture: "ok", faces, light: { picture: 130, face: 130 }, facingDown: null });
      hook.render();
      if (hook.tree.tip && hook.tree.tip.code !== heard.at(-1)) heard.push(hook.tree.tip.code);
    }
    return heard;
  };
  assert.deepEqual(seconds(5, [{ ...there, width: 0.7, x: 0.15 }]), ["FRAMING_CLOSE"]);
  assert.equal(hook.tree.tip.text, checks.TIP_TEXT.FRAMING_CLOSE);
  seconds(1, [there]);
  assert.ok(hook.tree.tip, "one good look may be a slip of the finder");
  assert.deepEqual(seconds(1, [there]), [], "put right, so it goes");
  assert.deepEqual(seconds(70, [there]), ["SLOUCHING"]);
  assert.equal(hook.tree.tip.text, "You were slouching earlier.");
  reviewed = null;
  clock.every[0].run();
  await hook.settle();
  assert.deepEqual(seconds(100, [there]).slice(-1), [checks.COACHING[0].code], "a lost connection costs nothing");
});

test("nobody who turned tips off is asked about", async () => {
  let asked = 0;
  const video = { current: null };
  const hook = stage(`${FEATURE}use-live-camera.ts`, "useLiveCamera", null, {
    "./camera-checks": load(`${FEATURE}camera-checks.ts`),
    "./face-finder": { readyFaceFinder: async () => {} },
    "./photo-loop": { createPhotoLoop: () => ({ start() {}, stop() {}, discard() {}, wentAway() {} }) },
  }, { document: { addEventListener() {}, removeEventListener() {} }, setInterval() {}, clearInterval() {} },
  (use) => () => use(video, { running: "answer", everyMs: 5000, maxPhotos: 24, maxBytes: 1, sessionId: "off", tipsOn: false, reviewTips: async () => { asked++; return []; } }));
  await hook.settle();
  assert.equal(asked, 0);
});

// ---- full screen -------------------------------------------------------------

/** The question's voice, with a browser that could speak and must not. */
function questionVoice({ audio = {}, ...props } = {}) {
  const log = [];
  const answers = { data: undefined, isFetching: false, ...audio, refetch: async () => { log.push("asked again"); } };
  const screen = stage(`${FEATURE}question-audio.tsx`, "QuestionAudio",
    { sessionId: "s1", index: 2, audioOffered: true, autoPlay: true, ...props },
    { "@/store/student/learning.api": { useGetInterviewQuestionAudioQuery: () => answers } },
    { window: { speechSynthesis: { cancel() {}, speak: () => log.push("the browser spoke") } },
      SpeechSynthesisUtterance: class {} });
  return { answers, log, screen };
}

test("only the interviewer's own voice asks a question, never the browser's", async () => {
  for (const glass of [false, true]) {
    const { answers, log, screen } = questionVoice({ glass });
    assert.deepEqual(log, [], "nothing else speaks when the voice is missing");
    // The button is drawn by a part of its own on the glass.
    const again = () => screen.find((node) => node.props.onClick || node.props.onPress)[0];
    assert.match(textOf(again()) || again().props.label, /^Hear the question$/);
    (again().props.onClick ?? again().props.onPress)();
    await screen.settle();
    assert.deepEqual(log, ["asked again"]);
    answers.data = { url: "https://voice.example/2", mime: "audio/mpeg" };
    screen.render();
    assert.equal(screen.find((node) => node.props.src === "https://voice.example/2").length, 1);
    assert.deepEqual(log, ["asked again"]);
  }
  assert.equal(questionVoice({ audioOffered: false }).screen.tree, null);
  assert.doesNotMatch(read(`${FEATURE}question-audio.tsx`), /speechSynthesis|SpeechSynthesisUtterance/);
});

test("before full screen the question is neither shown nor read aloud", async () => {
  const { log, screen } = interviewing({ fullScreen: { needed: true, entered: false }, interview: { clip: null } });
  assert.equal(screen.find((node) => node.type === "QuestionAudio").length, 0);
  assert.doesNotMatch(screen.text(), /Tell me about your work/);
  const notice = () => screen.find((node) => "onEnter" in node.props)[0];
  const words = textOf(notice().type(notice().props));
  assert.match(words, /This interview runs in full screen/);
  assert.match(words, /Go full screen/);
  notice().props.onEnter();
  assert.deepEqual([...log], ["full screen"]);
});

test("leaving full screen is warned about, and costs no answer", async () => {
  const { log, screen } = interviewing({ fullScreen: { needed: true }, interview: { recording: true, clip: null } });
  const notice = screen.find((node) => "onEnter" in node.props)[0];
  const words = textOf(notice.type(notice.props));
  assert.match(words, /You left full screen/);
  assert.match(words, /Your answer is still being recorded/);
  assert.match(words, /Back to full screen/);
  const behind = screen.find((node) => "inert" in node.props)[0];
  assert.equal(behind.props.inert, true, "the interview stays where it was, out of reach");
  assert.equal(log.settings.running, "answer");
  assert.deepEqual([...log], []);

  notice.props.onLeave();
  assert.deepEqual([...log], ["asked about leaving"]);
  assert.equal(screen.find((node) => node.type === "LeaveInterviewDialog").length, 1);
});

// ---- leaving (2026-12-25) ------------------------------------------------------

/** The guard on a page with a link, a Back button and a browser that must not ask. */
function guarding(active = true, options = undefined, folder = FEATURE) {
  const heard = { document: {}, window: {}, navigation: {} };
  const log = [];
  const listens = (name) => ({
    addEventListener: (type, run) => { heard[name][type] = run; },
    removeEventListener: (type) => { delete heard[name][type]; },
  });
  class Element {
    constructor(link) { this.link = link; }
    closest() { return this.link; }
  }
  const window = {
    ...listens("window"),
    location: { origin: "https://site.test", href: "https://site.test/student/interview/s1", assign: (href) => log.push(`left the site for ${href}`) },
    navigation: { ...listens("navigation"), traverseTo: (key) => { log.push(`went back to ${key}`); heard.navigation.navigate(travel(key)); } },
    confirm() { throw new Error("the browser's own pop-up"); },
  };
  const event = (more) => ({ held: false, preventDefault() { this.held = true; }, stopPropagation() {}, ...more });
  const travel = (key) => (log.last = event({ navigationType: "traverse", cancelable: true, destination: { key } }));
  const hook = stage(`${folder}use-leave-guard.ts`, "useLeaveGuard", null,
    { "next/navigation": { useRouter: () => ({ push: (path) => log.push(`opened ${path}`) }) } },
    { window, document: listens("document"), Element }, (use) => () => use(active, options));
  return {
    heard, log, hook,
    async click(href, more = {}) {
      const press = event({ target: new Element({ href, target: "", ...more.link }), ...more });
      heard.document.click?.(press);
      await hook.settle();
      return press.held;
    },
    async back(key, more = {}) {
      const press = Object.assign(travel(key), more);
      heard.navigation.navigate(press);
      await hook.settle();
      return press.held;
    },
  };
}

test("a link pressed during an interview waits for an answer in our own dialog", async () => {
  const { click, hook, log } = guarding();
  assert.equal(await click("https://site.test/student/jobs?page=2"), true, "held");
  assert.equal(hook.tree.asked, true);
  assert.deepEqual([...log], []);
  hook.tree.stay();
  await hook.settle();
  assert.equal(hook.tree.asked, false);
  assert.deepEqual([...log], [], "staying goes nowhere");

  await click("https://site.test/student/jobs?page=2");
  hook.tree.go();
  await hook.settle();
  assert.deepEqual([...log], ["opened /student/jobs?page=2"], "leaving goes where they were going");
  assert.equal(hook.tree.asked, false);
});

test("the Back button is asked about once, then goes back", async () => {
  const { back, hook, log } = guarding();
  assert.equal(await back("home"), true);
  assert.equal(hook.tree.asked, true);
  hook.tree.go();
  await hook.settle();
  assert.deepEqual([...log], ["went back to home"]);
  assert.equal(log.last.held, false, "the second time it is let through");
  assert.equal(hook.tree.asked, false);
  assert.equal(await back("home"), true, "and the next one is asked about again");
  assert.equal(await back("home", { cancelable: false }), false, "one the browser will not hold is left alone");
});

test("asked with nowhere in mind, leaving goes to the interview page", async () => {
  const { hook, log } = guarding();
  hook.tree.ask();
  await hook.settle();
  assert.equal(hook.tree.asked, true);
  hook.tree.go();
  assert.deepEqual([...log], ["opened /student/interview"]);
});

test("closing the tab still warns, but not after they have chosen to leave the site", async () => {
  const { click, heard, hook, log } = guarding();
  const closing = () => { const event = { held: false, preventDefault() { this.held = true; } }; heard.window.beforeunload(event); return event.held; };
  assert.equal(closing(), true);
  await click("https://elsewhere.test/");
  hook.tree.go();
  assert.deepEqual([...log], ["left the site for https://elsewhere.test/"]);
  assert.equal(closing(), false);
});

test("a link that leaves this page open, and a finished interview, are not asked about", async () => {
  const { click, hook } = guarding();
  assert.equal(await click("https://site.test/a", { ctrlKey: true }), false);
  assert.equal(await click("https://site.test/a", { link: { target: "_blank" } }), false);
  assert.equal(await click("https://site.test/student/interview/s1"), false);
  assert.equal(hook.tree.asked, false);
  assert.deepEqual(plain(guarding(false).heard), { document: {}, window: {}, navigation: {} });
});

test("a form that only closes is told when they choose to leave, and goes nowhere", async () => {
  const { click, hook, log } = guarding(true, { onLeave: () => log.push("let go of what was typed") }, "hooks/");
  hook.tree.ask();
  await hook.settle();
  assert.equal(hook.tree.asked, true);
  hook.tree.stay();
  await hook.settle();
  assert.deepEqual([...log], [], "staying keeps it");
  hook.tree.ask();
  await hook.settle();
  hook.tree.go();
  await hook.settle();
  assert.deepEqual([...log], ["let go of what was typed"]);
  assert.equal(hook.tree.asked, false);

  await click("https://site.test/student/jobs");
  hook.tree.go();
  assert.deepEqual([...log].slice(1), ["let go of what was typed", "opened /student/jobs"], "a link still goes on");
});

test("a place on this page and a file to download are not leaving it", async () => {
  const { click } = guarding(true, {}, "hooks/");
  assert.equal(await click("https://site.test/student/interview/s1#answers"), false);
  assert.equal(await click("https://site.test/resume.pdf", { link: { download: "resume.pdf" } }), false);
});

test("the dialog says what is lost only when something is", () => {
  const done = [];
  const drawn = (more) => stage(`${FEATURE}leave-interview-dialog.tsx`, "LeaveInterviewDialog", {
    interview: { recording: false, clip: null, busy: false, leaving: { asked: true, stay: () => done.push("stay"), go: () => done.push("go") }, ...more },
  }).find((one) => one.type === "ConfirmModal")[0].props;
  const calm = drawn({});
  assert.deepEqual([calm.open, calm.variant, calm.title, calm.confirmLabel, calm.cancelLabel], [true, "student", "Leave this interview?", "Leave", "Stay"]);
  assert.doesNotMatch(calm.description, /lost/);
  assert.match(calm.description, /come back/);
  for (const inHand of [{ recording: true }, { clip: {} }, { busy: true }]) assert.match(drawn(inHand).description, /not saved.*lost/);
  calm.onClose();
  calm.onConfirm();
  assert.deepEqual(done, ["stay", "go"]);
});

test("no interview screen uses the browser's own pop-up, and both show ours", () => {
  for (const file of fs.readdirSync(new URL(FEATURE, root))) {
    assert.doesNotMatch(read(FEATURE + file), /window\.(confirm|alert|prompt)\(/, file);
  }
  for (const page of ["app/(portal)/student/interview/[sessionId]/page.tsx", `${FEATURE}video-interview.tsx`]) {
    assert.match(read(page), /<LeaveInterviewDialog interview=\{interview\} \/>/, page);
  }
});

function fullScreen({ offered = true, refuse = false } = {}) {
  const page = {
    fullscreenElement: null, fullscreenEnabled: offered, listeners: [],
    addEventListener() {}, removeEventListener() {},
    documentElement: { requestFullscreen: async () => { if (refuse) throw new TypeError("not granted"); page.fullscreenElement = {}; } },
    exitFullscreen: async () => { page.fullscreenElement = null; },
  };
  const hook = stage(`${FEATURE}use-full-screen.ts`, "useFullScreen", null, {}, { document: page });
  return { page, hook, now: () => { hook.render(); return { needed: hook.tree.needed, entered: hook.tree.entered }; } };
}

test("full screen is asked for, noticed when left, and given back at the end", async () => {
  const { page, hook, now } = fullScreen();
  assert.deepEqual(now(), { needed: true, entered: false });
  await hook.tree.enter();
  assert.deepEqual(now(), { needed: false, entered: true });
  page.fullscreenElement = null;
  assert.deepEqual(now(), { needed: true, entered: true });
  await hook.tree.enter();
  hook.leave();
  assert.equal(page.fullscreenElement, null);
});

test("a browser with no full screen, or that says no, still gives the interview", async () => {
  assert.equal(fullScreen({ offered: false }).now().needed, false);
  const { hook, now } = fullScreen({ refuse: true });
  assert.equal(now().needed, true);
  await hook.tree.enter();
  assert.equal(now().needed, false);
});

test("BharatPath is at the top left of every camera screen", async () => {
  const first = (node) => (node?.type === "GlassBrand" ? node : all(node, (one) => /^Glass(Brand|Chip|Panel)$/.test(one.type))[0]);
  assert.equal(first(interviewing().screen.tree)?.type, "GlassBrand");
  const { framing, toFrame } = settingUp({ offer: { videoSessionsAvailable: 1 } });
  await toFrame();
  assert.equal(first(framing().type(framing().props))?.type, "GlassBrand");
  assert.match(read(`${FEATURE}camera-stage.tsx`), /<GlassBrand \/>/, "and while the camera is not on");
});

// The client, 2026-12-25: "the colour of Bharat in Bharatpath is not correct".
test("the name on a camera screen is in its own colours: Bharat in navy, on white", () => {
  const wordmark = load("components/common/brand-wordmark.tsx", { "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) } });
  const brand = stage(`${FEATURE}glass.tsx`, "GlassBrand", {}, {
    "lucide-react": { LoaderCircle: "svg" }, "@/components/common/brand-icon": { BrandIcon: "BrandIcon" },
    "@/components/common/brand-wordmark": wordmark,
  });
  const [name] = all(brand.tree, (node) => node.type === wordmark.BrandWordmark);
  assert.equal(name.type(name.props).props.style.color, "#05255C");
  assert.match(brand.tree.props.className, /\bbg-white\b/);
});

// The client, 2026-12-25: two minutes a question, from the server. Practice on the report has its own timer.
test("no mock interview screen promises more than two minutes", () => {
  const practice = read("app/(portal)/student/interview/[sessionId]/feedback/practice.tsx");
  assert.match(practice, /up to two minutes/);
  assert.match(practice, /120_000\)/);
  for (const page of ["video-setup.tsx", "video-interview.tsx", "use-interview-recording.ts"]) {
    assert.doesNotMatch(read(`${FEATURE}${page}`), /(3|three) minutes|\b180\b/, page);
  }
});

test("the set-up screen says how often tips come: every minute or two, not one an answer", () => {
  const screen = fs.readFileSync(new URL("../features/student/interview/video-setup.tsx", import.meta.url), "utf8");
  assert.match(screen, /A short tip every minute or two while you answer\./);
  assert.doesNotMatch(screen, /One tip per answer/);
});
