import type { ReactNode } from "react";
import { usePinnedBar } from "@/components/assistant/pinned-bar";
import { JobFooterWave } from "./job-hero-art";

export const ctaClass =
  "inline-flex min-h-[60px] w-full items-center justify-center gap-3 rounded-full px-6 py-4 text-[18px] font-semibold leading-6 transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60";
export const primaryCta = `${ctaClass} bg-[#5F4DB2] text-white hover:bg-[#4A3E8F]`;

export function JobFooter({ children }: { children: ReactNode }) {
  const bar = usePinnedBar();
  return (
    <div ref={bar} data-pinned-bar className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-24 bg-[#F1EDFB] px-4 pb-4 pt-2">
      <JobFooterWave />
      <div className="mx-auto flex max-w-[560px] flex-col gap-2">
        {children}
      </div>
    </div>
  );
}
