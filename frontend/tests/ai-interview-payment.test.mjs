// Paying for a package: the test checkout, a real bank page and coming back from it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawer } from "./draw.mjs";

function payment({ checkout, statuses = [], kept = {} } = {}) {
  const calls = { opened: [], went: [], paid: 0, asked: [], kept: { ...kept } };
  const page = drawer("../features/employer/ai-interviews/use-package-payment.ts", {
    modules: {
      "@/store/employer/ai-interviews": {
        useCheckoutInterviewPackageMutation: () => [
          (body) => { calls.opened.push(body); return { unwrap: async () => checkout() }; }, { isLoading: false },
        ],
      },
      "@/store/employer/billing": {
        useLazyGetEmployerPaymentQuery: () => [
          (id) => { calls.asked.push(id); return { unwrap: async () => ({ status: statuses.shift() ?? "PENDING" }) }; },
        ],
      },
      "@/store/api/payment.api": {
        isStubPaymentUrl: (url) => Boolean(url?.includes("stub")),
        isCompleteWithoutPayment: (r) => r.status === "SUCCEEDED" && !r.redirect_url,
      },
      "@/lib/api/error-message": { getApiErrorMessage: (e) => e.message },
      "@/lib/feedback/success-feedback": { showSuccessFeedback() {} },
    },
    globals: {
      window: {
        location: { assign: (url) => calls.went.push(url) },
        localStorage: {
          getItem: (k) => calls.kept[k] ?? null,
          setItem: (k, v) => { calls.kept[k] = v; },
          removeItem: (k) => { delete calls.kept[k]; },
        },
      },
    },
  });
  const use = () => page.draw("usePackagePayment", { jobId: "j1", onPaid: () => { calls.paid++; } });
  return { use, page, calls };
}
const KEY = "bharatpath.ai-interview.payment.j1";
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

test("the test checkout opens in the page and is not remembered", async () => {
  const { use, calls } = payment({ checkout: async () => ({ payment_id: "p1", status: "PENDING", amount_minor: 1, currency: "INR", redirect_url: "https://stub/1" }) });
  await use().buy("VIDEO");
  assert.equal(use().testPayment.payment_id, "p1");
  assert.deepEqual(calls.went, []);
  assert.equal(calls.kept[KEY], undefined);
});

test("a bank page is opened only after the payment to ask about is kept", async () => {
  const { use, calls } = payment({ checkout: async () => ({ payment_id: "p2", status: "PENDING", amount_minor: 1, currency: "INR", redirect_url: "https://bank.test/2" }) });
  await use().buy("AUDIO");
  assert.deepEqual(calls.went, ["https://bank.test/2"]);
  assert.equal(calls.kept[KEY], "p2");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.opened)), [{ jobId: "j1", kind: "AUDIO" }]);
});

test("back from the bank with the money taken, the seats are read again", async () => {
  const { use, calls } = payment({ kept: { [KEY]: "p3" }, statuses: ["PENDING", "SUCCEEDED"] });
  use();
  await flush();
  assert.deepEqual(calls.asked, ["p3", "p3"]);
  assert.equal(calls.paid, 1);
  assert.equal(use().outcome, null);
  assert.equal(calls.kept[KEY], undefined, "said once");
});

test("back from the bank with a failed payment, it is said once and nothing is claimed", async () => {
  const { use, calls } = payment({ kept: { [KEY]: "p4" }, statuses: ["FAILED"] });
  use();
  await flush();
  assert.equal(use().outcome, "failed");
  assert.equal(calls.paid, 0);
  assert.equal(calls.kept[KEY], undefined);
  use().dismiss();
  assert.equal(use().outcome, null);
});

test("a payment still waiting is kept, so the next visit asks again", async () => {
  const { use, calls } = payment({ kept: { [KEY]: "p5" } });
  use();
  await flush(); await flush(); await flush();
  assert.equal(use().outcome, "waiting");
  assert.equal(calls.kept[KEY], "p5");
});

test("a checkout the server refuses is explained and opens nothing", async () => {
  const { use, calls } = payment({ checkout: async () => { throw new Error("Not verified."); } });
  await use().buy("AUDIO");
  assert.equal(use().error, "Not verified.");
  assert.deepEqual(calls.went, []);
  assert.equal(calls.kept[KEY], undefined);
});
