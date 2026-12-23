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

function markup() {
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
    "@/store/student/learning.api": {
      useGetInterviewReportQuery: () => ({ data: REPORT, isLoading: false, isError: false, refetch() {} }),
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
