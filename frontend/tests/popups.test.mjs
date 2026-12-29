// What opens over a page moves in, and out again before it goes (2026-12-29).
// The movement itself is checked in a browser; this checks when things come,
// go and can be pressed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { all, button, drawer, named, textOf } from "./draw.mjs";

const HOOKS = ["@/hooks/use-presence", "@/hooks/use-popup-focus"];

/** A component on a page with a clock and a keyboard the test holds. */
function popup(file, { modules = {}, globals = {} } = {}) {
  const timers = new Map();
  const keys = new Set();
  let id = 0;
  class HTMLElement { isConnected = true; focus() { document.activeElement = this; } contains(other) { return other === this; } }
  const document = {
    body: {}, activeElement: null,
    addEventListener: (type, run) => type === "keydown" && keys.add(run),
    removeEventListener: (type, run) => keys.delete(run),
  };
  const page = drawer(file, {
    modules: { "react-dom": { createPortal: (node) => node }, "@/hooks/use-scroll-lock": { useScrollLock() {} }, ...modules },
    real: HOOKS,
    globals: {
      document, HTMLElement, window: { innerHeight: 800, innerWidth: 1200, addEventListener() {}, removeEventListener() {} },
      setTimeout: (run, ms) => { timers.set(++id, { run, ms }); return id; }, clearTimeout: (each) => timers.delete(each),
      requestAnimationFrame: () => 1, cancelAnimationFrame() {}, ...globals,
    },
  });
  return {
    page, document, HTMLElement,
    waits: () => [...timers.values()].map(({ ms }) => ms),
    /** The clock runs out, and the page is drawn again. */
    pass() { const due = [...timers.values()]; timers.clear(); due.forEach(({ run }) => run()); return page.again(); },
    key(key) { [...keys].forEach((run) => run({ key })); },
  };
}

test("a popup is kept for its way out, and one opened again on that way is not closed", () => {
  const { page, waits, pass } = popup("../hooks/use-presence.ts");
  const now = () => ({ ...page.tree });
  page.draw("usePresence", false);
  assert.deepEqual(now(), { mounted: false, state: "closing" });
  page.again(true);
  assert.deepEqual(now(), { mounted: true, state: "open" });
  page.again(false);
  assert.deepEqual(now(), { mounted: true, state: "closing" });
  assert.deepEqual(waits(), [230]);
  page.again(true);
  assert.deepEqual(waits(), [], "the clock is stopped");
  pass();
  assert.deepEqual(now(), { mounted: true, state: "open" });
  page.again(false);
  pass();
  assert.deepEqual(now(), { mounted: false, state: "closing" });
});

function panel(more = {}) {
  const log = { close: 0, closed: 0 };
  const held = popup("../components/ui/slide-panel.tsx");
  const props = { open: true, label: "Filters", onClose: () => { log.close++; }, onClosed: () => { log.closed++; }, children: "Bengaluru", ...more };
  held.page.draw("SlidePanel", props);
  return {
    ...held, log,
    set: (next) => held.page.again({ ...props, ...next }),
    dialog: () => all(held.page.tree, (node) => node.props.role === "dialog")[0],
    scrim: () => all(held.page.tree, (node) => "data-popup-scrim" in node.props)[0],
  };
}

test("a panel says its name, and Escape or a press outside closes it", () => {
  const { dialog, scrim, key, log } = panel();
  assert.equal(dialog().props["aria-label"], "Filters");
  assert.equal(dialog().props["aria-modal"], "true");
  key("Escape");
  scrim().props.onClick();
  assert.equal(log.close, 2);
});

test("a panel on its way out keeps its words, cannot be used and says once that it has gone", () => {
  const { page, set, pass, key, log } = panel();
  set({ open: false, children: null });
  assert.equal(textOf(page.tree), "Bengaluru");
  assert.equal(page.tree.props.inert, true);
  assert.equal(page.tree.props["data-state"], "closing");
  key("Escape");
  assert.deepEqual(log, { close: 0, closed: 0 });
  pass();
  assert.equal(page.tree, null);
  assert.equal(log.closed, 1);
  set({ open: false, onClosed: () => { log.closed++; } });
  assert.equal(log.closed, 1);
});

test("a panel that is saving is not closed by a stray press", () => {
  const { scrim, key, log } = panel({ busy: true });
  key("Escape");
  scrim().props.onClick();
  assert.equal(log.close, 0);
});

test("the keyboard goes into a popup, and back to the button that opened it", () => {
  const { page, document, HTMLElement } = popup("../hooks/use-popup-focus.ts");
  const opener = new HTMLElement();
  const box = new HTMLElement();
  const ref = { current: box };
  document.activeElement = opener;
  page.exports.both = (open) => page.exports.usePopupFocus(open, ref);
  page.draw("both", true);
  assert.equal(document.activeElement, box);
  page.again(false);
  assert.equal(document.activeElement, opener);
  page.again(true);
  const elsewhere = new HTMLElement();
  document.activeElement = elsewhere;
  page.again(false);
  assert.equal(document.activeElement, elsewhere, "somebody sent elsewhere is left there");
});

test("a window closes on Escape and outside, and keeps its words until it has gone", () => {
  const { page, key, pass } = popup("../components/ui/modal.tsx");
  let closed = 0;
  const props = { open: true, title: "Change password", onClose: () => { closed++; }, children: "New password" };
  page.draw("Modal", props);
  key("Escape");
  const backdrop = {};
  page.tree.props.onMouseDown({ target: backdrop, currentTarget: backdrop });
  page.tree.props.onMouseDown({ target: {}, currentTarget: backdrop });
  assert.equal(closed, 2);
  page.again({ ...props, open: false, title: "", children: null });
  assert.match(textOf(page.tree), /Change password.*New password/);
  assert.equal(page.tree.props.inert, true);
  key("Escape");
  assert.equal(closed, 2);
  pass();
  assert.equal(page.tree, null);
  page.again({ ...props, title: "Another" });
  assert.match(textOf(page.tree), /Another/);
});

test("a window drawn only while it is needed still opens at once", () => {
  const { page } = popup("../components/ui/modal.tsx");
  page.draw("Modal", { open: true, title: "Scan to join BharatPath", onClose() {}, children: null });
  assert.match(textOf(page.tree), /Scan to join/);
  assert.equal(page.tree.props["data-state"], "open");
});

for (const variant of ["student", "default"]) {
  test(`a question on its way out cannot be answered a second time (${variant})`, () => {
    const { page, pass } = popup("../components/ui/confirm-modal.tsx");
    const done = [];
    const props = { open: true, variant, title: "Withdraw?", description: "It cannot be undone.", confirmLabel: "Withdraw", onConfirm: () => done.push("yes"), onClose: () => done.push("close") };
    page.draw("ConfirmModal", props);
    button(page.tree, "Withdraw").props.onClick();
    assert.deepEqual(done, ["yes"]);
    page.again({ ...props, open: false, title: "" });
    assert.match(textOf(page.tree), /Withdraw\?/);
    if (page.tree.props.inert !== true) button(page.tree, "Withdraw").props.onClick();
    assert.deepEqual(done, ["yes"]);
    pass();
    assert.equal(page.tree, null);
  });
}

test("a question says once that it has gone, and not before", () => {
  const { page, pass } = popup("../components/ui/confirm-modal.tsx");
  const done = [];
  const props = { open: true, title: "Remove?", description: "", onConfirm() {}, onClose() {}, onClosed: () => done.push("gone") };
  page.draw("ConfirmModal", props);
  page.again({ ...props, open: false });
  assert.deepEqual(done, []);
  pass();
  page.again();
  assert.deepEqual(done, ["gone"]);
});

test("closing a question with two answers chooses neither", () => {
  const done = [];
  const choice = popup("../components/ui/choice-dialog.tsx").page.draw("ChoiceDialog", {
    open: true, title: "Your resume is the file you uploaded", description: "Should we make a new resume?",
    first: { label: "Make a new resume", onPress: () => done.push("new") }, second: { label: "Keep my file", onPress: () => done.push("keep") }, onClose: () => done.push("closed"),
  });
  const { page } = popup("../components/ui/confirm-modal.tsx");
  page.draw("ConfirmModal", named(choice, "ConfirmModal")[0]?.props ?? choice.props);
  button(page.tree, "Make a new resume").props.onClick();
  button(page.tree, "Keep my file").props.onClick();
  all(page.tree, (node) => node.props["aria-label"] === "Close confirmation dialog")[0].props.onClick();
  page.tree.props.onCancel({ preventDefault() {} });
  assert.deepEqual(done, ["new", "keep", "closed", "closed"]);
});

for (const [file, name, modules] of [
  ["dropdown", "Dropdown", { "@/lib/hooks/use-floating-panel": { useFloatingPanel: () => ({ top: 40, visibility: "visible" }) } }],
  ["app-select", "AppSelect", {}],
]) {
  test(`a menu closes at once for the keyboard, and nothing can be chosen as it fades (${name})`, () => {
    const { page, waits, pass } = popup(`../components/ui/${file}.tsx`, { modules: { ...modules, "./option-styles": { optionPanel: "", optionRow: () => "" } } });
    const chosen = [];
    page.draw(name, { value: "a", options: [{ value: "a", label: "Newest" }, { value: "b", label: "Oldest" }], onChange: (value) => chosen.push(value) });
    const trigger = () => all(page.tree, (node) => node.props["aria-haspopup"] === "listbox")[0];
    const menu = () => all(page.tree, (node) => node.props.role === "listbox")[0];
    assert.equal(menu(), undefined);
    trigger().props.onClick({ currentTarget: { closest: () => null, getBoundingClientRect: () => ({ top: 10 }) } });
    page.again();
    assert.equal(trigger().props["aria-expanded"], true);
    assert.equal(menu().props["data-side"], "bottom");
    const option = () => all(menu(), (node) => node.props.role === "option")[1];
    option().props.onClick();
    page.again();
    assert.equal(trigger().props["aria-expanded"], false);
    assert.equal(menu().props.inert, true, "it can still be seen, and not pressed");
    assert.deepEqual(chosen, ["b"]);
    assert.deepEqual(waits(), [100]);
    pass();
    assert.equal(menu(), undefined);
  });
}
