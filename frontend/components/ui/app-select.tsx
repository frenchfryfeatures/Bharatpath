"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Held, usePresence } from "@/hooks/use-presence";

import { optionPanel, optionRow } from "./option-styles";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";

interface AppSelectOption {
  value: string;
  label: string;
}

interface AppSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  /** Minimum menu width for a portalled menu, independent of trigger width. */
  portalMenuMinWidth?: number;
  /** Short label on the trigger when menu option labels are verbose. */
  selectedLabel?: string;
  /** Center the selected option when this menu opens. */
  scrollToSelectedOnOpen?: boolean;
  variant?: "employer" | "default" | "student" | "student-compact";
  menuPlacement?: "top" | "bottom" | "auto";
  /** Render outside clipping and scrolling ancestors, positioned at the trigger. */
  portal?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  /** Show a search box inside the menu to filter options. Off by default. */
  searchable?: boolean;
  pinnedOptionValues?: readonly string[];
  /** Placeholder for the search box (only used when searchable). */
  searchPlaceholder?: string;
  /** Receives search text for server-backed option loading. */
  onSearchChange?: (value: string) => void;
  /** Shows a progress row while server-backed options are loading. */
  isSearching?: boolean;
  /** Copy shown in the initial server-backed loading row. */
  loadingMessage?: string;
  /** Message shown when the current search has no options. */
  noOptionsMessage?: string;
  /** Notifies server-backed callers when the menu opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Whether another server-backed option page is available. */
  hasMoreOptions?: boolean;
  /** Loads the next option page when the menu scroll reaches its end. */
  onLoadMoreOptions?: () => void;
  /** Shows a progress row beneath the currently loaded options. */
  isLoadingMoreOptions?: boolean;
}

export function AppSelect({
  id,
  value,
  onChange,
  options,
  disabled = false,
  className = "",
  menuClassName = "",
  portalMenuMinWidth,
  selectedLabel,
  scrollToSelectedOnOpen = false,
  variant = "default",
  menuPlacement = variant === "employer" ? "auto" : "bottom",
  portal = variant === "employer",
  placeholder = "Select",
  ariaLabel,
  ariaInvalid,
  ariaDescribedBy,
  searchable = false,
  pinnedOptionValues = [],
  searchPlaceholder = "Search",
  onSearchChange,
  isSearching = false,
  loadingMessage = "Searching...",
  noOptionsMessage = "No matches",
  onOpenChange,
  hasMoreOptions = false,
  onLoadMoreOptions,
  isLoadingMoreOptions = false,
}: Readonly<AppSelectProps>) {
  const employer = variant === "employer";
  const isStudent = variant === "student" || variant === "student-compact";
  const menuId = useId();
  const studentTextSize = variant === "student-compact" ? "text-[13px]" : "text-[16px]";
  const [open, setOpen] = useState(false);
  const menu = usePresence(open && !disabled, 100);
  const [query, setQuery] = useState("");

  const containerRef =
    useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionsListRef = useRef<HTMLDivElement>(null);
  const selectedScrollDoneRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [resolvedPlacement, setResolvedPlacement] = useState<"top" | "bottom">("bottom");

  const selectedOption = options.find(
    (option) => option.value === value,
  );

  const visibleOptions =
    searchable && query.trim()
      ? options.filter((option) =>
          pinnedOptionValues.includes(option.value) || option.label
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
      : options;

  const closeMenu = useCallback(() => {
    setOpen(false);
    onOpenChange?.(false);
    if (query) {
      setQuery("");
      onSearchChange?.("");
    }
  }, [onOpenChange, onSearchChange, query]);

  /* =====================================================
     CLOSE WHEN CLICKING OUTSIDE
     ===================================================== */

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(
      event: MouseEvent,
    ) {
      if (
        !containerRef.current?.contains(event.target as Node) &&
        !menuRef.current?.contains(event.target as Node)
      ) {
        closeMenu();
      }
    }

    document.addEventListener(
      "mousedown",
      handleOutsideClick,
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick,
      );
    };
  }, [closeMenu, open]);

  useEffect(() => {
    if (!open || !portal) return;

    function updatePosition(event?: Event) {
      if (event?.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const viewportPadding = 8;
      const gap = 6;
      const spaceAbove = Math.max(0, rect.top - gap - viewportPadding);
      const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - viewportPadding);
      const preferredHeight = Math.min(280, window.innerHeight * 0.45);
      const placement = menuPlacement === "auto"
        ? spaceBelow >= preferredHeight || spaceBelow >= spaceAbove ? "bottom" : "top"
        : menuPlacement;
      const availableSpace = placement === "top" ? spaceAbove : spaceBelow;
      const width = Math.min(Math.max(rect.width, portalMenuMinWidth ?? 0), window.innerWidth - viewportPadding * 2);
      const left = Math.min(
        Math.max(viewportPadding, rect.left),
        window.innerWidth - width - viewportPadding,
      );

      setResolvedPlacement(placement);
      setMenuPosition({
        left,
        width,
        ...(placement === "top"
          ? { bottom: window.innerHeight - rect.top + gap }
          : { top: rect.bottom + gap }),
        maxHeight: availableSpace,
      });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [menuPlacement, open, portal, portalMenuMinWidth]);

  /* =====================================================
     CLOSE WITH ESCAPE
     ===================================================== */

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleEscape(
      event: KeyboardEvent,
    ) {
      if (event.key === "Escape") {
        closeMenu();
      }
    }

    document.addEventListener(
      "keydown",
      handleEscape,
    );

    return () => {
      document.removeEventListener(
        "keydown",
        handleEscape,
      );
    };
  }, [closeMenu, open]);

  // Move focus into the search box when a searchable menu opens.
  useEffect(() => {
    if (open && searchable && (!portal || menuPosition)) {
      if (!menuRef.current?.contains(document.activeElement)) searchInputRef.current?.focus();
    }
  }, [menuPosition, open, portal, searchable]);

  useEffect(() => {
    if (!open) {
      selectedScrollDoneRef.current = false;
      return;
    }
    if (!scrollToSelectedOnOpen || (portal && !menuPosition)) return;
    if (selectedScrollDoneRef.current) return;
    const list = optionsListRef.current;
    const selected = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (!list || !selected) return;
    selectedScrollDoneRef.current = true;
    list.scrollTop += selected.getBoundingClientRect().top
      - list.getBoundingClientRect().top
      - (list.clientHeight - selected.clientHeight) / 2;
  }, [menuPosition, open, portal, scrollToSelectedOnOpen]);

  /* =====================================================
     SELECT OPTION
     ===================================================== */

  function handleSelect(option: AppSelectOption) {
    onChange(option.value);
    closeMenu();
    triggerRef.current?.focus({preventScroll:true});
  }

  function handleSearchChange(value: string) {
    setQuery(value);
    onSearchChange?.(value);
  }

  function handleOptionsScroll(event: React.UIEvent<HTMLDivElement>) {
    const menu = event.currentTarget;
    const distanceFromBottom =
      menu.scrollHeight - menu.scrollTop - menu.clientHeight;

    if (
      distanceFromBottom <= 40 &&
      hasMoreOptions &&
      !isLoadingMoreOptions
    ) {
      onLoadMoreOptions?.();
    }
  }

  function handleKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    const trigger = event.target === triggerRef.current;
    if (trigger && !open && ["ArrowDown", "ArrowUp"].includes(event.key) && !disabled) {
      event.preventDefault();
      setOpen(true);
      onOpenChange?.(true);
      return;
    }
    if (!open) return;
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      closeMenu();
      triggerRef.current?.focus({preventScroll:true});
      return;
    }
    if (event.target === searchInputRef.current && !["ArrowDown","ArrowUp","Enter"].includes(event.key)) return;
    if (!["ArrowDown","ArrowUp","Home","End","Enter"].includes(event.key)) return;
    const choices = Array.from(optionsListRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
    if (event.key === "Enter") {
      if (event.target === searchInputRef.current) {
        event.preventDefault();
        choices[0]?.click();
      }
      return;
    }
    event.preventDefault();
    if (!choices.length) return;
    const index = choices.indexOf(document.activeElement as HTMLButtonElement);
    if (index===0 && event.key==="ArrowUp" && searchable) {
      searchInputRef.current?.focus();
      return;
    }
    const selected = choices.findIndex(item=>item.getAttribute("aria-selected")==="true");
    const start = trigger ? selected : index;
    const next = event.key==="Home" ? 0 : event.key==="End" ? choices.length-1 :
      event.key==="ArrowDown" ? (start+1)%choices.length : start<=0 ? choices.length-1 : start-1;
    choices[next]?.focus();
  }

  const menuContents = (
    <>
      {searchable && (
        <div className={`mb-1 flex shrink-0 items-center gap-2 rounded-[7px] px-2.5 py-1.5 ${isStudent ? "bg-[#F7F4EC] ring-1 ring-[#E7E0D4] focus-within:ring-[#5F4DB2]" : "bg-[#f5f6f9]"}`}>
          <Search size={13} className={`shrink-0 ${isStudent ? "text-[#5F6B80]" : "text-[#98a1b0]"}`} />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className={`w-full bg-transparent outline-none ${isStudent ? `${studentTextSize} text-[#0A1931] placeholder:text-[#5F6B80]` : employer ? "text-[13px] text-[#24334B] placeholder:text-[#687386]" : "text-[11px] text-[#283247] placeholder:text-[#98a1b0]"}`}
          />
        </div>
      )}

      <div
        ref={optionsListRef}
        onScroll={handleOptionsScroll}
        className="bp-scrollbar min-h-0 max-h-[min(22rem,50vh)] overflow-y-auto overscroll-contain"
      >
        {isSearching ? (
          <p role="status" className={`flex items-center gap-2 px-2.5 py-2 ${isStudent ? `${studentTextSize} text-[#5F6B80]` : "text-[11px] text-[#687386]"}`}>
            <Loader2 aria-hidden="true" size={13} className="animate-spin" />
            {loadingMessage}
          </p>
        ) : visibleOptions.length > 0 ? (
          visibleOptions.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                onClick={() => handleSelect(option)}
                className={employer ? optionRow(selected) : `flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left transition-colors ${isStudent ? studentTextSize : "text-[11px]"} ${
                  selected
                    ? isStudent
                      ? "bg-[#F1EAF7] font-semibold text-[#4A3E8F] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5F4DB2]"
                      : "bg-[#f2f0ff] font-semibold text-[#51449a]"
                    : isStudent
                      ? "font-medium text-[#0A1931] outline-none hover:bg-[#F1EAF7] hover:text-[#4A3E8F] focus-visible:bg-[#F1EAF7] focus-visible:text-[#4A3E8F] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5F4DB2]"
                      : "font-medium text-[#4f5969] hover:bg-[#f7f8fa]"
                }`}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
                {selected ? <Check size={14} aria-hidden="true" className="shrink-0 text-[#5F4DB2]" /> : null}
              </button>
            );
          })
        ) : (
          <p className={`px-2.5 py-2 ${isStudent ? `${studentTextSize} text-[#5F6B80]` : "text-[11px] text-[#98a1b0]"}`}>{noOptionsMessage}</p>
        )}
        {isLoadingMoreOptions ? (
          <p role="status" className={`flex items-center gap-2 px-2.5 py-2 ${isStudent ? `${studentTextSize} text-[#5F6B80]` : "text-[11px] text-[#687386]"}`}>
            <Loader2 aria-hidden="true" size={13} className="animate-spin" />
            Loading more...
          </p>
        ) : null}
      </div>
    </>
  );
  // Closing clears the search, which would fill the list again as it goes.
  const shownContents = <Held live={open}>{menuContents}</Held>;
  const inlinePlacement = menuPlacement === "auto" ? resolvedPlacement : menuPlacement;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeys}
      className={`relative ${className}`}
    >
      {/* =================================================
          TRIGGER
          ================================================= */}

      <button
        id={id}
        ref={triggerRef}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) {
            closeMenu();
          } else {
            setOpen(true);
            onOpenChange?.(true);
          }
        }}
        className={`flex h-[36px] w-full items-center justify-between gap-2 rounded-[8px] border bg-white px-3 text-left transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
          isStudent
            ? `border-[#E7E0D4] hover:border-[#C9BEEB] hover:bg-[#FFFCF7] focus-visible:border-[#5F4DB2] focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/20 ${open ? "!border-[#5F4DB2] !bg-[#FFFCF7] ring-2 ring-[#5F4DB2]/10" : ""}`
            : employer ? `border-[#e1e5ea] hover:border-[#cfd4dc] focus-visible:ring-2 focus-visible:ring-[#7560C8]/30 ${open ? "!border-[#b7b1ee] ring-2 ring-[#5b4fcf]/10" : ""}` : "border-[#e1e5ea] hover:bg-[#f8f9fb]"
        }`}
      >
        <span className={`truncate font-semibold ${isStudent ? `${studentTextSize} text-[#0A1931]` : employer ? "text-[13px] text-[#24334B]" : "text-[11px] text-[#283247]"}`}>
          {selectedOption ? (selectedLabel ?? selectedOption.label) : placeholder}
        </span>

        <ChevronDown
          size={14}
          className={`shrink-0 transition-transform duration-150 ${isStudent ? "text-[#5F4DB2]" : "text-[#687386]"} ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* =================================================
          DROPDOWN
          ================================================= */}

      {menu.mounted && (
        portal
          ? menuPosition
            ? createPortal(
                <div
                  ref={menuRef}
                  id={menuId}
                  role="listbox"
                  data-popup="menu"
                  data-side={inlinePlacement}
                  data-state={menu.state}
                  inert={menu.state === "closing"}
                  style={{ ...menuPosition, position: "fixed" }}
                  className={employer ? `z-[1100] flex flex-col min-w-0 overflow-hidden ${optionPanel} ${menuClassName}` : `z-[1100] flex flex-col min-w-0 overflow-hidden rounded-[14px] border bg-white p-1 ${isStudent ? "border-[#C9BEEB] shadow-[0_8px_24px_rgba(95,77,178,0.12)]" : "border-[#e1e5ea] shadow-[0_8px_24px_rgba(19,26,38,0.10)]"} ${menuClassName}`}
                >
                  {shownContents}
                </div>,
                document.body,
              )
            : null
          : (
              <div
                ref={menuRef}
                id={menuId}
                role="listbox"
                data-popup="menu"
                data-side={inlinePlacement}
                data-state={menu.state}
                inert={menu.state === "closing"}
                className={`absolute right-0 ${inlinePlacement === "top" ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"} z-[120] w-full min-w-[140px] overflow-hidden rounded-[14px] border bg-white p-1 ${isStudent ? "border-[#C9BEEB] shadow-[0_8px_24px_rgba(95,77,178,0.12)]" : "border-[#e1e5ea] shadow-[0_8px_24px_rgba(19,26,38,0.10)]"} ${menuClassName}`}
              >
                {shownContents}
              </div>
            )
      )}
    </div>
  );
}
