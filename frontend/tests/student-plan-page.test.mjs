// The plan page and the score page when a read fails, and every price a
// customer is shown. A plan we could not read is not "No plan", a lost refresh
// takes nothing off the screen, and a price has both paise digits or none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, drawn, nodes, tick, words } from "./support/component.mjs";

const own = (file, modules = {}) => component(file, modules).exports;
const messages = own("lib/api/error-message.ts", { "./errors": { ApiError: class extends Error {} } });
const { StudentErrorState } = own("features/student/components/student-error-state.tsx", { "@/lib/api/error-message": messages });
const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };
const ENDED = { status: 402, data: { status: 402, code: "subscription_required" } };
const answered = (data, error, refetch = () => {}) => ({ data, currentData: data, error, isLoading: false, isFetching: false, refetch });
const mutation = () => [() => {}, { isLoading: false }];

/** What is drawn, drawn again after each thing done on it. */
function view(file, name, props, modules, globals) {
  const page = component(file, {
    "@/features/student/components": new Proxy({ StudentErrorState }, { get: (known, key) => known[key] ?? String(key) }),
    "@/lib/api/error-message": messages,
    "@/lib/format/labels": { countOf: (count, one) => `${count} ${one}`, humanizeCode: String },
    "@/lib/format/money": own("lib/format/money.ts"),
    ...modules,
  }, globals);
  return () => {
    const tree = page.render(() => drawn(page.exports[name](props)));
    return {
      text: words(tree).replace(/\s+/g, " "),
      all: (type) => nodes(tree).filter((node) => node.type === type),
      button: (label) => nodes(tree).find((node) => node.type === "button" && words(node).includes(label)),
    };
  };
}

const MEMBER = {
  state: "ACTIVE", has_access: true, through_college: false, plan_code: "M1", renews_automatically: false,
  current_period_start: "2026-12-01T06:00:00Z", current_period_end: "2999-01-22T06:00:00Z", cancel_at: null,
};
const planFor = (price) => ({ code: "M1", audience: "COLLEGE", period: "MONTHLY", months: 1, price_minor: price, priceMinor: price, currency: "INR", seatAllowance: 250 });
const store = (plan, list) => ({
  useGetCandidateSubscriptionQuery: () => plan, useGetCandidatePlansQuery: () => list,
  usePreviewCandidateDiscountMutation: mutation, useCheckoutCandidateSubscriptionMutation: mutation, useCancelCandidateSubscriptionMutation: mutation,
});
const planPage = (plan, list = answered([planFor(39900)])) => view("app/(portal)/student/subscription/page.tsx", "default", {}, {
  "@/features/student/subscription/plan-status": own("features/student/subscription/plan-status.ts"),
  "@/store/student": store(plan, list),
})();
/** The plans of sign-up. */
const plansStep = (list, subscription = answered({ ...MEMBER, state: "NONE", has_access: false })) => view("features/student/onboarding/components/plans-step.tsx", "PlansStep",
  { onSubscribed() {}, onAccess() {}, onBack() {} }, {
    "@/features/student/subscription/plan-status": own("features/student/subscription/plan-status.ts"),
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { id: "asha" }, isResolving: false }) },
    "next/navigation": { useRouter: () => ({ replace() {} }) },
    "../use-student-access": { useStudentHasAccess: () => ({ subscription, hasAccess: false }) },
    "./plan-codes": { CodeRow: "CodeRow", PlanCodes: "PlanCodes", usePlanCodes: () => ({ held: () => false }) },
    "@/store/student": { ...store(subscription, list), useGetStudentProfileQuery: () => answered({ fullName: "Asha Rao" }) },
    "@/store/student/onboarding.api": { useFinishOnboardingMutation: mutation },
  })();

test("a plan that could not be read is not called no plan, and can be tried again", () => {
  let tried = 0;
  const failed = answered(undefined, LOST, () => { tried += 1; });
  for (const page of [planPage(failed), planPage(answered(MEMBER), failed)]) {
    tried = 0;
    assert.match(page.text, /We could not load your plan\./);
    assert.doesNotMatch(page.text, /No plan|No active membership|Access active/);
    page.button("Try again").props.onClick();
    assert.equal(tried, 1);
  }
  assert.match(planPage(answered({ ...MEMBER, state: "NONE", has_access: false, plan_code: null, current_period_end: null })).text, /No plan/);
});

test("a plan and its prices stay on the page when a refresh is lost", () => {
  const page = planPage(answered(MEMBER, LOST), answered([planFor(39900)], LOST));
  assert.match(page.text, /Access active/);
  assert.match(page.text, /Extend · ₹399/);
  assert.doesNotMatch(page.text, /could not load/i);
});

const READY = { status: "READY", value: 812, band: "STRONG", computedAt: null };
const scorePage = (score) => view("features/student/score/score-reveal.tsx", "ScoreReveal", {}, {
  "./share-card": { ShareCard: ({ score }) => String(score.value) },
  "next/navigation": { useRouter: () => ({ push() {} }) },
  "@/features/student/formatters": { bandLabel: String },
  "./use-pending-score": { usePendingScore() {} },
  "@/store/student": { useGetStudentScoreQuery: () => score },
  "./missing-score": own("features/student/score/missing-score.ts"),
})();

test("the score stays on its page when a refresh is lost, and gives way when the plan has ended", () => {
  assert.match(scorePage(answered(READY, LOST)).text, /812/);
  assert.match(scorePage(answered({ status: "PENDING", value: null }, LOST)).all("EmptyState")[0].props.title, /being prepared/);

  const ended = scorePage(answered(READY, ENDED));
  assert.doesNotMatch(ended.text, /812/);
  assert.equal(ended.all("EmptyState")[0].props.title, "Your membership is not active");

  let tried = 0;
  scorePage(answered(undefined, LOST, () => { tried += 1; })).button("Try again").props.onClick();
  assert.equal(tried, 1);
});

test("signing up: plans that did not load can be tried again", () => {
  let tried = 0;
  const again = () => { tried += 1; };
  for (const step of [plansStep(answered(undefined, LOST, again)), plansStep(answered([planFor(39900)]), answered(undefined, LOST, again))]) {
    tried = 0;
    assert.match(step.text, /Plans unavailable/);
    step.all("PillButton")[0].props.onClick();
    assert.equal(tried, 1);
    assert.equal(step.all("SignUpLinks").length, 1, "help and the way out are still there");
  }
});

const payment = (file, name, props) => view(`components/billing/${file}`, name, props, {
  "@/store/api/payment.api": { useSimulatePaymentMutation: mutation },
  "@/hooks/use-popup-focus": { usePopupFocus() {} },
  "@/hooks/use-scroll-lock": { useScrollLock() {} },
});
const employer = (file, name, price) => {
  const queries = {
    useGetEmployerSubscriptionQuery: () => answered(MEMBER), useGetEmployerPlansQuery: () => answered([planFor(price)]),
    useCheckoutEmployerSubscriptionMutation: mutation, usePreviewEmployerDiscountMutation: mutation,
    useCancelEmployerSubscriptionMutation: mutation, useCreateEmployerMandateMutation: mutation,
  };
  return view(`features/employer/settings/components/${file}`, name, {}, {
    "@/store/employer/billing": queries,
    "@/store/employer/billing/billing.api": queries,
    "@/lib/auth/use-session-identity": { useSessionIdentity: () => ({ user: { backendRole: "EMPLOYER_OWNER" } }) },
    "@/features/employer/components/use-confirm-dialog": { useConfirmDialog: () => ({ confirm() {}, dialog: null }) },
  })();
};
/** Every place a price is written, given that price. */
const PRICED = {
  "the plan page": (price) => planPage(answered(MEMBER), answered([planFor(price)])),
  "the plans of sign-up": (price) => plansStep(answered([planFor(price)])),
  "the checkout": (price) => payment("checkout-dialog.tsx", "CheckoutDialog", { planCode: "M1", planName: "Membership", priceMinor: price, onClose() {} })(),
  "the payment box": (price) => payment("simulated-payment-dialog.tsx", "SimulatedPaymentDialog", { paymentId: "p1", amountMinor: price, onComplete() {}, onClose() {} })(),
  "the discount code": async (price) => {
    const show = payment("discount-code-field.tsx", "DiscountCodeField", { planCode: "M1", preview: async () => ({ list_amount_minor: price * 2, discount_minor: price, amount_minor: price }), onChange() {} });
    show().all("input")[0].props.onChange({ target: { value: "HALF" } });
    show().button("Apply").props.onClick();
    await tick();
    return show();
  },
  "the mock interview offer": (price) => {
    const page = view("features/student/addons/interview-intro.tsx", "InterviewIntro", {}, {
      "@/store/student": { useGetInterviewOfferQuery: () => answered({ onSale: true, priceMinor: price, currency: "INR" }) },
    })();
    return { text: words(page.all("StudentTopBar")[0].props.right) };
  },
  "the college plans": (price) => view("features/college/settings/components/billing.tsx", "Billing", {}, {
    "../hooks/use-settings": { useSettings: () => ({ seats: null, subscription: null, plans: [planFor(price)], isLoadingBilling: false, isCheckingOut: false }) },
    "@/store/college/billing/billing.api": { usePreviewCollegeDiscountMutation: mutation },
  })(),
  "the employer plans": (price) => employer("subscription-tab.tsx", "SubscriptionTab", price),
  "the employer billing history": (price) => employer("invoices-tab.tsx", "InvoicesTab", price),
};
for (const [where, draw] of Object.entries(PRICED)) {
  test(`${where}: a price has both paise digits or none`, async () => {
    const prices = async (price) => (await draw(price)).text.match(/₹[\d,.]*\d/g);
    assert.deepEqual([...new Set(await prices(31920))], ["₹319.20"]);
    assert.deepEqual([...new Set(await prices(39900))], ["₹399"]);
  });
}
