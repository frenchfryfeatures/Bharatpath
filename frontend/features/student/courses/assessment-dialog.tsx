"use client";

import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

import { useScrollLock } from "@/hooks/use-scroll-lock";

/** The sheet an assessment is taken in: the whole screen on a phone, a dialog on a computer. */
export function AssessmentDialog({ open, instead = false, title, subtitle, busy = false, footer, children, onClose }: {
  /** False while it leaves: whoever draws it keeps it for `usePresence`'s time. */
  open: boolean;
  /** It takes the place of another one, so it is simply there. */
  instead?: boolean;
  title: string;
  subtitle: string;
  /** Nothing closes it while answers are on their way. */
  busy?: boolean;
  footer: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useScrollLock(true);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      data-scroll-lock-root
      data-popup={instead && open ? undefined : "dialog"}
      data-state={open ? "open" : "closing"}
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={(event) => {
        // A question asked over this one closes by itself, and its cancel reaches here too.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-white p-0 font-sans text-[#0A1931] backdrop:bg-[#0A1931]/45 sm:m-auto sm:h-fit sm:max-h-[calc(100dvh-3rem)] sm:max-w-[680px] sm:rounded-[22px] sm:border sm:border-[#E7E0D4] sm:shadow-[0_24px_80px_rgba(10,25,49,0.22)]"
    >
      {/* Two pixels shorter than the dialog, whose border counts in its height. */}
      <div className="flex h-dvh flex-col sm:h-auto sm:max-h-[calc(100dvh-3rem-2px)]">
        <header className="flex items-start gap-3 border-b border-[#F0EBDF] px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="break-words text-[17px] font-semibold leading-6 sm:text-[19px]">{title}</h2>
            <p className="mt-0.5 text-[12px] leading-5 text-[#5F6B80]">{subtitle}</p>
          </div>
          <button type="button" aria-label="Close assessment" disabled={busy} onClick={onClose} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F6B80] hover:bg-[#F4F1FA] focus-visible:outline-2 focus-visible:outline-[#5F4DB2] disabled:opacity-50"><X size={19} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
        <footer className="border-t border-[#F0EBDF] bg-white px-5 py-4 sm:px-6">{footer}</footer>
      </div>
    </dialog>
  );
}

export const dialogButton = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-6 text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-60";
export const dialogPrimary = `${dialogButton} bg-[#5F4DB2] text-white hover:bg-[#4A3E8F]`;
export const dialogSecondary = `${dialogButton} border border-[#DDD6C7] bg-white text-[#0A1931] hover:bg-[#F7F4EC]`;
