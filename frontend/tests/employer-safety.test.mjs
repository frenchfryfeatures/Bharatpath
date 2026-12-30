// Blocking an employer hides the student's applications to it as well, so the
// question says so and the application page, which has gone, is left.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

function safety({ change = async () => {} } = {}) {
  const told = [];
  const page = component("features/student/support/employer-safety.tsx", {
    "@/store/student/support.api": {
      useLazyEmployerBlocksQuery: () => [() => ({ unwrap: async () => [] }), { currentData: [], isFetching: false }],
      useChangeEmployerBlockMutation: () => [(asked) => ({ unwrap: () => change(asked) }), { isLoading: false }],
    },
    "@/lib/feedback/success-feedback": { showSuccessFeedback: (text) => told.push(text) },
  });
  const draw = () => drawn(page.render(() => page.exports.EmployerSafety({ jobId: "job-1", name: "Acme", onChange: (blocked) => told.push(blocked) })));
  const press = async (label) => {
    nodes(draw()).find((node) => node.type === "button" && words(node).trim() === label).props.onClick();
    await tick();
  };
  return { told, draw, press };
}

test("blocking says the applications go too, and where to undo it", async () => {
  const page = safety();
  await page.press("Block employer");
  const text = words(page.draw());
  assert.match(text, /your applications/);
  assert.match(text, /unblock it in Support/);
  assert.doesNotMatch(text, /stay on your board/);
  await page.press("Block");
  assert.deepEqual(page.told, ["Employer blocked. Unblock it any time in Support.", true]);
});

test("a block that failed says so where the student is", async () => {
  const page = safety({ change: async () => { throw new Error("offline"); } });
  await page.press("Block employer");
  await page.press("Block");
  assert.deepEqual(page.told, []);
  assert.match(words(page.draw()), /Could not update this employer/);
});

test("both apps ask the same question", () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const said = (source) => [...source.matchAll(/["'](This hides [^"']+|Messages, invitations[^"']+|Employer (?:un)?blocked[^"']*)["']/g)].map((match) => match[1]).sort();
  const web = said(read("../features/student/support/employer-safety.tsx"));
  assert.equal(web.length, 4);
  assert.deepEqual(said(read("../../mobile-app/components/support/EmployerSafety.tsx")), web);
});
