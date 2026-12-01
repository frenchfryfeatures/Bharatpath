"use client";

/**
 * The date range every analytics view reads, kept in the address
 * (`?period=30`, or `?since=…&until=…`; names the list filters do not use) so a link or Back lands on the same range.
 * Days are IST, as the backend counts them; the backend holds an end after
 * today to today and refuses a range over 366 days.
 */

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { AnalyticsRange } from "@/store/api/admin-analytics-api";

const PRESETS = [7, 30, 90, 365] as const;
const DEFAULT_DAYS = 30;

/** Today in India, as YYYY-MM-DD. */
export function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function minusDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d - days));
  return date.toISOString().slice(0, 10);
}

export interface RangeState {
  readonly range: AnalyticsRange;
  readonly days: number | null;
  readonly from: string;
  readonly to: string;
  readonly setDays: (days: number) => void;
  readonly setCustom: (from: string, to: string) => void;
}

export function useAnalyticsRange(fallbackDays: number = DEFAULT_DAYS): RangeState {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const from = params.get("since");
  const to = params.get("until");
  const daysParam = Number(params.get("period"));
  const custom = Boolean(from && to);
  const days = custom ? null : PRESETS.includes(daysParam as (typeof PRESETS)[number]) ? daysParam : fallbackDays;
  const today = istToday();

  const range = useMemo<AnalyticsRange>(
    () => (custom ? { start: from!, end: to! } : { start: minusDays(today, (days ?? fallbackDays) - 1), end: today }),
    [custom, from, to, today, days, fallbackDays],
  );

  const write = useCallback(
    (update: (q: URLSearchParams) => void) => {
      const query = new URLSearchParams(params.toString());
      update(query);
      router.replace(`${pathname}?${query.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  return {
    range,
    days,
    from: range.start ?? "",
    to: range.end ?? "",
    setDays: (n) =>
      write((q) => {
        q.set("period", String(n));
        q.delete("since");
        q.delete("until");
      }),
    setCustom: (f, t) =>
      write((q) => {
        q.set("since", f);
        q.set("until", t);
        q.delete("period");
      }),
  };
}

export function RangePicker({ state, compact = false }: { readonly state: RangeState; readonly compact?: boolean }) {
  const today = istToday();
  const presets = compact ? ([7, 30, 90] as const) : PRESETS;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date range">
      <div className="inline-flex rounded-lg border border-[#dfe2e8] bg-white p-0.5">
        {presets.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => state.setDays(n)}
            aria-pressed={state.days === n}
            className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
              state.days === n ? "bg-[#eef0ff] text-[#385da8]" : "text-[#687182] hover:text-[#172033]"
            }`}
          >
            {n === 365 ? "1 year" : `${n} days`}
          </button>
        ))}
      </div>
      {!compact && (
        <div className="flex items-center gap-1.5 text-[12.5px] text-[#687182]">
          <input
            type="date"
            aria-label="From"
            value={state.from}
            max={state.to || today}
            onChange={(e) => e.target.value && state.setCustom(e.target.value, state.to || today)}
            className="h-9 rounded-lg border border-[#dfe2e8] bg-white px-2 text-[12.5px] text-[#172033]"
          />
          <span>to</span>
          <input
            type="date"
            aria-label="To"
            value={state.to}
            min={state.from}
            max={today}
            onChange={(e) => e.target.value && state.setCustom(state.from, e.target.value)}
            className="h-9 rounded-lg border border-[#dfe2e8] bg-white px-2 text-[12.5px] text-[#172033]"
          />
        </div>
      )}
    </div>
  );
}

/** "Last 30 days" or "1 Nov – 30 Nov 2026" for a subtitle. */
export function describeRange(state: RangeState): string {
  if (state.days) return state.days === 365 ? "Last 12 months" : `Last ${state.days} days`;
  const f = new Date(`${state.from}T00:00:00`);
  const t = new Date(`${state.to}T00:00:00`);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  return `${f.toLocaleDateString("en-IN", opts)} – ${t.toLocaleDateString("en-IN", { ...opts, year: "numeric" })}`;
}
