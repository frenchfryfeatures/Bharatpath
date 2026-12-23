"use client";

/** The small pieces the courses grid, a course's content and its analytics share. */

import { useEffect, useRef, type ReactNode } from "react";
import { GripVertical, X } from "lucide-react";

import { useScrollLock } from "@/hooks/use-scroll-lock";
import { getApiErrorMessage } from "@/lib/api/error-message";

export function editorError(error: unknown) {
  return getApiErrorMessage(error, "The course could not be updated. Please try again.");
}

export function FormAlert({ children }: { children: ReactNode }) {
  return <div role="alert" className="rounded-lg border border-[#f2c8c5] bg-[#fff7f6] px-3 py-2.5 text-[12px] text-[#b42318]">{children}</div>;
}

export function DragHandle({ label, onStep }: { label: string; onStep: (by: -1 | 1) => void }) {
  return (
    // A span, not a button: Firefox will not start a drag from a button.
    <span
      role="button"
      tabIndex={0}
      aria-label={`Move ${label}: drag it, or press the up and down arrow keys`}
      title="Drag to reorder"
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        onStep(event.key === "ArrowUp" ? -1 : 1);
      }}
      className="grid h-8 w-5 shrink-0 cursor-grab place-items-center text-[#98a0ae] active:cursor-grabbing"
    >
      <GripVertical size={15} />
    </span>
  );
}

export function CourseDrawer({ title, description, onClose, closeDisabled = false, wide = false, headerExtra, children }: {
  title: string;
  description: string;
  onClose: () => void;
  closeDisabled?: boolean;
  wide?: boolean;
  /** Beside the title: a status, for example. */
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  useScrollLock(true);

  // A question open over the drawer takes Escape first, and answering it
  // enables the drawer again before this same key press reaches the window. So
  // what counts is whether the drawer could close when the key went down.
  const blocked = useRef(false);
  useEffect(() => {
    const onKeyDownFirst = () => { blocked.current = closeDisabled; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !blocked.current) onClose();
    };
    window.addEventListener("keydown", onKeyDownFirst, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDownFirst, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [closeDisabled, onClose]);

  return (
    <div data-scroll-lock-root className="fixed inset-0 z-[100]">
      <button
        type="button"
        aria-label="Close drawer"
        disabled={closeDisabled}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#172033]/30 disabled:cursor-wait"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="course-drawer-title"
        aria-describedby="course-drawer-description"
        className={`absolute right-0 top-0 flex h-full max-w-full flex-col bg-white shadow-[-20px_0_60px_-24px_rgba(0,0,0,0.5)] ${wide ? "w-[620px]" : "w-[480px]"}`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#e5e8ee] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="course-drawer-title" className="text-[18px] font-semibold text-[#172033]">{title}</h2>
              {headerExtra}
            </div>
            <p id="course-drawer-description" className="mt-1 text-[12px] leading-[18px] text-[#7b8494]">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Close drawer"
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-[#7b8494] hover:bg-[#f5f6f8] hover:text-[#151b2b] disabled:cursor-wait disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

export function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg bg-[#f7f8fa] px-3.5 py-3"><p className="text-[10px] font-medium uppercase tracking-wide text-[#7b8494]">{label}</p><p className="mt-1 text-[16px] font-semibold text-[#172033]">{value}</p></div>;
}

export function StatusPill({ active, activeText, inactiveText }: { active: boolean; activeText: string; inactiveText: string }) {
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[9px] font-semibold uppercase tracking-wide ${active ? "bg-[#eef7f1] text-[#2f7b4b]" : "bg-[#f0f2f5] text-[#687182]"}`}>{active ? activeText : inactiveText}</span>;
}
