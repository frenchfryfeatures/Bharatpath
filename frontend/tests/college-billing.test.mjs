// A college's plan and seats. Once a plan ended, the page still called it
// "Current" and disabled its button, so the college could not buy it again
// (launch test, flag 37).
import { test } from "node:test";
import assert from "node:assert/strict";
import { component, nodes, words } from "./support/component.mjs";

const PLANS = [
  { code: "COLLEGE_SEMESTER_250", audience: "COLLEGE", period: "SEMESTER", priceMinor: 6999900, currency: "INR", seatAllowance: 250 },
  { code: "COLLEGE_ANNUAL_250", audience: "COLLEGE", period: "ANNUAL", priceMinor: 11999900, currency: "INR", seatAllowance: 250 },
];
const plan = (over) => ({ state: "ACTIVE", hasAccess: true, planCode: PLANS[0].code, currentPeriodEnd: "2027-06-22T00:00:00Z", renewsAutomatically: false, cancelAt: null, ...over });

/** The tab with its own small parts drawn too. */
function billing(subscription, seats = { allocated: 2, used: 1, available: 1, subscriptionActive: true }) {
  const page = component("features/college/settings/components/billing.tsx", {
    "../hooks/use-settings": { useSettings: () => ({ seats, subscription, plans: PLANS, isLoadingBilling: false, isCheckingOut: false, isCancelling: false }) },
    "@/store/college/billing/billing.api": { usePreviewCollegeDiscountMutation: () => [() => {}] },
    "@/lib/format/labels": { humanizeCode: String },
    "@/lib/format/money": component("lib/format/money.ts", {}).exports,
  });
  const draw = (tree) => nodes(tree).flatMap((node) => typeof node.type === "function" ? [node, ...draw(node.type(node.props))] : [node]);
  const all = draw(page.render(() => page.exports.Billing()));
  const buttons = all.filter((node) => node.type === "button").map((node) => ({ says: words(node), off: Boolean(node.props.disabled) }));
  return { buttons, text: words(all) };
}

test("a plan that has ended can be bought again", () => {
  const { buttons, text } = billing(plan({ state: "LAPSED", hasAccess: false }));
  assert.deepEqual(buttons.map((b) => [b.says, b.off]), [["Choose", false], ["Choose", false]]);
  assert.doesNotMatch(text, /current plan\b(?!.*Access)/i);
});

test("a running plan can be extended before it ends, as an employer's can", () => {
  const { buttons } = billing(plan());
  assert.deepEqual(buttons.map((b) => [b.says, b.off]), [["Extend plan", false], ["Choose", false]]);
});

test("cancelling is offered only when something would renew", () => {
  assert.equal(billing(plan()).buttons.some((b) => /cancel/i.test(b.says)), false);
  assert.equal(billing(plan({ renewsAutomatically: true })).buttons.some((b) => /cancel/i.test(b.says)), true);
});

test("one seat is a seat", () => {
  assert.match(billing(plan()).text, /\b1 seat available/);
  assert.match(billing(plan(), { allocated: 5, used: 1, available: 4, subscriptionActive: true }).text, /\b4 seats available/);
});
