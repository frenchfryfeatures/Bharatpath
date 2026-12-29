"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { OUTLINE_BUTTON } from "@/features/student/onboarding/components/ui";
import { useScrollLock } from "@/hooks/use-scroll-lock";

/** Every resume preview: a popup over the dimmed page, with the pages
 *  scrolling inside it. Closes on Escape, the X, or a click outside. */
export function ResumePreviewDialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useScrollLock(true);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      opener?.focus();
    };
  }, []);

  return createPortal(
    // The scroll lock freezes everything outside data-scroll-lock-root,
    // so without it the preview's own pages cannot scroll.
    <div data-scroll-lock-root onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} className="fixed inset-0 z-[130] flex items-center cursor-pointer justify-center bg-[#151b2b]/60 p-4 sm:p-8">
      <div role="dialog" aria-modal="true" aria-label="Resume preview" className="flex h-full w-full max-w-[820px] cursor-auto flex-col rounded-[20px] bg-[#FFFCF7] p-3 font-sans sm:p-5">
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold text-[#0A1931]">Resume preview</h2>
          <button ref={closeButton} type="button" aria-label="Close resume preview" onClick={onClose} className={`grid h-10 w-10 place-items-center rounded-full ${OUTLINE_BUTTON}`}><X size={20} aria-hidden="true" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
