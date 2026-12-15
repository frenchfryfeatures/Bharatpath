"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";

import { useGetReferenceCitiesQuery } from "@/store/student";

export interface ReferenceCity {
  key: string;
  label: string;
  state_code: string;
}

interface CityComboboxProps {
  id?: string;
  value: string;
  /** Every keystroke, and the chosen city's name when one is picked. */
  onChange: (value: string) => void;
  /** A listed city was picked: callers with a state field fill it from this. */
  onSelectCity?: (city: ReferenceCity) => void;
  /** Enter pressed with no suggestion highlighted, e.g. to add typed text. */
  onEnter?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  autoComplete?: string;
  /** Classes for the text box itself; the wrapper is `relative`. */
  inputClassName?: string;
  className?: string;
  /** Rendered inside the wrapper before the input, e.g. a positioned icon. */
  leading?: ReactNode;
  /** Rendered inside the wrapper after the input, e.g. an add button. */
  trailing?: ReactNode;
  /**
   * Cities offered while the box is empty and open, so it opens as a dropdown at once
   * instead of waiting for two letters. Optional: sign-up and profile still start empty.
   */
  popular?: readonly ReferenceCity[];
  /** Labels the caller has already chosen (a multi-select), ticked wherever they are listed. */
  chosen?: readonly string[];
}

/**
 * A text box with a real dropdown of Indian cities, from the curated
 * catalogue at `GET /reference/cities` (public, so sign-up can use it).
 *
 * Replaces the `<datalist>` it grew out of (2026-11-30): that list was filled
 * by a request answered *after* the keystroke, so the browser never opened
 * it, and phones barely show one. Suggestions only -- any town can still be
 * typed in full, as `normalise_city` allows.
 */
export function CityCombobox({
  id,
  value,
  onChange,
  onSelectCity,
  onEnter,
  onBlur,
  placeholder = "Search your city",
  maxLength = 100,
  disabled = false,
  invalid = false,
  describedBy,
  ariaLabel,
  autoComplete = "off",
  inputClassName = "",
  className = "",
  leading,
  trailing,
  popular,
  chosen,
}: Readonly<CityComboboxProps>) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  // Ask once typing pauses, not on every keystroke.
  const typed = value.trim().replace(/\s+/g, " ");
  const [term, setTerm] = useState(typed);
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(typed), 150);
    return () => window.clearTimeout(timer);
  }, [typed]);

  const enough = term.length >= 2;
  const { data, isFetching } = useGetReferenceCitiesQuery(term, { skip: !enough || !open });
  const matches = enough && typed.length >= 2 ? (data ?? []) : [];
  const exact = matches.some((city) => city.label.toLowerCase() === typed.toLowerCase());
  const settled = exact && matches.length === 1;
  const browsing = typed.length === 0 && (popular?.length ?? 0) > 0;
  const options: readonly ReferenceCity[] = browsing ? (popular ?? []) : matches;
  const showList =
    open &&
    !disabled &&
    (browsing || (typed.length >= 2 && !settled && (matches.length > 0 || isFetching)));
  const isChosen = (city: ReferenceCity) =>
    (chosen ?? []).some((label) => label.toLowerCase() === city.label.toLowerCase());

  const choose = (city: ReferenceCity) => {
    onChange(city.label);
    onSelectCity?.(city);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className={`relative ${className}`}>
      {leading}
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120);
          onBlur?.();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive((index) => Math.min(index + 1, options.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === "Enter" && showList && active >= 0 && options[active]) {
            event.preventDefault();
            choose(options[active]);
          } else if (event.key === "Enter" && onEnter) {
            event.preventDefault();
            setOpen(false);
            onEnter();
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
        className={inputClassName}
      />
      {trailing}
      {showList ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-[#E7E0D4] bg-white p-1 text-left shadow-lg"
        >
          {browsing ? (
            <li
              role="presentation"
              className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5F6B80]"
            >
              Popular cities
            </li>
          ) : null}
          {options.length === 0 ? (
            <li className="flex items-center gap-2 px-3 py-2 text-[13px] text-[#5F6B80]" aria-live="polite">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Finding cities…
            </li>
          ) : (
            options.map((city, index) => {
              const selected = isChosen(city) || city.label.toLowerCase() === typed.toLowerCase();
              return (
                <li
                  key={city.key}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(city)}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-[14px] font-medium text-[#0A1931] ${
                    index === active ? "bg-[#F7F4FC]" : "hover:bg-[#F7F4FC]"
                  }`}
                >
                  <span className="truncate">{city.label}</span>
                  <span className="flex shrink-0 items-center gap-2 text-[12px] font-normal text-[#5F6B80]">
                    {city.state_code}
                    {selected ? <Check size={14} className="text-[#5F4DB2]" aria-hidden="true" /> : null}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
