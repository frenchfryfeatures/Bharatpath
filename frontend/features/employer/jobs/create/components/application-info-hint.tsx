"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Info } from "lucide-react";

/**
 * What an employer already receives with every application, so a screening
 * question does not ask for it again.
 *
 * Mirrors the backend's opened application (`ApplicantProfile` in
 * `applications/schemas.py`): the card's facts for every role, contact and
 * the CV only for owners and recruiters (`CONTACT_ROLES`), and nothing while
 * an integrity review hides the candidate. Change one, change the other.
 */
export const APPLICATION_INCLUDES: ReadonlyArray<{ label: string; note?: string }> = [
  { label: "Full name", note: "as the candidate gave it on BharatPath" },
  { label: "BharatPath Score and score band" },
  { label: "Years of experience" },
  { label: "Skills" },
  { label: "Badges for completed courses and mock interviews" },
  { label: "City and state" },
  { label: "Phone number and email", note: "owners and recruiters" },
  { label: "Their submitted resume (CV)", note: "owners and recruiters" },
];

export function ApplicationInfoHint() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex">
      <button
        ref={buttonRef}
        type="button"
        aria-label="What every application already includes"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="grid size-6 cursor-pointer place-items-center rounded-full text-[#687386] transition hover:bg-[#f1f3f6] hover:text-[#151b2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5F4DB2]"
      >
        <Info size={14} aria-hidden="true" />
      </button>
      {open ? (
        <span
          id={panelId}
          role="dialog"
          aria-label="What every application already includes"
          className="absolute left-0 top-full z-20 mt-2 w-[min(320px,calc(100vw-3rem))] rounded-[12px] border border-[#e1e5ea] bg-white p-4 text-left normal-case tracking-normal shadow-[0_12px_32px_rgba(19,26,38,0.14)]"
        >
          <span className="block text-[13px] font-semibold text-[#151b2b]">
            You already receive this with every application
          </span>
          <span className="mt-1 block text-xs leading-[17px] text-[#687386]">
            No need to ask for it again in a screening question.
          </span>
          <ul className="mt-3 flex flex-col gap-1.5">
            {APPLICATION_INCLUDES.map((item) => (
              <li key={item.label} className="text-xs leading-[17px] text-[#283247]">
                <span aria-hidden="true">• </span>
                {item.label}
                {item.note ? <span className="text-[#7b8493]"> ({item.note})</span> : null}
              </li>
            ))}
          </ul>
          <span className="mt-3 block text-[11px] leading-4 text-[#7b8493]">
            Viewers on your team see the same profile without contact details or the resume.
            Screening questions can&apos;t ask about age, gender, marriage, pregnancy or
            family.
          </span>
        </span>
      ) : null}
    </span>
  );
}
