"use client";

import { useState } from "react";

import { DiscountCodeField, type DiscountPreview } from "@/components/billing/discount-code-field";
import { Button, ErrorState } from "@/components/ui";
import { Modal } from "@/components/ui/modal";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";

/** For a code that was typed and never applied: paying now would charge the
 * full price to somebody who believes their code is on. */
export const APPLY_CODE_FIRST = "Press Apply to use your discount code, or clear the box to pay without it.";

/**
 * The step before a checkout exists: the plan, its price and the box for a
 * discount code. The code has to be asked for here. A payment gateway has no
 * box for our codes, and a code that covers the whole price is the one
 * checkout that needs no gateway at all.
 */
export function CheckoutDialog({ planCode, planName, priceMinor, tone = "default", preview, onCheckout, onClose }: Readonly<{
  planCode: string;
  planName: string;
  priceMinor: number;
  tone?: "default" | "student";
  preview: (args: { planCode: string; discountCode: string }) => Promise<DiscountPreview>;
  /** Creates the checkout. Rejects when it could not be started. */
  onCheckout: (discountCode?: string) => Promise<void>;
  onClose: () => void;
}>) {
  const [code, setCode] = useState<string | null>(null);
  const [price, setPrice] = useState<DiscountPreview | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = price?.amount_minor ?? priceMinor;

  async function pay() {
    if (typed.trim()) {
      setError(APPLY_CODE_FIRST);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCheckout(code ?? undefined);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Checkout could not be started. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={planName} onClose={onClose} closeDisabled={busy} variant={tone} panelClassName="max-w-[430px]">
      <p className="mt-3 flex items-baseline gap-2 text-3xl font-bold text-[#0A1931]">
        {formatMinor(amount)}
        {price && price.discount_minor > 0 ? <s className="text-base font-medium text-[#5F6B80]">{formatMinor(priceMinor)}</s> : null}
      </p>
      <DiscountCodeField
        tone={tone}
        planCode={planCode}
        preview={preview}
        onTyping={(text) => { setTyped(text); setError(null); }}
        onChange={(next, preview) => { setCode(next); setPrice(preview); }}
      />
      {error ? <div className="mt-4"><ErrorState message={error} /></div> : null}
      <Button
        size="lg"
        className="mt-5 w-full"
        isLoading={busy}
        loadingText="Starting checkout…"
        onClick={pay}
      >
        {amount === 0 ? "Start now, nothing to pay" : `Continue to payment · ${formatMinor(amount)}`}
      </Button>
    </Modal>
  );
}
