// The student website's shared controls: the filter panel, the tabs, the switch,
// the chips and the one form box (2026-12-29).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import { all, button, drawer, named } from "./draw.mjs";
import { html, lines, loader } from "./support/html.mjs";

const load = loader({
  "@/components/ui/slide-panel": { SlidePanel: ({ children }) => children },
  "@/components/common/brand-wordmark": {}, "@/components/common/brand-icon": {},
});
const filters = load("features/student/components/filter-panel.tsx");
const { fieldClass, selectFieldClass, PillButton, Field } = load("features/student/onboarding/components/ui.tsx");
const classes = (markup, tag) => markup.match(new RegExp(`<${tag}[^>]*class="([^"]*)"`))[1].split(" ");

const panel = (more) => html(filters.FilterPanel, { open: true, onClose() {}, onReset() {}, onApply() {}, children: "body", ...more });

test("the filter panel says the same words everywhere", () => {
  assert.deepEqual(lines(panel({ subtitle: "12 jobs match" })), ["Filters", "12 jobs match", "body", "Reset", "Apply filters"]);
  assert.match(panel(), /aria-label="Close filters"/);
});

test("the line under the name keeps its room when it has nothing to say", () => {
  assert.match(panel({ subtitle: "" }), /<p aria-live="polite" class="[^"]*min-h-\[18px\][^"]*"><\/p>/);
  assert.doesNotMatch(panel(), /aria-live/);
});

test("the spinner stands beside the words and not in their row, and the button can still be pressed", () => {
  const applyOf = (markup) => markup.slice(markup.lastIndexOf("<button"));
  const busy = applyOf(panel({ busy: true, disabled: true }));
  assert.match(busy, /<svg[^>]*class="[^"]*\babsolute\b[^"]*animate-spin/);
  assert.doesNotMatch(busy, /<button[^>]*\sdisabled=/);
  const settled = applyOf(panel({ disabled: true }));
  assert.match(settled, /<button[^>]*\sdisabled=/);
  assert.deepEqual(classes(busy, "button"), classes(settled, "button"), "it does not change its look while it counts");
});

test("choosing a chip moves nothing beside it", () => {
  const chip = (chosen) => html(filters.FilterChip, { label: "Remote", chosen, onPress() {} });
  const size = (markup) => classes(markup, "button").filter((name) => !/^(border-\[#|bg-|text-\[#|hover:)/.test(name));
  assert.deepEqual(size(chip(true)), size(chip(false)));
  assert.ok(size(chip(false)).includes("border"));
  assert.doesNotMatch(chip(true), /<svg/);
  assert.match(chip(true), /aria-pressed="true"/);
});

test("pressing the chosen chip takes the choice back only where that is allowed", () => {
  const { page, said } = { page: drawer("../features/student/components/filter-panel.tsx"), said: [] };
  const options = [{ label: "Any date", value: null }, { label: "Last 7 days", value: 7 }];
  const props = { options, value: 7, onChange: (value) => said.push(value) };
  button(page.draw("FilterChips", props), "Last 7 days").props.onClick();
  button(page.draw("FilterChips", { ...props, clearable: true }), "Last 7 days").props.onClick();
  button(page.draw("FilterChips", { ...props, clearable: true }), "Any date").props.onClick();
  assert.deepEqual(said, [7, undefined, null]);
});

test("every form box is one slim box, and an iPhone does not zoom into it", () => {
  assert.match(fieldClass, /(^| )min-h-11 rounded-\[10px\] border-\[1\.5px\] /);
  assert.match(fieldClass, / px-3\.5 .*text-\[16px\] sm:text-\[15px\]/);
  for (const part of ["h-11", "rounded-[10px]", "border-[1.5px]", "px-3.5"]) assert.ok(selectFieldClass.split(" ").includes(`[&>button]:${part}`), part);
  for (const part of ["[&>button>span]:text-[16px]", "sm:[&>button>span]:text-[15px]"]) assert.ok(selectFieldClass.split(" ").includes(part), part);
  const waiting = html(Field, { id: "city", label: "City", loading: true, children: "box" });
  assert.match(waiting, /role="status"[^>]*min-h-11 animate-pulse rounded-\[10px\]/);
  assert.match(html(PillButton, { size: "compact", children: "Save" }), /min-h-12 py-3 /);
  assert.match(html(PillButton, { children: "Save" }), / py-4 /, "the buttons already drawn keep their size");
});

const TABS = [{ key: "job", label: "Job", count: 2 }, { key: "internship", label: "Internship", count: 0 }, { key: "project", label: "Project", needed: 1 }];

function tabs(props = {}) {
  const page = drawer("../components/ui/sliding-tabs.tsx", { globals: { ResizeObserver: class { observe() {} disconnect() {} } } });
  const said = [];
  page.draw("SlidingTabs", { label: "What to add", options: TABS, selected: "job", onChange: (key) => said.push(key), ...props });
  const focused = [];
  all(page.tree, (node) => node.props.role === "tab").forEach((tab) => tab.props.ref?.({ focus: () => focused.push(tab.props["aria-label"]) }));
  const key = (name) => named(page.tree, "div").find((node) => node.props.role === "tablist").props.onKeyDown({ key: name, preventDefault() {} });
  return { page, said, focused, key };
}

test("a screen reader hears which tab is chosen, and what is in or missing from each", () => {
  const drawn = all(tabs().page.tree, (node) => node.props.role === "tab").map(({ props }) => [props["aria-label"], props["aria-selected"], props.tabIndex]);
  assert.deepEqual(drawn, [["Job, 2 added", true, 0], ["Internship", false, -1], ["Project, 1 needed", false, -1]]);
});

test("the arrow keys go round the tabs, and the chosen one does nothing", () => {
  const { page, said, focused, key } = tabs();
  key("ArrowRight");
  key("ArrowLeft");
  key("End");
  key("Home");
  key("Tab");
  assert.deepEqual(said, ["internship", "project", "project"]);
  assert.deepEqual(focused, ["Internship", "Project, 1 needed", "Project, 1 needed"]);
  button(page.tree, "Job").props.onClick();
  assert.equal(said.length, 3);
  const saving = tabs({ disabled: true });
  saving.key("ArrowRight");
  assert.equal(saving.said.length, 0);
});

test("the switch is a real group of radio buttons, with none chosen until one is", () => {
  const { Segmented } = load("components/ui/segmented.tsx");
  const drawn = (value) => html(Segmented, { label: "Do you work here now?", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], value, onChange() {} });
  assert.match(drawn("no"), /role="radiogroup" aria-label="Do you work here now\?"/);
  assert.equal(drawn("no").match(/type="radio"/g).length, 2);
  assert.match(drawn("no"), /<input[^>]*checked=""[^>]*value="no"|<input[^>]*value="no"[^>]*checked=""/);
  assert.doesNotMatch(drawn(null), /checked=""/);
});

test("the chips name what is missing, count the rest, and are links only when given an address", () => {
  const { MissingChips } = load("features/student/components/missing-chips.tsx");
  const fields = [{ key: "annual_salary", label: "Annual salary" }, { key: "gender", label: "Gender" }, { key: "key_skills", label: "Key skills" }];
  const buttons = html(MissingChips, { fields, most: 2, onPick() {} });
  assert.deepEqual(lines(buttons), ["Annual salary", "Gender", "+1 more"]);
  assert.match(buttons, /<button type="button" aria-label="Add annual salary"/);
  const links = html(MissingChips, { fields, hrefFor: (key) => `/student/profile?field=${key}` });
  assert.match(links, /<a [^>]*href="\/student\/profile\?field=gender"/);
  assert.doesNotMatch(links, /more|<button/);
});

test("nothing takes longer to leave than the page waits for it", () => {
  const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const leaving = [...css.matchAll(/(\[data-popup[^{}]*data-state="closing"[^{}]*)\{([^}]*)\}/g)]
    .flatMap(([, who, rule]) => [...rule.matchAll(/transition-duration: (\d+)ms/g)].map(([, ms]) => [who.includes('"menu"') ? 100 : 230, Number(ms)]));
  assert.equal(leaving.length, 2);
  for (const [waits, takes] of leaving) assert.ok(takes <= waits, `${takes} ms of ${waits}`);
});
