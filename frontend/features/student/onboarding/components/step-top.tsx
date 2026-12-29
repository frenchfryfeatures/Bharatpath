import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export function BackArrow({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label="Back" onClick={onClick} disabled={disabled}
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-[#DDD6C7] bg-white text-[#0A1931] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-50">
      <ArrowLeft size={20} aria-hidden="true" />
    </button>
  );
}

/** The name of a page of the resume part, with the way back beside it. */
export function StepTop({ title, onBack, busy }: { title: ReactNode; onBack?: () => void; busy?: boolean }) {
  return (
    <header className="flex items-center gap-3.5 border-b border-[#F0EBDF] pb-3">
      {onBack && <BackArrow onClick={onBack} disabled={busy} />}
      <h1 className="m-0 min-w-0 text-[24px] font-semibold leading-[30px] tracking-[-0.01em] text-[#0A1931]">{title}</h1>
    </header>
  );
}
