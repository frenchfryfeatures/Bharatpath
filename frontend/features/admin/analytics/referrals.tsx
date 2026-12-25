"use client";

import { useState } from "react";
import { ADMIN_STYLE } from "@/features/admin/shared/layout";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { baseApi } from "@/store/api/base-api";
import type { AnalyticsRange, DayValues } from "@/store/api/admin-analytics-api";
import { ChartCard, FigureTable, Funnel, StatRow, TrendChart } from "./charts";
import { formatAverage, formatCount, formatRate } from "./format";
import { Failed, Loading } from "./parts";
import type { RangeState } from "./range";

const stages = [
  { key: "clicks", label: "Link clicks" },
  { key: "starts", label: "Signup starts" },
  { key: "registrations", label: "Registrations" },
  { key: "paid", label: "Paid referrals" },
] as const;
const metrics = [
  ...stages,
  { key: "eligible", label: "Reward-eligible" },
  { key: "points", label: "Points distributed" },
] as const;

type Counts = Record<(typeof metrics)[number]["key"], number>;
type Breakdown = Counts & { label: string };
type Report = {
  totals: Counts;
  conversion_rate: number | null;
  subscriptions: number;
  purchases: number;
  funnel: Record<(typeof stages)[number]["key"], number>;
  daily: DayValues[];
  groups: Record<"referrer" | "source" | "medium" | "campaign", Breakdown[]>;
  history: {
    referrer: string;
    invitee: string;
    registered_at: string;
    paid_at: string | null;
    status: string;
    purpose: string | null;
    points: number;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    utm_content: string | null;
    utm_term: string | null;
  }[];
  more: boolean;
  points_per_payment: number;
  can_configure: boolean;
};

const tag = { type: "Admin", id: "REFERRALS" } as const;
const { useReferralReportQuery, useSetReferralPointsMutation } = baseApi.injectEndpoints({
  endpoints: (build) => ({
    referralReport: build.query<Report, AnalyticsRange & { q: string; offset: number }>({
      query: (params) => ({ url: "/admin/analytics/referrals", params }),
      providesTags: [tag],
      keepUnusedDataFor: 0,
    }),
    setReferralPoints: build.mutation<{ points: number }, number>({
      query: (points) => ({ url: "/admin/referrals/settings", method: "PUT", body: { points } }),
      invalidatesTags: [tag],
    }),
  }),
});

const button = "h-10 rounded-lg border border-[#dfe2e8] px-4 text-sm font-medium hover:bg-[#fafafa] disabled:opacity-40";
const day = (date: string) => new Date(date).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });

function Settings({ current }: { current: number }) {
  const [update, state] = useSetReferralPointsMutation();
  const [value, setValue] = useState(String(current));
  return (
    <ChartCard title="Referral points" subtitle="Applies to future first payments only. Set to zero to pause awards.">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
        event.preventDefault();
        void update(Number(value));
      }}>
        <label className={ADMIN_STYLE.label}>Points per paid referral
          <input type="number" className={`${ADMIN_STYLE.input} mt-2`} min={0} max={1000000}
            required step={1} value={value} onChange={(event) => setValue(event.target.value)} />
        </label>
        <button className={button} disabled={state.isLoading || Number(value) === current}>
          {state.isLoading ? "Saving…" : "Save changes"}
        </button>
        {state.error && <p role="alert" className="text-sm text-red-700">{getApiErrorMessage(state.error, "Could not save changes.")}</p>}
      </form>
    </ChartCard>
  );
}

function BreakdownTable({ label, data }: { label: string; data: Breakdown[] }) {
  return <FigureTable columns={[{key: "label", label}, ...metrics]}
    rows={data.map((row) => ({
      label: <span className="break-words">{row.label}</span>,
      ...Object.fromEntries(metrics.map(({ key }) => [key, formatCount(row[key])])),
    }))} />;
}

export function ReferralAnalytics({ range }: { range: RangeState }) {
  const [input, setInput] = useState("");
  const [q, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [dimension, setDimension] = useState<"source" | "medium" | "campaign">("source");
  const { currentData: data, error, refetch } = useReferralReportQuery({ ...range.range, q, offset });
  if (error) return <Failed error={error} retry={refetch} />;
  if (!data) return <Loading />;

  return (
    <>
      <ChartCard title="Referral Analytics" subtitle="Activity by event date. Paid referrals count each friend’s first successful payment.">
        <StatRow items={metrics.map(({ key, label }) => ({ label, value: formatCount(data.totals[key]) }))} />
        <p className={ADMIN_STYLE.muted}>
          Successful payments including repeats · Subscriptions and renewals {formatCount(data.subscriptions)} · Course and interview purchases {formatCount(data.purchases)}
        </p>
      </ChartCard>
      <div className="grid gap-5 xl:grid-cols-2">
        <ChartCard title="Referral trends" subtitle="Daily activity including manually entered codes">
          <TrendChart data={data.daily} series={[stages[0], stages[2], stages[3]]} format={formatAverage} ariaLabel="Daily referral activity" />
        </ChartCard>
        <ChartCard title={`Link conversion rate · ${formatRate(data.conversion_rate)}`}
          subtitle="Of links opened in this period, how many led to a payment by today?">
          <Funnel stages={stages.map((stage) => ({ ...stage, value: data.funnel[stage.key] }))} />
        </ChartCard>
      </div>
      <ChartCard title="Top referrers" subtitle="Up to 50 students and professionals, ranked by paid referrals">
        <BreakdownTable label="Referrer" data={data.groups.referrer} />
      </ChartCard>
      <ChartCard title="UTM performance" subtitle="Top 50 by paid referrals"
        action={<select aria-label="UTM grouping" className={`${ADMIN_STYLE.input} max-w-32 sm:max-w-44`} value={dimension}
          onChange={(event) => setDimension(event.target.value as typeof dimension)}>
          <option value="source">Source</option><option value="medium">Medium</option><option value="campaign">Campaign</option>
        </select>}>
        <BreakdownTable label={`UTM ${dimension}`} data={data.groups[dimension]} />
      </ChartCard>
      <ChartCard title="Referral history" subtitle="Friends who registered or made their first payment during the selected dates">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
          event.preventDefault();
          setOffset(0);
          setQuery(input.trim());
        }}>
          <div className="min-w-48 max-w-sm flex-1">
            <input type="search" aria-label="Search referral history" maxLength={100} className={ADMIN_STYLE.input}
              placeholder="Search by referral code or visible name" value={input} onChange={(event) => setInput(event.target.value)} />
          </div>
          <button className={button}>Search</button>
          {q && <button type="button" className={button} onClick={() => { setOffset(0); setInput(""); setQuery(""); }}>Clear</button>}
        </form>
        <FigureTable columns={[
          { key: "referrer", label: "Referrer" }, { key: "invitee", label: "Friend" },
          { key: "registered", label: "Registered" }, { key: "payment", label: "Payment" },
          { key: "points", label: "Points" }, { key: "campaign", label: "Attribution" },
        ]} rows={data.history.map((row) => ({
          referrer: row.referrer, invitee: row.invitee, registered: day(row.registered_at),
          payment: row.paid_at ? (
            <span>{row.status} · {day(row.paid_at)}<br />
              {row.purpose?.replaceAll("_", " ").toLowerCase()}
            </span>
          ) : row.status,
          points: formatCount(row.points),
          campaign: <details><summary className="cursor-pointer">{row.utm_campaign || "Details"}</summary>
            <div>Source · {row.utm_source || "—"}</div><div>Medium · {row.utm_medium || "—"}</div>
            <div>Content · {row.utm_content || "—"}</div><div>Term · {row.utm_term || "—"}</div>
          </details>,
        }))} />
        {(offset > 0 || data.more) && <div className="flex justify-between">
          <button className={button} disabled={!offset} onClick={() => setOffset(offset - 20)}>Previous</button>
          <button className={button} disabled={!data.more} onClick={() => setOffset(offset + 20)}>Next</button>
        </div>}
      </ChartCard>
      {data.can_configure && <Settings key={data.points_per_payment} current={data.points_per_payment} />}
    </>
  );
}
