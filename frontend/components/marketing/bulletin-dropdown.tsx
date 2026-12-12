"use client";

import { type CSSProperties, useId, useRef } from "react";
import { Check, ChevronDown } from "lucide-react";

import styles from "./gov-bulletin.module.css";

type Option = { value: string; label: string };

export function BulletinDropdown({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const anchor = { "--bulletin-anchor": `--bulletin-${id.replace(/[^a-zA-Z0-9_-]/g, "")}` } as CSSProperties;
  const selected = options.find((option) => option.value === value)?.label;

  return (
    <div className="min-w-0" style={anchor}>
      <button ref={trigger} type="button" popoverTarget={id} aria-label={`${label}: ${selected}`}
        className={`${styles.trigger} flex h-12 w-full items-center justify-between gap-2 rounded-xl border border-line bg-paper px-3 text-left text-sm font-semibold text-ink hover:border-purple focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple`}>
        <span className="truncate">{selected}</span>
        <ChevronDown className="size-4 shrink-0 text-purple" aria-hidden="true" />
      </button>
      <div id={id} ref={panel} popover="auto" role="group" aria-label={label}
        className={`${styles.options} rounded-2xl border border-line bg-paper p-1.5 text-ink shadow-lift`}
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : index + (event.key === "ArrowDown" ? 1 : -1);
          event.preventDefault();
          buttons[(next + buttons.length) % buttons.length]?.focus();
        }}>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={option.value === value} autoFocus={option.value === value}
            onClick={() => {
              onChange(option.value);
              panel.current?.hidePopover();
              trigger.current?.focus();
            }}
            className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm leading-snug hover:bg-lavender focus-visible:bg-lavender focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple aria-pressed:bg-lavender aria-pressed:font-semibold aria-pressed:text-purple">
            <span className="min-w-0 wrap-break-word">{option.label}</span>
            {option.value === value && <Check className="size-4 shrink-0" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
