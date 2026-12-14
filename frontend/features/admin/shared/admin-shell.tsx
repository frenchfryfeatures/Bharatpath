"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { useScrollLock } from "@/hooks/use-scroll-lock";

export function Drawer({
  open,
  title,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  useScrollLock(open);

  if (!open) return null;

  return (
    <div data-scroll-lock-root className="fixed inset-0 z-50 flex justify-end bg-[#141b2e]/30" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close drawer" onClick={onClose} />
      <section className="relative h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-[#687182] hover:bg-[#f5f6f8]" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
