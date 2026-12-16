import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";

import { ChartCard } from "@/features/admin/analytics/charts";
import { formatCount } from "@/features/admin/analytics/format";
import { Chip, type Tone } from "@/features/admin/analytics/ui";
import type { EmployerDashboardApiResponse } from "@/types/employer/dashboard";

interface Item {
  label: string;
  detail: string;
  count: number;
  tone: Tone;
  href: string;
}

const APPLICATIONS = "/employer/applications";

/** "today" / "for 1 day" / "for 9 days". */
function waitingFor(since: string, now: string): string {
  const days = Math.floor(
    (new Date(now).getTime() - new Date(since).getTime()) / 86_400_000,
  );
  if (days < 1) return "since today";
  return `for ${days} ${days === 1 ? "day" : "days"}`;
}

/** Everything waiting on the team, most urgent first; nothing that is zero. */
function items(dashboard: EmployerDashboardApiResponse): Item[] {
  const attention = dashboard.needs_attention;
  const oldest = dashboard.review_speed?.oldest_unreviewed_at;
  const quiet = dashboard.jobs_without_applicants;

  return [
    {
      label: "About to expire",
      detail: "Closes within 7 days unless you move it",
      count: attention.expiring_within_7_days,
      tone: "bad" as const,
      href: APPLICATIONS,
    },
    {
      label: "Applications not opened",
      detail: oldest
        ? `Oldest has waited ${waitingFor(oldest, dashboard.generated_at)}`
        : "Nobody has looked at these yet",
      count: attention.unreviewed,
      tone: "warn" as const,
      href: `${APPLICATIONS}?stage=submitted`,
    },
    {
      label: "Interviews to schedule",
      detail: "At the interview stage with no time booked",
      count: attention.interviews_to_schedule,
      tone: "warn" as const,
      href: `${APPLICATIONS}?stage=interview`,
    },
    {
      label: "Disputed hires",
      detail: "The candidate says the hire did not happen",
      count: attention.hires_disputed,
      tone: "bad" as const,
      href: `${APPLICATIONS}?stage=decision`,
    },
    {
      label: "Hires waiting for the candidate",
      detail: "You proposed them; they have not confirmed",
      count: attention.hires_awaiting_candidate,
      tone: "info" as const,
      href: `${APPLICATIONS}?stage=decision`,
    },
    {
      label: "Live jobs with no applicants",
      detail: quiet?.jobs.length
        ? `Longest live: ${quiet.jobs[0].title}`
        : "Worth a second look at the posting",
      count: quiet?.total ?? 0,
      tone: "info" as const,
      href: quiet?.jobs.length
        ? `/employer/jobs/${quiet.jobs[0].job_id}`
        : "/employer/jobs",
    },
  ].filter((item) => item.count > 0);
}

export function NeedsAttention({
  dashboard,
}: {
  readonly dashboard: EmployerDashboardApiResponse;
}) {
  const waiting = items(dashboard);

  return (
    <ChartCard
      title="Needs your attention"
      subtitle="What is waiting on your team, most urgent first"
    >
      {waiting.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-[#ededf0] bg-[#fafafa] px-4 py-8 text-center text-[13px] text-[#71717a]">
          <CheckCircle2 className="h-6 w-6 text-[#2f6b47]" aria-hidden="true" />
          Nothing is waiting on you right now.
        </div>
      ) : (
        <ul className="divide-y divide-[#ededf0] overflow-hidden rounded-xl border border-[#ededf0] bg-[#fafafa]">
          {waiting.map((item) => (
            <li key={item.label}>
              <Link
                href={item.href}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[#f2f2f4] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#18181b]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-[#18181b]">
                    {item.label}
                  </span>
                  <span className="block text-[12px] leading-[17px] text-[#71717a]">
                    {item.detail}
                  </span>
                </span>
                <Chip tone={item.tone}>{formatCount(item.count)}</Chip>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-[#a1a1aa]"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}
