"use client";

/**
 * Applications per day as columns. Drawn in HTML, not SVG, so the labels stay
 * the same size on a phone as on a wide screen.
 */

import { useState } from "react";

import { ChartCard, EmptyChart } from "@/features/admin/analytics/charts";
import { formatCount, formatDay } from "@/features/admin/analytics/format";

interface Day {
  date: string;
  count: number;
}

/** A round top for the axis whose half is also a whole number of people. */
function axisTop(largest: number): number {
  if (largest <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(largest));
  const step = [1, 2, 4, 6, 8, 10].find((s) => s * power >= largest) ?? 10;
  const top = step * power;
  return top % 2 === 0 ? top : top + 1;
}

export function ApplicationsChart({ days }: { readonly days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const top = axisTop(Math.max(0, ...days.map((day) => day.count)));
  const shown = hover === null ? null : days[hover];

  return (
    <ChartCard
      title="Applications received"
      subtitle={`Each day for the last ${days.length} days · ${formatCount(total)} in all`}
    >
      {total === 0 ? (
        <EmptyChart text="No applications in the last 30 days" />
      ) : (
        <div
          role="img"
          aria-label={`Applications received each day for ${days.length} days, ${total} in all`}
          // globals.css greys every [role="img"] svg; this is HTML, and keeps
          // its colour.
          className="flex gap-2"
        >
          <div className="flex h-44 flex-col justify-between text-right text-[11px] leading-none text-[#71717a]">
            <span>{top}</span>
            <span>{top / 2}</span>
            <span>0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="relative h-44"
              onMouseLeave={() => setHover(null)}
            >
              {[0, 50, 100].map((at) => (
                <span
                  key={at}
                  aria-hidden="true"
                  className="absolute inset-x-0 h-px bg-[#efeff1]"
                  style={{ top: `${at}%` }}
                />
              ))}
              <div className="absolute inset-0 flex items-end gap-[2px]">
                {days.map((day, index) => (
                  <div
                    key={day.date}
                    className="flex h-full min-w-0 flex-1 items-end justify-center"
                    onMouseEnter={() => setHover(index)}
                  >
                    <span
                      className={`block w-full max-w-4 rounded-t-[4px] ${hover === index ? "bg-[#1c5cab]" : "bg-[#2a78d6]"}`}
                      style={{ height: `${(day.count / top) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
              {shown && hover !== null && (
                <div
                  className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-[#e7e7ea] bg-white px-3 py-2 text-[12px] shadow-md"
                  style={{
                    left: `${((hover + 0.5) / days.length) * 100}%`,
                    transform: `translateX(${hover > days.length / 2 ? "-105%" : "5%"})`,
                  }}
                >
                  <span className="font-semibold text-[#18181b]">
                    {formatDay(shown.date)}
                  </span>
                  <span className="ml-2 text-[#71717a]">
                    {shown.count === 1
                      ? "1 application"
                      : `${formatCount(shown.count)} applications`}
                  </span>
                </div>
              )}
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-[#71717a]">
              <span>{formatDay(days[0].date)}</span>
              <span>{formatDay(days[Math.floor(days.length / 2)].date)}</span>
              <span>Today</span>
            </div>
          </div>
        </div>
      )}
    </ChartCard>
  );
}
