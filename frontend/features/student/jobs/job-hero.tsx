"use client";

/**
 * The top of the student job page (2026-12-01 mockup): back and bookmark,
 * the employer's logo, title and company, the job's kind as chips, whether
 * the candidate can apply, the "Job details" card and the deadline. The
 * mobile app's `JobDetailScreen` draws the same page; change both together.
 *
 * Never shows `min_score`, a gap, or anything about age or gender: the
 * candidate projection carries none of them (invariant 5, R11).
 */
import type { ReactNode } from "react";
import { useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Handshake,
  IndianRupee,
  Info,
  Laptop,
  MapPin,
  Star,
  XCircle,
  Zap,
} from "lucide-react";

import { LoadingImage } from "@/components/common/loading/loading-image";
import { humanizeCode } from "@/lib/format/labels";
import {
  EMPLOYMENT_TYPE_LABELS,
  formatExperience,
  formatJobDate,
  JOB_TYPE_LABELS,
  labelOf,
  SALARY_TYPE_LABELS,
  WORK_MODE_LABELS,
  type CandidateJobDetails,
} from "@/features/jobs";
import { formatSalary, stageLabel } from "@/features/student/formatters";
import type { scoreForJob } from "@/features/student/score/missing-score";
import type { ApplicationStatus, JobListing } from "@/features/student/types";

import { JobBriefcaseArt, JobHeroBackdrop } from "./job-hero-art";
import { uniqueLocations } from "./job-locations";

export function JobHero({
  listing,
  details,
  noScore,
  applied,
  applicationStage,
  saved,
  savePending,
  onBack,
  onToggleSaved,
  onApply,
  onViewApplication,
}: {
  listing: JobListing;
  details: CandidateJobDetails;
  /** What to say when the candidate has no score. */
  noScore: ReturnType<typeof scoreForJob>;
  applied: boolean;
  applicationStage: ApplicationStatus | null | undefined;
  saved: boolean;
  savePending: boolean;
  onBack: () => void;
  onToggleSaved: () => void;
  /** Absent when the banner should not open the apply flow. */
  onApply?: () => void;
  onViewApplication: () => void;
}) {
  const jobType = labelOf(JOB_TYPE_LABELS, details.basics.job_type);
  const employmentType = labelOf(EMPLOYMENT_TYPE_LABELS, details.basics.employment_type);
  const department = details.basics.department?.trim() || null;
  const urgent = details.hiring.priority === "URGENT";

  return (
    <JobHeroFrame
      listing={listing}
      onBack={onBack}
      action={
        <RoundButton
          label={saved ? "Remove from saved jobs" : "Save this job"}
          pressed={saved}
          disabled={savePending}
          onClick={onToggleSaved}
          active={saved}
        >
          <Bookmark
            size={21}
            strokeWidth={2.4}
            className={saved ? "fill-[#5F4DB2] text-[#5F4DB2]" : undefined}
          />
        </RoundButton>
      }
    >
      {jobType || employmentType || department || urgent ? (
        <div className="mt-3.5 flex flex-wrap gap-2.5">
          {jobType ? <HeroChip icon={<BriefcaseBusiness size={17} />}>{jobType}</HeroChip> : null}
          {employmentType ? <HeroChip icon={<Handshake size={17} />}>{employmentType}</HeroChip> : null}
          {department ? <HeroChip icon={<Building2 size={17} />}>{department}</HeroChip> : null}
          {urgent ? (
            <HeroChip icon={<Zap size={16} />} className="bg-[rgba(244,214,133,0.22)] text-[#8A5A00]">
              Hiring urgently
            </HeroChip>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5">
        <EligibilityBanner
          eligibility={listing.eligibility}
          noScore={noScore}
          experienceMet={listing.experienceMet}
          applied={applied}
          stage={applicationStage ?? null}
          onApply={onApply}
          onViewApplication={onViewApplication}
        />
      </div>
    </JobHeroFrame>
  );
}

export function JobHeroFrame({ listing, onBack, action, children }: {
  listing: Pick<JobListing, "title" | "employerName" | "employerLogoUrl">;
  onBack: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const employerName = listing.employerName ?? "Employer";
  return (
    <section className="relative overflow-hidden rounded-[28px] border border-[#EFEBF7] bg-[#FFFCF7]">
      <JobHeroBackdrop />
      <JobBriefcaseArt className="absolute right-2 top-14 h-[150px] w-[166px] sm:right-8 sm:top-10 sm:h-[180px] sm:w-[200px]" />

      <div className="relative flex items-center justify-between px-5 pt-5 sm:px-7">
        <RoundButton label="Back to jobs" onClick={onBack}>
          <ArrowLeft size={22} strokeWidth={2.4} />
        </RoundButton>
        {action}
      </div>

      <div className="relative flex flex-col gap-1.5 px-6 pb-6 pt-8 sm:px-8">
        <div className="mb-3.5 grid h-16 w-16 place-items-center overflow-hidden rounded-[18px] bg-[#ECE7FA]">
          {listing.employerLogoUrl && !logoFailed ? (
            <LoadingImage
              src={listing.employerLogoUrl}
              alt={`${employerName} logo`}
              className="h-16 w-16 bg-white object-contain"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <span aria-hidden="true" className="text-[22px] font-semibold text-[#4A3E8F]">
              {monogram(employerName)}
            </span>
          )}
        </div>
        <h1 className="max-w-[70%] break-words text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[#0A1931]">
          {listing.title}
        </h1>
        <p className="text-[17px] leading-6 text-[#5F6B80]">{employerName}</p>

        {children}
      </div>
    </section>
  );
}

/** The "Job details" card and the deadline strip under it. */
export function JobFacts({
  listing,
  details,
}: {
  listing: JobListing;
  details: CandidateJobDetails;
}) {
  const typeLine = [
    labelOf(JOB_TYPE_LABELS, details.basics.job_type),
    labelOf(EMPLOYMENT_TYPE_LABELS, details.basics.employment_type),
    listing.workMode ? WORK_MODE_LABELS[listing.workMode] : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const experience = formatExperience(
    listing.experienceMinMonths,
    details.compensation.experience_max_months,
  );
  const openings = details.basics.openings;
  const places = uniqueLocations(listing.location, details.location.additional_locations);
  const salaryText = formatSalary(listing);
  const salary =
    salaryText === "Not disclosed"
      ? "Salary not disclosed"
      : [
          salaryText,
          labelOf(SALARY_TYPE_LABELS, details.compensation.salary_type),
          details.compensation.negotiable ? "Negotiable" : null,
        ]
          .filter(Boolean)
          .join(" · ");
  const field = [
    details.basics.category?.trim() || null,
    details.basics.industry ? humanizeCode(details.basics.industry) : null,
  ]
    .filter((part, idx, arr): part is string => Boolean(part) && arr.indexOf(part) === idx)
    .join(" / ");
  const deadline = formatJobDate(details.application.deadline);

  return (
    <JobFactsFrame deadline={deadline}>
      {typeLine ? <DetailRow icon={<Laptop size={22} />}>{typeLine}</DetailRow> : null}
      {experience ? (
        <DetailRow icon={<Clock3 size={22} />}>
          {experience === "Fresher" ? "Freshers welcome" : `${experience} experience`}
        </DetailRow>
      ) : null}
      {openings ? (
        <DetailRow icon={<Star size={22} />}>
          {openings} {openings === 1 ? "opening" : "openings"}
        </DetailRow>
      ) : null}
      {places.length ? <DetailRow icon={<MapPin size={22} />}>{places.join(" · ")}</DetailRow> : null}
      <DetailRow icon={<IndianRupee size={22} />}>{salary}</DetailRow>
      {field ? <DetailRow icon={<BarChart3 size={22} />}>{field}</DetailRow> : null}
    </JobFactsFrame>
  );
}

export function JobFactsFrame({ deadline, children }: { deadline: string | null; children: ReactNode }) {
  return (
    <>
      <section className="rounded-[24px] border border-[#EFEBF7] bg-white px-5 pb-2 pt-5 shadow-[0_6px_18px_rgba(95,77,178,0.07)] sm:px-6">
        <div className="mb-1.5 flex items-center gap-4">
          <BriefcaseBusiness size={28} className="text-[#5F4DB2]" aria-hidden="true" />
          <h2 className="text-[21px] font-semibold leading-7 text-[#0A1931]">Job details</h2>
        </div>
        {children}
      </section>

      {deadline ? (
        <p className="flex items-center gap-3.5 rounded-full bg-[#EEEAFB] px-6 py-4 text-[16px] leading-[22px] text-[#5F4DB2]">
          <CalendarDays size={24} aria-hidden="true" className="shrink-0" />
          <span>
            Application deadline:{" "}
            <strong className="font-semibold text-[#4A3E8F]">{deadline}</strong>
          </span>
        </p>
      ) : null}
    </>
  );
}

function EligibilityBanner({
  eligibility,
  noScore,
  experienceMet,
  applied,
  stage,
  onApply,
  onViewApplication,
}: {
  eligibility: JobListing["eligibility"];
  noScore: ReturnType<typeof scoreForJob>;
  experienceMet?: boolean;
  applied: boolean;
  stage: ApplicationStatus | null;
  onApply?: () => void;
  onViewApplication: () => void;
}) {
  const base = "flex w-full items-center gap-3 rounded-[20px] px-[18px] py-4 text-left";
  if (applied) {
    const title =
      stage && stage !== "SUBMITTED" ? `Application: ${stageLabel(stage)}` : "You've applied to this job";
    return (
      <button
        type="button"
        onClick={onViewApplication}
        className={`${base} bg-[#ECE7FA] transition hover:bg-[#E3DCF7] active:scale-[.99]`}
      >
        <CheckCircle2 size={26} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[17px] font-semibold leading-6 text-[#4A3E8F]">{title}</span>
          <span className="text-[13px] leading-5 text-[#5F6B80]">
            The employer will see your profile. You&apos;ll hear back on the Application Board.
          </span>
        </span>
        <ChevronRight size={20} strokeWidth={2.6} className="shrink-0 text-[#4A3E8F]" aria-hidden="true" />
      </button>
    );
  }
  if (experienceMet === false) {
    return (
      <div className={`${base} items-start border border-[#E7E0D4] bg-[#F7F4EC]`}>
        <XCircle size={24} className="mt-0.5 shrink-0 text-[#5F6B80]" aria-hidden="true" />
        <span className="flex flex-col">
          <span className="text-[17px] font-semibold leading-6 text-[#0A1931]">Experience requirement unmet</span>
          <span className="text-[13px] leading-5 text-[#5F6B80]">Your profile does not match the experience required for this role.</span>
        </span>
      </div>
    );
  }
  if (eligibility === "ELIGIBLE") {
    const inner = (
      <>
        <CheckCircle2 size={28} className="shrink-0 fill-[#1F6B45] text-white" aria-hidden="true" />
        <span className="flex-1 text-[17px] font-semibold leading-6 text-[#1F6B45]">
          You can apply to this job
        </span>
        {onApply ? (
          <ChevronRight size={20} strokeWidth={2.6} className="shrink-0 text-[#0A1931]" aria-hidden="true" />
        ) : null}
      </>
    );
    const look = `${base} border border-[rgba(31,107,69,0.08)] bg-[#EAF5EE]`;
    return onApply ? (
      <button type="button" onClick={onApply} className={`${look} transition hover:bg-[#E0F0E6] active:scale-[.99]`}>
        {inner}
      </button>
    ) : (
      <div className={look}>{inner}</div>
    );
  }
  // Neutral, not red (R11 - never shame the score).
  const pending = eligibility === "SCORE_PENDING";
  return (
    <div className={`${base} items-start border border-[#E7E0D4] bg-[#F7F4EC]`}>
      {pending ? (
        <Info size={24} className="mt-0.5 shrink-0 text-[#5F6B80]" aria-hidden="true" />
      ) : (
        <XCircle size={24} className="mt-0.5 shrink-0 text-[#5F6B80]" aria-hidden="true" />
      )}
      <span className="flex flex-col">
        <span className="text-[17px] font-semibold leading-6 text-[#0A1931]">
          {pending ? noScore.title : "Not eligible for this job yet"}
        </span>
        <span className="text-[13px] leading-5 text-[#5F6B80]">
          {pending
            ? noScore.message
            : "Keep building your profile and check back. You can still see the details."}
        </span>
      </span>
    </div>
  );
}

function RoundButton({
  label,
  onClick,
  children,
  pressed,
  disabled,
  active,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`grid h-12 w-12 place-items-center rounded-full text-[#0A1931] shadow-[0_4px_12px_rgba(95,77,178,0.12)] transition hover:scale-[1.03] active:scale-[.97] disabled:opacity-60 ${
        active ? "bg-[#ECE7FA]" : "bg-white"
      }`}
    >
      {children}
    </button>
  );
}

export function HeroChip({
  icon,
  children,
  className = "bg-[#EFEBFA] text-[#4A3E8F]",
}: {
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[14px] font-medium leading-[18px] ${className}`}>
      <span aria-hidden="true" className="text-[#5F4DB2]">{icon}</span>
      {children}
    </span>
  );
}

export function DetailRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-4 py-2.5 text-[16px] leading-[22px] text-[#0A1931]">
      <span aria-hidden="true" className="grid w-[28px] shrink-0 place-items-center text-[#4A3E8F]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </p>
  );
}

function monogram(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join("") || "?"
  );
}
