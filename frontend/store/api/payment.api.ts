import { baseApi } from "@/store/api/base-api";

export type PaymentStatus = {
  id: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED";
  purpose: string;
  item_code: string;
  amount_minor: number;
  currency: string;
  failure_code: string | null;
  created_at: string;
  settled_at: string | null;
};

export const paymentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    simulatePayment: builder.mutation<
      PaymentStatus,
      { paymentId: string; outcome?: "SUCCEEDED" | "FAILED" }
    >({
      query: ({ paymentId, outcome = "SUCCEEDED" }) => ({
        url: `/billing/dev/payments/${paymentId}/simulate`,
        method: "POST",
        body: { outcome },
      }),
      invalidatesTags: ["Billing"],
    }),
    /** The caller's own payment: how a page learns what the bank said. */
    getPaymentStatus: builder.query<PaymentStatus, string>({
      query: (paymentId) => `/billing/payments/${paymentId}`,
    }),
  }),
  // This shared endpoint can be re-evaluated during Next.js Fast Refresh.
  // Replacing its identical registration avoids a stale development overlay.
  overrideExisting: true,
});

export const { useSimulatePaymentMutation, useLazyGetPaymentStatusQuery } = paymentApi;

const FAILURE_MESSAGES: Record<string, string> = {
  insufficient_funds: "The bank reported insufficient funds. Nothing was charged.",
  cancelled_by_payer: "The payment was cancelled. Nothing was charged.",
  timeout: "The payment timed out before the bank confirmed it.",
};

/** Paid, and the plan has not been read as open yet. */
export const PLAN_NOT_READ = "Payment was confirmed but membership access could not be refreshed. Please try again.";

/** Why a payment failed, in the app's words. */
export function paymentFailureMessage(failureCode: string | null): string {
  return FAILURE_MESSAGES[failureCode ?? ""] ?? "The payment did not go through. Nothing was charged.";
}

/**
 * A 100% discount code takes a checkout to zero. There is no gateway to send
 * the payer to, so the backend settles it on the spot: no `redirect_url`, and
 * `status` is already SUCCEEDED.
 */
export function isCompleteWithoutPayment(result: {
  status: string;
  redirect_url?: string | null;
  redirectUrl?: string | null;
}): boolean {
  return result.status === "SUCCEEDED" && !(result.redirect_url ?? result.redirectUrl);
}

export function isStubPaymentUrl(url: string | null): boolean {
  if (!url) return false;

  try {
    return new URL(url).hostname === "stub-payments.invalid";
  } catch {
    return false;
  }
}
