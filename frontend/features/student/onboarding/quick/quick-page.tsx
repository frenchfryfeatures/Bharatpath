"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import { BackArrow } from "../components/step-top";
import { PillButton } from "../components/ui";

const TOTAL = 5;

/** One of the five quick screens: where they are, one question, and the way on. */
export function QuickPage({ step, title, subtitle, onBack, onContinue, continueLabel = "Continue", skip, busy = false, notSaved = false, enterGoesOn = false, children }: {
  step: number;
  title: string;
  subtitle: string;
  onBack: () => void;
  onContinue: () => void;
  continueLabel?: string;
  /** Shown only where the answer is not needed. */
  skip?: () => void;
  busy?: boolean;
  notSaved?: boolean;
  /** On a screen with lists, Enter adds to a list and must not leave the page. */
  enterGoesOn?: boolean;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const pinnedBar = usePinnedBar();
  // Leaving a box may still add what was typed in it, so that comes first.
  const go = () => {
    if (busy) return;
    (document.activeElement as HTMLElement | null)?.blur();
    onContinue();
  };
  // Each screen is a new page to somebody who cannot see it change.
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form noValidate className="mx-auto flex w-full max-w-[640px] flex-col gap-5" onSubmit={(event) => { event.preventDefault(); if (enterGoesOn) go(); }}>
      <div className="flex items-center gap-3.5">
        <BackArrow onClick={onBack} disabled={busy} />
        <div className="min-w-0 flex-1 flex flex-col gap-2">
          <p className="m-0 text-[11px] font-bold uppercase leading-3 tracking-[0.12em] text-[#5F6B80]">{`Step ${step} of ${TOTAL}`}</p>
          <div role="progressbar" aria-label="Your progress" aria-valuemin={1} aria-valuemax={TOTAL} aria-valuenow={step} aria-valuetext={`Step ${step} of ${TOTAL}`} className="flex gap-1.5">
            {Array.from({ length: TOTAL }, (_, i) => <div key={i} className={`h-1 flex-1 rounded-full ${i < step ? "bg-[#5F4DB2]" : "bg-[#E7E0D4]"}`} />)}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <h1 ref={heading} tabIndex={-1} className="m-0 text-[26px] font-semibold leading-8 tracking-[-0.02em] text-[#0A1931] outline-none">{title}</h1>
        <p className="m-0 text-[15px] leading-[22px] text-[#5F6B80]">{subtitle}</p>
      </div>
      {children}
      <div ref={pinnedBar} data-pinned-bar className="sticky bottom-0 z-20 flex flex-col gap-1.5 border-t border-[#E7E0D4] bg-[#FFFCF7]/95 pt-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] backdrop-blur">
        <p role="status" className={notSaved ? "m-0 text-[13px] leading-[19px] text-[#993A22]" : "sr-only"}>{notSaved ? "Not saved yet. Your answers are kept in this browser." : ""}</p>
        <div className="flex flex-col gap-1.5 sm:flex-row-reverse sm:items-center sm:justify-start sm:gap-3">
          <PillButton size="compact" type={enterGoesOn ? "submit" : "button"} onClick={enterGoesOn ? undefined : go}
            // The box keeps the cursor until then: a page that grows under the pointer loses the click.
            onMouseDown={(event) => event.preventDefault()} isLoading={busy} className="sm:min-w-[220px]">{continueLabel}</PillButton>
          {skip && <PillButton variant="ghost" onClick={skip} disabled={busy} className="min-h-11 !text-[15px] !font-semibold text-[#5F4DB2]">Skip for now</PillButton>}
        </div>
      </div>
    </form>
  );
}
