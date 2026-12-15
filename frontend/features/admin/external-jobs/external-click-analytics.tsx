"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import {
  ChartCard, EmptyChart, FigureTable, KpiTile, StatRow, TrendChart,
} from "@/features/admin/analytics/charts";
import { formatCount, formatDay } from "@/features/admin/analytics/format";
import { Failed, Grid, Loading } from "@/features/admin/analytics/parts";
import { AdminToolbar } from "@/features/admin/shared/layout";
import { baseApi } from "@/store/api/base-api";

const surfaces = {
  student_web: "Student web",
  student_mobile: "Student mobile",
  public_web: "Public jobs website",
  unspecified: "Unattributed",
} as const;
type Surface = keyof typeof surfaces;
type Point = { day: string; clicks: number };
type Analytics = {
  start: string;
  end: string;
  total_clicks: number;
  clicked_listings: number;
  daily: Point[];
  by_surface: { surface: Surface; clicks: number }[];
  top_listings: { id: string; title: string; company: string; clicks: number }[];
};

const ranges = [7, 30, 90].map((days) => ({ value: String(days), label: `Last ${days} days` }));
const surfaceOptions = [
  { value: "", label: "All surfaces" },
  ...Object.entries(surfaces).map(([value, label]) => ({ value, label })),
];
const clickSeries = [{ key: "clicks", label: "Apply clicks" }];
const dailyColumns = [{ key: "date", label: "Date (IST)" }, { key: "clicks", label: "Clicks", align: "right" }] as const;
const listingColumns = [{ key: "listing", label: "Listing" }, { key: "clicks", label: "Clicks", align: "right" }] as const;

const { useExternalClickAnalyticsQuery } = baseApi.injectEndpoints({
  endpoints: (build) => ({
    externalClickAnalytics: build.query<Analytics, { days: number; surface?: Surface }>({
      query: (params) => ({ url: "/admin/external-jobs/analytics", params }),
    }),
  }),
});

function DailyClicks({ daily, hasClicks }: { daily: Point[]; hasClicks: boolean }) {
  return (
    <ChartCard title="Apply clicks by day">
      {hasClicks ? (
        <TrendChart
          data={daily.map(({ day, clicks }) => ({ date: day, values: { clicks } }))}
          series={clickSeries}
          format={formatCount}
          ariaLabel="Daily external job apply clicks"
        />
      ) : <EmptyChart text="No apply clicks in this date range and surface." />}
      <details className="text-[13px]">
        <summary className="w-fit cursor-pointer font-medium text-[#315c9f]">View daily counts</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <FigureTable
            columns={dailyColumns}
            rows={daily.map(({ day, clicks }) => ({ date: formatDay(day), clicks: formatCount(clicks) }))}
          />
        </div>
      </details>
    </ChartCard>
  );
}

export function ExternalClickAnalytics() {
  const [days, setDays] = useState(7);
  const [surface, setSurface] = useState("");
  const { currentData: report, isFetching, isError, error, refetch } = useExternalClickAnalyticsQuery(
    { days, surface: surface ? (surface as Surface) : undefined },
    { pollingInterval: 10000 },
  );

  return (
    <section aria-label="External job click analytics" className="flex min-w-0 flex-col gap-4">
      <AdminToolbar actions={
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}
          icon={<RefreshCw size={14} aria-hidden="true" />}>
          Refresh
        </Button>
      }>
        <SelectDropdown ariaLabel="Date range" containerClassName="w-full sm:w-36" options={ranges}
          value={String(days)} onChange={(value) => setDays(Number(value))} />
        <SelectDropdown ariaLabel="Surface" containerClassName="w-full sm:w-48" options={surfaceOptions}
          value={surface} onChange={setSurface} />
        {report && (
          <p className="text-[12px] text-[#71717a]">
            {formatDay(report.start)} – {formatDay(report.end)} · India Standard Time
          </p>
        )}
      </AdminToolbar>
      {isFetching && !report && <Loading />}
      {isError && <Failed error={error} retry={() => void refetch()} />}
      {report && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <KpiTile label="Apply clicks" value={formatCount(report.total_clicks)} hint="Includes repeat clicks" />
            <KpiTile label="Listings clicked" value={formatCount(report.clicked_listings)} />
          </div>
          <ChartCard title="Clicks across all surfaces" subtitle="Totals for the selected date range">
            <StatRow items={Object.entries(surfaces).map(([key, label]) => ({
              label,
              value: formatCount(report.by_surface.find((row) => row.surface === key)?.clicks ?? 0),
            }))} />
          </ChartCard>
          <Grid>
            <DailyClicks daily={report.daily} hasClicks={report.total_clicks > 0} />
            <ChartCard title="Most-clicked listings">
              <FigureTable
                columns={listingColumns}
                empty="No listings received apply clicks in this selection."
                rows={report.top_listings.map((listing) => ({
                  listing: <><span className="block font-medium">{listing.title}</span><span className="text-[#71717a]">{listing.company}</span></>,
                  clicks: formatCount(listing.clicks),
                }))}
              />
            </ChartCard>
          </Grid>
        </>
      )}
    </section>
  );
}
