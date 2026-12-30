"use client";

import { optionPanel, optionRow } from "./option-styles";
import { Check, ChevronDown } from "lucide-react";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { createPortal } from "react-dom";
import { usePresence } from "@/hooks/use-presence";
import { useFloatingPanel } from "@/lib/hooks/use-floating-panel";

export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  group?: string;
  fontFamily?: string;
  disabled?: boolean;
}

interface DropdownProps<T extends string = string> {
  id?: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;

  leading?: ReactNode;
  placeholder?: string;
  ariaLabel?: string;

  className?: string;
  buttonClassName?: string;
  size?: "compact" | "filter";
  menuClassName?: string;

  disabled?: boolean;

  align?: "left" | "right";

  width?: string;
  overlayOwner?: string;
  overlayParent?: string;
}

export function Dropdown<T extends string = string>({
  id,
  value,
  options,
  onChange,
  leading,
  placeholder = "Select",
  ariaLabel,
  className = "",
  buttonClassName = "",
  size = "compact",
  menuClassName = "",
  disabled = false,
  align = "left",
  width = "w-[130px]",
  overlayOwner,
  overlayParent,
}: DropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const menu = usePresence(open && !disabled, 100);
  const [triggerTop, setTriggerTop] = useState(0);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const typeahead = useRef({ text: "", time: 0 });
  const [owner, setOwner] = useState<string>();
  const menuStyle = useFloatingPanel(open, triggerRef, menuRef, {
    maxHeight: 360,
    align,
  });
  const selectedOption = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !dropdownRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        typeahead.current.text = "";
        setOpen(false);
      }
    };
    const frame = requestAnimationFrame(() => {
      if (menuStyle.visibility !== "visible") return;
      const selected = menuRef.current?.querySelector<HTMLElement>(
        '[aria-selected="true"]:not(:disabled)',
      );
      const first = menuRef.current?.querySelector<HTMLElement>(
        '[role="option"]:not(:disabled)',
      );
      (selected ?? first ?? menuRef.current)?.focus({ preventScroll: true });
      selected?.scrollIntoView({ block: "nearest" });
    });
    document.addEventListener("pointerdown", outside);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open, menuStyle.visibility]);

  function prepareMenu(trigger: HTMLElement) {
    setOwner(
      overlayOwner ??
        trigger.closest<HTMLElement>("[data-overlay-owner]")?.dataset
          .overlayOwner,
    );
    setTriggerTop(trigger.getBoundingClientRect().top);
  }

  function closeMenu() {
    typeahead.current.text = "";
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleSelect(option: DropdownOption<T>) {
    if (option.disabled) {
      return;
    }

    onChange(option.value);
    closeMenu();
  }

  return (
    <div
      ref={dropdownRef}
      className={`
        relative
        ${width}
        ${className}
      `}
    >
      {/* Trigger */}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          prepareMenu(event.currentTarget);
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            prepareMenu(event.currentTarget);
            setOpen(true);
          }
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            closeMenu();
          }
        }}
        className={`
          flex
          cursor-pointer
          ${size === "filter" ? "h-10 rounded-xl text-[13px]" : "h-[36px] rounded-[9px] text-[12px]"}
          w-full
          items-center
          justify-between
          gap-2
          border
          border-[#e3e6eb]
          bg-white
          px-[12px]
          text-left
          font-[500]
          text-[#151b2b]
          outline-none
          transition-all
          hover:border-[#cfd4dc]
          focus:border-[#b7b1ee]
          focus:ring-2
          focus:ring-[#5b4fcf]/10
          disabled:cursor-not-allowed
          disabled:opacity-50
          ${open ? "border-[#b7b1ee] ring-2 ring-[#5b4fcf]/10" : ""}
          ${buttonClassName}
        `}
      >
        {leading}
        <span
          className="min-w-0 flex-1 truncate"
          style={{ fontFamily: selectedOption?.fontFamily }}
        >
          {selectedOption?.label ?? placeholder}
        </span>

        <ChevronDown
          size={14}
          strokeWidth={1.8}
          className={`
            shrink-0
            text-[#6c7482]
            transition-transform
            duration-150
            ${open ? "rotate-180" : ""}
          `}
        />
      </button>

      {/* Menu */}
      {menu.mounted &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            data-overlay-owner={owner}
            data-overlay-parent={overlayParent}
            data-popup="menu"
            data-side={Number(menuStyle.top) < triggerTop ? "top" : "bottom"}
            data-state={menuStyle.visibility === "visible" ? menu.state : "closing"}
            inert={menu.state === "closing"}
            style={menuStyle}
            aria-label={ariaLabel || placeholder}
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                closeMenu();
                return;
              }
              if (event.key === "Tab") {
                closeMenu();
                return;
              }
              const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
              const typing =
                event.key.length === 1 &&
                event.key !== " " &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey;
              if (!typing && !keys.includes(event.key)) return;
              event.preventDefault();
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="option"]:not(:disabled)',
                ),
              );
              const current = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (typing) {
                const now = Date.now();
                const char = event.key.toLocaleLowerCase();
                const previous = typeahead.current;
                const text =
                  now - previous.time < 650 && previous.text !== char
                    ? previous.text + char
                    : char;
                typeahead.current = { text, time: now };
                const start = Math.max(
                  0,
                  current + (text.length === 1 ? 1 : 0),
                );
                const ordered = [
                  ...items.slice(start),
                  ...items.slice(0, start),
                ];
                ordered
                  .find((item) =>
                    item.textContent
                      ?.trim()
                      .toLocaleLowerCase()
                      .startsWith(text),
                  )
                  ?.focus();
                return;
              }
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? items.length - 1
                    : (current +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        items.length) %
                      items.length;
              items[next]?.focus();
            }}
            role="listbox"
            className={`
            bp-scrollbar z-[1100]
            overscroll-contain
            overflow-y-auto
            ${optionPanel}
            ${menuClassName}
          `}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;

              return (
                <Fragment key={option.value}>
                  {option.group &&
                    options[index - 1]?.group !== option.group && (
                      <div
                        role="presentation"
                        className="px-3 pb-1 pt-2 text-xs font-semibold text-[#687386]"
                      >
                        {option.group}
                      </div>
                    )}
                  <button
                    tabIndex={-1}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={option.disabled}
                    onClick={() => handleSelect(option)}
                    className={optionRow(isSelected, option.disabled)}
                  >
                    <span
                      className="min-w-0 [overflow-wrap:anywhere]"
                      style={{ fontFamily: option.fontFamily }}
                    >
                      {option.label}
                    </span>

                    {isSelected && (
                      <Check
                        size={14}
                        strokeWidth={2}
                        className="shrink-0 text-[#5944AC]"
                      />
                    )}
                  </button>
                </Fragment>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
