"use client";
import { jobDetailHref } from "@/features/student/jobs/job-detail-href";
import { matchReasonText } from "@/features/student/jobs/match-reasons";

import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronRight,
  Clock,
} from "lucide-react";

import { AiInterviewLabel } from "@/features/jobs/ai-interview-label";
import { SCORE_NEEDED_LABEL } from "@/features/student/score/missing-score";
import type { JobListing } from "@/features/student/types";
import {
  employerMonogram,
  formatDate,
  formatSalary,
  workModeLabel,
  stageLabel as applicationStageLabel,
} from "@/features/student/formatters";

import { ClosingNote, interactiveCardClass, MonogramTile, StatusChip } from "./primitives";

export function JobCard({ job, matchedSkills, matchReasons }: { job: JobListing; matchedSkills?: string[]; matchReasons?: string[] }) {
  const reason = matchReasonText(matchReasons);
  const router = useRouter();
  const open = () => router.push(jobDetailHref(job));

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      }}
      className={`flex min-w-0 grow flex-col gap-3.5 rounded-[20px] border border-[#E7E0D4] bg-white p-4 text-left ${interactiveCardClass}`}
    >
      <div className="flex items-center gap-3">
        <MonogramTile tint="indigo" logoUrl={job.employerLogoUrl}>
          {employerMonogram(job.employerName)}
        </MonogramTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-[16px] font-semibold leading-5 tracking-[-0.02em] text-[#0A1931]">
            {job.title}
          </span>
          <span className="truncate text-[13px] leading-4 text-[#5F6B80]">
            {job.employerName ?? "Employer"}
          </span>
        </div>
      </div>

{(job.walkInDate||job.matchBand||job.aiInterview)&&<div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
 {job.aiInterview ? <AiInterviewLabel /> : null}
 {job.matchBand&&<span className="rounded-full bg-violet-50 px-3 py-1 text-violet-800">{job.matchBand} match</span>}
 {job.walkInDate&&<span className="rounded-full bg-teal-50 px-3 py-1 text-teal-800">Walk-in · {new Date(job.walkInDate+"T12:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short"})}</span>}</div>}
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-[14px] font-bold leading-[18px] text-[#0A1931]">
          {formatSalary(job)}
        </span>
        <Dot />
        <span className="text-[13px] leading-[18px] text-[#5F6B80]">
          {job.location ?? "Location not specified"}
        </span>
        <Dot />
        <span className="text-[13px] leading-[18px] text-[#5F6B80]">
          {workModeLabel(job.workMode)}
        </span>
      </div>

      {matchedSkills && matchedSkills.length > 0 ? (
        <p className="text-[12px] leading-4 text-[#4A3E8F]">
          <span className="font-semibold">Matches:</span> {matchedSkills.join(", ")}
        </p>
      ) : null}
      {reason ? <p className="text-[12px] leading-4 text-[#4A3E8F]">{reason}</p> : null}

      <div className="mt-auto flex items-center gap-2 border-t border-[#F0EBDF] pt-3">
        <Clock size={14} className="text-[#5F6B80]" />
        <span className="flex-1 text-[12px] leading-4 text-[#5F6B80]">
          Posted {formatDate(job.publishedAt)}
          <ClosingNote value={job.deadline} />
        </span>
        {job.applicationStage ? (
          <StatusChip tone={job.applicationStage === "HIRED" ? "match" : "waiting"} icon={<CheckCircle2 size={12} />}>
            {job.applicationStage === "SUBMITTED" ? "Applied" : applicationStageLabel(job.applicationStage)}
          </StatusChip>
        ) : job.experienceMet === false ? (
          <StatusChip tone="waiting">Needs more experience</StatusChip>
        ) : job.eligibility === "ELIGIBLE" ? (
          <StatusChip tone="match" icon={<CheckCircle2 size={12} />}>
            Eligible
          </StatusChip>
        ) : (
          <StatusChip tone="waiting">
            {job.eligibility === "SCORE_PENDING" ? SCORE_NEEDED_LABEL : "Not eligible"}
          </StatusChip>
        )}
        <ChevronRight size={13} className="text-[#6E7889]" />
      </div>
    </div>
  );
}

function Dot() {
  return <span className="h-[3px] w-[3px] rounded-full bg-[#B5AC96]" />;
}
