"use client";

import { useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, Loader2, ShieldCheck } from "lucide-react";

import { Modal } from "@/components/ui/modal";
import { useAsking } from "@/hooks/use-asking";
import { backoffDelay } from "@/lib/api/backoff";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";
import { paymentFailureMessage, PLAN_NOT_READ, useLazyGetPaymentStatusQuery } from "@/store/api/payment.api";

import { forgetPayment, useKeptPayment, type KeptPayment } from "./kept-payment";

/** After 2.5 s, then less often up to every 10 s, for about two minutes. */
const TRIES = 16;
const wait = (attempt: number) => backoffDelay(attempt, 2_500, 10_000);

const pill = "inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none";
const filled = `${pill} bg-[#5F4DB2] text-white hover:bg-[#4A3E8F]`;
const plain = `${pill} border border-[#DDD6C7] bg-white text-[#0A1931] hover:bg-[#F7F4EC]`;

/**
 * Back from the bank's own page. Coming back says nothing by itself, so the
 * server is asked what the bank said. Nothing is drawn when no payment waits.
 */
export function PaymentWaiting({ title, readAccess, onClosed }: Readonly<{
  title: string;
  /** Reads what is owned until the plan just bought is open. False when it is not. */
  readAccess: () => Promise<boolean>;
  /** The window went, however it ended: the page asks again what is owned. */
  onClosed: () => void;
}>) {
  const payment = useKeptPayment();
  const [busy, setBusy] = useState(false);
  const close = () => {
    forgetPayment();
    onClosed();
  };
  return (
    <Modal open={payment !== null} title={title} onClose={close} closeDisabled={busy} variant="student" panelClassName="max-w-[430px] !rounded-[24px] !p-6">
      {payment && <Waiting key={payment.id} payment={payment} busy={busy} onBusy={setBusy} readAccess={readAccess} onDone={close} />}
    </Modal>
  );
}

function Waiting({ payment, busy, onBusy, readAccess, onDone }: Readonly<{
  payment: KeptPayment;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  readAccess: () => Promise<boolean>;
  onDone: () => void;
}>) {
  const [read] = useLazyGetPaymentStatusQuery();
  const [ended, setEnded] = useState<"paid" | "failed" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  /** True once the bank has answered, either way. */
  async function check(): Promise<boolean> {
    const { status, failure_code } = await read(payment.id).unwrap();
    if (status === "SUCCEEDED") {
      const open = await readAccess();
      setMessage(open ? null : PLAN_NOT_READ);
      if (open) setEnded("paid");
      return true;
    }
    if (status === "FAILED") {
      setMessage(paymentFailureMessage(failure_code));
      setEnded("failed");
      return true;
    }
    return false;
  }

  const { asked } = useAsking({ active: ended === null && !busy, most: TRIES, wait, ask: check });

  async function checkNow() {
    onBusy(true);
    setMessage(null);
    try {
      if (!await check()) setMessage("The bank has not confirmed yet. This can take a few seconds.");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Could not read the payment status."));
    } finally {
      onBusy(false);
    }
  }

  if (ended) {
    const paid = ended === "paid";
    return (
      <div role="status" className="flex flex-col items-center gap-3 text-center">
        {paid ? <CircleCheck size={44} className="text-[#1F6B45]" aria-hidden="true" /> : <CircleAlert size={44} className="text-[#993A22]" aria-hidden="true" />}
        <p className="m-0 text-[18px] font-semibold leading-6 text-[#0A1931]">{paid ? "Payment confirmed" : "Payment not completed"}</p>
        <p className="m-0 text-[14px] leading-5 text-[#3A4761]">{paid ? "Your membership is active." : message}</p>
        <button type="button" onClick={onDone} className={`${filled} mt-2`}>{paid ? "Continue" : "Back to plans"}</button>
      </div>
    );
  }

  const amount = formatMinor(payment.amountMinor, payment.currency);
  return (
    <div className="flex flex-col gap-4 text-[14px] leading-5 text-[#3A4761]">
      <p className="m-0 flex items-baseline gap-2 text-3xl font-bold text-[#0A1931]">
        {amount}
        {payment.listAmountMinor !== null && payment.listAmountMinor > payment.amountMinor ? <s className="text-base font-medium text-[#5F6B80]">{formatMinor(payment.listAmountMinor, payment.currency)}</s> : null}
      </p>
      <p className="m-0 flex gap-2.5 rounded-2xl bg-[#F7F4EC] p-4">
        <ShieldCheck size={18} className="mt-px shrink-0" aria-hidden="true" />
        Your membership opens only after the bank confirms. If the payment fails, nothing is charged.
      </p>
      <p className="m-0 text-[11px] font-semibold tracking-[0.06em] text-[#5F6B80]">PAYMENT {payment.id.slice(0, 8)}</p>
      <button type="button" onClick={() => window.location.assign(payment.url)} disabled={busy} className={filled}>
        <ExternalLink size={17} aria-hidden="true" /> Pay {amount}
      </button>
      <p role="status" className="m-0 flex items-center justify-center gap-2 text-center">
        {asked < TRIES && <Loader2 size={16} className="shrink-0 animate-spin text-[#5F4DB2]" aria-hidden="true" />}
        {asked < TRIES ? "Waiting for the bank to confirm…" : "Still unconfirmed. Check again once your bank has replied."}
      </p>
      <button type="button" onClick={() => void checkNow()} disabled={busy} className={plain}>{busy ? "Checking…" : "I have paid - check now"}</button>
      {message && <p role="alert" className="m-0 text-center text-[13px] text-[#993A22]">{message}</p>}
    </div>
  );
}
