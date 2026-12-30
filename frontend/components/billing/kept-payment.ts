"use client";

import { useMemo, useSyncExternalStore } from "react";

/**
 * A payment that a real gateway is taking on its own page. It is kept in this
 * tab before the person leaves, so coming back finds it again. The name says
 * "bharatpath", so signing out deletes it.
 */
export interface KeptPayment {
  id: string;
  amountMinor: number;
  listAmountMinor: number | null;
  currency: string;
  url: string;
}

const KEY = "bharatpath_payment";
const CHANGED = "bharatpath:payment";

function read(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Remembers the payment, then opens the bank's page in this tab. */
export function leaveToPay(payment: KeptPayment): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(payment));
  } catch { /* A browser that keeps nothing: the plan's page still shows what is owned. */ }
  window.dispatchEvent(new Event(CHANGED));
  window.location.assign(payment.url);
}

export function forgetPayment(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch { /* Nothing was kept either. */ }
  window.dispatchEvent(new Event(CHANGED));
}

function listen(changed: () => void) {
  // `pageshow`: the browser's Back button brings the old page back as it was.
  window.addEventListener(CHANGED, changed);
  window.addEventListener("pageshow", changed);
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener("pageshow", changed);
  };
}

/** The payment this tab is waiting for, if any. */
export function useKeptPayment(): KeptPayment | null {
  const raw = useSyncExternalStore(listen, read, () => null);
  return useMemo(() => {
    if (!raw) return null;
    try {
      const kept = JSON.parse(raw) as Partial<KeptPayment> | null;
      return typeof kept?.id === "string" && typeof kept.url === "string" && typeof kept.amountMinor === "number" ? kept as KeptPayment : null;
    } catch {
      return null;
    }
  }, [raw]);
}
