"use client";

/**
 * The Analytics page (2026-12-01): the business, platform-wide, for the
 * admin (backend capability `analytics`, PLATFORM_ADMIN). Eight tabs, one
 * range control above them, every figure compared with the range just
 * before it where that means something.
 *
 * Counts, rates and money only. Nobody is named; scores appear only as band
 * counts, drawn as bars (never a gauge). Download gives the tab's figures as
 * CSV, aggregates only.
 */

import { useMemo } from "react";

import {
  AdminTabs,
  useAdminHeader,
  useTabParam,
} from "@/features/admin/shared/layout";
import {
  type AddonsAnalytics,
  type AnalyticsOverview,
  type CollegeAnalytics,
  type GrowthAnalytics,
  type Kpi,
  type MarketplaceAnalytics,
  type RevenueAnalytics,
  useGetAnalyticsAddonsQuery,
  useGetAnalyticsCollegesQuery,
  useGetAnalyticsGrowthQuery,
  useGetAnalyticsMarketplaceQuery,
  useGetAnalyticsOverviewQuery,
  useGetAnalyticsRevenueQuery,
} from "@/store/api/admin-analytics-api";

import {
  BarList,
  ChartCard,
  FigureTable,
  Funnel,
  KpiTile,
  StatRow,
  TrendChart,
} from "./charts";
import { downloadCsv } from "./csv";
import { ReferralAnalytics } from "./referrals";
import { EmployersTab, PeopleTab } from "./depth-tabs";
import {
  formatAverage,
  formatCount,
  formatHours,
  formatMoney,
  formatRate,
  labelFor,
} from "./format";
import { ExportButton, Failed, Grid, kpiValue, Loading } from "./parts";
import {
  describeRange,
  RangePicker,
  useAnalyticsRange,
  type RangeState,
} from "./range";

const TABS = [
  "overview",
  "people",
  "employers",
  "growth",
  "referrals",
  "revenue",
  "marketplace",
  "addons",
  "colleges",
] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  people: "People",
  employers: "Employers",
  growth: "Growth",
  referrals: "Referrals",
  revenue: "Revenue",
  marketplace: "Marketplace",
  addons: "Add-ons",
  colleges: "Colleges",
};

export function AnalyticsPage() {
  useAdminHeader(
    "analytics",
    "How the business is doing: growth, revenue, hiring and add-ons",
  );
  const [tab, setTab] = useTabParam(TABS, "overview");
  const range = useAnalyticsRange();

  return (
    <div className="flex flex-col gap-5">
      <AdminTabs
        tabs={TABS.map((key) => ({ key, label: TAB_LABELS[key] }))}
        active={tab}
        onChange={setTab}
        label="Analytics sections"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker state={range} />
        <span className="text-[12px] text-[#a1a1aa]">
          {describeRange(range)} · days in IST
          {tab !== "referrals" && " · compared with the same length before"}
        </span>
      </div>
      {tab === "overview" && <OverviewTab range={range} />}
      {tab === "people" && <PeopleTab range={range} />}
      {tab === "employers" && <EmployersTab range={range} />}
      {tab === "growth" && <GrowthTab range={range} />}
      {tab === "referrals" && <ReferralAnalytics key={describeRange(range)} range={range} />}
      {tab === "revenue" && <RevenueTab range={range} />}
      {tab === "marketplace" && <MarketplaceTab range={range} />}
      {tab === "addons" && <AddonsTab range={range} />}
      {tab === "colleges" && <CollegesTab range={range} />}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Shared bits                                                              */
/* ------------------------------------------------------------------------ */

const money = (v: number) => formatMoney(v, { compact: true });

/* ------------------------------------------------------------------------ */
/* Overview                                                                 */
/* ------------------------------------------------------------------------ */

const KPI_LABELS: Record<
  string,
  { label: string; hint?: string; invert?: boolean }
> = {
  net_revenue: { label: "Net revenue", hint: "after refunds" },
  new_payers: { label: "New paying customers" },
  paying_employers: { label: "Paying employers", hint: "right now" },
  candidate_signups: { label: "Candidate sign-ups" },
  employer_signups: { label: "Employer sign-ups" },
  active_candidates: { label: "Active candidates", hint: "opened the app" },
  applications: { label: "Applications" },
  hires: { label: "Hires" },
  candidate_conversion: {
    label: "Sign-up to paid",
    hint: "candidates who signed up in range",
  },
  job_applicant_rate: { label: "Jobs with an applicant in 7 days" },
};

function OverviewTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsOverviewQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Overview data={data} />;
}

function Overview({ data }: { readonly data: AnalyticsOverview }) {
  const order = [
    "net_revenue",
    "new_payers",
    "paying_employers",
    "hires",
    "candidate_signups",
    "employer_signups",
    "active_candidates",
    "applications",
    "candidate_conversion",
    "job_applicant_rate",
  ];
  const kpis = order
    .map((key) => data.kpis.find((k) => k.key === key))
    .filter((k): k is Kpi => Boolean(k));
  const h = data.health;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <ExportButton
          onClick={() =>
            downloadCsv(
              `analytics-overview-${data.window.start}-${data.window.end}.csv`,
              ["figure", "this_range", "previous_range", "change"],
              data.kpis.map((k) => [k.key, k.value, k.previous, k.change]),
            )
          }
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k) => (
          <KpiTile
            key={k.key}
            label={KPI_LABELS[k.key]?.label ?? labelFor(k.key)}
            value={kpiValue(k)}
            change={k.previous === null ? undefined : k.change}
            hint={KPI_LABELS[k.key]?.hint}
          />
        ))}
      </div>
      <ChartCard
        title="Platform health"
        subtitle="Work waiting behind the scenes. Large numbers here mean payments, messages or scores are stuck."
      >
        <StatRow
          items={[
            {
              label: "Events waiting to send",
              value: formatCount(h.outbox_pending),
              tone: h.outbox_pending > 100 ? "warn" : "default",
            },
            {
              label: "Oldest waiting",
              value:
                h.outbox_oldest_minutes === null
                  ? "—"
                  : formatHours(h.outbox_oldest_minutes / 60),
              tone: (h.outbox_oldest_minutes ?? 0) > 10 ? "warn" : "default",
            },
            {
              label: "Confirmed CVs without a score",
              value: formatCount(h.scores_pending),
            },
            {
              label: "Data requests open",
              value: formatCount(h.privacy_requests_open),
            },
            {
              label: "Data requests overdue",
              value: formatCount(h.privacy_requests_overdue),
              tone: h.privacy_requests_overdue > 0 ? "warn" : "default",
            },
          ]}
        />
      </ChartCard>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Growth                                                                   */
/* ------------------------------------------------------------------------ */

function GrowthTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsGrowthQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Growth data={data} />;
}

function Growth({ data }: { readonly data: GrowthAnalytics }) {
  const a = data.activation;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          label="Active candidates in range"
          value={formatCount(data.active_in_window)}
        />
        <KpiTile
          label="Average active a day"
          value={formatAverage(data.average_daily_active)}
        />
        <KpiTile
          label="Stickiness"
          value={formatRate(data.stickiness)}
          hint="daily active ÷ active in range"
        />
        <KpiTile
          label="New sign-ups, all sides"
          value={formatCount(
            a.candidates_signed_up +
              a.employers_signed_up +
              a.colleges_signed_up,
          )}
        />
      </div>
      <ChartCard
        title="Sign-ups per day"
        subtitle="New candidate accounts, employer and college organisations"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `signups-${data.window.start}-${data.window.end}.csv`,
                [
                  "date",
                  "candidates",
                  "employers",
                  "colleges",
                  "active_candidates",
                ],
                data.signups.map((d, i) => [
                  d.date,
                  d.values.candidate,
                  d.values.employer,
                  d.values.college,
                  data.daily_active[i]?.values.active ?? 0,
                ]),
              )
            }
          />
        }
      >
        <TrendChart
          data={data.signups}
          series={[
            { key: "candidate", label: "Candidates" },
            { key: "employer", label: "Employers" },
            { key: "college", label: "Colleges" },
          ]}
          format={formatCount}
          ariaLabel="Sign-ups per day by side"
        />
      </ChartCard>
      <ChartCard
        title="Candidates who opened the app, per day"
        subtitle="From daily streak check-ins"
      >
        <TrendChart
          data={data.daily_active}
          series={[{ key: "active", label: "Active" }]}
          format={formatCount}
          ariaLabel="Daily active candidates"
        />
      </ChartCard>
      <Grid cols={3}>
        <ChartCard
          title="Candidates: first steps"
          subtitle="Of those who signed up in range, how many have since reached each step"
        >
          <Funnel
            basis="first"
            stages={[
              { key: "s", label: "Signed up", value: a.candidates_signed_up },
              { key: "c", label: "Scored", value: a.candidates_scored },
              { key: "p", label: "Paid", value: a.candidates_paid },
            ]}
          />
        </ChartCard>
        <ChartCard
          title="Employers: first steps"
          subtitle="Of those who signed up in range, how many have since reached each step"
        >
          <Funnel
            basis="first"
            stages={[
              { key: "s", label: "Signed up", value: a.employers_signed_up },
              { key: "v", label: "Verified", value: a.employers_verified },
              { key: "j", label: "Posted a job", value: a.employers_with_job },
              { key: "p", label: "Paid", value: a.employers_paid },
            ]}
          />
        </ChartCard>
        <ChartCard
          title="Colleges: first steps"
          subtitle="Of those who signed up in range, how many have since reached each step"
        >
          <Funnel
            basis="first"
            stages={[
              { key: "s", label: "Signed up", value: a.colleges_signed_up },
              {
                key: "l",
                label: "Linked a student",
                value: a.colleges_with_students,
              },
              { key: "p", label: "Paid", value: a.colleges_paid },
            ]}
          />
        </ChartCard>
      </Grid>
      <Grid cols={3}>
        <ChartCard
          title="Candidates by score band"
          subtitle="Everyone with a score, today. Bands only."
        >
          <BarList
            items={data.bands.map((b) => ({
              key: b.key,
              label: labelFor(b.key),
              value: b.count,
            }))}
            format={formatCount}
            empty="No scored candidates yet"
          />
        </ChartCard>
        <ChartCard
          title="Candidates by city"
          subtitle="Cities under 10 people are grouped as Other"
        >
          <BarList
            items={data.cities.map((c) => ({
              key: c.key,
              label: c.key === "OTHER" ? "Other" : c.key,
              value: c.count,
            }))}
            format={formatCount}
            empty="No cities given yet"
          />
        </ChartCard>
        <ChartCard title="Candidates by app language">
          <BarList
            items={data.locales.map((l) => ({
              key: l.key,
              label: LOCALE_NAMES[l.key] ?? l.key,
              value: l.count,
            }))}
            format={formatCount}
          />
        </ChartCard>
      </Grid>
    </div>
  );
}

const LOCALE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  kn: "Kannada",
  mr: "Marathi",
  pa: "Punjabi",
  gu: "Gujarati",
  ta: "Tamil",
  te: "Telugu",
};

/* ------------------------------------------------------------------------ */
/* Revenue                                                                  */
/* ------------------------------------------------------------------------ */

const PLAN_ROWS = 12;

function RevenueTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsRevenueQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Revenue data={data} />;
}

function Revenue({ data }: { readonly data: RevenueAnalytics }) {
  const change = data.previous_gross_minor
    ? (data.gross_minor - data.previous_gross_minor) / data.previous_gross_minor
    : null;
  const subs = data.active_subscribers;
  const plans = [...data.plans].sort(
    (a, b) => b.monthly_value_minor - a.monthly_value_minor,
  );
  const topPlans = plans.slice(0, PLAN_ROWS);
  const otherPlans = plans.slice(PLAN_ROWS);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <KpiTile
          label="Revenue in range"
          value={formatMoney(data.gross_minor, { compact: true })}
          change={change}
        />
        <KpiTile
          label="Monthly recurring revenue"
          value={formatMoney(data.mrr_minor, { compact: true })}
          hint="live plans, list price"
        />
        <KpiTile
          label="Annual run rate"
          value={formatMoney(data.arr_minor, { compact: true })}
        />
        <KpiTile
          label="Revenue per paying customer"
          value={formatMoney(data.revenue_per_payer_minor, { compact: true })}
        />
        <KpiTile
          label="Checkout success"
          value={formatRate(data.checkout.success_rate)}
          hint={`${formatCount(data.checkout.failed)} failed`}
        />
      </div>
      <ChartCard
        title="Money received per day"
        subtitle="Settled payments by who paid"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `revenue-${data.window.start}-${data.window.end}.csv`,
                ["date", "candidates_inr", "employers_inr", "colleges_inr"],
                data.daily.map((d) => [
                  d.date,
                  d.values.CANDIDATE / 100,
                  d.values.EMPLOYER / 100,
                  d.values.COLLEGE / 100,
                ]),
              )
            }
          />
        }
      >
        <TrendChart
          data={data.daily}
          series={[
            { key: "CANDIDATE", label: "Candidates" },
            { key: "EMPLOYER", label: "Employers" },
            { key: "COLLEGE", label: "Colleges" },
          ]}
          format={money}
          ariaLabel="Revenue per day by audience"
        />
      </ChartCard>
      <Grid cols={3}>
        <ChartCard title="By what was bought">
          <BarList
            items={data.by_purpose.map((b) => ({
              key: b.key,
              label: labelFor(b.key),
              value: b.amount_minor ?? 0,
              detail: `${formatCount(b.count)} payments`,
            }))}
            format={money}
          />
        </ChartCard>
        <ChartCard title="Live subscribers" subtitle="Right now">
          <StatRow
            items={[
              { label: "Candidates", value: formatCount(subs.CANDIDATE ?? 0) },
              { label: "Employers", value: formatCount(subs.EMPLOYER ?? 0) },
              { label: "Colleges", value: formatCount(subs.COLLEGE ?? 0) },
            ]}
          />
        </ChartCard>
        <ChartCard title="Given away and returned">
          <StatRow
            items={[
              { label: "Discount codes", value: money(data.discounts_minor) },
              {
                label: "Free (100%) grants",
                value: formatCount(data.complimentary_grants),
              },
              {
                label: "Refunds",
                value: money(data.refunds_minor),
                tone: data.refunds_minor > 0 ? "warn" : "default",
              },
            ]}
          />
        </ChartCard>
      </Grid>
      <Grid>
        <ChartCard
          title="Subscriptions in range"
          subtitle="Grace is the window after a renewal fails"
        >
          <StatRow
            items={[
              { label: "Started", value: formatCount(data.moves.started) },
              { label: "Renewed", value: formatCount(data.moves.renewed) },
              {
                label: "Into grace",
                value: formatCount(data.moves.entered_grace),
                tone: data.moves.entered_grace ? "warn" : "default",
              },
              {
                label: "Saved from grace",
                value: formatCount(data.moves.recovered_from_grace),
              },
              {
                label: "Lapsed",
                value: formatCount(data.moves.lapsed),
                tone: data.moves.lapsed ? "warn" : "default",
              },
              { label: "Cancelled", value: formatCount(data.moves.cancelled) },
            ]}
          />
        </ChartCard>
        <ChartCard
          title="Auto-renewal debits (UPI)"
          subtitle="A failed debit is a customer lost who meant to stay"
        >
          <StatRow
            items={[
              {
                label: "Requested",
                value: formatCount(data.mandates.debits_requested),
              },
              {
                label: "Succeeded",
                value: formatCount(data.mandates.succeeded),
              },
              {
                label: "Failed",
                value: formatCount(data.mandates.failed),
                tone: data.mandates.failed ? "warn" : "default",
              },
              {
                label: "Success rate",
                value: formatRate(data.mandates.success_rate),
              },
            ]}
          />
        </ChartCard>
      </Grid>
      <ChartCard
        title="Live plans"
        subtitle="The most valuable plans: what each is worth a month at list price"
      >
        <FigureTable
          columns={[
            { key: "plan", label: "Plan" },
            { key: "audience", label: "For" },
            { key: "period", label: "Period" },
            { key: "subs", label: "Subscribers", align: "right" },
            { key: "mrr", label: "Monthly value", align: "right" },
          ]}
          rows={topPlans.map((p) => ({
            plan: p.plan_code,
            audience: labelFor(p.audience),
            period: labelFor(p.period),
            subs: formatCount(p.active_subscribers),
            mrr: formatMoney(p.monthly_value_minor),
          }))}
          empty="No live subscriptions"
        />
        {otherPlans.length > 0 && (
          <p className="text-[12px] text-[#71717a]">
            {formatCount(otherPlans.length)} more plans with{" "}
            {formatCount(
              otherPlans.reduce((t, p) => t + p.active_subscribers, 0),
            )}{" "}
            subscribers, worth{" "}
            {formatMoney(
              otherPlans.reduce((t, p) => t + p.monthly_value_minor, 0),
            )}{" "}
            a month.
          </p>
        )}
      </ChartCard>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Marketplace                                                              */
/* ------------------------------------------------------------------------ */

function MarketplaceTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsMarketplaceQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Marketplace data={data} />;
}

function Marketplace({ data }: { readonly data: MarketplaceAnalytics }) {
  const liq = data.liquidity;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <KpiTile
          label="Jobs with an applicant in 7 days"
          value={formatRate(liq.applicant_rate)}
          hint={`of ${formatCount(liq.jobs_published)} posted`}
        />
        <KpiTile
          label="Jobs with a hire in 60 days"
          value={formatRate(liq.hire_rate)}
        />
        <KpiTile
          label="Time to first applicant"
          value={formatHours(data.median_hours_to_first_application)}
          hint="median"
        />
        <KpiTile
          label="Employer's first response"
          value={formatHours(data.median_hours_to_first_employer_action)}
          hint="median"
        />
        <KpiTile
          label="Hire disputes per 100 hires"
          value={
            data.disputes_per_100_hires === null
              ? "—"
              : data.disputes_per_100_hires.toFixed(1)
          }
        />
      </div>
      <ChartCard
        title="Jobs, applications and hires per day"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `marketplace-${data.window.start}-${data.window.end}.csv`,
                ["date", "jobs_published", "applications", "hires"],
                data.daily.map((d) => [
                  d.date,
                  d.values.jobs_published,
                  d.values.applications,
                  d.values.hires,
                ]),
              )
            }
          />
        }
      >
        <TrendChart
          data={data.daily}
          series={[
            { key: "jobs_published", label: "Jobs posted" },
            { key: "applications", label: "Applications" },
            { key: "hires", label: "Hires" },
          ]}
          format={formatCount}
          ariaLabel="Jobs posted, applications and hires per day"
        />
      </ChartCard>
      <Grid>
        <ChartCard
          title="Hiring funnel"
          subtitle="Applications made in range, by the furthest step each reached"
        >
          <Funnel
            stages={data.funnel.map((s) => ({
              key: s.key,
              label: labelFor(s.key),
              value: s.count,
            }))}
          />
          <p className="text-[12px] text-[#71717a]">
            Ended without a hire:{" "}
            {data.outcomes
              .map((o) => `${labelFor(o.key)} ${formatCount(o.count)}`)
              .join(" · ")}
          </p>
        </ChartCard>
        <div className="flex flex-col gap-4">
          <ChartCard title="Employers">
            <StatRow
              items={[
                {
                  label: "Paying now",
                  value: formatCount(data.paying_employers),
                },
                { label: "Live jobs", value: formatCount(data.live_jobs) },
                {
                  label: "Live jobs per payer",
                  value:
                    data.jobs_per_paying_employer === null
                      ? "—"
                      : data.jobs_per_paying_employer.toFixed(1),
                },
                {
                  label: "Candidates revealed",
                  value: formatCount(data.candidates_revealed),
                },
                {
                  label: "Employers revealing",
                  value: formatCount(data.revealing_employers),
                },
                { label: "Hires", value: formatCount(data.hires) },
              ]}
            />
          </ChartCard>
          <ChartCard
            title="Shortlist invitations"
            subtitle="Employers inviting a candidate to apply"
          >
            <StatRow
              items={[
                { label: "Saved", value: formatCount(data.shortlists.saved) },
                {
                  label: "Invited",
                  value: formatCount(data.shortlists.invited),
                },
                {
                  label: "Accepted",
                  value: formatCount(data.shortlists.accepted),
                },
                {
                  label: "Declined",
                  value: formatCount(data.shortlists.declined),
                },
                {
                  label: "Acceptance",
                  value: formatRate(data.shortlists.acceptance_rate),
                },
              ]}
            />
          </ChartCard>
        </div>
      </Grid>
      <Grid>
        <ChartCard
          title="Where jobs were posted"
          subtitle="Top 10 locations in range"
        >
          <BarList
            items={data.job_locations.map((l) => ({
              key: l.key,
              label: l.key,
              value: l.count,
            }))}
            format={formatCount}
          />
        </ChartCard>
        <ChartCard title="How jobs are worked">
          <BarList
            items={data.work_modes.map((l) => ({
              key: l.key,
              label: labelFor(l.key),
              value: l.count,
            }))}
            format={formatCount}
          />
        </ChartCard>
      </Grid>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Add-ons                                                                  */
/* ------------------------------------------------------------------------ */

function AddonsTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsAddonsQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Addons data={data} />;
}

function Addons({ data }: { readonly data: AddonsAnalytics }) {
  const iv = data.interviews;
  const r = data.resumes;
  const courseRevenue = data.courses.reduce(
    (sum, c) => sum + c.revenue_minor,
    0,
  );
  const activeCourses = [...data.courses]
    .filter((c) => c.purchases > 0 || c.completions > 0)
    .sort(
      (a, b) => b.revenue_minor - a.revenue_minor || b.purchases - a.purchases,
    );
  const quietCourses = data.courses.length - activeCourses.length;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Course revenue" value={money(courseRevenue)} />
        <KpiTile
          label="Practice interview revenue"
          value={money(iv.revenue_minor)}
        />
        <KpiTile
          label="CVs confirmed"
          value={formatCount(r.versions_confirmed)}
          hint={`${formatRate(r.confirm_rate)} of versions`}
        />
        <KpiTile
          label="Questionnaires submitted"
          value={formatCount(data.questionnaires_submitted)}
        />
      </div>
      <ChartCard
        title="Courses"
        action={
          <ExportButton
            onClick={() =>
              downloadCsv(
                `courses-${data.window.start}-${data.window.end}.csv`,
                [
                  "code",
                  "title",
                  "purchases",
                  "completions",
                  "completion_rate",
                  "revenue_inr",
                ],
                data.courses.map((c) => [
                  c.code,
                  c.title,
                  c.purchases,
                  c.completions,
                  c.completion_rate,
                  c.revenue_minor / 100,
                ]),
              )
            }
          />
        }
      >
        <FigureTable
          columns={[
            { key: "title", label: "Course" },
            { key: "purchases", label: "Bought", align: "right" },
            { key: "completions", label: "Finished", align: "right" },
            { key: "rate", label: "Finish rate", align: "right" },
            { key: "revenue", label: "Revenue", align: "right" },
          ]}
          rows={activeCourses.map((c) => ({
            title: c.title,
            purchases: formatCount(c.purchases),
            completions: formatCount(c.completions),
            rate: formatRate(c.completion_rate),
            revenue: formatMoney(c.revenue_minor),
          }))}
          empty="No course was bought in this range"
        />
        {quietCourses > 0 && (
          <p className="text-[12px] text-[#71717a]">
            {formatCount(quietCourses)} more{" "}
            {quietCourses === 1 ? "course" : "courses"} had no purchases or
            completions in this range.
          </p>
        )}
      </ChartCard>
      <Grid>
        <ChartCard
          title="Practice interviews"
          subtitle="Feedback only; never moves a score beyond its fixed points"
        >
          <Funnel
            stages={[
              { key: "b", label: "Bought", value: iv.purchased },
              { key: "s", label: "Started", value: iv.started },
              { key: "c", label: "Completed", value: iv.completed },
              { key: "e", label: "Feedback", value: iv.evaluated },
            ]}
          />
          {iv.evaluation_failed > 0 && (
            <p className="text-[12px] text-[#b4530a]">
              {formatCount(iv.evaluation_failed)} evaluations failed
            </p>
          )}
        </ChartCard>
        <ChartCard
          title="CVs: from upload to score"
          subtitle="Scores include add-on re-scores and CVs confirmed before the range, so they are not a share of the confirmations"
        >
          <StatRow
            items={[
              { label: "Files uploaded", value: formatCount(r.uploads) },
              {
                label: "Could not be read",
                value: formatCount(r.parse_failed),
                tone: r.parse_failed > 0 ? "warn" : "default",
              },
              { label: "Refused as too long", value: formatCount(r.too_long) },
              { label: "CV versions", value: formatCount(r.versions_created) },
              {
                label: "Confirmed",
                value: formatCount(r.versions_confirmed),
                hint: `${formatRate(r.confirm_rate)} of versions`,
              },
              {
                label: "Scores computed",
                value: formatCount(r.scores_computed),
              },
            ]}
          />
        </ChartCard>
      </Grid>
      <Grid>
        <ChartCard title="Resume builder">
          <StatRow
            items={[
              {
                label: "Drafts started",
                value: formatCount(data.builder.drafts_started),
              },
              {
                label: "First downloads",
                value: formatCount(data.builder.downloaded),
              },
              {
                label: "Downloads",
                value: formatCount(data.builder.downloads),
              },
              {
                label: "Made their resume",
                value: formatCount(data.builder.pushed),
              },
            ]}
          />
        </ChartCard>
        <ChartCard title="Templates chosen" subtitle="Drafts started in range">
          <BarList
            items={data.builder.templates.map((t) => ({
              key: t.key,
              label: labelFor(t.key),
              value: t.count,
            }))}
            format={formatCount}
          />
        </ChartCard>
      </Grid>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Colleges                                                                 */
/* ------------------------------------------------------------------------ */

export function CollegesTab({ range }: { readonly range: RangeState }) {
  const { data, isLoading, error, refetch } = useGetAnalyticsCollegesQuery(
    range.range,
  );
  if (isLoading) return <Loading />;
  if (error || !data) return <Failed error={error} retry={refetch} />;
  return <Colleges data={data} />;
}

function Colleges({ data }: { readonly data: CollegeAnalytics }) {
  const rows = useMemo(
    () =>
      data.colleges.map((c) => ({
        name: c.name,
        linked: formatCount(c.students_linked),
        seats: `${formatCount(c.seats_used)} / ${formatCount(c.seats_allocated)}`,
        use: formatRate(
          c.seats_allocated ? c.seats_used / c.seats_allocated : null,
        ),
      })),
    [data.colleges],
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <KpiTile
          label="Paying colleges"
          value={formatCount(data.paying_colleges)}
        />
        <KpiTile
          label="Seats in use"
          value={formatRate(data.seat_utilisation)}
          hint={`${formatCount(data.seats_used)} of ${formatCount(data.seats_allocated)}`}
        />
        <KpiTile
          label="Linked students"
          value={formatCount(data.students_linked_now)}
          hint="right now"
        />
        <KpiTile
          label="Linked and scored"
          value={formatCount(data.students_scored)}
        />
        <KpiTile
          label="Linked students hired"
          value={formatCount(data.hires_of_linked_students)}
          hint="in range"
        />
      </div>
      <Grid>
        <ChartCard title="How students linked, in range">
          <StatRow
            items={[
              {
                label: "By college code",
                value: formatCount(data.linked_by_code),
              },
              {
                label: "By invitation",
                value: formatCount(data.linked_by_invitation),
              },
              {
                label: "Invitations sent",
                value: formatCount(data.invitations_sent),
              },
              {
                label: "Accepted",
                value: formatCount(data.invitations_accepted),
              },
              {
                label: "Acceptance",
                value: formatRate(data.invitation_acceptance),
              },
            ]}
          />
        </ChartCard>
        <ChartCard title="Largest colleges" subtitle="By linked students">
          <FigureTable
            columns={[
              { key: "name", label: "College" },
              { key: "linked", label: "Linked", align: "right" },
              { key: "seats", label: "Seats used", align: "right" },
              { key: "use", label: "In use", align: "right" },
            ]}
            rows={rows}
            empty="No colleges yet"
          />
        </ChartCard>
      </Grid>
    </div>
  );
}
