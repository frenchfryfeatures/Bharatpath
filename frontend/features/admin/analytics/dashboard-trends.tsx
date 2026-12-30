"use client";

import { useState } from "react";
import {
  useGetAnalyticsOverviewQuery,
  useGetAnalyticsGrowthQuery,
  useGetAnalyticsRevenueQuery,
  useGetAnalyticsMarketplaceQuery,
  type DayValues,
} from "@/store/api/admin-analytics-api";
import { ChartCard, FigureTable, TrendChart, type Series } from "./charts";
import { downloadCsv } from "./csv";
import { formatCount, formatMoney } from "./format";
import { OverviewMetrics, PlatformHealth } from "./overview-metrics";
import { ExportButton, Failed, Grid, Loading } from "./parts";
import { describeRange, RangePicker, useAnalyticsRange } from "./range";

const audiences = [
  { key: "candidate", label: "Candidates" },
  { key: "employer", label: "Employers" },
  { key: "college", label: "Colleges" },
];
const payments = audiences.map(({ key, label }) => ({ key: key.toUpperCase(), label }));
const hiring = [
  { key: "jobs_published", label: "Jobs posted" },
  { key: "applications", label: "Applications" },
  { key: "hires", label: "Hires" },
];

function DailyChart({
  title,
  data,
  series,
  money = false,
}: {
  title: string;
  data: DayValues[];
  series: Series[];
  money?: boolean;
}) {
  const [table, setTable] = useState(false);
  const [filter, setFilter] = useState("");
  const shown = filter ? series.filter((item) => item.key === filter) : series;
  const total = shown.length === 1 && data.length
    ? data.reduce((sum, row) => sum + (row.values[shown[0].key] ?? 0), 0)
    : null;
  return (
    <ChartCard title={title} className="min-w-0">
      {total !== null && (
        <p className="text-[13px] text-[#71717a]">
          {series.length === 1 ? "Daily average" : "Period total"}{" "}
          <strong className="font-medium text-[#18181b] tabular-nums">
            {money ? formatMoney(total) : formatCount(series.length === 1 ? total / data.length : total)}
          </strong>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {series.length > 1 && (
          <select
            aria-label={title + " series"}
            className="h-8 rounded-lg border border-[#e7e7ea] bg-white px-2 text-xs text-[#52525b] focus:ring-2 focus:ring-blue-500"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">All categories</option>
            {series.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          aria-label={title + (table ? " graph" : " table")}
          className="rounded-lg border border-[#e7e7ea] px-3 py-1.5 text-xs font-semibold text-[#52525b] hover:bg-zinc-50"
          onClick={() => setTable(!table)}
        >
          {table ? "Show graph" : "Show table"}
        </button>
        {data.length > 0 && (
          <ExportButton
            onClick={() =>
              downloadCsv(
                title.toLowerCase().replaceAll(" ", "-") +
                  "-" +
                  data[0].date +
                  "-" +
                  data[data.length - 1].date +
                  ".csv",
                ["date_ist", ...shown.map(({ key }) => (money ? key + "_INR" : key))],
                data.map(({ date, values }) => [
                  date,
                  ...shown.map(({ key }) => (values[key] ?? 0) / (money ? 100 : 1)),
                ]),
              )
            }
          />
        )}
      </div>
      {table ? (
        <div className="max-h-72 overflow-auto">
          <FigureTable
            columns={[
              { key: "date", label: "Date (IST)" },
              ...shown.map((s) => ({ ...s, align: "right" as const })),
            ]}
            rows={data.map(({ date, values }) => ({
              date,
              ...Object.fromEntries(
                shown.map(({ key }) => [
                  key,
                  money ? formatMoney(values[key] ?? 0) : formatCount(values[key] ?? 0),
                ]),
              ),
            }))}
          />
        </div>
      ) : (
        <TrendChart
          key={filter + data[0]?.date + data.at(-1)?.date}
          data={data}
          series={shown}
          format={money ? (v) => formatMoney(v, { compact: true }) : formatCount}
          ariaLabel={title + " by day"}
        />
      )}
    </ChartCard>
  );
}

export function DashboardTrends() {
  const range = useAnalyticsRange();
  const overview = useGetAnalyticsOverviewQuery(range.range);
  const growth = useGetAnalyticsGrowthQuery(range.range);
  const marketplace = useGetAnalyticsMarketplaceQuery(range.range);
  const revenue = useGetAnalyticsRevenueQuery(range.range);
  const data = overview.currentData;
  const activity = growth.currentData;
  const roles = marketplace.currentData;
  const income = revenue.currentData;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker state={range} />
        <span className="text-xs text-[#71717a]">
          {describeRange(range)} · IST · compared with the previous period
        </span>
      </div>
      {data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-medium text-[#18181b]">Period overview</h2>
            <ExportButton
              onClick={() =>
                downloadCsv(
                  `home-${data.window.start}-${data.window.end}.csv`,
                  ["metric", "unit", "selected_period", "previous_period", "change"],
                  data.kpis.map((k) => [k.key, k.unit, k.value, k.previous, k.change]),
                )
              }
            />
          </div>
          <OverviewMetrics data={data} />
        </>
      ) : overview.error ? (
        <Failed error={overview.error} retry={overview.refetch} />
      ) : (
        <Loading />
      )}
      <Grid>
        {activity ? (
          <DailyChart title="Daily sign-ups" data={activity.signups} series={audiences} />
        ) : growth.error ? (
          <Failed error={growth.error} retry={growth.refetch} />
        ) : (
          <Loading />
        )}
        {roles ? (
          <DailyChart title="Hiring activity" data={roles.daily} series={hiring} />
        ) : marketplace.error ? (
          <Failed error={marketplace.error} retry={marketplace.refetch} />
        ) : (
          <Loading />
        )}
        {activity && (
          <DailyChart
            title="Daily active candidates"
            data={activity.daily_active}
            series={[{ key: "active", label: "Active candidates" }]}
          />
        )}
        {income ? (
          <DailyChart
            title="Gross revenue by audience"
            data={income.daily}
            series={payments}
            money
          />
        ) : revenue.error ? (
          <Failed error={revenue.error} retry={revenue.refetch} />
        ) : (
          <Loading />
        )}
      </Grid>
      {data && <PlatformHealth data={data} />}
    </>
  );
}
