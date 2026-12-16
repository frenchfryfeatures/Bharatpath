"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { useFloatingPanel } from "@/lib/hooks/use-floating-panel";
import { optionPanel, optionRow } from "./option-styles";

type Props = Pick<
  ComponentProps<"input">,
  "aria-invalid" | "placeholder" | "maxLength" | "disabled" | "className"
> & {
  value: string;
  label: string;
  suggestions: readonly string[];
  onChange: (text: string) => void;
};

/** Free text is valid. Only explicit selection replaces the typed value. */
export function SuggestionInput({
  value,
  onChange,
  suggestions,
  label,
  ...props
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);
  const query = filtering ? value.trim().toLowerCase() : "";
  const items = [...new Set(suggestions)].filter((item) =>
    item.toLowerCase().includes(query),
  );
  const open = expanded && !props.disabled && items.length > 0;
  const style = useFloatingPanel(open, input, panel, { maxHeight: 320 });
  const selected = items.indexOf(value);

  useEffect(() => {
    if (open && style.visibility === "visible") {
      panel.current?.children[active >= 0 ? active : selected]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [active, selected, open, style.visibility]);

  function show() {
    setActive(-1);
    setFiltering(false);
    setExpanded(true);
  }
  function choose(item: string) {
    onChange(item);
    setExpanded(false);
  }
  return (
    <div className="relative">
      <input
        {...props}
        ref={input}
        value={value}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={
          open && items[active] ? id + "-" + active : undefined
        }
        style={{ paddingRight: "2.75rem" }}
        onFocus={show}
        onClick={() => {
          if (!open) show();
        }}
        onBlur={() => setExpanded(false)}
        onChange={(event) => {
          setFiltering(true);
          setActive(-1);
          setExpanded(true);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && expanded) {
            event.preventDefault();
            event.stopPropagation();
            setExpanded(false);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) {
              show();
              return;
            }
            const from = active >= 0 ? active : selected;
            setActive(
              event.key === "ArrowDown"
                ? (from + 1) % items.length
                : from <= 0
                  ? items.length - 1
                  : from - 1,
            );
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (items[active]) choose(items[active]);
            else setExpanded(false);
          }
        }}
      />
      {!!suggestions.length && (
        <button
          type="button"
          tabIndex={-1}
          disabled={props.disabled}
          aria-label={
            open
              ? "Hide suggestions for " + label
              : "Show suggestions for " + label
          }
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#6c7482] disabled:opacity-50"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            input.current?.focus({ preventScroll: true });
            if (open) setExpanded(false);
            else show();
          }}
        >
          <ChevronDown size={14} className={open ? "rotate-180" : ""} />
        </button>
      )}
      {open &&
        createPortal(
          <div
            id={id}
            ref={panel}
            role="listbox"
            aria-label={label}
            style={style}
            onMouseDown={(event) => event.preventDefault()}
            className={
              optionPanel +
              " bp-scrollbar z-[1100] overflow-y-auto overscroll-contain"
            }
          >
            {items.map((item, index) => (
              <div
                key={item}
                id={id + "-" + index}
                role="option"
                aria-selected={index === selected}
                onClick={() => choose(item)}
                className={
                  optionRow(index === selected) +
                  (index === active ? " ring-2 ring-inset ring-[#7560C8]" : "")
                }
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{item}</span>
                {index === selected && (
                  <Check size={14} className="shrink-0" aria-hidden />
                )}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
