import type { AnalyticsOverview, Kpi } from "@/store/api/admin-analytics-api";
import { ChartCard, KpiTile, StatRow } from "./charts";
import { formatCount, formatHours, labelFor } from "./format";
import { kpiValue } from "./parts";

const KPI_LABELS: Record<string, { label: string; hint?: string; invert?: boolean }> = {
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

export function OverviewMetrics({ data }: { readonly data: AnalyticsOverview }) {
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
  return (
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
  );
}

export function PlatformHealth({ data }: { readonly data: AnalyticsOverview }) {
  const h = data.health;
  return (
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
              h.outbox_oldest_minutes === null ? "—" : formatHours(h.outbox_oldest_minutes / 60),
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
  );
}
