// The mock interview's payment step on the web (2026-12-18): a one-line
// checkbox, a reason when it stops payment, a Proceed button pinned to the
// bottom of a narrow screen, the price in the banner and payment in a popup.
// Layout at real widths is checked by eye; this checks what is drawn and said.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { component } from "./support/component.mjs";

const offerAtCap = {
  requiresAcknowledgement: true,
  deviceCheckPassed: true,
  deviceCheckValidUntil: "2999-01-01T00:00:00Z",
  sessionsAvailable: 0,
  openSessionId: null,
  onSale: true,
  priceMinor: 19900,
  currency: "INR",
  agreements: {},
};

async function openPage({ offer = offerAtCap, checkout } = {}) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const calls = { checkout: [], kept: [], focused: 0 };
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: initial };
      return [slots[i].value, (next) => { slots[i].value = typeof next === "function" ? next(slots[i].value) : next; }];
    },
    useRef(initial) { const i = cursor++; return (slots[i] ??= { current: initial }); },
    useEffect(fn) { const i = cursor++; if (!slots[i]) { slots[i] = true; effects.push(fn); } },
  };
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const query = (data) => () => ({ data, isLoading: false, isError: false, refetch() {} });
  const modules = {
    react,
    "@/features/student/interview/privacy": { allowInterviewEntry() {}, AGREEMENT_WORDS: { AUDIO_PRIVACY: "privacy-1", VIDEO_PRIVACY: "privacy-2", SCORE_NOTICE: "score-1" } },
    "@/features/student/interview/use-agreements": { useAgree: () => [async (kind) => { calls.kept.push(kind); }, false] },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/features/student/addons/interview-device-probes": { interviewDeviceScope: () => "scope" },
    "@/lib/api/error-message": component("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } }).exports,
    "@/lib/format/money": component("lib/format/money.ts", {}).exports,
    "@/store/student": { useGetInterviewOfferQuery: query(offer) },
    "@/store/student/learning.api": {
      useCheckoutInterviewMutation: () => [
        (body) => {
          calls.checkout.push(body);
          return { unwrap: async () => (checkout ? checkout() : { payment_id: "p1", redirect_url: null }) };
        },
        { isLoading: false },
      ],
      useCompleteInterviewMutation: () => [() => {}, {}],
      useFinishInterviewEarlyMutation: () => [() => {}, {}],
      useStartInterviewMutation: () => [() => ({ unwrap: async () => ({ id: "s1" }) }), { isLoading: false }],
      useGetInterviewHistoryQuery: query([]),
      useGetInterviewRecordingsQuery: query([]),
      useGetInterviewReportQuery: query(undefined),
    },
  };
  const source = fs.readFileSync(new URL("../app/(portal)/student/interview/page.tsx", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => modules[name]
      ?? new Proxy({}, { get: (_, property) => property === "__esModule" ? true : String(property) }),
    setTimeout: (fn, ms) => { if (!ms) fn(); return 1; },
    clearTimeout() {},
    URL,
    Intl,
  });

  const page = {
    calls,
    tree: null,
    render() { cursor = 0; page.tree = exports.default(); return page.tree; },
    async settle() { for (let i = 0; i < 12; i++) await Promise.resolve(); page.render(); },
  };
  page.render();
  effects.forEach((run) => run());
  effects = [];
  page.render();
  const picker = all(page.tree, (node) => node.type === "ModeCards")[0];
  picker.props.onChange("AUDIO");
  page.render();
  const privacy = all(page.tree, (node) => node.type === "PrivacyStep")[0];
  await privacy?.props.onContinue();
  page.render();
  const box = checkbox(page);
  if (box?.props.ref) box.props.ref.current = { focus: () => { calls.focused++; }, scrollIntoView() {} };
  return page;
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
const payButtons = (page) => all(page.tree, (node) => node.type === "button" && textOf(node).includes("Proceed"));
const checkbox = (page) => all(page.tree, (node) => node.type === "input" && node.props.type === "checkbox")[0];
const pinned = (page) => all(page.tree, (node) => "data-sticky-cta" in node.props)[0];
const press = async (page, node) => { node.props.onClick(); await page.settle(); };
const tick = async (page, checked) => { checkbox(page).props.onChange({ target: { checked } }); await page.settle(); };

test("an unticked box leaves the button pressable, and pressing it says why", async () => {
  const page = await openPage();
  assert.ok(payButtons(page).length > 0);
  assert.ok(payButtons(page).every((node) => !node.props.disabled), "a greyed button explains nothing");
  assert.ok(!textOf(page.tree).includes("Tick this box"), "no error before anyone has tried");

  await press(page, payButtons(page)[0]);
  assert.equal(page.calls.checkout.length, 0, "no money without the tick");
  assert.ok(textOf(page.tree).includes("Tick this box to proceed."));
  assert.equal(checkbox(page).props["aria-invalid"], true);
  const described = all(page.tree, (node) => node.props.id === checkbox(page).props["aria-describedby"])[0];
  assert.ok(textOf(described).includes("Tick this box"), "a screen reader hears the same reason");
  assert.equal(page.calls.focused, 1, "and the box is brought into view");

  await tick(page, true);
  assert.ok(!textOf(page.tree).includes("Tick this box"), "ticking clears it");
  assert.ok(!page.calls.kept.includes("SCORE_NOTICE"), "ticking alone is not going ahead");
  await press(page, payButtons(page)[0]);
  assert.deepEqual(page.calls.checkout.map((body) => body.acknowledge_no_score_increase), [true]);
  assert.ok(page.calls.kept.includes("SCORE_NOTICE"));
});

test("a box ticked for an earlier session is said, not asked again", async () => {
  const page = await openPage({ offer: { ...offerAtCap, agreements: { AUDIO_PRIVACY: "privacy-1", SCORE_NOTICE: "score-1" } } });
  assert.equal(checkbox(page), undefined);
  assert.ok(textOf(page.tree).includes("This session won’t change your Bharatpath Score."));
  await press(page, payButtons(page)[0]);
  assert.deepEqual(page.calls.checkout.map((body) => body.acknowledge_no_score_increase), [true]);
  assert.deepEqual(page.calls.kept, []);
});

test("a narrow screen has the button pinned to the bottom", async () => {
  const page = await openPage();
  const bar = pinned(page);
  assert.ok(bar, "there is a pinned bar");
  assert.match(bar.props.className, /\bsticky\b.*\bbottom-0\b/);
  assert.match(bar.props.className, /\blg:hidden\b/, "a wide screen keeps the side panel");
  assert.ok(textOf(bar).includes("Proceed"));
});

test("the checkbox is one sentence", async () => {
  const page = await openPage();
  const label = all(page.tree, (node) => node.type === "label")[0];
  assert.equal(textOf(label), "I understand this session won’t change my Bharatpath Score.");
});

test("the price is one line in the banner, and there is no checkout box", async () => {
  const page = await openPage();
  assert.ok(textOf(page.tree).includes("₹199 per practice session"));
  assert.ok(!textOf(page.tree).includes("Session checkout"));
  assert.equal(textOf(page.tree).split("₹199").length - 1, 1, "the price is said once");
  assert.ok(!textOf((await openPage({ offer: { ...offerAtCap, priceMinor: null } })).tree).includes("per practice session"));
});

test("Proceed shows the payment in a popup from the bottom", async () => {
  const page = await openPage({
    offer: { ...offerAtCap, requiresAcknowledgement: false },
    checkout: () => ({ payment_id: "p1", amount_minor: 19900, currency: "INR", redirect_url: "https://stub-payments.invalid/p1" }),
  });
  await press(page, payButtons(page)[0]);
  const popup = all(page.tree, (node) => node.type === "SimulatedPaymentDialog")[0];
  assert.ok(popup, "the popup is open");
  assert.equal(popup.props.title, "Single practice session");
  assert.equal(popup.props.placement, "bottom");
  assert.ok(textOf(popup.props.checkoutContent).includes("Inclusive of applicable taxes"));
});

test("a checkout the server refuses is shown beside the pinned button too", async () => {
  const page = await openPage({
    offer: { ...offerAtCap, requiresAcknowledgement: false },
    checkout: () => { throw { data: { code: "payments_unavailable" } }; },
  });
  await press(page, payButtons(page)[0]);
  assert.equal(all(pinned(page), (node) => node.type === "StudentErrorState").length, 1);
});

test("a device not yet checked still says so beside the pinned button", async () => {
  const page = await openPage({ offer: { ...offerAtCap, deviceCheckPassed: false, deviceCheckValidUntil: null } });
  assert.ok(payButtons(page).every((node) => node.props.disabled));
  assert.ok(textOf(pinned(page)).includes("Complete the device check to enable payment."));
});

test("a candidate with a session already bought has no payment bar", async () => {
  const page = await openPage({ offer: { ...offerAtCap, sessionsAvailable: 1 } });
  assert.equal(pinned(page), undefined);
});
