"use client";

import Link from "next/link";
import { DashboardTrends } from "../../analytics/dashboard-trends";
import { ChartCard, KpiTile, StatRow } from "../../analytics/charts";
import { CardSkeletonGrid } from "@/components/common/loading";
import { givesWay } from "@/lib/api/error-message";
import { ErrorState } from "@/components/ui";
import { useAdminHeader } from "@/features/admin/shared/layout";
import { formatCount, formatMoney } from "@/features/admin/analytics/format";
import { useCan } from "@/features/admin/analytics/strips";
import { useGetAdminDashboardQuery } from "@/store/api/admin-api";
import { useGetPulseStripQuery } from "@/store/api/admin-analytics-api";

export function AdminDashboard() {
  useAdminHeader("dashboard", "Candidate growth, hiring activity and revenue");
  const canAnalytics = useCan("analytics");
  const home = useGetAdminDashboardQuery();
  const pulse = useGetPulseStripQuery(undefined, { pollingInterval: 60_000 });
  if (!home.data)
    return givesWay(home) ? (
      <ErrorState
        error={home.error}
        fallback="Could not load dashboard."
        onRetry={() => void home.refetch()}
      />
    ) : (
      <CardSkeletonGrid count={4} />
    );

  const { platform_totals: totals, kyb, integrity, disputes, organisations } = home.data;
  const stats = pulse.data;
  const revenue = canAnalytics ? stats?.lifetime_revenue_minor : null;
  const cards = [
    {
      label: "Candidates",
      value: formatCount(totals.candidates),
      hint: "Registered accounts",
    },
    {
      label: "Employers",
      value: formatCount(totals.employers),
      hint: organisations
        ? formatCount(organisations.employers.active) + " active"
        : "Registered companies",
    },
    {
      label: "Confirmed hires",
      value: formatCount(totals.hires),
      hint: formatCount(totals.applications) + " applications to date",
    },
    canAnalytics && (!stats || revenue != null)
      ? {
          label: "Revenue to date",
          value: formatMoney(revenue, { compact: true }),
          hint: revenue == null ? "Loading payments…" : "Excludes refunded payments",
        }
      : {
          label: "Published jobs",
          value: formatCount(totals.jobs_published),
          hint: "Across all employers",
        },
  ];
  const tasks = [
    kyb && {
      label: "Employer approvals",
      count: kyb.awaiting_review,
      href: "/admin/queue?tab=kyb",
    },
    integrity && {
      label: "Profile flags to review",
      count: integrity.open,
      href: "/admin/queue?tab=integrity",
    },
    disputes && {
      label: "Unassigned disputes",
      count: disputes.unassigned,
      href: "/admin/disputes?tab=open",
    },
  ].filter((task) => !!task);

  return (
    <div className="flex min-w-0 flex-col gap-5 pt-5">
      <section aria-label="All-time totals">
        <h2 className="mb-3 text-base font-medium text-[#18181b]">All-time totals</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ label, value, hint }) => (
            <KpiTile key={label} label={label} value={value} hint={hint} />
          ))}
        </div>
      </section>
      {givesWay(pulse) && (
        <ErrorState
          error={pulse.error}
          fallback="Could not refresh activity."
          onRetry={() => void pulse.refetch()}
        />
      )}
      {canAnalytics ? (
        <DashboardTrends />
      ) : (
        stats && (
          <ChartCard title="Last 7 days">
            <StatRow
              items={[
                { label: "Sign-ups", value: formatCount(stats.signups_7_days) },
                { label: "Applications", value: formatCount(stats.applications_7_days) },
                { label: "Hires", value: formatCount(stats.hires_7_days) },
              ]}
            />
          </ChartCard>
        )
      )}
      {tasks.length > 0 && (
        <ChartCard title="Review tasks">
          <div className="grid gap-3 sm:grid-cols-3">
            {tasks.map(({ label, count, href }) => (
              <Link
                key={label}
                href={href}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#ededf0] bg-[#fafafa] px-4 py-3 text-[13px] text-[#52525b] hover:border-blue-300 hover:text-blue-700"
              >
                {label}
                <span className="text-lg font-medium tabular-nums">{formatCount(count)} →</span>
              </Link>
            ))}
          </div>
        </ChartCard>
      )}
      {stats && canAnalytics && stats.revenue_today_minor !== null && (
        <ChartCard
          title="Payments today"
          action={
            <Link
              href="/admin/analytics?tab=revenue"
              className="text-sm font-semibold text-blue-700"
            >
              View revenue →
            </Link>
          }
        >
          <StatRow
            items={[
              { label: "Received", value: formatMoney(stats.revenue_today_minor) },
              { label: "Successful payments", value: formatCount(stats.payments_today) },
              { label: "Failed payments", value: formatCount(stats.failed_payments_today) },
            ]}
          />
        </ChartCard>
      )}
    </div>
  );
}
