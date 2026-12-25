"use client";

/** The last look before an employer's interview starts. Nothing is recorded
 * here, and it does not start until the microphone has heard them: silence
 * cannot be recorded again. */
import { Check, CircleAlert, Mic } from "lucide-react";
import { useState } from "react";

import { CameraFrame } from "@/features/student/interview/camera-stage";
import { GlassBrand, GlassButton, GlassPanel } from "@/features/student/interview/glass";

import type { InterviewKind } from "./interview-words";
import { Voice } from "./voice";

export function GetReady({ kind, stream, resuming, busy, error, onStart, onBack }: {
  kind: InterviewKind;
  stream: MediaStream | null;
  resuming: boolean;
  busy: boolean;
  error: string | null;
  onStart: () => void;
  onBack: () => void;
}) {
  const [heard, setHeard] = useState(false);
  const [asked, setAsked] = useState(false);
  const video = kind === "VIDEO";
  return (
    <>
      <div className="flex"><GlassBrand /></div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {video ? <CameraFrame /> : (
          <div className="grid flex-1 place-items-center">
            <Voice stream={stream} onHeard={() => setHeard(true)} className="h-32 w-32 sm:h-40 sm:w-40"><Mic size={40} aria-hidden="true" /></Voice>
          </div>
        )}
      </div>
      <GlassPanel className="mx-auto flex w-full max-w-[560px] flex-col gap-4 rounded-[26px] p-5 sm:p-6">
        <div>
          <h1 className="text-[20px] font-semibold leading-[27px]">{video ? "Check your camera and microphone" : "Check your microphone"}</h1>
          <p className="mt-1 text-[14px] leading-5 text-white/80">
            {video ? "Keep your face and shoulders inside the corners, with light in front of you. " : ""}
            Nothing is recorded yet.
          </p>
        </div>
        <div role="status" className="flex items-center gap-3.5">
          {video ? <Voice stream={stream} onHeard={() => setHeard(true)} className="h-9 w-9 shrink-0"><Mic size={17} aria-hidden="true" /></Voice>
            : <Mic size={18} className="shrink-0" aria-hidden="true" />}
          <p className="text-[15px] font-medium leading-[21px]">{heard ? "We can hear you." : "Say hello, so we know your microphone works."}</p>
          {heard && <Check size={18} className="shrink-0 text-[#6FE3A5]" aria-hidden="true" />}
        </div>
        {(error || (asked && !heard)) && (
          <p role="alert" className="flex items-start gap-2.5 text-[14px] font-medium leading-5 text-[#FFC76B]">
            <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            {error ?? "We have not heard you yet. Speak closer to the microphone, and check that it is not muted."}
          </p>
        )}
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
          <GlassButton busy={busy} onClick={() => (heard ? onStart() : setAsked(true))}>{resuming ? "Continue interview" : "Start interview"}</GlassButton>
          <GlassButton quiet onClick={onBack}>Go back</GlassButton>
        </div>
      </GlassPanel>
    </>
  );
}
