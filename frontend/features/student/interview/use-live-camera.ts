"use client";

/**
 * The camera half of a video interview: the live checks, the tips, and the
 * pictures kept for review. See `photo-loop.ts` for what happens to the
 * pictures and `camera-checks.ts` for the rules.
 *
 * **Two loops.** One looks every second for as long as the camera is on, between
 * answers too: checks that only ran during an answer went on showing its ticks
 * to a student who had since left (2026-12-24). The other keeps a picture every
 * few seconds, and only while an answer is recorded.
 *
 * **Tips come from three places** (the client, 2026-12-25): what these checks see
 * now, what the review saw in an earlier answer, and advice that is always good.
 * `nextTip` decides which, and how often.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import {
  NO_TIPS_YET,
  nextTip,
  readChecks,
  stillTrue,
  type CameraReading,
  type LiveTip,
  type LiveView,
  type TipShown,
} from "./camera-checks";
import { readyFaceFinder } from "./face-finder";
import { lookThrough, takeLivePicture } from "./live-photo";
import { createPhotoLoop, type PhotoLoop } from "./photo-loop";
import { forgetPhoto } from "./send-photos";

const LOOK_EVERY_MS = 1_000;
/** Enough looks for the slowest check. */
const REMEMBER = 15;
const TIP_SHOWN_MS = 7_000;
const ASK_REVIEW_EVERY_MS = 30_000;

/** Tips already shown, per interview, so leaving and coming back does not
 * start the count again. */
const tipsShown = new Map<string, readonly TipShown[]>();

interface Options {
  /** Both are looked at for the checks. "answer" also keeps pictures to send. */
  running: "answer" | "look" | null;
  /** How often a picture is kept. */
  everyMs: number;
  maxPhotos: number;
  maxBytes: number;
  /** Whose tips these are; none are given without it. */
  sessionId?: string;
  tipsOn?: boolean;
  /** What the review has seen in the answers given so far. */
  reviewTips?: () => Promise<readonly LiveTip[]>;
}

export function useLiveCamera(video: RefObject<HTMLVideoElement | null>, options: Options) {
  const { running, everyMs, maxPhotos, maxBytes, sessionId, tipsOn = false } = options;
  const [view, setView] = useState<LiveView>(() => readChecks([]));
  const [tip, setTip] = useState<LiveTip | null>(null);
  const readings = useRef<CameraReading[]>([]);
  const loop = useRef<PhotoLoop | null>(null);
  const answerFrom = useRef(0);
  const reviewed = useRef<readonly LiveTip[]>([]);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  // Fetched as soon as the camera is, not at the first answer.
  useEffect(() => void readyFaceFinder(), []);

  useEffect(() => {
    const made = createPhotoLoop({
      everyMs,
      maxPhotos,
      take: () => takeLivePicture(video.current, { maxBytes }),
      drop: forgetPhoto,
      onReading: () => {},
    });
    loop.current = made;
    return () => {
      made.stop();
      // Photos of an answer nobody kept do not outlive the screen.
      made.discard();
      loop.current = null;
    };
  }, [everyMs, maxBytes, maxPhotos, video]);

  const looking = running !== null;
  useEffect(() => {
    if (!looking) return;
    const looks = createPhotoLoop({
      everyMs: LOOK_EVERY_MS,
      maxPhotos: 0,
      take: () => lookThrough(video.current),
      drop: forgetPhoto,
      onReading: (reading) => {
        const { sessionId, tipsOn = false, running: mode } = latest.current;
        if (!mode) return;
        readings.current = [...readings.current, reading].slice(-REMEMBER);
        const seen = readChecks(readings.current);
        setView(seen);
        if (!sessionId || mode !== "answer") return;
        const shown = tipsShown.get(sessionId) ?? NO_TIPS_YET;
        const now = Date.now();
        const next = nextTip(shown, seen.problems, {
          now, answerMs: now - answerFrom.current, on: tipsOn, reviewed: reviewed.current,
        });
        if (!next) return;
        tipsShown.set(sessionId, [...shown, { code: next.code, at: now }]);
        setTip(next);
      },
    });
    looks.start(false);
    return () => {
      looks.stop();
      // Nobody is looking any more, so nothing is claimed.
      readings.current = [];
      setView(readChecks([]));
    };
  }, [looking, video]);

  useEffect(() => {
    const now = loop.current;
    if (running !== "answer" || !now) return;
    answerFrom.current = Date.now();
    now.start(true);
    // A phone's browser stops this page in the background; a laptop's does not,
    // and then no picture is missed and none is counted as missed.
    const hidden = () => {
      if (document.hidden) now.wentAway();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      now.stop();
      document.removeEventListener("visibilitychange", hidden);
      setTip(null);
    };
  }, [running]);

  useEffect(() => {
    if (running !== "answer" || !tipsOn || !sessionId) return;
    let here = true;
    const ask = async () => {
      try {
        const tips = (await latest.current.reviewTips?.()) ?? [];
        if (here) reviewed.current = tips;
      } catch {
        // Asked again in a while, and an interview needs none of it.
      }
    };
    void ask();
    const timer = setInterval(() => void ask(), ASK_REVIEW_EVERY_MS);
    return () => {
      here = false;
      clearInterval(timer);
    };
  }, [running, sessionId, tipsOn]);

  useEffect(() => {
    if (!tip) return;
    const timer = setTimeout(() => setTip(null), TIP_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [tip]);

  const discard = useCallback(() => loop.current?.discard(), []);
  const handOver = useCallback(
    async () => (await loop.current?.handOver()) ?? { photos: [], cameraOffSeconds: 0 },
    [],
  );
  return { view, tip: tip && stillTrue(tip, view.problems) ? tip : null, discard, handOver };
}

const TIPS_KEY = "bharatpath.interview.live-tips";
const listeners = new Set<() => void>();
/** This visit's choice, for a browser that will not store it. */
let chosen: boolean | null = null;

function savedTips(): boolean {
  if (chosen !== null) return chosen;
  try {
    return localStorage.getItem(TIPS_KEY) !== "off";
  } catch {
    return true;
  }
}

/** The "Live tips" switch, remembered in this browser. */
export function useLiveTipsSwitch(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    savedTips,
    () => true,
  );
  const change = useCallback((next: boolean) => {
    chosen = next;
    try {
      localStorage.setItem(TIPS_KEY, next ? "on" : "off");
    } catch {
      // Not remembered, and not worth stopping for.
    }
    listeners.forEach((changed) => changed());
  }, []);
  return [on, change];
}
