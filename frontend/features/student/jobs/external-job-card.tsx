import { jobDetailHref } from "@/features/student/jobs/job-detail-href";
import { matchReasonText } from "./match-reasons";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";

import { externalSalaryLabel, type ExternalJobSummary } from "@/features/jobs/external-job-summary";
import { formatDate, employerMonogram } from "@/features/student/formatters";
import { ClosingNote, interactiveCardClass, MonogramTile, StatusChip } from "@/features/student/components/primitives";

export function ExternalJobCard({ job }: { job: ExternalJobSummary }) {
  return (
    <Link
      href={jobDetailHref(job)}
      className={`flex min-w-0 grow flex-col gap-3.5 rounded-[20px] border border-[#E7E0D4] bg-white p-4 text-left ${interactiveCardClass}`}
    >
      <div className="flex items-center gap-3">
        <MonogramTile tint="indigo">{employerMonogram(job.company)}</MonogramTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-[16px] font-semibold leading-5 text-[#0A1931]">{job.title}</span>
          <span className="truncate text-[13px] text-[#5F6B80]">{job.company}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-[#5F6B80]">
        <span className="font-semibold text-[#0A1931]">{externalSalaryLabel(job)}</span>
        {job.locations.length > 0 && <span>{job.locations.join(" · ")}</span>}
        {job.work_mode && <span>{job.work_mode}</span>}
      </div>
      {job.match_band && <p className="text-xs font-semibold text-violet-800">{[job.match_band+" match",matchReasonText(job.fit_reasons)].filter(Boolean).join(" / ")}</p>}
      <div className="mt-auto flex items-center gap-2 border-t border-[#F0EBDF] pt-3">
        <span className="flex-1 text-[12px] text-[#5F6B80]">
          {job.posted_at ? "Posted " + formatDate(job.posted_at) : job.posted_label}
          <ClosingNote value={job.valid_through} />
        </span>
        <StatusChip tone="waiting" icon={<ExternalLink size={12} />}>Company site</StatusChip>
        <ChevronRight size={13} className="text-[#6E7889]" />
      </div>
    </Link>
  );
}
