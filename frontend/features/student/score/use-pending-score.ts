"use client";

import { useAsking } from "@/hooks/use-asking";

const EVERY_MS = 10_000;
/** Ten minutes. After that it is asked again when the page is next opened. */
const MOST = 60;

/** A score on its way is asked for until it is there. */
export function usePendingScore(pending: boolean, refresh: () => unknown): void {
  useAsking({ active: pending, most: MOST, wait: () => EVERY_MS, ask: async () => refresh() });
}
