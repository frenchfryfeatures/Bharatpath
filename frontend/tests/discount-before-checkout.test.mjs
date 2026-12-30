// A discount code is asked for before a checkout exists. The box used to live
// inside the pretend payment window only, so with a real gateway, or with
// payments switched off, no code could be used on the website (flag 16).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, tick, words } from "./support/component.mjs";

const PLAN = { code: "M3", period: "QUARTERLY", months: 3, price_minor: 90000, priceMinor: 90000, audience: "COLLEGE", currency: "INR" };
const HALF = { list_amount_minor: 90000, discount_minor: 45000, amount_minor: 45000 };
const FREE = { list_amount_minor: 90000, discount_minor: 90000, amount_minor: 0 };
const find = (tree, type) => nodes(tree).find((node) => node.type === type);
const button = (tree) => nodes(tree).filter((node) => ["Button", "PillButton"].includes(node.type) && node.props.onClick).at(-1);
const money = component("lib/format/money.ts", {}).exports;

// --- the shared dialog --------------------------------------------------------
function dialog(onCheckout = async () => {}) {
  const calls = [];
  const page = component("components/billing/checkout-dialog.tsx", {
    "@/lib/api/error-message": { getApiErrorMessage: (error, fallback) => error?.message ?? fallback },
    "@/lib/format/money": money,
  });
  const show = () => page.render(() => page.exports.CheckoutDialog({
    planCode: "M3", planName: "Quarterly plan", priceMinor: 90000, preview: async () => HALF, onClose() { calls.push("closed"); },
    onCheckout: async (code) => { calls.push(code ?? "no code"); await onCheckout(); },
  }));
  return { calls, show };
}

test("the code box is there before any checkout is made", () => {
  const { calls, show } = dialog();
  assert.equal(find(show(), "DiscountCodeField").props.planCode, "M3");
  assert.deepEqual(calls, []);
});

test("an applied code changes the price shown and goes with the checkout", async () => {
  const { calls, show } = dialog();
  assert.match(words(show()), /₹900/);
  find(show(), "DiscountCodeField").props.onChange("SAVE50", HALF);
  assert.match(words(button(show())), /₹450/);
  await button(show()).props.onClick();
  assert.deepEqual(calls, ["SAVE50"]);
});

test("a code that covers everything says there is nothing to pay", () => {
  const { show } = dialog();
  find(show(), "DiscountCodeField").props.onChange("PILOT", FREE);
  assert.match(words(button(show())), /nothing to pay/i);
});

test("a code typed but not applied is never quietly ignored", async () => {
  const { calls, show } = dialog();
  find(show(), "DiscountCodeField").props.onTyping("SAVE50");
  await button(show()).props.onClick();
  assert.deepEqual(calls, []);
  assert.match(JSON.stringify(show()), /press apply/i);
  find(show(), "DiscountCodeField").props.onTyping("");
  await button(show()).props.onClick();
  assert.deepEqual(calls, ["no code"]);
});

test("a refused checkout stays open and says why", async () => {
  const { calls, show } = dialog(async () => { throw new Error("Payments are not available yet."); });
  await button(show()).props.onClick();
  assert.match(JSON.stringify(show()), /Payments are not available yet/);
  assert.ok(!calls.includes("closed"));
});

test("the box reports what is typed until it is applied", async () => {
  const typed = [];
  const page = component("components/billing/discount-code-field.tsx", {});
  const show = () => page.render(() => page.exports.DiscountCodeField({
    planCode: "M3", preview: async () => HALF, onChange() {}, onTyping: (text) => typed.push(text),
  }));
  find(show(), "input").props.onChange({ target: { value: "save50" } });
  assert.equal(typed.at(-1), "save50");
  nodes(show()).find((node) => node.type === "button").props.onClick();
  await tick();
  assert.equal(typed.at(-1), "", "an applied code is no longer waiting");
});

// --- the four pages -----------------------------------------------------------
const mutation = (calls, result) => () => [(args) => { calls.push(args); return { unwrap: async () => result }; }, { isLoading: false, isError: false }];
const query = (data) => () => ({ data, isLoading: false, isError: false, refetch: () => ({ unwrap: async () => ({ has_access: true }) }) });
const STUB = { payment_id: "p1", paymentId: "p1", amount_minor: 45000, amountMinor: 45000, currency: "INR", status: "PENDING", redirect_url: "stub", redirectUrl: "stub" };
const shared = {
  "@/store/api/payment.api": { isCompleteWithoutPayment: () => false, isStubPaymentUrl: () => true },
  "@/features/student/subscription/plan-status": { planStatus: () => ({ label: "", access: "", open: false, ownPlan: false }), formatPlanDate: () => "", SEAT_NOTE: "" },
  "@/lib/api/error-message": { getApiErrorMessage: (error, fallback) => error?.message ?? fallback, givesWay: () => false },
  "@/lib/format/labels": { humanizeCode: (code) => code },
  "@/lib/format/money": money,
  "../use-student-access": { useStudentHasAccess: () => ({ subscription: { data: null }, hasAccess: false }) },
  "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: "EMPLOYER_OWNER" } }) },
  "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({ confirm: (ask) => ask.onConfirm(), dialog: null }) },
};
const pages = {
  "student subscription page": (calls) => ({
    file: "app/(portal)/student/subscription/page.tsx", name: "default",
    modules: { "@/store/student": {
      useGetCandidateSubscriptionQuery: query({ has_access: false }), useGetCandidatePlansQuery: query([PLAN]),
      usePreviewCandidateDiscountMutation: mutation([], HALF), useCheckoutCandidateSubscriptionMutation: mutation(calls, STUB),
      useCancelCandidateSubscriptionMutation: mutation([], {}),
    } },
  }),
  "employer settings": (calls) => ({
    file: "features/employer/settings/components/subscription-tab.tsx", name: "SubscriptionTab",
    modules: { "@/store/employer/billing": {
      useGetEmployerSubscriptionQuery: query({ has_access: false, state: "NONE" }), useGetEmployerPlansQuery: query([PLAN]),
      usePreviewEmployerDiscountMutation: mutation([], HALF), useCheckoutEmployerSubscriptionMutation: mutation(calls, STUB),
      useCancelEmployerSubscriptionMutation: mutation([], {}), useCreateEmployerMandateMutation: mutation([], {}),
    } },
  }),
  "college settings": (calls) => ({
    file: "features/college/settings/components/billing.tsx", name: "Billing",
    modules: {
      "@/store/college/billing/billing.api": { usePreviewCollegeDiscountMutation: mutation([], HALF) },
      "../hooks/use-settings": { useSettings: () => ({
        seats: null, subscription: null, plans: [PLAN], isLoadingBilling: false, refetchBilling: async () => {}, isCheckingOut: false,
        checkout: async (planCode, discountCode) => { calls.push({ planCode, discountCode }); return STUB; }, cancelSubscription() {}, isCancelling: false,
      }) },
    },
  }),
};
for (const [where, setup] of Object.entries(pages)) {
  test(`${where}: choosing a plan asks for a code first, then pays with it`, async () => {
    const calls = [];
    const { file, name, modules } = setup(calls);
    const page = component(file, { ...shared, ...modules });
    const show = () => page.render(() => page.exports[name]());
    const choose = nodes(show()).find((node) => node.props?.onSubscribe || (node.type === "button" && /choose|continue|extend/i.test(words(node))));
    (choose.props.onSubscribe ?? choose.props.onClick)();
    await tick();
    assert.deepEqual(calls, [], "nothing is created until the person confirms");
    const ask = find(show(), "CheckoutDialog");
    assert.ok(ask, "the plan, its price and the code box are shown");
    assert.equal(ask.props.planCode, "M3");
    assert.equal(ask.props.priceMinor, 90000);
    await ask.props.onCheckout("SAVE50");
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ planCode: "M3", discountCode: "SAVE50" }]);
    const after = show();
    assert.ok(find(after, "SimulatedPaymentDialog"));
    assert.ok(!find(after, "CheckoutDialog"));
  });
}

test("sign-up: the code is asked for on the plans page itself, before any payment", async () => {
  const calls = [];
  const priced = [];
  let waiting = false;
  const page = component("features/student/onboarding/components/plans-step.tsx", { ...shared,
    "next/navigation": { useRouter: () => ({ replace() {} }) },
    "@/components/billing/checkout-dialog": { APPLY_CODE_FIRST: "Press Apply first" },
    "../use-student-access": { useStudentHasAccess: () => ({ subscription: query({ has_access: false })(), hasAccess: false }) },
    "./plan-codes": { CodeRow: "CodeRow", PlanCodes: "PlanCodes", usePlanCodes: () => ({ held: () => waiting }) },
    "@/store/student/onboarding.api": { useFinishOnboardingMutation: mutation([], {}) },
    "@/store/student": {
      useGetStudentProfileQuery: query({ fullName: "Asha Rao" }),
      useGetCandidatePlansQuery: query([PLAN, { ...PLAN, code: "M1", months: 1, price_minor: 40000 }]),
      usePreviewCandidateDiscountMutation: () => [(args) => { priced.push(args.planCode); return { unwrap: async () => args.planCode === "M3" ? HALF : { list_amount_minor: 40000, discount_minor: 20000, amount_minor: 20000 } }; }],
      useCheckoutCandidateSubscriptionMutation: mutation(calls, STUB),
    } });
  const show = () => page.render(() => page.exports.PlansStep({ onSubscribed() {}, onAccess() {}, onBack() {} }));
  const pay = () => nodes(show()).find((node) => node.type === "PillButton");
  const code = () => find(show(), "CodeRow").props;
  const choose = (value) => nodes(show()).find((node) => node.type === "input" && node.props.value === value).props.onChange();

  assert.deepEqual(nodes(show()).filter((node) => node.type === "input").map((node) => node.props.value), ["M1", "M3"], "the shortest first");
  assert.match(words(pay()), /₹400/);
  choose("M3");
  code().onChange("save50");
  await pay().props.onClick();
  assert.deepEqual(calls, [], "a code waiting to be applied stops the payment");
  assert.equal(code().error, "Press Apply first");
  code().onPress();
  await tick();
  assert.match(words(pay()), /₹450/);
  assert.match(code().ok, /₹450 off · you pay ₹450/);
  // Another plan has another price, so the kept code is priced again.
  choose("M1");
  await tick();
  assert.match(words(pay()), /₹200/);
  choose("M3");
  await tick();
  assert.deepEqual(priced, ["M3", "M1", "M3"]);
  // A friend's or a college code still waiting stops the payment too.
  waiting = true;
  await pay().props.onClick();
  assert.deepEqual(calls, []);
  waiting = false;
  await pay().props.onClick();
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ planCode: "M3", discountCode: "SAVE50" }]);
  assert.ok(find(show(), "SimulatedPaymentDialog"));
});

test("UPI AutoPay is offered until it was started, and not again after it", async () => {
  const running = { has_access: true, state: "ACTIVE", renews_automatically: false, cancel_at: null };
  const open = (subscription) => {
    const { file, name, modules } = pages["employer settings"]([]);
    let asked;
    const page = component(file, { ...shared, ...modules,
      "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: "EMPLOYER_OWNER" } }) },
      "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({ confirm: (question) => { asked = question; }, dialog: null }) },
      "@/store/api/payment.api": { isStubPaymentUrl: () => true, isCompleteWithoutPayment: () => false },
      "@/store/employer/billing": { ...modules["@/store/employer/billing"],
        useGetEmployerSubscriptionQuery: query(subscription),
        useCreateEmployerMandateMutation: mutation([], { authorisation_url: "stub://approve" }),
      },
    });
    const show = () => page.render(() => page.exports[name]());
    const button = () => nodes(show()).find((node) => node.type === "button" && /Enable UPI AutoPay/.test(words(node)));
    return { show, offered: () => Boolean(button()), press: async () => { button().props.onClick(); await asked.onConfirm(); await tick(); } };
  };
  const fresh = open(running);
  assert.equal(fresh.offered(), true);
  await fresh.press();
  assert.match(words(fresh.show()), /not available yet/);
  assert.equal(fresh.offered(), false, "pressing again could only be refused");
  for (const mandate_state of ["PENDING", "ACTIVE"]) assert.equal(open({ ...running, mandate_state }).offered(), false, mandate_state);
  for (const mandate_state of ["CANCELLED", "FAILED", null]) assert.equal(open({ ...running, mandate_state }).offered(), true, String(mandate_state));
});
