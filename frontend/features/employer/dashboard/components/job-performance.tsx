import Link from "next/link";

import { ChartCard, EmptyChart } from "@/features/admin/analytics/charts";
import { formatCount } from "@/features/admin/analytics/format";
import { Chip, PrimaryLink } from "@/features/admin/analytics/ui";
import type { EmployerDashboardApiResponse } from "@/types/employer/dashboard";

const STATUS_LABELS = {
  DRAFT: "Draft",
  PUBLISHED: "Live",
  PAUSED: "Paused",
  CLOSED: "Closed",
} as const;

function jobsSummary(jobs: EmployerDashboardApiResponse["jobs"]): string {
  return [
    `${formatCount(jobs.active)} live`,
    jobs.draft ? `${formatCount(jobs.draft)} draft` : null,
    jobs.paused ? `${formatCount(jobs.paused)} paused` : null,
    jobs.closed ? `${formatCount(jobs.closed)} closed` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function JobPerformance({
  jobs,
  topJobs,
}: {
  readonly jobs: EmployerDashboardApiResponse["jobs"];
  readonly topJobs: EmployerDashboardApiResponse["top_jobs"];
}) {
  // The not-opened and hired columns need a newer API; leave them out of an
  // older one rather than show zeros.
  const detailed = topJobs.some((job) => job.unreviewed !== undefined);

  return (
    <ChartCard
      title="Your jobs by applicants"
      subtitle={jobsSummary(jobs)}
      action={<PrimaryLink href="/employer/jobs">All jobs</PrimaryLink>}
    >
      {topJobs.length === 0 ? (
        <EmptyChart text="No applicants yet. Jobs appear here as people apply." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] text-[13px]">
            <thead>
              <tr className="border-b border-[#ededf0] text-[11.5px] text-[#71717a]">
                <th className="py-2 pr-2 text-left font-medium">Job</th>
                <th className="px-2 py-2 text-right font-medium">Applicants</th>
                <th className="px-2 py-2 text-right font-medium">Last 7 days</th>
                {detailed && (
                  <>
                    <th className="px-2 py-2 text-right font-medium">
                      Not opened
                    </th>
                    <th className="py-2 pl-2 text-right font-medium">Hired</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {topJobs.map((job) => (
                <tr
                  key={job.job_id}
                  className="border-b border-[#f2f2f4] last:border-0 hover:bg-[#fafafa]"
                >
                  <td className="py-2.5 pr-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/employer/jobs/${job.job_id}`}
                        className="font-medium text-[#18181b] underline-offset-2 hover:underline"
                      >
                        {job.title}
                      </Link>
                      {job.status !== "PUBLISHED" && (
                        <Chip tone="neutral">{STATUS_LABELS[job.status]}</Chip>
                      )}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right font-medium tabular-nums">
                    {formatCount(job.applications)}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#52525b]">
                    {formatCount(job.new_last_7_days)}
                  </td>
                  {detailed && (
                    <>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {job.unreviewed ? (
                          <Chip tone="warn">{formatCount(job.unreviewed)}</Chip>
                        ) : (
                          <span className="text-[#a1a1aa]">0</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 text-right tabular-nums text-[#52525b]">
                        {formatCount(job.hired)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ChartCard>
  );
}
