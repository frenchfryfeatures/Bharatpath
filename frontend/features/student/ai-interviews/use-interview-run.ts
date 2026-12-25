"use client";

/** Runs one interview in this page: the clock, the recorder and the requests
 * around `interview-run`, which decides what comes next. */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  useBeginAiInterviewAnswerMutation,
  useEndAiInterviewAnswerMutation,
  useIssueAiInterviewUploadMutation,
  useNextAiInterviewQuestionMutation,
  useStoreAiInterviewAnswerMutation,
  type MyAiInterview,
} from "@/store/student/ai-interviews.api";

import { createRun, type InterviewRun, type RunView } from "./interview-run";
import { whyFailed, type InterviewKind } from "./interview-words";
import { recordTake, type TakeInProgress } from "./record-take";
import type { RunningInterview } from "./question-stage";

const NOT_YET: RunView = { phase: "preparing", question: null, turn: 0, redo: false, stored: 0, unsent: [], waiting: false };
/** The server refuses under a second, and a slow device starts late. */
const SHORTEST_MS = 2_000;
const TICK_MS = 200;

export function useInterviewRun({ interview, kind, stream, ready, onOver }: {
  /** As it was started or come back to; null until then. */
  interview: MyAiInterview | null;
  kind: InterviewKind;
  stream: MediaStream | null;
  /** The student can see the question: the time to read it may run. */
  ready: boolean;
  /** Everything is sent, or the server says it is over. */
  onOver: () => void;
}): RunningInterview {
  const [begin] = useBeginAiInterviewAnswerMutation();
  const [recorded] = useEndAiInterviewAnswerMutation();
  const [next] = useNextAiInterviewQuestionMutation();
  const [ticket] = useIssueAiInterviewUploadMutation();
  const [store] = useStoreAiInterviewAnswerMutation();
  const run = useRef<InterviewRun<Blob> | null>(null);
  const take = useRef<TakeInProgress | null>(null);
  const began = useRef(0);
  const told = useRef(false);
  const [view, setView] = useState<RunView>(NOT_YET);
  const [left, setLeft] = useState<{ of: string; ms: number } | null>(null);
  const { phase, turn } = view;

  useEffect(() => {
    if (!interview) return;
    const { id } = interview;
    const made = createRun<Blob>({
      total: interview.questions_total,
      asked: interview.questions,
      changed: () => setView(made.view()),
      server: {
        begin: (index) => begin({ id, index }).unwrap(),
        recorded: (index) => recorded({ id, index }).unwrap(),
        next: async () => (await next(id).unwrap()).questions,
        send: async ({ index, clip, durationMs }) => {
          const { url } = await ticket({ id, index }).unwrap();
          const response = await fetch(url, { method: "PUT", headers: { "Content-Type": clip.type }, body: clip });
          if (!response.ok) throw new Error("The recording was not accepted by storage.");
          await store({ id, index, durationMs }).unwrap();
        },
        why: whyFailed,
      },
    });
    run.current = made;
    made.start();
    const wake = () => made.wake();
    window.addEventListener("online", wake);
    return () => {
      window.removeEventListener("online", wake);
      take.current?.discard();
      take.current = null;
      made.stop();
    };
  }, [begin, interview, next, recorded, store, ticket]);

  const startNow = useCallback(() => {
    if (!stream || take.current || run.current?.view().phase !== "reading") return;
    take.current = recordTake(stream, kind, {
      done: (clip, durationMs) => {
        take.current = null;
        run.current?.took(clip, durationMs);
      },
      failed: () => {
        take.current = null;
        run.current?.lost();
      },
    });
    began.current = performance.now();
    run.current.began();
  }, [kind, stream]);
  // Pressed twice, "Start answering now" would land on "I have finished".
  const finish = useCallback(() => {
    if (performance.now() - began.current >= SHORTEST_MS) take.current?.finish();
  }, []);

  const wholeMs = (phase === "answering" ? interview?.answer_seconds ?? 0 : interview?.read_seconds ?? 0) * 1000;
  // An answer's clock never waits. Reading waits until there is something to read.
  const clock = phase === "answering" ? "answer" : phase === "reading" && ready ? "read" : null;
  // Time measured for another question or step is not this one's.
  const timed = `${turn} ${phase}`;
  const leftMs = left?.of === timed ? left.ms : wholeMs;
  useEffect(() => {
    if (!clock) return;
    const ends = performance.now() + wholeMs;
    const tick = () => setLeft({ of: timed, ms: Math.max(0, ends - performance.now()) });
    tick();
    const ticking = setInterval(tick, TICK_MS);
    // One timer for the end: a hidden tab may slow the ticking down.
    const end = setTimeout(clock === "answer" ? finish : startNow, wholeMs);
    return () => {
      clearInterval(ticking);
      clearTimeout(end);
    };
  }, [clock, finish, startNow, timed, wholeMs]);

  const over = phase === "sent" || phase === "closed";
  useEffect(() => {
    if (!over || told.current) return;
    told.current = true;
    onOver();
  }, [onOver, over]);

  // What was recorded and not sent would go with the page.
  const atRisk = phase === "answering" || view.unsent.length > 0;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  // A screen that goes dark in the middle would end the recording.
  const on = interview !== null && !over;
  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    void navigator.wakeLock?.request("screen").then((held) => {
      if (done) void held.release();
      else lock = held;
    }).catch(() => undefined);
    return () => {
      done = true;
      void lock?.release().catch(() => undefined);
    };
  }, [on]);

  return {
    view,
    leftMs,
    wholeMs: wholeMs || 1,
    startNow,
    finish,
    canFinish: phase === "answering" && wholeMs - leftMs >= SHORTEST_MS,
  };
}
