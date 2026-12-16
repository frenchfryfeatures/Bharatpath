"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import type { ApiApplicationStage, ApplicationStageCounts } from "../types";

/*
 * Where each application is now -- not where it has been -- so the stages add
 * up to the total. `column` is the applications board's column id.
 */
const MAIN_STAGES: { stage: ApiApplicationStage; label: string; column: string }[] = [
  { stage: "VIEWED", label: "Viewed", column: "viewed" },
  { stage: "SHORTLISTED", label: "Shortlisted", column: "shortlisted" },
  { stage: "INTERVIEW", label: "Interview", column: "interview" },
  { stage: "HIRED", label: "Hired", column: "hired" },
  { stage: "REJECTED", label: "Rejected", column: "rejected" },
];

/** The rest, named only when somebody is there, so the numbers still add up. */
const OTHER_STAGES: { stage: ApiApplicationStage; label: string; column: string }[] = [
  { stage: "SUBMITTED", label: "not opened yet", column: "submitted" },
  { stage: "DECISION", label: "awaiting a decision", column: "decision" },
  { stage: "WITHDRAWN", label: "withdrawn", column: "withdrawn" },
  { stage: "EXPIRED", label: "expired", column: "expired" },
];

export function JobPipelineCard({
  jobId,
  counts,
}: Readonly<{ jobId: string; counts: ApplicationStageCounts }>) {
  const applicants = `/employer/applications?jobId=${jobId}`;
  const others = OTHER_STAGES.filter(({ stage }) => counts.by_stage[stage] > 0);

  return (
    <section
      aria-labelledby="job-pipeline-title"
      className="mb-4 rounded-[14px] border border-[#e1e5ea] bg-white p-5 shadow-[0_4px_12px_rgba(19,26,38,0.025)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="job-pipeline-title" className="text-[15px] font-bold text-[#151b2b]">
          {counts.total === 0
            ? "No applicants yet"
            : `${counts.total} ${counts.total === 1 ? "applicant" : "applicants"}`}
        </h2>
        {counts.total > 0 ? (
          <Link
            href={applicants}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#315f9b] hover:underline"
          >
            View all
            <ChevronRight size={13} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <p className="mt-0.5 text-[12px] text-[#687386]">
        Where each application is now.
      </p>

      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {MAIN_STAGES.map(({ stage, label, column }) => {
          const count = counts.by_stage[stage];
          const tile = (
            <>
              <span
                className={`block text-[22px] font-bold leading-7 ${count ? "text-[#151b2b]" : "text-[#a9b0bc]"}`}
              >
                {count}
              </span>
              <span className="flex items-center justify-between gap-1 text-[12px] font-medium text-[#687386]">
                {label}
                {count ? <ChevronRight size={13} aria-hidden="true" /> : null}
              </span>
            </>
          );
          return (
            <li key={stage}>
              {count ? (
                <Link
                  href={`${applicants}&stage=${column}`}
                  aria-label={`${label}: ${count}. View these applicants`}
                  className="block h-full rounded-[10px] border border-[#e1e5ea] bg-white px-3 py-2.5 transition-colors hover:border-[#8eafd5] hover:bg-[#f7f9fd]"
                >
                  {tile}
                </Link>
              ) : (
                <div className="h-full rounded-[10px] border border-[#eef0f3] bg-[#fafbfc] px-3 py-2.5">
                  {tile}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {others.length ? (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#687386]">
          <span>Also:</span>
          {others.map(({ stage, label, column }) => (
            <Link
              key={stage}
              href={`${applicants}&stage=${column}`}
              className="font-semibold text-[#315f9b] hover:underline"
            >
              {counts.by_stage[stage]} {label}
            </Link>
          ))}
        </p>
      ) : null}
    </section>
  );
}
