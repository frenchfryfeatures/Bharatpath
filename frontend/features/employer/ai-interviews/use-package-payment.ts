"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getApiErrorMessage } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { isCompleteWithoutPayment, isStubPaymentUrl } from "@/store/api/payment.api";
import { useCheckoutInterviewPackageMutation } from "@/store/employer/ai-interviews";
import {
  type CheckoutResponse,
  useLazyGetEmployerPaymentQuery,
} from "@/store/employer/billing";

import { forgetPayment, recallPayment, rememberPayment } from "./payment-note";
import { waitForPayment } from "./rules";
import type { InterviewKind } from "./types";

/**
 * Buying seats for one job. The bank's page replaces ours, so on the way back
 * the payment is asked about until it settles, and only a confirmed one is
 * called paid.
 */
export function usePackagePayment({
  jobId,
  onPaid,
}: {
  jobId: string;
  onPaid: () => unknown;
}) {
  const [checkout, { isLoading: busy }] = useCheckoutInterviewPackageMutation();
  const [readPayment] = useLazyGetEmployerPaymentQuery();
  const [testPayment, setTestPayment] = useState<CheckoutResponse | null>(null);
  // Mounted once for a job, so this is where a payment left half done is found.
  const [outcome, setOutcome] = useState<"failed" | "waiting" | null>(() =>
    recallPayment(jobId) ? "waiting" : null,
  );
  const [error, setError] = useState<string | null>(null);
  const left = useRef(false);

  const paid = useCallback(() => {
    forgetPayment(jobId);
    setOutcome(null);
    void onPaid();
  }, [jobId, onPaid]);

  const ask = async (paymentId: string) => {
    const settled = await waitForPayment(() => readPayment(paymentId).unwrap(), {
      stopped: () => left.current,
    });
    if (left.current || settled === "waiting") return;
    if (settled === "paid") {
      paid();
      showSuccessFeedback("Payment received. Your interview seats are ready.");
      return;
    }
    forgetPayment(jobId);
    setOutcome("failed");
  };

  useEffect(() => {
    left.current = false;
    const paymentId = recallPayment(jobId);
    if (paymentId) void ask(paymentId);
    return () => {
      left.current = true;
    };
    // Once for each job opened: asking again is `checkAgain`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  /** True when the window that asked can close. */
  const buy = async (kind: InterviewKind): Promise<boolean> => {
    setError(null);
    try {
      const result = await checkout({ jobId, kind }).unwrap();
      setOutcome(null);
      if (isCompleteWithoutPayment(result)) paid();
      else if (isStubPaymentUrl(result.redirect_url)) setTestPayment(result);
      else if (result.redirect_url) {
        rememberPayment(jobId, result.payment_id);
        window.location.assign(result.redirect_url);
      }
      return true;
    } catch (reason) {
      setError(getApiErrorMessage(reason, "The payment could not be started. Nothing was charged."));
      return false;
    }
  };

  return {
    buy,
    busy,
    error,
    outcome,
    testPayment,
    paid,
    closeTestPayment: () => setTestPayment(null),
    checkAgain: () => {
      const paymentId = recallPayment(jobId);
      if (!paymentId) {
        setOutcome(null);
        return;
      }
      setOutcome("waiting");
      void ask(paymentId);
    },
    dismiss: () => {
      forgetPayment(jobId);
      setOutcome(null);
      setError(null);
    },
  };
}
