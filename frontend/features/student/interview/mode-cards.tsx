/** Audio or video, each with its own price. */
import { CircleCheck, Mic, Video, type LucideIcon } from "lucide-react";

import type { InterviewMode } from "@/store/student/learning.api";

const COPY: Record<InterviewMode, { icon: LucideIcon; title: string; body: string; note?: string }> = {
  AUDIO: {
    icon: Mic,
    title: "Audio interview",
    body: "Use your microphone and get feedback on your answers.",
  },
  VIDEO: {
    icon: Video,
    title: "Video interview",
    body: "Use your camera and microphone. Get feedback on your answers, framing and eye contact.",
    note: "Ages 18+",
  },
};

export function ModeCards({ prices, available, value, busy, onChange }: {
  /** "₹499", or that one is already paid for. */
  prices: Record<InterviewMode, string>;
  available: Record<InterviewMode, boolean>;
  value: InterviewMode | null;
  busy: boolean;
  onChange: (mode: InterviewMode) => void;
}) {
  return (
    <fieldset disabled={busy}>
      <legend className="text-[17px] font-semibold text-[#0A1931]">Choose your interview</legend>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(["AUDIO", "VIDEO"] as const).map((mode) => {
          const { icon: Icon, title, body, note } = COPY[mode];
          const chosen = mode === value;
          return (
            <label
              key={mode}
              className={`flex gap-3.5 rounded-2xl border-[1.5px] p-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#5F4DB2] ${
                !available[mode] ? "cursor-not-allowed border-[#E7E0D4] bg-[#F6F4EF]" :
                chosen ? "cursor-pointer border-[#5F4DB2] bg-[#F8F6FF]" : "cursor-pointer border-[#E7E0D4] bg-white hover:border-[#C9BEEB]"
              }`}
            >
              <input
                type="radio"
                name="interview-mode"
                value={mode}
                checked={chosen}
                disabled={!available[mode]}
                onChange={() => onChange(mode)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${
                  chosen ? "bg-[#5F4DB2] text-white" : "bg-[#F1EAF7] text-[#5F4DB2]"
                }`}
              >
                <Icon size={21} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-h-6 items-center justify-between gap-2 text-[15px] font-semibold leading-6 text-[#0A1931]">
                  {title}
                  {chosen ? <CircleCheck size={19} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" /> :
                    <span className="size-4 shrink-0 rounded-full border border-[#A0A8B5]" aria-hidden="true" />}
                </span>
                <span className="mt-0.5 flex-1 text-[13px] leading-5 text-[#5F6B80]">{body}</span>
                <span className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 text-[15px] font-semibold leading-5 text-[#4A3E8F]">
                  {available[mode] ? prices[mode] : "Currently unavailable"}
                  {note && <span className="text-[13px] font-medium text-[#5F6B80]">{note}</span>}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
