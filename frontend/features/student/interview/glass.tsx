"use client";

/**
 * Black glass over the student's own picture. White text on it stays readable
 * over a bright wall: what is behind is blurred and darkened first.
 */
import { LoaderCircle } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { BrandIcon } from "@/components/common/brand-icon";
import { BrandWordmark } from "@/components/common/brand-wordmark";

const PANEL =
  "border border-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_18px_50px_-20px_rgba(0,0,0,0.7)] backdrop-blur-[22px] backdrop-brightness-75 backdrop-saturate-150 " +
  // Light falling across the glass from the top left, over the black.
  "bg-[linear-gradient(135deg,rgba(255,255,255,0.10),rgba(255,255,255,0.02)_38%,transparent_70%),linear-gradient(rgba(6,8,14,0.60),rgba(6,8,14,0.72))]";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function GlassPanel({ className = "", ...rest }: ComponentPropsWithoutRef<"div">) {
  return <div {...rest} className={`${PANEL} ${className}`} />;
}

/** BharatPath, at the top left of every camera screen. The mark and "Bharat" are
 * navy, which black glass would swallow, so the whole of it sits on white (the
 * client, 2026-12-25). A narrow screen has room for the mark alone. */
export function GlassBrand() {
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-white px-3 shadow-[0_18px_50px_-20px_rgba(0,0,0,0.7)] sm:pl-3.5 sm:pr-5">
      <BrandIcon className="h-[22px] w-[22px]" sizes="22px" />
      <span aria-hidden="true" className="hidden text-[18px] font-bold leading-none tracking-[-0.01em] sm:block"><BrandWordmark /></span>
    </div>
  );
}

/** A small round or pill-shaped control on glass of its own. */
export function GlassChip({ className = "", ...rest }: ComponentPropsWithoutRef<"button">) {
  return (
    <button
      type="button"
      {...rest}
      className={`${PANEL} ${FOCUS} inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full transition-colors hover:border-white/40 ${className}`}
    />
  );
}

/** White on the glass for the one thing to do next, an outline for the rest. */
export function GlassButton({ children, icon, quiet = false, busy = false, autoFocus = false, onClick, className = "" }: {
  children: ReactNode;
  icon?: ReactNode;
  quiet?: boolean;
  busy?: boolean;
  autoFocus?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      className={`inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-semibold leading-5 transition-colors disabled:cursor-wait disabled:opacity-70 ${FOCUS} ${
        quiet ? "border border-white/20 bg-white/10 text-white hover:bg-white/20" : "bg-white text-[#0A1931] hover:bg-[#E9E4FB]"
      } ${className}`}
    >
      {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function TipsSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Live tips"
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors ${FOCUS} ${on ? "bg-[#7E6BD6]" : "bg-white/25"}`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition-transform motion-reduce:transition-none ${on ? "translate-x-5" : ""}`}
      />
    </button>
  );
}
