"use client";

import Link from "next/link";
import { useState } from "react";
import { Bookmark, BriefcaseBusiness, MapPin, Wallet } from "lucide-react";

import {
  EmptyState,
  MonogramTile,
  StudentErrorState,
  interactiveCardClass,
} from "@/features/student/components";
import {
  employerMonogram,
  formatSalary,
  workModeLabel,
} from "@/features/student/formatters";
import { StudentJobGridSkeleton } from "@/features/student/loading";
import { StudentPage } from "@/features/student/shell";
import { AiInterviewLabel } from "@/features/jobs/ai-interview-label";
import type { SavedJobListing } from "@/features/student/types";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import {
  useGetStudentSavedJobsQuery,
  useSetStudentJobSavedMutation,
} from "@/store/student";
import { BackLink } from "@/components/common/back-link";

/** "Saved today", "Saved yesterday", "Saved 5 days ago", then the date. The app says the same. */
export function savedAgo(savedAt: string, now: number = Date.now()): string {
  const time = new Date(savedAt).getTime();
  if (Number.isNaN(time)) return "Saved";
  const days = Math.floor((now - time) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Saved today";
  if (days === 1) return "Saved yesterday";
  if (days < 30) return `Saved ${days} days ago`;
  return `Saved ${new Date(time).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`;
}

/**
 * The candidate's bookmarked jobs, from the Profile (2026-12-15). The app has
 * had this list since 2026-12-01; until now the web could save a job and not
 * find it again. The list is the candidate's alone: no employer is told and
 * nothing ranks on it. A job that closed stays, marked, and cannot be opened.
 */
export function SavedJobs() {
  const saved = useGetStudentSavedJobsQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [setSaved] = useSetStudentJobSavedMutation();
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const jobs = saved.data ?? [];

  async function remove(job: SavedJobListing) {
    if (removing.has(job.id)) return;
    setRemoving((current) => new Set(current).add(job.id));
    try {
      await setSaved({ jobId: job.id, saved: false }).unwrap();
      showSuccessFeedback("Removed from saved jobs");
    } catch {
      showErrorFeedback("Could not remove this job. Try again.");
    } finally {
      setRemoving((current) => {
        const next = new Set(current);
        next.delete(job.id);
        return next;
      });
    }
  }

  return (
    <StudentPage>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        <BackLink href="/student/profile" tone="student">Back to profile</BackLink>
        <div>
          <h1 className="text-[24px] font-semibold leading-[30px] tracking-[-0.3px] text-[#0A1931]">
            Saved jobs
          </h1>
          <p className="mt-2 text-[14px] leading-[21px] text-[#5F6B80]">
            Jobs you bookmarked. Only you can see this list. Use the bookmark to remove a job.
          </p>
        </div>

        {saved.isLoading ? (
          <StudentJobGridSkeleton count={4} label="Loading saved jobs" />
        ) : saved.isError && !jobs.length ? (
          <StudentErrorState
            icon={<Bookmark size={22} />}
            title="Saved jobs unavailable"
            error={saved.error}
            fallback="Could not load your saved jobs."
            onRetry={() => void saved.refetch()}
          />
        ) : jobs.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {jobs.map((job) => (
              <SavedJobCard
                key={job.id}
                job={job}
                removing={removing.has(job.id)}
                onRemove={() => void remove(job)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Bookmark size={22} />}
            title="No saved jobs yet"
            message="Use the bookmark on any job to keep it here for later."
            action={
              <Link
                href="/student/jobs"
                className="inline-flex items-center gap-2 rounded-full bg-[#5F4DB2] px-5 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#4A3E8F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40"
              >
                Browse jobs
              </Link>
            }
          />
        )}
      </div>
    </StudentPage>
  );
}

function SavedJobCard({
  job,
  removing,
  onRemove,
}: {
  job: SavedJobListing;
  removing: boolean;
  onRemove: () => void;
}) {
  const employer = job.employerName ?? "Employer";
  const heading = (
    <>
      <MonogramTile tint="indigo" logoUrl={job.employerLogoUrl}>
        {employerMonogram(job.employerName)}
      </MonogramTile>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-2 text-[16px] font-semibold leading-5 tracking-[-0.02em] text-[#0A1931]">
          {job.title}
        </span>
        <span className="truncate text-[13px] leading-4 text-[#5F6B80]">{employer}</span>
      </span>
    </>
  );

  return (
    <article
      className={`flex flex-col gap-3.5 rounded-[20px] border border-[#E7E0D4] p-4 ${
        job.isOpen ? `bg-white ${interactiveCardClass}` : "bg-[#F7F4EC]"
      }`}
    >
      <div className="flex items-start gap-3">
        {job.isOpen ? (
          <Link
            href={`/student/jobs/${job.id}`}
            aria-label={`${job.title} at ${employer}`}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30"
          >
            {heading}
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 opacity-80">{heading}</div>
        )}
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-label={`Remove ${job.title} from saved jobs`}
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F4DB2] transition hover:bg-[#F1EAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Bookmark size={20} className="fill-[#5F4DB2]" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-1.5 text-[13px] leading-[18px] text-[#5F6B80]">
        <span className="flex items-center gap-2">
          <MapPin size={14} aria-hidden="true" />
          <span className="truncate">
            {job.location ?? "Location not specified"} · {workModeLabel(job.workMode)}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <Wallet size={14} aria-hidden="true" />
          <span className="truncate">{formatSalary(job)}</span>
        </span>
        {job.aiInterview ? <AiInterviewLabel className="mt-1 self-start" /> : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[#F0EBDF] pt-3">
        {job.isOpen ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F1EA] px-2.5 py-1 text-[12px] font-semibold text-[#1F6B45]">
            <BriefcaseBusiness size={12} aria-hidden="true" />
            Open
          </span>
        ) : (
          <span className="rounded-full bg-[#EEF1F5] px-2.5 py-1 text-[12px] font-semibold text-[#6E7889]">
            No longer open
          </span>
        )}
        <span className="text-[12px] leading-4 text-[#6E7889]">{savedAgo(job.savedAt)}</span>
      </div>
    </article>
  );
}
