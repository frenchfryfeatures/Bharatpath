"use client";

import { ArrowUpRight, Building2, Clock3, Handshake, IndianRupee, Laptop, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";

import type { ExternalListing } from "@/features/jobs/external-jobs";
import { externalSalaryLabel } from "@/features/jobs/external-job-summary";
import { JobDescriptionView, type JobDescriptionData } from "@/features/jobs/job-description-view";
import { candidateDetailsWithDefaults, WORK_MODE_LABELS } from "@/features/jobs/job-details";
import { JobFeedback } from "./job-feedback";
import { JobFooter, primaryCta } from "./job-footer";
import { DetailRow, HeroChip, JobFactsFrame, JobHeroFrame } from "./job-hero";

type Props = {
  job: ExternalListing;
  back: string;
  experience: string | null;
  posted: string | null;
  deadline: string | null;
  updated: string | null;
  verified: string | null;
  onViewSource: () => void;
  onApply: () => void;
};

export function StudentExternalDetail({
  job, back, experience, posted, deadline, updated, verified, onViewSource, onApply,
}: Props) {
  const router = useRouter();
  const mode = job.work_mode?.toUpperCase();
  const workMode = mode === "ONSITE" || mode === "REMOTE" || mode === "HYBRID" || mode === "FIELD" ? mode : null;
  const typeLine = [job.employment_type, workMode ? WORK_MODE_LABELS[workMode] : job.work_mode, job.work_schedule]
    .filter(Boolean).join(" · ");
  const salary = externalSalaryLabel(job);
  const details = candidateDetailsWithDefaults({});
  details.basics.department = job.department ?? "";
  details.content.required_qualifications = job.qualifications;
  details.application.method = "EXTERNAL";
  details.application.resume_required = false;
  const listing: JobDescriptionData = {
    title: job.title,
    employerName: job.company,
    location: job.locations[0] ?? null,
    workMode,
    experienceMinMonths: job.experience_min_years === null ? null : job.experience_min_years * 12,
    salaryMinMinor: job.compensation?.minimum_minor ?? 0,
    salaryMaxMinor: job.compensation?.maximum_minor ?? 0,
    description: job.description || `The full description is available on ${job.company}’s career site.`,
    skills: job.skills,
    details,
    postedAt: job.posted_at,
  };

  return (
    <>
      <JobDescriptionView
        tone="student"
        job={listing}
        salaryText={salary}
        header={
          <>
            <JobHeroFrame listing={listing} onBack={() => router.push(back)}>
              <div className="mt-3.5 flex flex-wrap gap-2.5">
                {job.employment_type && <HeroChip icon={<Handshake size={17} />}>{job.employment_type}</HeroChip>}
                {job.department && <HeroChip icon={<Building2 size={17} />}>{job.department}</HeroChip>}
                <HeroChip icon={<ArrowUpRight size={17} />}>Company site</HeroChip>
              </div>
            </JobHeroFrame>
            <JobFactsFrame deadline={deadline}>
              {typeLine && <DetailRow icon={<Laptop size={22} />}>{typeLine}</DetailRow>}
              {experience && <DetailRow icon={<Clock3 size={22} />}>
                {experience === "Fresher" ? "Freshers welcome" : `${experience} experience`}
              </DetailRow>}
              {job.locations.length > 0 && <DetailRow icon={<MapPin size={22} />}>{job.locations.join(" · ")}</DetailRow>}
              <DetailRow icon={<IndianRupee size={22} />}>{salary === "Not disclosed" ? "Salary not disclosed" : salary}</DetailRow>
            </JobFactsFrame>
          </>
        }
        aside={
          <section className="rounded-[24px] border border-[#E7E0D4] bg-white p-5 text-[#0A1931]">
            <h2 className="text-[16px] font-semibold">Company listing</h2>
            <dl className="my-4 space-y-3 text-[13px]">
              {[["Posted", posted], ["Source updated", updated], ["Last verified", verified], ["Requisition ID", job.requisition_id]]
                .map(([label, value]) => value && (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="shrink-0 text-[#5F6B80]">{label}</dt>
                    <dd className="min-w-0 text-right break-words">{value}</dd>
                  </div>
                ))}
            </dl>
            <button type="button" onClick={onViewSource} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4A3E8F] hover:underline">
              View original listing <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </section>
        }
      />
      <JobFeedback />
      <JobFooter>
        <a href={job.apply_url} target="_blank" rel="noopener noreferrer nofollow" onClick={onApply} className={primaryCta}>
          Apply on company site <ArrowUpRight size={18} aria-hidden="true" />
        </a>
        <p className="text-center text-[13px] leading-[18px] text-[#5F6B80]">Opens the employer’s application in a new tab</p>
      </JobFooter>
    </>
  );
}
