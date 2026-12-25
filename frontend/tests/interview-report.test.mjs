// The candidate's interview report: what the page says around the model's text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const jsx = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");

const folder = new URL("../app/(portal)/student/interview/[sessionId]/feedback/", import.meta.url);

function load(file, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, folder), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require: (name) => {
      if (!(name in modules)) throw new Error(`no stub for ${name}`);
      return modules[name];
    },
  });
  return exports;
}

let polled = false;

const REPORT = {
  session_id: "s",
  status: "READY",
  failure_reason: null,
  evaluated_at: null,
  report_version: "report-2",
  dimensions: [{ code: "CLARITY", label: "Being followed", level: "DEVELOPING", what_good_looks_like: "Easy to follow." }],
  strengths: [],
  focus_areas: [],
  questions: [{
    index: 0, code: "S1Q1", prompt: "Tell me about a project.", spoken: true, comment: "Clear.",
    looking_for: "A strong answer should explain your part.", transcript: "I built it.", levels: {},
  }],
  coaching: {
    summary: "Good start.", strengths: [], priorities: [], practice_plan: ["One", "Two", "Three"],
    dimensions: { CLARITY: { observation: "Shorter sentences in Q1.", question_codes: ["S1Q1"] } },
    answers: [{
      question_code: "S1Q1", evidence: null, strength: null, gap: null, interviewer_perspective: "Fine.",
      next_step: "Add a result.", improved_answer: "I built it.", follow_up: "What changed?", star: null,
      role_skills: [{ name: "performance tuning", level: "DEVELOPING", reasoning: "Partly shown." }],
    }],
  },
};

function markup(extra = {}) {
  const page = load("page.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: (props) => React.createElement("a", props) },
    "next/navigation": { useParams: () => ({ sessionId: "s" }), useRouter: () => ({ push() {} }) },
    "lucide-react": new Proxy({}, { get: (_, name) => () => React.createElement("i", { "data-icon": String(name) }) }),
    "@/features/student/components": { StudentErrorState: () => null },
    "@/components/common/loading": { Skeleton: () => null },
    "@/lib/api/error-message": { givesWay: () => false },
    "@/features/student/shell": { StudentPage: ({ children }) => children },
    "./practice": { Practice: () => null },
    "./on-camera": load("on-camera.tsx", {
      "react/jsx-runtime": jsx,
      "lucide-react": { LoaderCircle: () => null },
    }),
    "@/store/student/learning.api": {
      useGetInterviewReportQuery: (_id, options) => {
        polled = options.pollingInterval > 0;
        return ({ data: { ...REPORT, ...extra }, isLoading: false, isError: false, refetch() {} });
      },
    },
  });
  return renderToStaticMarkup(React.createElement(page.default)).replace(/<!-- -->/g, "");
}

const render = () => markup().replace(/<[^>]+>/g, "|");

test("the guidance under a question does not say 'a strong answer' twice", () => {
  const text = render().replace(/\|+/g, " ").replace(/\s+/g, " ");
  assert.match(text, /What we looked for: A strong answer should explain your part\./);
  assert.doesNotMatch(text, /A strong answer includes/);
});

test("a skill heading starts with a capital", () => {
  assert.match(render(), /\|Performance tuning/);
});

test("the tick sits beside the title, not on a row of its own", () => {
  assert.match(
    markup(),
    /<div class="flex[^"]*items-center[^"]*"><span[^>]*><i data-icon="Check"><\/i><\/span><h1[^>]*>Your practice feedback<\/h1><\/div>/,
  );
});

// --- A video interview's report (2026-12-23) --------------------------------
const CAMERA = {
  status: "READY", photos_reviewed: 104, top_fix: "Turn around to face the window.",
  areas: [
    { code: "SETTING", label: "Light and background", level: "FOCUS_AREA", issues: [{
      code: "LIGHT_BEHIND", seen: "There was a bright light behind you in Q1 and Q3.", why: "You are only an outline.",
      fix: "Turn around to face the window.", question_indexes: [0, 2], example: null,
    }] },
    { code: "EYE_CONTACT", label: "Looking at the camera", level: null, issues: [] },
  ],
  noticed: [{ code: "ANOTHER_PERSON", text: "Another person appeared in Q2.", question_indexes: [1] }],
};

test("an audio interview's report says nothing about a camera", () => {
  assert.doesNotMatch(markup(), /On camera/);
  assert.doesNotMatch(markup({ on_camera: null }), /On camera/);
});

test("a video interview's report says what was seen, why it matters and what to do", () => {
  const text = markup({ on_camera: CAMERA });
  for (const words of ["Change this first", "bright light behind you in Q1 and Q3", "You are only an outline.",
    "Turn around to face the window.", "Not seen clearly enough to say.", "Another person appeared in Q2.", "The camera recording has been deleted."]) {
    assert.ok(text.includes(words), words);
  }
});

// The client, 2026-12-24.
test("no part of it mentions photos", () => {
  for (const status of ["READY", "PENDING", "NOT_ENOUGH", "FAILED", "REMOVED"]) {
    assert.doesNotMatch(markup({ on_camera: { ...CAMERA, status } }), /photo/i, status);
  }
});

test("the page keeps asking while the photos are being reviewed, and only then", () => {
  markup({ on_camera: { ...CAMERA, status: "PENDING" } });
  assert.equal(polled, true);
  markup({ on_camera: CAMERA });
  assert.equal(polled, false);
});
