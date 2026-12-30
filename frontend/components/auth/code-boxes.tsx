"use client";

import { useEffect, useId, useRef, useState } from "react";

export const CODE_LENGTH = 6;

interface CodeBoxesProps {
  id?: string;
  /** Read out with the field: "Verification code". */
  label: string;
  value: string;
  onChange: (code: string) => void;
  /** All six are in. Called once for each code, and again only after it was changed. */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  error?: string | null;
  autoFocus?: boolean;
}

/**
 * Six boxes for an emailed code. They are one text box to the browser, so
 * pasting, filling in from the email, Backspace and a screen reader work as in
 * any other; the boxes only draw what it holds.
 */
export function CodeBoxes({ id, label, value, onChange, onComplete, disabled = false, error, autoFocus = false }: Readonly<CodeBoxesProps>) {
  const own = useId();
  const field = id ?? own;
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef("");
  const [focused, setFocused] = useState(false);

  // A wrong code stays where it is, ready to be corrected from its last box.
  useEffect(() => {
    if (!error || disabled) return;
    const box = input.current;
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
  }, [error, disabled]);

  const change = (typed: string) => {
    const code = typed.replace(/\D/g, "").slice(0, CODE_LENGTH);
    onChange(code);
    if (code.length < CODE_LENGTH) { sent.current = ""; return; }
    if (sent.current === code) return;
    sent.current = code;
    onComplete?.(code);
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={field} className="sr-only">{label}</label>
      <div className="relative">
        <div aria-hidden="true" className="grid grid-cols-6 gap-2 sm:gap-2.5">
          {Array.from({ length: CODE_LENGTH }, (_, place) => {
            const here = focused && place === Math.min(value.length, CODE_LENGTH - 1);
            return (
              <span
                key={place}
                className={`grid h-13 min-w-0 place-items-center rounded-[10px] border-[1.5px] text-[22px] font-semibold text-[#0A1931] transition-colors ${
                  error ? "border-[#993A22]" : here ? "border-[#5F4DB2]" : value[place] ? "border-[#CFC3EE]" : "border-[#E7E0D4]"
                } ${here ? "ring-2 ring-[#5F4DB2]/20" : ""} ${disabled ? "bg-[#F7F4EC]" : "bg-white"}`}
              >
                {value[place] ?? ""}
              </span>
            );
          })}
        </div>
        <input
          ref={input}
          id={field}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus={autoFocus}
          value={value}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${field}-error` : undefined}
          onChange={(event) => change(event.target.value)}
          onFocus={(event) => {
            setFocused(true);
            // Typing goes on from the last digit, wherever they pressed.
            event.target.setSelectionRange(event.target.value.length, event.target.value.length);
          }}
          onBlur={() => setFocused(false)}
          // 16px, or an iPhone zooms the page into it.
          className="absolute inset-0 h-full w-full cursor-text rounded-[10px] text-[16px] opacity-0 disabled:cursor-not-allowed"
        />
      </div>
      {error && <p id={`${field}-error`} role="alert" className="m-0 text-[13px] font-medium leading-5 text-[#993A22]">{error}</p>}
    </div>
  );
}
