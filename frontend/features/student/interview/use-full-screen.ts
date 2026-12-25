"use client";

/**
 * A video interview fills the whole screen (the client, 2026-12-24).
 *
 * A browser goes full screen only straight after a press, and always lets the
 * person out again: Escape cannot be stopped, so leaving is answered with a
 * warning. Where there is no full screen at all, as on an iPhone, or the browser
 * says no, the interview goes on without it.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const subscribe = (changed: () => void) => {
  document.addEventListener("fullscreenchange", changed);
  return () => document.removeEventListener("fullscreenchange", changed);
};
const isOn = () => Boolean(document.fullscreenElement);
const isOffered = () => Boolean(document.fullscreenEnabled);
const no = () => false;

/** Call it first thing in a press. False when the browser says no. */
export async function goFullScreen(): Promise<boolean> {
  if (isOn()) return true;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    return true;
  } catch {
    return false;
  }
}

export function leaveFullScreen(): void {
  if (isOn()) document.exitFullscreen().catch(() => {});
}

/** Interviews on screen now. React draws a page twice in development, so the
 * screen is given back only once none is left. */
let onScreen = 0;

export function useFullScreen() {
  const on = useSyncExternalStore(subscribe, isOn, no);
  const offered = useSyncExternalStore(subscribe, isOffered, no);
  const [refused, setRefused] = useState(false);
  const [entered, setEntered] = useState(on);
  if (on && !entered) setEntered(true);

  useEffect(() => {
    onScreen += 1;
    return () => {
      onScreen -= 1;
      setTimeout(() => {
        if (!onScreen) leaveFullScreen();
      }, 0);
    };
  }, []);

  const enter = useCallback(async () => {
    if (!(await goFullScreen())) setRefused(true);
  }, []);
  return {
    /** It could be full screen and is not. */
    needed: offered && !refused && !on,
    /** It has been, so not being so now is the student's doing. */
    entered,
    enter,
  };
}
