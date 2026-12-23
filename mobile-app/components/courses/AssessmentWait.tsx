/**
 * How long until another try, kept current while it is on screen. `onOver` runs once the wait
 * has passed; the server decides whether it really has, so it asks again until the state moves.
 */
import { useEffect, useRef, useState } from 'react';

import { cooldownLabel } from '@/utils/assessmentAnswers';

const TICK_MS = 30_000;

export function AssessmentWait({ until, onOver }: { until: string; onOver?: () => void }) {
  const [now, setNow] = useState(() => new Date());
  const latest = useRef(onOver);
  useEffect(() => {
    latest.current = onOver;
  }, [onOver]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
      if (Date.now() >= Date.parse(until)) latest.current?.();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [until]);

  return <>{cooldownLabel(until, now)}</>;
}
