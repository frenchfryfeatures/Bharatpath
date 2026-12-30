"use client";

import { CARD } from "./analytics/ui";
import { Info } from "lucide-react";
import { useId, type ReactNode } from "react";

export const panel = CARD + " min-w-0 p-5 sm:p-6";
export const field =
  "block min-h-10 w-full min-w-0 rounded-xl border border-[#e7e7ea] bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-zinc-50";
const button =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
export const btn = button + " border border-[#e7e7ea] bg-transparent text-[#52525b] hover:bg-zinc-50";
export const primary = button + " bg-blue-600 text-white hover:bg-blue-700";

export function Help({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={`About ${label}`}
        className="inline-grid size-6 shrink-0 place-items-center rounded-full align-middle text-[#71717a] hover:bg-blue-50 hover:text-blue-700"
        onClick={(event) => {
          const note = document.getElementById(id);
          if (!note) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const above = rect.bottom > window.innerHeight / 2;
          note.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - 356)) + "px";
          note.style.top = above ? "auto" : rect.bottom + 6 + "px";
          note.style.bottom = above ? window.innerHeight - rect.top + 6 + "px" : "auto";
        }}
      >
        <Info size={16} aria-hidden />
      </button>
      <span
        id={id}
        popover="auto"
        role="note"
        className="fixed inset-auto m-0 max-h-[42dvh] w-[344px] max-w-[calc(100vw-24px)] overflow-auto rounded-xl border border-[#e7e7ea] bg-white p-4 text-left text-[13px] font-normal leading-5 text-[#52525b] shadow-xl"
      >
        {children}
      </span>
    </>
  );
}
