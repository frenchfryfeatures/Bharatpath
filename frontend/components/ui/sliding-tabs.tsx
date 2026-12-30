"use client";

/** A few views of one page, side by side. The highlight slides to the one chosen. */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

export interface SlidingTab<T extends string> {
  key: T;
  label: string;
  /** How many they have added there. */
  count?: number;
  /** How many answers it still lacks. */
  needed?: number;
}

export interface SlidingTabsProps<T extends string> {
  /** What a screen reader calls the row. */
  label: string;
  options: readonly SlidingTab<T>[];
  selected: T;
  onChange: (key: T) => void;
  /** While the page is saving: a press would move the highlight and not the page. */
  disabled?: boolean;
}

const spoken = ({ label, count, needed }: SlidingTab<string>) =>
  needed ? `${label}, ${needed} needed` : count ? `${label}, ${count} added` : label;

export function SlidingTabs<T extends string>({ label, options, selected, onChange, disabled = false }: Readonly<SlidingTabsProps<T>>) {
  const index = Math.max(0, options.findIndex((option) => option.key === selected));
  const scroller = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = useRef(false);
  const [place, setPlace] = useState<{ x: number; width: number } | null>(null);

  // Measured, because each tab is as wide as its own words.
  useLayoutEffect(() => {
    const box = scroller.current;
    const tab = tabs.current[index];
    if (!box || !tab) return;
    const measure = () => {
      const { offsetLeft: x, offsetWidth: width } = tab;
      setPlace((now) => (now?.x === x && now.width === width ? now : { x, width }));
      // In the middle, so the next on either side can be seen. The row alone moves, never the page.
      const still = !shown.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({ left: x + width / 2 - box.clientWidth / 2, behavior: still ? "auto" : "smooth" });
      shown.current = true;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [index]);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const to = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (to === undefined || disabled) return;
    event.preventDefault();
    if (to === index) return;
    tabs.current[to]?.focus({ preventScroll: true });
    onChange(options[to].key);
  };

  return (
    <div
      ref={scroller}
      className="w-full overflow-x-auto overscroll-x-contain rounded-full border border-[#E7E0D4] bg-[#F7F4EC] p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div role="tablist" aria-label={label} onKeyDown={move} className="relative flex min-w-max">
        {place && (
          <span
            aria-hidden="true"
            style={{ width: place.width, transform: `translateX(${place.x}px)` }}
            className="absolute inset-y-0 left-0 rounded-full border border-[#DDD6C7] bg-white transition-[transform,width] duration-[260ms] ease-out motion-reduce:transition-none"
          />
        )}
        {options.map((option, at) => {
          const chosen = at === index;
          return (
            <button
              key={option.key}
              ref={(node) => { tabs.current[at] = node; }}
              type="button"
              role="tab"
              aria-selected={chosen}
              aria-label={spoken(option)}
              tabIndex={chosen ? 0 : -1}
              disabled={disabled}
              onClick={() => { if (!chosen) onChange(option.key); }}
              className={`relative min-h-[34px] flex-auto cursor-pointer whitespace-nowrap rounded-full px-[18px] text-center text-[14px] font-semibold leading-5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed ${chosen ? "text-[#5F4DB2]" : "text-[#5F6B80] hover:text-[#0A1931]"} ${chosen && !place ? "bg-white" : ""}`}
            >
              {option.label}
              {option.count ? <span className="text-[13px] font-medium"> {option.count}</span> : null}
              {/* Over the corner, so that it takes no room from the name. */}
              {option.needed ? <span aria-hidden="true" className="absolute right-[9px] top-1 size-1.5 rounded-full bg-[#7A5C0E]" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
