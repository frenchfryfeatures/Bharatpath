"use client";

import { useCallback, useEffect, useState } from "react";

/** The wait before another code may be asked for. `left` is in seconds, 0 when it may. */
export function useResendWait(seconds = 30): { left: number; start: () => void } {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    // By the clock: a browser slows the timers of a tab nobody is looking at.
    const timer = window.setInterval(() => {
      const rest = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(rest);
      if (!rest) setUntil(0);
    }, 250);
    return () => window.clearInterval(timer);
  }, [until]);

  const start = useCallback(() => {
    setUntil(Date.now() + seconds * 1000);
    setLeft(seconds);
  }, [seconds]);

  return { left, start };
}
