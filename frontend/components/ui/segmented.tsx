"use client";

import { useId } from "react";

export interface SegmentedProps<T extends string> {
  /** What a screen reader calls the group. */
  label: string;
  options: readonly { value: T; label: string }[];
  /** Null while nothing is chosen yet. */
  value: T | null | undefined;
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** One choice out of two or three, side by side. Real radio buttons, so the arrow keys work by themselves. */
export function Segmented<T extends string>({ label, options, value, onChange, disabled = false }: Readonly<SegmentedProps<T>>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full gap-[3px] rounded-full border border-[#E7E0D4] bg-[#F7F4EC] p-[3px]">
      {options.map((option) => (
        <label
          key={option.value}
          className="relative flex min-h-[34px] flex-1 cursor-pointer items-center justify-center rounded-full px-2 text-center text-[14px] font-medium leading-5 text-[#3A4761] transition-colors hover:text-[#0A1931] has-[:checked]:bg-[#5F4DB2] has-[:checked]:font-semibold has-[:checked]:text-white has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#5F4DB2]"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
