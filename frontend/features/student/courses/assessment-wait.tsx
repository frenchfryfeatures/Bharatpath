"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { cooldownLabel } from "./assessment-answers";

const TICK_MS = 30_000;

/**
 * How long until another try, kept current while it is on screen. `onOver` runs once the wait
 * has passed; the server decides whether it really has, so it asks again until the state moves.
 */
export function AssessmentWait({ until, onOver }: { until: string; onOver?: () => void }) {
  const [now, setNow] = useState(() => new Date());
  const over = useEffectEvent(() => onOver?.());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
      if (Date.now() >= Date.parse(until)) over();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [until]);

  return <>{cooldownLabel(until, now)}</>;
}
