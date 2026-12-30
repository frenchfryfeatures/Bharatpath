"use client";

/** Every filter on the student website: one head, one kind of choice, one foot. */
import { Loader2, X } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";

import { SlidePanel } from "@/components/ui/slide-panel";
import { fieldClass } from "@/features/student/onboarding/components/ui";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]";

interface FilterPanelProps {
  open: boolean;
  onClose: () => void;
  /** It has gone from the page. */
  onClosed?: () => void;
  /** The line under the name. Its room is kept when it is "", and there is none when it is left out. */
  subtitle?: string;
  warn?: boolean;
  onReset: () => void;
  onApply: () => void;
  apply?: string;
  disabled?: boolean;
  /** `apply` is being worked out again: it keeps its look, and can be pressed whatever it last said. */
  busy?: boolean;
  children: ReactNode;
}

export function FilterPanel({
  open, onClose, onClosed, subtitle, warn = false, onReset, onApply, apply = "Apply filters", disabled = false, busy = false, children,
}: Readonly<FilterPanelProps>) {
  return (
    <SlidePanel open={open} onClose={onClose} onClosed={onClosed} label="Filters">
      <header className="flex shrink-0 items-center gap-3 border-b border-[#F0EBDF] px-5 pb-3.5 pt-2 sm:pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[19px] font-semibold leading-[25px] tracking-[-0.3px] text-[#0A1931]">Filters</h2>
          {subtitle !== undefined && (
            <p aria-live="polite" className={`mt-0.5 min-h-[18px] text-[13px] leading-[18px] ${warn ? "text-[#9A4B12]" : "text-[#5F6B80]"}`}>{subtitle}</p>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close filters" className={`grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-[#F7F4EC] text-[#0A1931] transition-colors hover:bg-[#F0EBDF] ${FOCUS}`}>
          <X size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </header>
      <div className="flex min-h-0 flex-auto flex-col gap-[22px] overflow-y-auto overscroll-contain px-5 py-[18px]">{children}</div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-[#F0EBDF] px-5 py-3">
        <button type="button" onClick={onReset} className={`min-h-12 cursor-pointer rounded-full px-3.5 text-[15px] font-semibold leading-5 text-[#5F4DB2] transition-colors hover:text-[#4A3E8F] ${FOCUS}`}>Reset</button>
        <button
          type="button"
          onClick={onApply}
          disabled={disabled && !busy}
          aria-busy={busy || undefined}
          className={`relative min-h-12 min-w-0 flex-1 cursor-pointer rounded-full px-11 text-[15px] font-semibold leading-5 text-white transition-colors disabled:cursor-not-allowed ${disabled ? "bg-[#B9B2D6]" : "bg-[#5F4DB2] hover:bg-[#4A3E8F]"} ${FOCUS}`}
        >
          {/* Beside the words and not in their row, which would move them each time it comes and goes. */}
          {busy && <Loader2 size={18} aria-hidden="true" className="absolute left-[18px] top-[15px] animate-spin" />}
          <span className="block truncate">{apply}</span>
        </button>
      </footer>
    </SlidePanel>
  );
}

export function FilterSection({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2.5">
      <h3 id={id} className="text-[14px] font-semibold leading-5 text-[#0A1931]">{title}</h3>
      {children}
    </div>
  );
}

interface FilterChipProps {
  label: string;
  /** What a screen reader says in place of the label. */
  spoken?: string;
  chosen: boolean;
  onPress: () => void;
}

/** Its border is there chosen or not, so choosing it moves nothing beside it. */
export function FilterChip({ label, spoken, chosen, onPress }: Readonly<FilterChipProps>) {
  return (
    <button
      type="button"
      aria-label={spoken}
      aria-pressed={chosen}
      onClick={onPress}
      className={`min-h-9 max-w-full cursor-pointer truncate rounded-[18px] border px-3.5 py-[7px] text-[13px] font-medium leading-[18px] transition-colors ${chosen ? "border-[#5F4DB2] bg-[#F1EAF7] text-[#4A3E8F]" : "border-[#E7E0D4] bg-white text-[#3A4761] hover:border-[#C9BEEB]"} ${FOCUS}`}
    >
      {label}
    </button>
  );
}

type FilterChipsProps<T> = {
  options: readonly { label: string; value: T }[];
  value: T | null | undefined;
} & (
  | { clearable?: false; onChange: (value: T) => void }
  /** Pressing the chosen one takes the choice back. */
  | { clearable: true; onChange: (value: T | undefined) => void }
);

export function FilterChips<T>(props: Readonly<FilterChipsProps<T>>) {
  return (
    <div className="flex flex-wrap gap-2">
      {props.options.map((option) => {
        const chosen = option.value === props.value;
        return (
          <FilterChip
            key={option.label}
            label={option.label}
            chosen={chosen}
            onPress={() => {
              if (chosen && props.clearable) props.onChange(undefined);
              else props.onChange(option.value);
            }}
          />
        );
      })}
    </div>
  );
}

/** The box to type in, the same as a form's. `children` stand at its right end, such as a button that clears it. */
export function FilterBox({ children, className = "", ...input }: Readonly<ComponentProps<"input">>) {
  return (
    <div className="relative">
      <input {...input} className={`${fieldClass} border-[#DDD6C7] ${children ? "pr-11" : ""} ${className}`} />
      {children && <div className="absolute inset-y-0 right-1 flex items-center">{children}</div>}
    </div>
  );
}
