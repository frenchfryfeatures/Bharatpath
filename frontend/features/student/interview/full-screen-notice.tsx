"use client";

import { Maximize, TriangleAlert } from "lucide-react";

import { GlassBrand, GlassButton, GlassPanel } from "./glass";

/** Over everything: the interview waits, except for an answer being recorded. */
export function FullScreenNotice({ left, recording, real = false, onEnter, onLeave }: {
  /** They were in full screen and left it. */
  left: boolean;
  recording: boolean;
  /** An employer's own interview, not practice for one. */
  real?: boolean;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const Icon = left ? TriangleAlert : Maximize;
  return (
    <div role="alertdialog" aria-labelledby="full-screen-title" aria-describedby="full-screen-why"
      className="absolute inset-0 z-20 grid place-items-center bg-[#06080E]/60 p-4 backdrop-blur-2xl">
      <div className="absolute left-3.5 top-3.5 sm:left-6 sm:top-5"><GlassBrand /></div>
      <GlassPanel className="flex w-full max-w-[440px] flex-col items-center gap-3 rounded-[26px] p-7 text-center">
        <Icon size={32} className={left ? "text-[#FFC76B]" : ""} aria-hidden="true" />
        <h2 id="full-screen-title" className="text-[20px] font-semibold leading-[26px]">
          {left ? "You left full screen" : "This interview runs in full screen"}
        </h2>
        <p id="full-screen-why" className="text-[15px] leading-[22px] text-white/80">
          {left
            ? real
              ? "Go back to full screen to continue. The time does not stop while you are away."
              : "In a real interview, this can look like you are searching for answers. Go back to full screen to continue."
            : real
              ? "Close other windows and stay in full screen until you finish."
              : "Close other windows and stay in full screen until you finish, as in a real online interview."}
        </p>
        {recording && <p className="text-[15px] font-semibold leading-[22px] text-[#FFC76B]">Your answer is still being recorded.</p>}
        <GlassButton autoFocus className="mt-3" onClick={onEnter}>{left ? "Back to full screen" : "Go full screen"}</GlassButton>
        <GlassButton quiet onClick={onLeave}>Leave the interview</GlassButton>
      </GlassPanel>
    </div>
  );
}
