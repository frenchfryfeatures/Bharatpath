"use client";

/**
 * A panel over the page: from the right on a wide screen, up from the bottom on a phone.
 * Keep it mounted and change `open`: one that is taken away has no time to leave. What
 * must wait until it has gone, such as another popup, goes in `onClosed`.
 *
 * `children` stand in a column as tall as the panel: give the part that scrolls
 * `min-h-0 flex-auto overflow-y-auto`.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { usePopupFocus } from "@/hooks/use-popup-focus";
import { useHeld, usePresence } from "@/hooks/use-presence";
import { useScrollLock } from "@/hooks/use-scroll-lock";

export interface SlidePanelProps {
  open: boolean;
  onClose: () => void;
  /** It has gone from the page. */
  onClosed?: () => void;
  /** What a screen reader calls it. */
  label: string;
  /** Something is being saved: Escape and a press outside do not close it. */
  busy?: boolean;
  children: ReactNode;
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

export function SlidePanel(props: Readonly<SlidePanelProps>) {
  const { open, onClose, onClosed, busy = false } = props;
  const { mounted } = usePresence(open);
  const { label, children } = useHeld(props, open);
  const panel = useRef<HTMLDivElement>(null);
  const wasMounted = useRef(false);

  useScrollLock(mounted);
  usePopupFocus(open, panel);

  useEffect(() => {
    if (wasMounted.current && !mounted) onClosed?.();
    wasMounted.current = mounted;
  }, [mounted, onClosed]);

  useEffect(() => {
    if (!open || busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose, open]);

  if (!mounted || typeof document === "undefined") return null;

  // The Tab key goes round inside the panel and never to the page behind it.
  const toLast = () => {
    const inside = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (inside.at(-1) ?? panel.current)?.focus();
  };

  return createPortal(
    <div
      data-scroll-lock-root
      data-popup="panel"
      data-state={open ? "open" : "closing"}
      inert={!open}
      className="fixed inset-0 z-[90] flex items-end justify-end overflow-hidden font-sans text-[#0A1931] sm:items-stretch"
    >
      <div
        data-popup-scrim
        aria-hidden="true"
        onClick={() => { if (!busy) onClose(); }}
        className={`absolute inset-0 bg-[#0A1931]/45 ${busy ? "" : "cursor-pointer"}`}
      />
      <span tabIndex={0} aria-hidden="true" onFocus={toLast} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[24px] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_0_48px_rgba(10,25,49,0.18)] outline-none sm:max-h-none sm:max-w-[440px] sm:rounded-none"
      >
        <span aria-hidden="true" className="mx-auto mb-1.5 mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[#DDD6C7] sm:hidden" />
        {children}
      </div>
      <span tabIndex={0} aria-hidden="true" onFocus={() => panel.current?.focus()} />
    </div>,
    document.body,
  );
}
