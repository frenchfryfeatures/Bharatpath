"use client";

/**
 * One question of an employer's interview, over the student's own camera or, for
 * audio, over rings that answer to their voice.
 *
 * There is one way on: read, answer once, next. No retake, no pause, and nothing
 * is said about how they look or sound: that is for practice interviews.
 */
import { CircleAlert, LoaderCircle, Mic, X } from "lucide-react";

import { CameraFrame } from "@/features/student/interview/camera-stage";
import { GlassBrand, GlassButton, GlassChip, GlassPanel } from "@/features/student/interview/glass";
import type { MyAiInterview } from "@/store/student/ai-interviews.api";

import type { RunView } from "./interview-run";
import { company, type InterviewKind } from "./interview-words";
import { QuestionVoice } from "./question-voice";
import { TimeRing } from "./time-ring";
import { Voice } from "./voice";

export type RunningInterview = {
  view: RunView;
  leftMs: number;
  wholeMs: number;
  startNow: () => void;
  finish: () => void;
  /** False for the first moments: a recording that short cannot be used. */
  canFinish: boolean;
};

const HURRY_MS = 30_000;
/** Longer than this and the question is set smaller, so it always fits. */
const LONG_QUESTION = 140;
const RECORDING = "#FF6B5E";
const AMBER = "#FFC76B";

export function QuestionStage({ run, interview, kind, stream, onLeave }: {
  run: RunningInterview;
  interview: MyAiInterview;
  kind: InterviewKind;
  stream: MediaStream | null;
  onLeave: () => void;
}) {
  const { view, leftMs, wholeMs } = run;
  const { stored } = view;
  const total = interview.questions_total;
  const { question } = view;
  const answering = view.phase === "answering";
  const hurry = answering && leftMs < HURRY_MS;

  return (
    <>
      <div className="flex items-center gap-2.5 sm:gap-3">
        <GlassBrand />
        <div role="img" aria-label={`${stored} of ${total} answers sent`} className="mx-auto flex max-w-[560px] flex-1 gap-1.5">
          {Array.from({ length: total }, (_, index) => (
            <span key={index} className={`h-1 flex-1 rounded-full ${index === question?.index ? "bg-white" : index < stored + view.unsent.length ? "bg-[#C9BEFF]" : "bg-white/30"}`} />
          ))}
        </div>
        <GlassPanel className="flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-medium">
          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: answering ? RECORDING : "#6FE3A5" }} />
          {answering ? "Recording" : kind === "VIDEO" ? "Camera on" : "Microphone on"}
        </GlassPanel>
        <GlassChip aria-label="Leave the interview" onClick={onLeave} className="w-11"><X size={18} aria-hidden="true" /></GlassChip>
      </div>

      {question && (
        <GlassPanel key={`${question.index}-${view.turn}`} className="bp-glass-arrive mx-auto w-full max-w-[760px] rounded-[26px] px-5 pb-5 pt-3.5 sm:px-7 sm:pb-6 sm:pt-4 short-wide:max-w-[1040px] short-wide:pb-3.5 short-wide:pt-2">
          <div className="flex min-h-9 items-center justify-between gap-3">
            <p className="text-[13px] font-medium leading-[18px] text-white/80">Question {question.index + 1} of {total}</p>
            {view.phase === "reading" && <QuestionVoice key={question.index} id={interview.id} index={question.index} />}
          </div>
          {view.redo && (
            <p role="alert" className="mt-1.5 flex items-start gap-2 text-[14px] font-medium leading-5 text-[#FFC76B]">
              <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
              Your answer to this question could not be used. Please answer it once more.
            </p>
          )}
          <h1 className={`mt-1.5 max-h-[26dvh] overflow-y-auto font-semibold tracking-[-0.01em] short-wide:mt-0 ${
            question.prompt.length > LONG_QUESTION ? "text-[18px] leading-[26px] sm:text-[20px] sm:leading-[29px]" : "text-[21px] leading-[29px] sm:text-[25px] sm:leading-[34px]"}`}>
            {question.prompt}
          </h1>
        </GlassPanel>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {kind === "VIDEO" ? <CameraFrame /> : (
          <div className="grid flex-1 place-items-center">
            <Voice stream={stream} className="h-32 w-32 sm:h-40 sm:w-40">
              <Mic size={40} aria-hidden="true" />
            </Voice>
          </div>
        )}
      </div>

      <GlassPanel className="mx-auto flex w-full max-w-[700px] flex-col gap-3.5 rounded-[26px] p-4 sm:px-6 sm:py-5">
        {question ? (
          <div className="flex flex-col items-stretch gap-3.5 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <TimeRing leftMs={leftMs} wholeMs={wholeMs} color={hurry ? AMBER : answering ? RECORDING : "#C9BEFF"} />
              <div className="min-w-0" aria-live="polite">
                <p className="text-[16px] font-semibold leading-[22px]">{answering ? "Recording your answer" : "Read the question"}</p>
                <p className={`mt-0.5 text-balance text-[14px] leading-5 ${hurry ? "font-medium text-[#FFC76B]" : "text-white/80"}`}>
                  {hurry ? "Less than 30 seconds left."
                    : answering ? "The next question comes when you finish or the time runs out."
                    : "Recording starts by itself when the time is up."}
                </p>
              </div>
            </div>
            <GlassButton className="sm:!w-auto sm:shrink-0" busy={answering && !run.canFinish} onClick={answering ? run.finish : run.startNow}>
              {answering ? "I have finished" : "Start answering now"}
            </GlassButton>
          </div>
        ) : (
          <div role="status" className="flex min-h-[84px] flex-col items-center justify-center gap-2.5 text-center">
            <LoaderCircle size={24} className="animate-spin" aria-hidden="true" />
            {view.phase === "sending" ? (
              <>
                <p className="text-[16px] font-semibold leading-[22px]">Sending your last {view.unsent.length === 1 ? "answer" : "answers"} to {company(interview)}</p>
                <p className="text-[14px] leading-5 text-white/80">Keep this page open until it is done.</p>
              </>
            ) : (
              <p className="text-[16px] font-semibold leading-[22px]">
                {stored + view.unsent.length === 0 ? "Preparing your first question" : "Preparing your next question"}
              </p>
            )}
          </div>
        )}
        <Delivery view={view} />
      </GlassPanel>
    </>
  );
}

/** Whether what they have recorded has left this device. */
function Delivery({ view }: { view: RunView }) {
  const names = view.unsent.map((index) => index + 1).join(" and ");
  if (view.waiting) {
    return (
      <p role="status" className="flex items-start gap-2.5 border-t border-white/15 pt-3.5 text-[14px] leading-5 text-[#FFC76B]">
        <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
        {view.unsent.length
          ? `Answer ${names} has not reached us yet. It is safe on this device and we keep trying. Check your internet connection and keep this page open.`
          : "This is taking longer than usual. We keep trying. Check your internet connection."}
      </p>
    );
  }
  if (!view.unsent.length || view.phase === "sending") return null;
  return <p className="border-t border-white/15 pt-3 text-[13px] leading-[18px] text-white/70">Sending answer {names}</p>;
}
