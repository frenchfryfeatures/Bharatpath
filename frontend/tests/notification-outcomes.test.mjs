import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);

// Render actual components with a controlled API and no network or Next router.
function component(path, mocks) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  const exports = {};
  runInNewContext(outputText, { exports, require: (id) => mocks[id] ?? require(id) });
  return exports;
}

const controls = {
  "./analytics/ui": { CARD: "card" },
  "./communication-controls": component("features/admin/communication-controls.tsx", { "./analytics/ui": { CARD: "card" } }),
  "@/components/ui/select-dropdown": {
    SelectDropdown: ({ options }) => React.createElement("div", null, options.map((o) => o.label).join(", ")),
  },
};

test("admin dashboard separates tap conversion, experimental activity and blocked email", () => {
  const results = {
    routes: [
      {
        source: "Morning",
        destination: "JOBS",
        language: "hi",
        taps: 4,
        converted: 1,
        repeats: 2,
        withdrawals: 1,
      },
    ],
    cohorts: [
      { arm: "treatment", accounts: 20, acted: 5 },
      { arm: "holdout", accounts: 10, acted: 2 },
    ],
    mail: { configured: true, permanent: 3, complaints: 1, debit_failures: 0, debit_blocked: 2 },
  };
  const api = {
    useCampaignsQuery: () => ({ currentData: [] }),
    useCampaignActionMutation: () => [() => {}, {}],
    useOutcomesQuery: (days) => {
      assert.equal(days, 28);
      return { currentData: results };
    },
  };
  const { default: Communications, Outcomes } = component("features/admin/communications.tsx", {
    ...controls,
    "./automation-library": { AutomationLibrary: () => null },
    "./shared/layout": component("features/admin/shared/layout.tsx", {
      "next/navigation": {},
      "@/components/layout/header-context": {},
      "@/config/navigation": {},
    }),
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
    "@/components/layout/header-context": { usePageHeader: () => {} },
    "./shared/use-staff": { useMayAct: () => false },
    "@/lib/api/error-message": {},
    "@/store/api/base-api": { baseApi: { injectEndpoints: () => api } },
  });
  const history = renderToStaticMarkup(React.createElement(Communications));
  assert.match(history, /No notifications yet/);
  assert.match(history, /Reports/);
  assert.doesNotMatch(history, /Marketing conversions|Compose notification|Newer|Older/);
  const html = renderToStaticMarkup(React.createElement(Outcomes));
  for (const label of [
    "Hindi",
    "25.0%",
    "5.00 percentage points",
    "2 blocked pre-debit",
    "3 permanent bounces",
    "Opt-outs",
  ])
    assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Compose notification/);
});

test("a wide table scrolls sideways instead of splitting its words", () => {
  // Every page lets a long word break anywhere, which squeezes a table with
  // many columns down to a few letters each.
  const page = readFileSync(
    new URL("../features/admin/communications.tsx", import.meta.url),
    "utf8",
  );
  const tables = page.match(/<table className="[^"]*"/g);
  assert.equal(tables.length, 2);
  for (const table of tables) assert.match(table, /whitespace-nowrap/);
});

const templateSeed = JSON.parse(
  readFileSync(new URL("../../backend/alembic/assets/push_v1.json", import.meta.url), "utf8"),
);
function automationUI(permissions, enabled = true) {
  const items = Object.entries(templateSeed).map(([code, r]) => ({
    code,
    revision: 1,
    trigger: r.trigger,
    ...r.copies.en,
    accepted: 17,
    taps: 8,
    converted: 3,
  }));
  const api = {
    useAutomationListQuery: () => ({ currentData: { items, enabled } }),
    useAutomationDetailQuery: () => ({}),
    useChangeAutomationMutation: () => [() => {}, {}],
  };
  return component("features/admin/automation-library.tsx", {
    ...controls,
    "./shared/use-staff": { useMayAct: (key) => permissions.includes(key) },
    "@/store/api/base-api": { baseApi: { injectEndpoints: () => api } },
    "@/lib/api/error-message": component("lib/api/error-message.ts", {
      "@/lib/format/labels": {},
      "./errors": { ApiError: Error },
    }),
  });
}
test("All seeded templates appear in the paginated automation library", () => {
  const { AutomationLibrary } = automationUI([], false);
  const html = renderToStaticMarkup(React.createElement(AutomationLibrary, {}));
  for (const value of [
    "240 templates",
    "1–12 of 240",
    "Marketing is disabled",
    "new-jobs-01",
    "Accepted",
    "Converted",
    "Taps",
  ])
    assert.ok(html.includes(value), value);
});
test("Editor exposes nine translations, test, revision and independent review controls by permission", () => {
  const code = "new-jobs-01",
    live = templateSeed[code];
  const render = (permissions, patch = {}) => {
    const { AutomationEditor } = automationUI(permissions);
    return renderToStaticMarkup(
      React.createElement(AutomationEditor, {
        item: { code, revision: 1, live, versions: [{ revision: 1, config: live }], ...patch },
        destinations: { fresh: "JOB" },
      }),
    );
  };
  const view = render([]);
  assert.doesNotMatch(
    view,
    /Save draft|Pause automation|Approve draft|Test live copy|Duplicate template/,
  );
  const author = render(["communications.compose", "communications.approve"], {
    mine: true,
    draft: live,
  });
  for (const value of [
    "English",
    "Bengali",
    "Telugu",
    "Tamil",
    "Hindi",
    "Gujarati",
    "Marathi",
    "Kannada",
    "Punjabi",
    "Sample role",
    "Sample company",
    "Save draft",
    "Load into editor",
    "Test draft",
    "Duplicate template",
    "Discard draft",
    "23:00",
  ])
    assert.ok(author.includes(value), value);
  assert.doesNotMatch(author, /Approve draft/);
  assert.match(render(["communications.approve"], { draft: live }), /Approve draft/);
  assert.match(
    render(["communications.send"], { draft: live, reviewer: "staff" }),
    /Publish revision/,
  );
  assert.match(render(["communications.send"], { paused: true }), /Resume automation/);
});
