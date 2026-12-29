"use client";

import { Check, CircleAlert, LockKeyhole, X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";

import { usePopupFocus } from "@/hooks/use-popup-focus";
import { useScrollLock } from "@/hooks/use-scroll-lock";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { paymentFailureMessage, PLAN_NOT_READ, useSimulatePaymentMutation } from "@/store/api/payment.api";

/** How long the window takes to leave: `[data-popup]` in app/globals.css. */
const LEAVE_MS = 230;

type SimulatedPaymentDialogProps = {
  paymentId: string;
  amountMinor: number;
  currency?: string;
  title?: string;
  /** `false`: paid, and what was bought could not be read as open. */
  onComplete: () => unknown | Promise<unknown>;
  onClose: () => void;
  checkoutContent?: ReactNode;
  /** "bottom" rises from the foot of a phone-width screen; wider stays centred. */
  placement?: "center" | "bottom";
  /**
   * A membership: the price before a code, the payment's number, a payment
   * that fails on purpose, and words of its own when it is over.
   */
  membership?: { listAmountMinor: number | null };
};

export function SimulatedPaymentDialog({
  paymentId,
  amountMinor,
  currency = "INR",
  title = "BharatPath payment",
  onComplete,
  onClose,
  checkoutContent,
  placement = "center",
  membership,
}: SimulatedPaymentDialogProps) {
  const [stage, setStage] = useState<"ready" | "processing" | "success" | "error" | "failed">("ready");
  const [message, setMessage] = useState<string | null>(null);
  // Paid once is enough: trying again only reads what is owned.
  const [paid, setPaid] = useState(false);
  const [simulate] = useSimulatePaymentMutation();
  const completionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leaving, setLeaving] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useScrollLock(true);
  usePopupFocus(!leaving, panel);

  useEffect(() => () => {
    if (completionTimer.current) clearTimeout(completionTimer.current);
  }, []);

  /** It moves out first; whoever opened it takes it away after. */
  const close = useCallback(() => {
    setLeaving(true);
    if (completionTimer.current) clearTimeout(completionTimer.current);
    completionTimer.current = setTimeout(onClose, LEAVE_MS);
  }, [onClose]);

  const canClose = stage !== "processing" && stage !== "success";
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && canClose && !leaving) close();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  async function pay(outcome: "SUCCEEDED" | "FAILED" = "SUCCEEDED") {
    setStage("processing");
    setMessage(null);

    try {
      if (!paid) {
        // Keep the processing state visible briefly so the simulated checkout
        // behaves like a gateway round trip instead of flashing instantly.
        await new Promise((resolve) => setTimeout(resolve, 900));
        const payment = await simulate(outcome === "FAILED" ? { paymentId, outcome } : { paymentId }).unwrap();
        if (membership && payment.status === "FAILED") {
          setMessage(paymentFailureMessage(payment.failure_code));
          setStage("failed");
          return;
        }
        if (payment.status !== "SUCCEEDED") throw new Error("Payment was not confirmed.");
        setPaid(true);
      }

      setStage("success");
      if (await onComplete() === false) {
        setMessage(PLAN_NOT_READ);
        setStage("error");
        return;
      }
      completionTimer.current = setTimeout(close, 1900);
    } catch (error) {
      setMessage(getApiErrorMessage(error, "The payment could not be completed. Please try again."));
      setStage("error");
    }
  }

  const fromBottom = placement === "bottom";

  return (
    <div data-popup="window" data-state={leaving ? "closing" : "open"} inert={leaving} className={`fixed inset-0 z-[100] bg-[#071225]/60 backdrop-blur-sm ${fromBottom ? "flex items-end justify-center sm:items-center sm:p-4" : "grid place-items-center p-4"}`} role="dialog" aria-modal="true" aria-labelledby="simulated-payment-title">
      <div ref={panel} tabIndex={-1} className={`relative w-full max-w-[430px] overflow-hidden bg-white shadow-2xl outline-none ${fromBottom ? "max-h-[92dvh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px]" : "rounded-[24px]"}`}>
        {canClose ? (
          <button type="button" onClick={close} aria-label="Close payment" className={`absolute right-4 top-4 z-10 rounded-full p-2 transition focus-visible:outline-none focus-visible:ring-2 ${stage === "failed" ? "text-[#5F6B80] hover:bg-[#F7F4EC] focus-visible:ring-[#5F4DB2]" : "text-white/90 hover:bg-white/15 hover:text-white focus-visible:ring-white/80"}`}>
            <X size={18} />
          </button>
        ) : null}

        {stage === "success" ? (
          <div className="flex min-h-[390px] flex-col items-center justify-center px-8 py-12 text-center">
            <div className="payment-success-ring grid h-24 w-24 place-items-center rounded-full bg-[#dcfce7] text-[#16845b]">
              <Check className="payment-success-check" size={50} strokeWidth={3} />
            </div>
            <h2 id="simulated-payment-title" className="mt-7 text-2xl font-semibold text-[#0A1931]">{membership ? "Payment confirmed" : "Test payment recorded"}</h2>
            {membership ? <p className="mt-2 text-sm text-[#3A4761]">Your membership is active.</p> : null}
            <p className="mt-2 text-sm text-[#5F6B80]">No money was charged. This was a test payment.</p>
          </div>
        ) : stage === "failed" ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center px-8 py-12 text-center">
            <CircleAlert size={44} className="text-[#993A22]" aria-hidden="true" />
            <h2 id="simulated-payment-title" className="mt-5 text-xl font-semibold text-[#0A1931]">Payment not completed</h2>
            <p role="alert" className="mt-2 text-sm text-[#3A4761]">{message}</p>
            <button type="button" onClick={close} className="mt-6 min-h-12 w-full rounded-full bg-[#5F4DB2] px-5 text-[15px] font-semibold text-white transition hover:bg-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">Back to plans</button>
          </div>
        ) : (
          <div>
            <div className="bg-[#5F4DB2] px-6 pb-7 pt-6 text-white">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/80"><LockKeyhole size={14} /> Secure checkout</div>
              <h2 id="simulated-payment-title" className="mt-5 text-xl font-semibold">{title}</h2>
              <p className="mt-2 flex items-baseline gap-2 text-3xl font-bold">
                {formatMinor(amountMinor, currency)}
                {membership?.listAmountMinor != null && membership.listAmountMinor > amountMinor ? <s className="text-base font-medium text-white/75">{formatMinor(membership.listAmountMinor, currency)}</s> : null}
              </p>
              {membership ? <p className="mt-2 text-[11px] font-semibold tracking-[0.06em] text-white/75">PAYMENT {paymentId.slice(0, 8)}</p> : null}
            </div>
            <div className="p-6">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#64748b]">Payment method</p>
              <div className="mt-3 flex items-center gap-3 rounded-xl border-2 border-[#5F4DB2] bg-[#f8f7ff] p-4">
                <span className="grid h-10 w-10 place-items-center rounded-lg bg-white text-sm font-extrabold text-[#5F4DB2] shadow-sm">UPI</span>
                <div><p className="text-sm font-bold text-[#0A1931]">UPI payment</p><p className="mt-0.5 text-xs text-[#64748b]">Instant confirmation</p></div>
                <span className="ml-auto h-4 w-4 rounded-full border-[5px] border-[#5F4DB2]" />
              </div>

              {checkoutContent}

              {message ? <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-xs text-red-700">{message}</p> : null}

              <button type="button" onClick={() => void pay()} disabled={stage === "processing"} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#16845b] px-4 py-3.5 text-sm font-bold text-white transition hover:bg-[#116d4b] disabled:cursor-wait disabled:opacity-80">
                {stage === "processing" ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Processing securely…</> : paid ? "Try again" : stage === "error" ? "Try payment again" : `Pay ${formatMinor(amountMinor, currency)}`}
              </button>
              {membership && !paid ? (
                <button type="button" onClick={() => void pay("FAILED")} disabled={stage === "processing"} className="mt-2 min-h-11 w-full cursor-pointer rounded-xl text-sm font-semibold text-[#3A4761] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-[#5F4DB2] disabled:opacity-60">Simulate a failed payment</button>
              ) : null}
              <p className="mt-4 text-center text-[11px] leading-4 text-[#8490a3]">This is a test payment. No money will be charged.</p>
            </div>
          </div>
        )}
      </div>
      <style jsx global>{`
        @keyframes payment-pop { 0% { transform: scale(.35); opacity: 0 } 70% { transform: scale(1.1); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes payment-check { 0% { stroke-dashoffset: 80 } 100% { stroke-dashoffset: 0 } }
        .payment-success-ring { animation: payment-pop .55s cubic-bezier(.16, 1, .3, 1) both; }
        .payment-success-check { stroke-dasharray: 80; animation: payment-check .5s .3s ease-out both; }
        @media (prefers-reduced-motion: reduce) { .payment-success-ring, .payment-success-check { animation: none; } }
      `}</style>
    </div>
  );
}
