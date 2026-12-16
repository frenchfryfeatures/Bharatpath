import Link from "next/link";

import { KpiTile } from "@/features/admin/analytics/charts";
import { formatCount, formatHours } from "@/features/admin/analytics/format";
import type { EmployerDashboardApiResponse } from "@/types/employer/dashboard";

interface Kpi {
  label: string;
  value: string;
  hint: string;
  href: string;
  change?: number | null;
}

function sum(days: { count: number }[]): number {
  return days.reduce((total, day) => total + day.count, 0);
}

function kpis(dashboard: EmployerDashboardApiResponse): Kpi[] {
  const { applications, needs_attention, review_speed } = dashboard;
  const days = dashboard.applications_per_day;
  // Both weeks come from the one daily series, so the change compares like
  // with like.
  const thisWeek = sum(days.slice(-7));
  const weekBefore = sum(days.slice(-14, -7));
  const waiting = needs_attention.hires_awaiting_candidate;

  return [
    {
      label: "Applications, last 7 days",
      value: formatCount(thisWeek),
      change: weekBefore ? (thisWeek - weekBefore) / weekBefore : undefined,
      hint: weekBefore
        ? `${formatCount(weekBefore)} the 7 days before`
        : "None the 7 days before",
      href: "/employer/applications",
    },
    {
      label: "In your pipeline",
      value: formatCount(applications.open),
      hint: `${formatCount(applications.total)} received in all`,
      href: "/employer/applications",
    },
    review_speed
      ? {
          label: "Typical time to open an application",
          value: formatHours(review_speed.median_hours_to_first_view),
          hint: review_speed.opened
            ? `Half were quicker (${formatCount(review_speed.opened)} opened in 90 days)`
            : "Nothing opened in the last 90 days",
          href: "/employer/applications?stage=submitted",
        }
      : {
          label: "Interviews in the next 7 days",
          value: formatCount(needs_attention.interviews_next_7_days),
          hint: "Booked with a time",
          href: "/employer/applications?stage=interview",
        },
    {
      label: "Hires",
      value: formatCount(applications.by_stage.HIRED),
      hint: waiting
        ? `${formatCount(waiting)} waiting for the candidate to confirm`
        : "Confirmed by you and the candidate",
      href: "/employer/applications?stage=hired",
    },
  ];
}

export function DashboardKpis({
  dashboard,
}: {
  readonly dashboard: EmployerDashboardApiResponse;
}) {
  return (
    // Two across on a phone, so the tiles do not push everything else away.
    <div className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {kpis(dashboard).map(({ href, ...kpi }) => (
        <Link
          key={kpi.label}
          href={href}
          className="min-w-0 rounded-2xl transition-shadow hover:shadow-[0_6px_18px_rgba(19,26,38,0.07)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18181b] max-sm:[&>div]:p-4 max-sm:[&>div>div]:flex-wrap [&>div]:h-full"
        >
          <KpiTile {...kpi} />
        </Link>
      ))}
    </div>
  );
}
