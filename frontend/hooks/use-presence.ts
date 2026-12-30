"use client";

/**
 * Keeps a popup on the page while it moves out (2026-12-29). The movement itself is
 * `[data-popup]` in app/globals.css: put `state` on the element as `data-state`.
 */
import { useEffect, useState, type ReactNode } from "react";

export type PresenceState = "open" | "closing";

export function usePresence(open: boolean, outMs = 230): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open || !mounted) return;
    // A clock and not the animation's own end, which never comes in a hidden tab.
    const timer = setTimeout(() => setMounted(false), outMs);
    return () => clearTimeout(timer);
  }, [open, mounted, outMs]);

  return { mounted: open || mounted, state: open ? "open" : "closing" };
}

/**
 * The last value from while it was `live`, so that a popup does not empty or change
 * its words on the way out. Give it something its caller made, such as the props
 * themselves: a value made anew in the same component would never settle.
 */
export function useHeld<T>(value: T, live: boolean): T {
  const [held, setHeld] = useState(() => value);
  if (live && held !== value) setHeld(() => value);
  return live ? value : held;
}

/** `useHeld` for part of a component's own markup. */
export function Held({ live, children }: { live: boolean; children: ReactNode }) {
  return useHeld(children, live);
}
