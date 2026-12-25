// Audio and video interviews were one figure in the admin portal until 2026-12-25.
import assert from "node:assert/strict";
import test from "node:test";
import { drawer, named, textOf } from "./draw.mjs";

const window = { start: "2026-12-01", end: "2026-12-25" };
const audio = { kind: "AUDIO", purchased: 40, started: 38, completed: 30, evaluated: 29, evaluation_failed: 0, revenue_minor: 1_396_000 };
const video = { kind: "VIDEO", purchased: 12, started: 11, completed: 9, evaluated: 7, evaluation_failed: 2, revenue_minor: 598_800 };
const data = {
  window,
  interviews: { ...audio, by_kind: [audio, video] },
  employer_interviews: [
    { kind: "AUDIO", packages: 3, seats: 75, invited: 20, started: 14, submitted: 11, revenue_minor: 749_700 },
    { kind: "VIDEO", packages: 0, seats: 0, invited: 0, started: 0, submitted: 0, revenue_minor: 0 },
  ],
};
function cards(over = {}) {
  const files = [];
  const page = drawer("../features/admin/analytics/interview-cards.tsx", {
    modules: { "./csv": { downloadCsv: (...file) => files.push(file) } },
  });
  page.draw("InterviewCards", { data: { ...data, ...over } });
  return { page, files, titled: (title) => named(page.tree, "ChartCard").find((card) => card.props.title === title) };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test("audio and video practice interviews each have their own steps, money and failures", () => {
  const halves = named(cards().titled("Practice interviews"), "section");
  const said = halves.map(textOf);
  assert.equal(halves.length, 2);
  for (const [i, one] of [audio, video].entries()) {
    const [funnel] = named(halves[i], "Funnel");
    assert.deepEqual(plain(funnel.props.stages.map((stage) => [stage.label, stage.value])),
      [["Bought", one.purchased], ["Started", one.started], ["Completed", one.completed], ["Feedback", one.evaluated]]);
  }
  assert.match(said[0], /^Audio.*₹13,960/);
  assert.match(said[1], /^Video.*₹5,988/);
  assert.match(said[1], /Feedback failed for 2/);
  assert.doesNotMatch(said[0], /failed/i);
});

test("AI Interviews employers bought are shown by kind, a kind nobody bought included", () => {
  const { titled } = cards();
  const [table] = named(titled("AI Interviews bought by employers"), "FigureTable");
  assert.deepEqual(plain(table.props.rows.map((row) => Object.values(row))),
    [["Audio", "3", "75", "20", "14", "11", "₹7,497"], ["Video", "0", "0", "0", "0", "0", "₹0"]]);
});

test("both can be downloaded, as counts and nothing about anybody", () => {
  const { page, files } = cards();
  named(page.tree, "ChartCard").forEach((card) => card.props.action?.props.onClick());
  assert.deepEqual(plain(files.map(([name]) => name)),
    ["practice-interviews-2026-12-01-2026-12-25.csv", "employer-ai-interviews-2026-12-01-2026-12-25.csv"]);
  assert.deepEqual(plain(files[0][2]), [["Audio", 40, 38, 30, 29, 0, 13960], ["Video", 12, 11, 9, 7, 2, 5988]]);
});

test("a server that does not split them yet breaks nothing", () => {
  const { page } = cards({ interviews: audio, employer_interviews: undefined });
  assert.equal(named(page.tree, "Funnel").length, 0);
});
