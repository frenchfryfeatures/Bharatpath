/**
 * Runs one employer's interview on this phone (2026-12-24): the clock, the
 * recorder and the requests around `interviewRun`, which decides what comes
 * next. The camera and the microphone are the screen's; `take` starts one.
 *
 * Leaving ends the answer being recorded, whether for another app or for
 * another screen on top of this one: neither phone records a camera it is not
 * showing. Its question is then asked again with its full time.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { setAudioModeAsync } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { beginAnswer, endAnswer, nextQuestion, sendAnswer, whyItFailed, type MyAiInterview } from '@/services/api/aiInterviews';
import { createRun, type InterviewRun, type RunView } from '@/utils/interviewRun';
import { deleteRecording, type TakeEvents, type TakeInProgress } from '@/utils/interviewTake';

const NOT_YET: RunView = { phase: 'preparing', question: null, turn: 0, redo: false, stored: 0, unsent: [], waiting: false };
/** The server refuses under a second, and a slow phone starts late. */
const SHORTEST_MS = 2_000;
const TICK_MS = 200;
const KEEP_AWAKE = 'ai-interview';

const LEFT = 'You left the interview, so that answer was not kept. Please answer the question again.';
const STOPPED = 'Your recording stopped by itself, so it was not kept. Please answer the question again.';
const NOT_STARTED = 'Recording did not start. Close any other app that is using your microphone or camera, then try again.';

export type RunningInterview = {
  view: RunView;
  leftMs: number;
  wholeMs: number;
  startNow: () => Promise<void>;
  finish: () => void;
  /** False for the first moments: a recording that short cannot be used. */
  canFinish: boolean;
  /** The question may be read aloud: never once the microphone is opening. */
  speaking: boolean;
  /** Why the last recording was not kept. */
  notice: string | null;
};

export function useAiInterviewRun({ interview, ready, take: begin, onOver }: {
  /** As it was started or come back to; null until then. */
  interview: MyAiInterview | null;
  /** The camera is on: the time to read may run. */
  ready: boolean;
  take: (wholeMs: number, on: TakeEvents) => Promise<TakeInProgress>;
  /** Everything is sent, or the server says it is over. */
  onOver: () => void;
}): RunningInterview {
  const run = useRef<InterviewRun<string> | null>(null);
  const take = useRef<TakeInProgress | null>(null);
  const opening = useRef(false);
  const away = useRef(false);
  const began = useRef(0);
  const told = useRef(false);
  const latest = useRef(begin);
  latest.current = begin;
  const [view, setView] = useState<RunView>(NOT_YET);
  const [starting, setStarting] = useState(false);
  const [gone, setGone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [left, setLeft] = useState<{ of: string; ms: number } | null>(null);
  const { phase, turn } = view;
  const answerMs = (interview?.answer_seconds ?? 0) * 1000;

  const leave = useCallback(() => {
    away.current = true;
    setGone(true);
    if (!take.current) return;
    take.current.discard();
    take.current = null;
    setNotice(LEFT);
    run.current?.lost();
  }, []);
  const comeBack = useCallback(() => {
    away.current = false;
    setGone(false);
    run.current?.wake();
  }, []);
  useFocusEffect(useCallback(() => {
    comeBack();
    return leave;
  }, [comeBack, leave]));

  useEffect(() => {
    if (!interview) return;
    const { id } = interview;
    let closed = false;
    /** Recordings on this phone, and whether each is on its way right now. */
    const files = new Map<string, boolean>();
    const forget = (uri: string) => {
      files.delete(uri);
      deleteRecording(uri);
    };
    const made = createRun<string>({
      total: interview.questions_total,
      asked: interview.questions,
      changed: () => { if (!closed) setView(made.view()); },
      server: {
        begin: (index) => beginAnswer(id, index),
        recorded: (index) => endAnswer(id, index),
        next: async () => (await nextQuestion(id)).questions,
        send: async ({ index, clip, durationMs }) => {
          files.set(clip, true);
          try {
            await sendAnswer(id, { index, uri: clip, durationMs, kind: interview.kind ?? interview.offered_kind });
          } catch (error) {
            // Tried again only for as long as this screen is open.
            if (closed || whyItFailed(error) !== 'again') forget(clip);
            else files.set(clip, false);
            throw error;
          }
          forget(clip);
        },
        why: whyItFailed,
      },
    });
    run.current = made;
    made.start();
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'background') leave();
      else if (state === 'active') comeBack();
    });
    return () => {
      closed = true;
      app.remove();
      take.current?.discard();
      take.current = null;
      made.stop();
      // One that is on its way is left to arrive, and deleted when it has.
      files.forEach((sending, uri) => { if (!sending) forget(uri); });
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    };
  }, [comeBack, interview, leave]);

  const startNow = useCallback(async () => {
    const running = run.current;
    if (opening.current || take.current || away.current || running?.view().phase !== 'reading') return;
    opening.current = true;
    setStarting(true);
    setNotice(null);
    let mine: TakeInProgress | null = null;
    /** Only the take in hand may speak: another may have followed it. */
    const over = (then: () => void) => {
      if (!mine || take.current !== mine) return false;
      take.current = null;
      then();
      return true;
    };
    try {
      mine = await latest.current(answerMs, {
        done: (uri, durationMs) => {
          // The screen closed as it finished.
          if (!over(() => running.took(uri, durationMs))) deleteRecording(uri);
        },
        failed: () => void over(() => {
          setNotice(STOPPED);
          running.lost();
        }),
      });
      if (away.current || run.current !== running || running.view().phase !== 'reading') {
        mine.discard();
        return;
      }
      take.current = mine;
      began.current = performance.now();
      running.began();
    } catch {
      setNotice(NOT_STARTED);
    } finally {
      opening.current = false;
      setStarting(false);
    }
  }, [answerMs]);

  // Pressed twice, "Start answering now" would land on "I have finished".
  const finish = useCallback(() => {
    if (performance.now() - began.current >= SHORTEST_MS) take.current?.finish();
  }, []);

  const wholeMs = phase === 'answering' ? answerMs : (interview?.read_seconds ?? 0) * 1000;
  // An answer's clock never waits. Reading waits until there is something to read.
  const clock = phase === 'answering' ? 'answer' : phase === 'reading' && ready && !gone ? 'read' : null;
  // Time measured for another question or step is not this one's.
  const timed = `${turn} ${phase}`;
  const leftMs = left?.of === timed ? left.ms : wholeMs;
  useEffect(() => {
    if (!clock) return;
    const ends = performance.now() + wholeMs;
    const tick = () => setLeft({ of: timed, ms: Math.max(0, ends - performance.now()) });
    tick();
    const ticking = setInterval(tick, TICK_MS);
    const end = setTimeout(() => (clock === 'answer' ? finish() : void startNow()), wholeMs);
    return () => {
      clearInterval(ticking);
      clearTimeout(end);
    };
  }, [clock, finish, startNow, timed, wholeMs]);

  const over = phase === 'sent' || phase === 'closed';
  useEffect(() => {
    if (!over || told.current) return;
    told.current = true;
    onOver();
  }, [onOver, over]);

  // An answer is two minutes with nobody touching the phone: a screen that
  // went dark in the middle would end the recording.
  const on = interview !== null && !over;
  useEffect(() => {
    if (!on) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => { void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined); };
  }, [on]);

  return {
    view,
    leftMs,
    wholeMs: wholeMs || 1,
    startNow,
    finish,
    canFinish: phase === 'answering' && wholeMs - leftMs >= SHORTEST_MS,
    speaking: phase === 'reading' && !starting && !gone,
    notice,
  };
}
