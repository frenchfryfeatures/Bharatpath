// The floating assistant must never sit on a button. On a phone it covered
// "Apply" on every job and "Continue" on the annual plan, so a tap in the
// middle of either opened the chat instead (launch test, flag 38).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { component } from "./support/component.mjs";

const root = new URL("../", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");

test("the end of every student page can be scrolled clear of the assistant", () => {
  const page = component("features/student/shell/student-page.tsx", {});
  const { className } = page.exports.StudentPage({ children: null }).props;
  assert.match(className, /(^|\s)pb-24(\s|$)/); // 96px; the assistant and its gap are 82
  assert.match(className, /has-\[\[data-pinned-bar\]\]:pb-4/); // a pinned bar is the end of its page
});

test("a pinned bar says how tall it is, and stops when it goes", () => {
  const style = new Map();
  let resized;
  let watching = 0;
  const hook = component("components/assistant/pinned-bar.ts", {}, {
    document: { documentElement: { style: { setProperty: (name, value) => style.set(name, value), removeProperty: (name) => style.delete(name) } } },
    ResizeObserver: class { constructor(run) { resized = run; } observe() { watching++; resized(); } disconnect() { watching--; } },
  });
  const bar = { offsetHeight: 84 };
  let stop;
  hook.render(() => { const ref = hook.exports.usePinnedBar(); ref.current = bar; return ref; }, (cleanup) => { stop = cleanup; });
  assert.equal(style.get("--pinned-bar"), "84px");
  bar.offsetHeight = 128; // the sentence under Apply took two lines
  resized();
  assert.equal(style.get("--pinned-bar"), "128px");
  stop();
  assert.equal(style.has("--pinned-bar"), false);
  assert.equal(watching, 0);
});

test("the assistant rests above that bar", () => {
  assert.match(read("app/globals.css"), /\.bp-assistant-launcher\s*\{[^}]*bottom:\s*calc\(var\(--pinned-bar\)/);
});

test("no page pins a bar the assistant does not know about", () => {
  const BEFORE_SIGN_IN = ["computing-step.tsx", "primitives.tsx"]; // no assistant there; not used
  const unknown = [];
  const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return walk(file);
    if (!entry.name.endsWith(".tsx") || BEFORE_SIGN_IN.includes(entry.name)) return;
    for (const [tag] of fs.readFileSync(file, "utf8").matchAll(/<(?:div|footer|section|nav)\b[^>]*\b(?:sticky|fixed)\b[^>]*\bbottom-0\b[^>]*>/g)) {
      if (!/data-pinned-bar|data-sticky-cta/.test(tag)) unknown.push(entry.name);
    }
  });
  ["features/student", "app/(portal)/student"].forEach((folder) => walk(new URL(folder, root).pathname.replace(/^\/([A-Za-z]:)/, "$1").replaceAll("%20", " ")));
  assert.deepEqual(unknown, []);
});

test("the end of the resume builder clears it too", () => {
  // The builder fills the screen and scrolls by itself, outside StudentPage.
  const builder = read("features/student/onboarding/components/resume-builder-step.tsx");
  const [, area] = builder.match(/ref=\{editorScrollRef\} className=\{`([^`]*)`/);
  assert.match(area, /\bpb-24\b/);
});
