import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * True when the person asked their phone for less motion (iOS "Reduce
 * Motion", Android "Remove animations"). Repeating feedback -- pulses,
 * ripples, skeleton shimmer -- shows a still state instead (BP-16).
 * Follows the setting live if it changes while the screen is open.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduced(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => setReduced(value));
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}
