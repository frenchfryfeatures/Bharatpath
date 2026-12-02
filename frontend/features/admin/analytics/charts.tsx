"use client";

/**
 * The console's chart pieces (2026-12-01), hand-drawn in SVG and HTML so the
 * console takes on no chart library.
 *
 * Rules they keep (the dataviz method): one axis, never two; a legend for
 * two or more series, with the value beside each name so colour is never
 * the only way to tell series apart; recessive grid; every mark has a hover
 * tooltip; series colours are assigned in a fixed order and follow the
 * series, never its rank. The three colours below pass the palette
 * validator on white (CVD ΔE 9.2 worst pair); the third sits under 3:1
 * contrast, so every chart carries visible values in its legend.
 *
 * **The score is never drawn here as a gauge or dial** (design-system §1);
 * bands are bars like any other count.
 */

import { useMemo, useState, type ReactNode } from "react";

import { CircleAlert, Minus, TrendingDown, TrendingUp } from "lucide-react";

import { formatChange, formatDay } from "./format";
import { CARD, Chip } from "./ui";

export const SERIES_COLORS = ["#2a78d6", "#eb6834", "#1baf7a"] as const;
const INK = "#18181b";
const MUTED = "#71717a";
const GRID = "#efeff1";

/* ------------------------------------------------------------------------ */
/* Cards and tiles                                                          */
/* ------------------------------------------------------------------------ */

export function ChartCard({
  title,
  subtitle,
  children,
  action,
  className = "",
}: {
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly children: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
}) {
  return (
    <section className={`${CARD} flex flex-col gap-4 p-5 sm:p-6 ${className}`}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-medium leading-6 tracking-[-0.01em] text-[#18181b]">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-[13px] leading-[19px] text-[#71717a]">
              {subtitle}
            </p>
          )}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** A headline number with its change against the previous window. */
export function KpiTile({
  label,
  value,
  change,
  hint,
  invert = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly change?: number | null;
  readonly hint?: string;
  /** A rise is bad (failures, disputes): colour the chip the other way. */
  readonly invert?: boolean;
}) {
  const text = formatChange(change);
  const up = (change ?? 0) > 0;
  const good = invert ? !up : up;
  // A change is shown only when there is one; with nothing before, the tile
  // stays quiet -- the page says what figures are compared with.
  const comparison =
    change === undefined || change === null ? null : text && change !== 0 ? (
      <Chip tone={good ? "good" : "bad"} icon={up ? TrendingUp : TrendingDown}>
        {text}
      </Chip>
    ) : (
      <Chip tone="neutral" icon={Minus}>
        Same
      </Chip>
    );
  return (
    <div className={`${CARD} flex min-h-[116px] flex-col p-5`}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] leading-5 text-[#52525b]">{label}</span>
        {comparison}
      </div>
      <span className="mt-2 whitespace-nowrap text-[28px] font-medium leading-9 tracking-[-0.02em] text-[#18181b] tabular-nums">
        {value}
      </span>
      {hint && (
        <span className="mt-auto pt-1 text-[12px] text-[#a1a1aa]">{hint}</span>
      )}
    </div>
  );
}

export interface StatItem {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  /** Worth a look (a queue growing, a failure today): the value turns amber. */
  readonly tone?: "default" | "warn";
}

/**
 * Figures side by side in the grey panel, split by hairlines (the strips,
 * and the head of every drill-down page). Sized by its container: a narrow
 * card wraps to fewer, wider cells, and a short last row stretches to fill.
 */
export function StatRow({
  items,
  size = "md",
}: {
  readonly items: readonly StatItem[];
  readonly size?: "md" | "lg";
}) {
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-xl border border-[#ededf0] bg-[#ededf0]">
      {items.map((item) => (
        <div
          key={item.label}
          className={`min-w-0 bg-[#fafafa] ${size === "lg" ? "flex-[1_1_180px] px-5 py-4" : "flex-[1_1_150px] px-4 py-3.5"}`}
        >
          <dt
            className="truncate text-[12.5px] leading-5 text-[#71717a]"
            title={item.label}
          >
            {item.label}
          </dt>
          <dd
            className={`mt-1 flex items-center gap-1.5 whitespace-nowrap font-medium tabular-nums tracking-[-0.01em] ${
              size === "lg" ? "text-[24px] leading-8" : "text-[20px] leading-7"
            } ${item.tone === "warn" ? "text-[#8a5a12]" : "text-[#18181b]"}`}
          >
            {item.value}
            {item.tone === "warn" && (
              <CircleAlert
                className="h-3.5 w-3.5 text-[#b07a1f]"
                aria-label="Worth a look"
              />
            )}
          </dd>
          {item.hint && (
            <dd className="truncate text-[12px] leading-4 text-[#a1a1aa]">
              {item.hint}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------------ */
/* Over time                                                                */
/* ------------------------------------------------------------------------ */

export interface Series {
  readonly key: string;
  readonly label: string;
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10;
  return step * power;
}

/**
 * Lines over IST days, one per series, on one axis. Hover shows the day and
 * every series' value. `format` renders a value (money, counts).
 */
export function TrendChart({
  data,
  series,
  format,
  height = 200,
  ariaLabel,
}: {
  readonly data: readonly { date: string; values: Record<string, number> }[];
  readonly series: readonly Series[];
  readonly format: (value: number) => string;
  readonly height?: number;
  readonly ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const pad = { left: 48, right: 12, top: 12, bottom: 26 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceMax(
    Math.max(
      0,
      ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)),
    ),
  );
  const x = (i: number) =>
    pad.left + (data.length <= 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(data.length / 7));
  const totals = series.map((s) =>
    data.reduce((sum, d) => sum + (d.values[s.key] ?? 0), 0),
  );

  if (data.length === 0) return <EmptyChart />;
  return (
    <div className="flex flex-col gap-3">
      {series.length > 1 && (
        <Legend
          items={series.map((s, i) => ({
            label: s.label,
            value: format(totals[i]),
            color: SERIES_COLORS[i],
          }))}
        />
      )}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          // globals.css greys every svg[role="img"] (the site's photo look);
          // a chart's colours are how its series are told apart.
          style={{ filter: "none" }}
          role="img"
          aria-label={ariaLabel}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(t)}
                y2={y(t)}
                stroke={GRID}
              />
              <text
                x={pad.left - 8}
                y={y(t) + 4}
                textAnchor="end"
                fontSize="11"
                fill={MUTED}
              >
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            (i % labelEvery === 0 && data.length - 1 - i >= labelEvery / 2) ||
            i === data.length - 1 ? (
              <text
                key={d.date}
                x={x(i)}
                y={height - 8}
                textAnchor={
                  i === 0 && data.length > 1
                    ? "start"
                    : i === data.length - 1 && data.length > 1
                      ? "end"
                      : "middle"
                }
                fontSize="11"
                fill={MUTED}
              >
                {formatDay(d.date)}
              </text>
            ) : null,
          )}
          {hover !== null && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="#d4d4d8"
              strokeDasharray="3 3"
            />
          )}
          {series.map((s, si) => (
            <path
              key={s.key}
              d={data
                .map(
                  (d, i) =>
                    `${i === 0 ? "M" : "L"}${x(i)} ${y(d.values[s.key] ?? 0)}`,
                )
                .join(" ")}
              fill="none"
              stroke={SERIES_COLORS[si]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null &&
            series.map((s, si) => (
              <circle
                key={s.key}
                cx={x(hover)}
                cy={y(data[hover].values[s.key] ?? 0)}
                r={4.5}
                fill={SERIES_COLORS[si]}
                stroke="#fff"
                strokeWidth={2}
              />
            ))}
          {data.map((d, i) => (
            <rect
              key={d.date}
              x={x(i) - plotW / Math.max(1, data.length - 1) / 2}
              y={pad.top}
              width={plotW / Math.max(1, data.length - 1)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          ))}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[140px] rounded-lg border border-[#e7e7ea] bg-white px-3 py-2 text-[12px] shadow-md"
            style={{
              left: `${(x(hover) / width) * 100}%`,
              transform: `translateX(${hover > data.length / 2 ? "-105%" : "5%"})`,
            }}
          >
            <div className="mb-1 font-semibold text-[#18181b]">
              {formatDay(data[hover].date)}
            </div>
            {series.map((s, si) => (
              <div key={s.key} className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: SERIES_COLORS[si] }}
                />
                <span className="text-[#71717a]">{s.label}</span>
                <span className="ml-auto font-semibold tabular-nums text-[#18181b]">
                  {format(data[hover].values[s.key] ?? 0)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Legend({
  items,
}: {
  readonly items: readonly { label: string; value: string; color: string }[];
}) {
  return (
    <ul className="flex flex-wrap gap-2 text-[12.5px]">
      {items.map((item) => (
        <li
          key={item.label}
          className="flex items-center gap-1.5 rounded-full bg-[#f2f2f4] px-2.5 py-1"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: item.color }}
          />
          <span className="text-[#71717a]">{item.label}</span>
          <span className="font-medium tabular-nums text-[#18181b]">
            {item.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------------ */
/* Across items                                                             */
/* ------------------------------------------------------------------------ */

/** Horizontal bars, longest first as given; the value printed at the end. */
export function BarList({
  items,
  format,
  empty = "Nothing in this range",
  max: fixedMax,
}: {
  readonly items: readonly {
    key: string;
    label: string;
    value: number;
    detail?: string;
  }[];
  readonly format: (value: number) => string;
  readonly empty?: string;
  readonly max?: number;
}) {
  const max = fixedMax ?? Math.max(0, ...items.map((i) => i.value));
  if (items.length === 0 || max === 0) return <EmptyChart text={empty} />;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li
          key={item.key}
          className="group"
          title={`${item.label}: ${format(item.value)}${item.detail ? ` · ${item.detail}` : ""}`}
        >
          <div className="mb-1 flex items-baseline gap-2 text-[12.5px]">
            <span className="min-w-0 flex-1 truncate text-[#3f3f46]">
              {item.label}
            </span>
            {item.detail && (
              <span className="text-[11px] text-[#a1a1aa]">{item.detail}</span>
            )}
            <span className="font-semibold tabular-nums text-[#18181b]">
              {format(item.value)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#f0f0f2]">
            <div
              className="h-2 rounded-full bg-[#2a78d6] transition-[width] group-hover:bg-[#1c5cab]"
              style={{ width: `${Math.max(1.5, (item.value / max) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * A funnel: each stage as wide as its count against the first. The fall is
 * the picture, so widths are true ratios, never evened out.
 *
 * `basis="previous"` (stages nested, each a subset of the one before) prints
 * the share that carried on from the stage before. `basis="first"` is for
 * steps reached independently (an employer may pay without being verified):
 * each is printed as a share of the first stage, since "carried on" from a
 * step they never passed through would mean nothing.
 */
export function Funnel({
  stages,
  basis = "previous",
}: {
  readonly stages: readonly { key: string; label: string; value: number }[];
  readonly basis?: "previous" | "first";
}) {
  const first = stages[0]?.value ?? 0;
  if (first === 0) return <EmptyChart text="No activity in this range" />;
  return (
    <ol className="flex flex-col gap-1.5">
      {stages.map((stage, i) => {
        const prev =
          i === 0 ? null : basis === "first" ? first : stages[i - 1].value;
        const carried = prev ? stage.value / prev : null;
        return (
          <li
            key={stage.key}
            title={`${stage.label}: ${stage.value.toLocaleString("en-IN")}`}
          >
            {carried !== null && (
              <div className="py-0.5 pl-1 text-[11px] text-[#a1a1aa]">
                {basis === "first"
                  ? `${Math.round(carried * 100)}% of ${stages[0].label.toLowerCase()}`
                  : `↓ ${Math.round(carried * 100)}% carried on`}
              </div>
            )}
            <div className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-[12.5px] text-[#3f3f46]">
                {stage.label}
              </span>
              <div className="h-7 flex-1 rounded-md bg-[#f2f2f4]">
                <div
                  className="flex h-7 items-center rounded-md px-2 text-[12px] font-semibold text-white"
                  style={{
                    width: `${Math.min(100, Math.max(2, (stage.value / first) * 100))}%`,
                    background: i === stages.length - 1 ? "#1c5cab" : "#2a78d6",
                  }}
                >
                  {stage.value / first > 0.12
                    ? stage.value.toLocaleString("en-IN")
                    : ""}
                </div>
              </div>
              {stage.value / first <= 0.12 && (
                <span className="w-12 text-right text-[12px] font-semibold tabular-nums text-[#18181b]">
                  {stage.value.toLocaleString("en-IN")}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** A plain table for figures read one by one (and the table view of a chart). */
export function FigureTable({
  columns,
  rows,
  empty = "Nothing in this range",
}: {
  readonly columns: readonly {
    key: string;
    label: string;
    align?: "left" | "right";
  }[];
  readonly rows: readonly Record<string, ReactNode>[];
  readonly empty?: string;
}) {
  const body = useMemo(() => rows, [rows]);
  if (body.length === 0) return <EmptyChart text={empty} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[320px] text-[12.5px]">
        <thead>
          <tr className="border-b border-[#ededf0] text-[11.5px] text-[#71717a]">
            {columns.map((c) => (
              <th
                key={c.key}
                className={`whitespace-nowrap px-2 py-2 font-medium ${c.align === "right" ? "text-right" : "text-left"}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr
              key={i}
              className="border-b border-[#f2f2f4] last:border-0 hover:bg-[#fafafa]"
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-2 py-2 text-[#18181b] ${c.align === "right" ? "text-right tabular-nums" : "text-left"}`}
                >
                  {row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyChart({
  text = "No data in this range",
}: {
  readonly text?: string;
}) {
  return (
    <div className="grid min-h-[96px] place-items-center rounded-xl border border-[#ededf0] bg-[#fafafa] px-4 text-center text-[13px] text-[#71717a]">
      {text}
    </div>
  );
}

export function ChartSkeleton({ height = 220 }: { readonly height?: number }) {
  return (
    <div
      className="animate-pulse rounded-2xl border border-[#ededf0] bg-[#f4f4f5]"
      style={{ height }}
    />
  );
}

export { INK as CHART_INK };
