import Link from "next/link";
import { Video } from "lucide-react";

import { ChartCard } from "@/features/admin/analytics/charts";
import type { EmployerDashboardApiResponse } from "@/types/employer/dashboard";

const IST = "Asia/Kolkata";

function part(value: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: IST,
    ...options,
  });
}

export function UpcomingInterviews({
  interviews,
}: {
  readonly interviews: EmployerDashboardApiResponse["upcoming_interviews"];
}) {
  return (
    <ChartCard title="Upcoming interviews" subtitle="Soonest first, IST">
      {interviews.length === 0 ? (
        <p className="rounded-xl border border-[#ededf0] bg-[#fafafa] px-4 py-6 text-center text-[13px] text-[#71717a]">
          No interviews booked. Book one from an application at the interview
          stage.
        </p>
      ) : (
        <ul className="divide-y divide-[#ededf0] overflow-hidden rounded-xl border border-[#ededf0] bg-[#fafafa]">
          {interviews.map((interview) => (
            <li
              key={interview.application_id}
              className="flex items-center gap-3 px-4 py-3"
            >
              <span className="flex w-11 shrink-0 flex-col items-center rounded-lg border border-[#e7e7ea] bg-white py-1 leading-tight">
                <span className="text-[16px] font-medium text-[#18181b] tabular-nums">
                  {part(interview.interview_at, { day: "numeric" })}
                </span>
                <span className="text-[11px] text-[#71717a]">
                  {part(interview.interview_at, { month: "short" })}
                </span>
              </span>
              <Link
                href={`/employer/applications?jobId=${interview.job_id}&stage=interview`}
                className="min-w-0 flex-1 rounded focus-visible:outline-2 focus-visible:outline-[#18181b]"
              >
                <span className="block truncate text-[13.5px] font-medium text-[#18181b]">
                  {interview.job_title}
                </span>
                <span className="block text-[12px] text-[#71717a]">
                  {part(interview.interview_at, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </Link>
              <a
                href={interview.meeting_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[#e7e7ea] bg-white px-3 text-[12.5px] font-medium text-[#18181b] transition-colors hover:bg-[#f2f2f4]"
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                Join
              </a>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}
