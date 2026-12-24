"use client";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, BriefcaseBusiness, Building2, CalendarDays, Clock3, Hash, IndianRupee, Laptop, MapPin } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

import { StudentExternalDetail } from "../student/jobs/student-external-detail";
import { StudentJobDetailSkeleton } from "../student/loading";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { employerMonogram } from "@/features/student/formatters";
import { JobBriefcaseArt, JobHeroBackdrop } from "@/features/student/jobs/job-hero-art";
import { backendBaseUrl } from "@/lib/auth/backend-auth";

import { externalJobSummarySchema, externalSalaryLabel } from "./external-job-summary";
import { formatExperience } from "./job-details";
import { JobDescriptionLinks } from "./job-description-links";
import { BackLink } from "@/components/common/back-link";

const detailSchema = externalJobSummarySchema.extend({
  department: z.string().nullable(),
  work_schedule: z.string().nullish(),
  requisition_id: z.string().nullable(),
  valid_through: z.string().nullable(),
  experience_max_years: z.number().nullable(),
  qualifications: z.array(z.string()),
  description: z.string(),
  apply_url: z.url({ protocol: /^https$/ }),
  source_url: z.url({ protocol: /^https$/ }),
  source_updated_at: z.string().nullish(),
  last_verified_at: z.string(),
});

export type ExternalListing = z.infer<typeof detailSchema>;

const endpoint = "/api/public/external-jobs";
const card = "min-w-0 rounded-[24px] border border-[#E7E0D4] bg-white p-5 sm:p-6";
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const workModeLabels: Record<string, string> = { ONSITE: "On-site", HYBRID: "Hybrid", REMOTE: "Remote" };

function labelDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}

function JobDetail({ id, back, surface }: { id: string; back: string; surface: "student_web" | "public_web" }) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const query = useQuery({
    queryKey: ["external-job", id],
    queryFn: async ({ signal }) => {
      const response = await fetch(endpoint + "/" + encodeURIComponent(id), { signal });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Company listings are temporarily unavailable.");
      return detailSchema.parse(await response.json());
    },
  });
  const job = query.data;
  const backLink = (
    <BackLink href={back} tone="student">Back to jobs</BackLink>
  );

  if (surface === "student_web" && query.isPending) return <StudentJobDetailSkeleton />;
  if (!job) {
    return (
      <div className={card}>
        {backLink}
        {query.isPending && <p className="mt-4" role="status">Loading job…</p>}
        {query.isError && <p className="mt-4" role="status">
          This listing could not be loaded.{" "}
          <button type="button" className="underline" onClick={() => void query.refetch()}>Try again</button>
        </p>}
        {query.isSuccess && <p className="mt-4">This company listing is no longer available.</p>}
      </div>
    );
  }

  const experience = formatExperience(
    job.experience_min_years === null ? null : job.experience_min_years * 12,
    job.experience_max_years === null ? null : job.experience_max_years * 12,
  );
  const facts = [
    { label: "Locations", value: job.locations.join(" · "), icon: MapPin },
    { label: "Work mode", value: job.work_mode && (workModeLabels[job.work_mode] ?? job.work_mode), icon: Laptop },
    { label: "Employment type", value: job.employment_type, icon: BriefcaseBusiness },
    { label: "Schedule", value: job.work_schedule, icon: Clock3 },
    { label: "Department", value: job.department, icon: Building2 },
    { label: "Salary", value: externalSalaryLabel(job), icon: IndianRupee },
    { label: "Experience", value: experience, icon: Clock3 },
    { label: "Posted", value: labelDate(job.posted_at) ?? job.posted_label, icon: CalendarDays },
    { label: "Apply by", value: labelDate(job.valid_through), icon: CalendarDays },
    { label: "Source updated", value: labelDate(job.source_updated_at), icon: CalendarDays },
    { label: "Requisition ID", value: job.requisition_id, icon: Hash },
  ];
  const verified = labelDate(job.last_verified_at);

  // Straight to the API, which counts one click for each visitor (2026-12-24):
  // sent through this site's server, everybody would look like one visitor.
  const trackApply = () => {
    void fetch(backendBaseUrl() + "/public/external-jobs/" + job.id + "/apply-click?surface=" + surface, { method: "POST", keepalive: true, mode: "no-cors" }).catch(() => {});
  };
  const sourceModal = (
    <ConfirmModal
      open={sourceOpen}
      title="Leave BharatPath?"
      description={`Open ${new URL(job.source_url).hostname} in a new tab?`}
      cancelLabel="Stay here"
      confirmLabel="Open site"
      onClose={() => setSourceOpen(false)}
      onConfirm={() => {
        window.open(job.source_url, "_blank", "noopener,noreferrer");
        setSourceOpen(false);
      }}
    />
  );

  if (surface === "student_web") {
    return (
      <>
        <StudentExternalDetail
          job={job}
          back={back}
          experience={experience}
          posted={labelDate(job.posted_at) ?? job.posted_label}
          deadline={labelDate(job.valid_through)}
          updated={labelDate(job.source_updated_at)}
          verified={verified}
          onViewSource={() => setSourceOpen(true)}
          onApply={trackApply}
        />
        {sourceModal}
      </>
    );
  }

  return (
    <article className="space-y-4 text-[#0A1931]" aria-labelledby="external-job-title">
      <header className="relative isolate overflow-hidden rounded-[28px] border border-[#EFEBF7] bg-[#FFFCF7] p-5 sm:p-8">
        <JobHeroBackdrop className="-z-10" />
        <JobBriefcaseArt className="absolute right-6 top-12 hidden h-32 w-36 sm:block lg:right-10 lg:h-40 lg:w-44" />
        {backLink}
        <div className="mt-6 flex items-start gap-4 sm:mr-36">
          <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-[18px] bg-[#ECE7FA] text-lg font-bold text-[#4A3E8F]">
            {employerMonogram(job.company)}
          </span>
          <div className="min-w-0">
            <h1 id="external-job-title" className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{job.title}</h1>
            <p className="mt-1 text-[17px] text-[#5F6B80]">{job.company}</p>
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#ECE7FA] px-2.5 py-1 text-xs font-semibold text-[#4A3E8F]">
              <ArrowUpRight size={13} aria-hidden="true" /> Company site
            </span>
          </div>
        </div>
        <a
          href={job.apply_url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#5F4DB2] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4A3E8F] sm:w-auto"
          onClick={trackApply}
        >
          Apply on company site <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>

      <section className={card} aria-labelledby="external-job-facts">
        <h2 id="external-job-facts" className="text-lg font-semibold">Job details</h2>
        <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(({ label, value, icon: Icon }) => value && (
            <div key={label} className="flex min-w-0 items-start gap-2.5">
              <Icon size={16} aria-hidden="true" className="mt-[3px] shrink-0 text-[#5F4DB2]" />
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#5F6B80]">{label}</dt>
                <dd className="mt-0.5 break-words text-sm font-semibold">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <section className={card} aria-labelledby="external-job-description">
        <h2 id="external-job-description" className="text-lg font-semibold">Job description</h2>
        {job.description ? (
          <div className="mt-3 whitespace-pre-line break-words text-sm leading-7 text-[#344257] sm:text-[15px]">
            <JobDescriptionLinks text={job.description} />
          </div>
        ) : (
          <p className="mt-3 text-sm leading-6 text-[#5F6B80]">The full description is available on {job.company}’s career site.</p>
        )}
        {job.qualifications.length > 0 && (
          <>
            <h3 className="mt-5 font-semibold">Qualifications</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-[#344257]">
              {job.qualifications.map((qualification) => <li key={qualification}>{qualification}</li>)}
            </ul>
          </>
        )}
        {job.skills.length > 0 && (
          <>
            <h3 className="mt-5 font-semibold">Skills</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {job.skills.map((skill) => <li key={skill} className="rounded-full bg-[#F1EAF7] px-3 py-1 text-sm text-[#4A3E8F]">{skill}</li>)}
            </ul>
          </>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#F0EBDF] pt-4">
          <button type="button" onClick={() => setSourceOpen(true)} className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-[#4A3E8F] hover:underline">
            View original listing <ArrowUpRight size={14} aria-hidden="true" />
          </button>
          {verified && <p className="text-xs text-[#5F6B80]">Last verified {verified}</p>}
        </div>
      </section>
      {sourceModal}
    </article>
  );
}

export function ExternalJobDetail(props: { id: string; back: string; surface: "student_web" | "public_web" }) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}><JobDetail {...props} /></QueryClientProvider>;
}
