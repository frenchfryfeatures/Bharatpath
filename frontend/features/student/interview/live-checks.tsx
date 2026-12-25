"use client";

/** What an interviewer would notice, checked as it happens: always there,
 * never loud. A state is said by its icon and its words, not by colour alone. */
import { Check, Eye, Lightbulb, ScanFace, Sun, TriangleAlert, UserRound, type LucideIcon } from "lucide-react";

import type { CheckCode, LiveCheck } from "./camera-checks";
import { GlassPanel } from "./glass";

const ICONS: Record<CheckCode, LucideIcon> = { IN_FRAME: ScanFace, FACING: Eye, LIGHT: Sun, ALONE: UserRound };
const SPOKEN = { ok: "fine", fix: "needs fixing", waiting: "not checked yet" } as const;

/** Four across, for the bar at the foot of a narrow screen. */
export function LiveChecksRow({ checks, className = "" }: { checks: LiveCheck[]; className?: string }) {
  return (
    <ul className={`flex justify-between gap-1 ${className}`}>
      {checks.map(({ code, state, label }) => {
        const Icon = state === "fix" ? TriangleAlert : ICONS[code];
        return (
          <li key={code} className={`flex flex-1 flex-col items-center gap-1.5 text-center ${state === "waiting" ? "opacity-60" : ""} ${state === "fix" ? "text-[#FFC76B]" : "text-white"}`}>
            <Icon size={20} aria-hidden="true" />
            <span className="whitespace-nowrap text-[11px] font-medium leading-[14px]">{label}</span>
            <span className="sr-only">{SPOKEN[state]}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Beside the picture on a wide screen. */
export function LiveChecksPanel({ checks }: { checks: LiveCheck[] }) {
  return (
    <GlassPanel className="rounded-[24px] px-5 py-4">
      <p className="text-[13px] font-medium leading-5 text-white/80">What an interviewer sees</p>
      <ul className="mt-2">
        {checks.map(({ code, state, label }) => {
          const Icon = ICONS[code];
          return (
            <li key={code} className={`flex items-center gap-3 py-2 text-[15px] font-medium leading-5 ${state === "fix" ? "text-[#FFC76B]" : state === "waiting" ? "text-white/65" : "text-white"}`}>
              <Icon size={19} className="shrink-0" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {state === "ok" && <Check size={17} strokeWidth={2.5} className="shrink-0 text-[#6FE3A5]" aria-hidden="true" />}
              {state === "fix" && <TriangleAlert size={17} className="shrink-0" aria-hidden="true" />}
              <span className="sr-only">{SPOKEN[state]}</span>
            </li>
          );
        })}
      </ul>
    </GlassPanel>
  );
}

/** Seen, never announced: a screen reader would speak it into the recording. */
export function TipCard({ text, className = "" }: { text: string; className?: string }) {
  return (
    <GlassPanel className={`bp-glass-arrive flex items-center gap-3 rounded-[20px] px-4 py-3.5 ${className}`}>
      <Lightbulb size={20} className="shrink-0 text-[#FFC76B]" aria-hidden="true" />
      <p className="text-[15px] font-medium leading-[21px]">{text}</p>
    </GlassPanel>
  );
}
