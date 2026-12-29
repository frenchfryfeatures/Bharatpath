"use client";

import { useEffect, useEffectEvent, useState } from "react";

/**
 * Asks again and again while `active`, up to `most` times. Nothing is asked
 * while the tab is hidden; coming back to it asks at once.
 */
export function useAsking({ active, most, wait, ask }: {
  active: boolean;
  most: number;
  /** Milliseconds before try number `attempt`, from 0. */
  wait: (attempt: number) => number;
  /** One question. What it finds is its own business; a failed one is tried again. */
  ask: (attempt: number) => Promise<unknown>;
}): { asked: number; startAgain: () => void } {
  const [asked, setAsked] = useState(0);
  const askNow = useEffectEvent(ask);
  const delay = useEffectEvent(wait);

  useEffect(() => {
    if (!active || asked >= most) return;
    let live = true;
    let asking = false;
    const run = () => {
      if (asking || document.hidden) return;
      asking = true;
      void askNow(asked).catch(() => undefined).then(() => {
        if (live) setAsked(asked + 1);
      });
    };
    const timer = window.setTimeout(run, delay(asked));
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [active, asked, most]);

  return { asked, startAgain: () => setAsked(0) };
}
