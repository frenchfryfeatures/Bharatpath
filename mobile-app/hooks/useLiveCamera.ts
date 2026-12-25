/**
 * The camera half of a video interview: a picture every few seconds, the live
 * checks it feeds, and the tips. See `utils/photoLoop.ts` for what happens
 * to the pictures and `utils/cameraChecks.ts` for the rules.
 *
 * **Two loops, one at a time.** While an answer is recorded, the pictures being
 * kept are the ones checked. The rest of the time another loop only looks:
 * checks that stopped with the answer went on showing its ticks to a student who
 * had since left (2026-12-24). It is a loop of its own because starting one
 * throws away the pictures it holds, and an answer's wait there to be saved.
 *
 * **Tips come from three places** (the client, 2026-12-25): what these checks see
 * now, what the review saw in an earlier answer, and advice that is always good.
 * `nextTip` decides which, and how often.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CameraView } from 'expo-camera';
import { Accelerometer } from 'expo-sensors';
import { getCameraTips } from '@/services/api/interview';
import { forgetPhoto } from '@/services/api/interviewPhotos';
import {
  NO_TIPS_YET,
  nextTip,
  readChecks,
  stillTrue,
  type CameraReading,
  type LiveTip,
  type LiveView,
  type TipShown,
} from '@/utils/cameraChecks';
import { takeLivePicture } from '@/utils/livePhoto';
import { createPhotoLoop } from '@/utils/photoLoop';

/** Quicker than while recording: the student is moving about. */
const LOOK_EVERY_MS = 2_500;
/** Enough pictures for the slowest check a phone can make. */
const REMEMBER = 6;
const TIP_SHOWN_MS = 7_000;
const ASK_REVIEW_EVERY_MS = 30_000;
/** How far past upright the phone leans over someone, in g along the screen. */
const LEANING_OVER = 0.6;

/** Tips already shown, per interview, so leaving and coming back does not
 * start the count again. */
const tipsShown = new Map<string, readonly TipShown[]>();

interface Options {
  /** 'answer' keeps the pictures for sending. 'look' only checks them. */
  running: 'answer' | 'look' | null;
  /** How often a picture is kept. */
  everyMs: number;
  maxPhotos: number;
  maxBytes: number;
  /** Whose tips these are; none are given without it. */
  sessionId?: string;
  tipsOn?: boolean;
}

export function useLiveCamera(camera: RefObject<CameraView | null>, options: Options) {
  const { running, everyMs, maxPhotos, maxBytes, sessionId, tipsOn = false } = options;
  const latest = useRef(options);
  latest.current = options;
  const [view, setView] = useState<LiveView>(() => readChecks([]));
  const [tip, setTip] = useState<LiveTip | null>(null);
  const readings = useRef<CameraReading[]>([]);
  const facingDown = useRef<boolean | null>(null);
  const reviewed = useRef<readonly LiveTip[]>([]);

  const onReading = useCallback((reading: CameraReading, answerMs: number) => {
    const { sessionId, tipsOn = false, running: mode } = latest.current;
    if (!mode) return;
    readings.current = [...readings.current, reading].slice(-REMEMBER);
    const seen = readChecks(readings.current);
    setView(seen);
    if (!sessionId || mode !== 'answer') return;
    const shown = tipsShown.get(sessionId) ?? NO_TIPS_YET;
    const now = Date.now();
    const next = nextTip(shown, seen.problems, { now, answerMs, on: tipsOn, reviewed: reviewed.current });
    if (!next) return;
    tipsShown.set(sessionId, [...shown, { code: next.code, at: now }]);
    setTip(next);
  }, []);

  const [loop, looks] = useMemo(() => {
    const shared = {
      take: () =>
        AppState.currentState === 'active' || Platform.OS === 'web'
          ? takeLivePicture(camera.current, { maxBytes, facingDown: facingDown.current })
          : Promise.resolve({
              reading: { picture: 'missing' as const, faces: null, light: null, facingDown: null },
              photo: null,
            }),
      drop: forgetPhoto,
      onReading,
    };
    return [
      createPhotoLoop({ ...shared, everyMs, maxPhotos }),
      createPhotoLoop({ ...shared, everyMs: LOOK_EVERY_MS, maxPhotos: 0 }),
    ];
  }, [camera, everyMs, maxBytes, maxPhotos, onReading]);

  useEffect(() => {
    if (!running) return;
    const now = running === 'answer' ? loop : looks;
    now.start(running === 'answer');
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') now.wentAway();
    });
    return () => {
      now.stop();
      app.remove();
    };
  }, [loop, looks, running]);

  // Nobody is looking any more, so nothing is claimed.
  useEffect(() => {
    if (running) return;
    readings.current = [];
    setView(readChecks([]));
  }, [running]);

  // Photos of an answer nobody kept do not outlive the screen.
  useEffect(() => () => loop.discard(), [loop]);

  useEffect(() => {
    if (!running) return;
    Accelerometer.setUpdateInterval(1_000);
    let sensor: { remove: () => void } | null = null;
    try {
      sensor = Accelerometer.addListener(({ z }) => {
        // Android and iOS disagree about which way is up.
        facingDown.current = (Platform.OS === 'ios' ? z : -z) > LEANING_OVER;
      });
    } catch {
      facingDown.current = null;
    }
    return () => {
      sensor?.remove();
      facingDown.current = null;
    };
  }, [running]);

  useEffect(() => {
    if (running !== 'answer' || !tipsOn || !sessionId) return;
    let here = true;
    const ask = async () => {
      try {
        const tips = await getCameraTips(sessionId);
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
  useEffect(() => {
    if (running !== 'answer') setTip(null);
  }, [running]);

  return { view, tip: tip && stillTrue(tip, view.problems) ? tip : null, discard: loop.discard, handOver: loop.handOver };
}

const TIPS_KEY = 'bharatpath.interview.live-tips';

/** The "Live tips" switch, remembered. Off to begin with when a screen reader
 * is on: it would read them out into the recording. */
export function useLiveTipsSwitch(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    let here = true;
    void Promise.all([
      AsyncStorage.getItem(TIPS_KEY).catch(() => null),
      AccessibilityInfo.isScreenReaderEnabled().catch(() => false),
    ]).then(([saved, reader]) => {
      if (here) setOn(saved === null ? !reader : saved === 'on');
    });
    return () => {
      here = false;
    };
  }, []);
  const change = useCallback((next: boolean) => {
    setOn(next);
    void AsyncStorage.setItem(TIPS_KEY, next ? 'on' : 'off').catch(() => undefined);
  }, []);
  return [on, change];
}
