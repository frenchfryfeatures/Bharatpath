"use client";

import { RankedCard } from "@/features/student/jobs/ranked-card";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { RecommendedJobs } from "@/features/student/types";
import { EmptyState, JobCard, StudentErrorState } from "@/features/student/components";
import { StudentJobGridSkeleton } from "@/features/student/loading";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import { getApiErrorStatus } from "@/lib/api/error-message";
import {
  useGetJobsMatchingProfileQuery,
  useGetJobsSimilarToAppliedQuery,
} from "@/store/student";

const arrowClass = "grid size-9 cursor-pointer place-items-center rounded-full border border-[#DDD6F1] bg-white text-[#5F4DB2] transition-colors enabled:hover:bg-[#F1EAF7] focus-visible:outline-2 focus-visible:outline-[#5F4DB2] disabled:cursor-default disabled:opacity-40";

type RecommendationKind = "similar-to-applied" | "matching-profile";

const sections = {
  "similar-to-applied": {
    title: "Similar to jobs you applied for",
    description: "Roles related to your recent applications, ranked by how closely they match.",
    basisTitle: "Apply to a job to get recommendations",
    basisMessage: "Once you apply, we can find roles with similar skills, titles and locations.",
    basisHref: "/student/jobs",
    basisAction: "Browse jobs",
  },
  "matching-profile": {
    title: "Jobs relevant to your profile",
    description: "Roles ranked using the skills, experience and preferences in your career profile.",
    basisTitle: "Add your skills to get recommendations",
    basisMessage: "Add a skill or role to your career profile to see matching jobs.",
    basisHref: "/student/profile",
    basisAction: "Update profile",
  },
} as const;

type RecommendationResult = {
  data?: RecommendedJobs;
  isLoading: boolean;
  error?: unknown;
  refetch: () => unknown;
};

export function SimilarToAppliedJobs({ fullPage = false }: { fullPage?: boolean }) {
  const result = useGetJobsSimilarToAppliedQuery({ limit: fullPage ? 50 : 12 });
  return <RecommendationSection kind="similar-to-applied" fullPage={fullPage} result={result} />;
}

export function MatchingProfileJobs({ fullPage = false }: { fullPage?: boolean }) {
  const result = useGetJobsMatchingProfileQuery({ limit: fullPage ? 50 : 12 });
  return <RecommendationSection kind="matching-profile" fullPage={fullPage} result={result} />;
}

function RecommendationSection({
  kind,
  fullPage,
  result,
}: {
  kind: RecommendationKind;
  fullPage: boolean;
  result: RecommendationResult;
}) {
  const section = sections[kind];
  const railRef = useRef<HTMLDivElement>(null);
  const href = `/student/recommended-jobs/${kind}`;
  const count = result.data?.items.length ?? 0;
  const [edges, setEdges] = useState({ start: true, end: true });

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || fullPage) return;
    const update = () => {
      setEdges({
        start: rail.scrollLeft <= 1,
        end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1,
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    rail.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      rail.removeEventListener("scroll", update);
    };
  }, [count, fullPage, result.data?.hasBasis]);

  function move(direction: number) {
    const rail = railRef.current;
    if (!rail || rail.children.length < 2) return;
    const step = rail.children[1].getBoundingClientRect().left - rail.children[0].getBoundingClientRect().left;
    rail.scrollBy({ left: direction * step });
  }

  // Similar jobs are an extra. A Home without any does not mention them.
  if (kind === "similar-to-applied" && !fullPage && !count) return null;

  const content = (
    <section className="flex flex-col gap-3" aria-label={section.title}>
      {fullPage ? (
        <div className="flex flex-col gap-2">
          <StudentTopBar title={section.title} backHref="/student" className="mb-1" />
          <p className="text-[13px] text-[#5F6B80]">{section.description}</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold leading-6 tracking-[-0.02em] text-[#0A1931]">{section.title}</h2>
          {result.data?.hasBasis && count > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <Link href={href} className="mr-1 rounded-md text-[13px] font-semibold text-[#5F4DB2] hover:underline">
                See more jobs
              </Link>
              {!(edges.start && edges.end) && (
                <>
                  <button
                    type="button"
                    className={arrowClass}
                    aria-label={`Previous job in ${section.title}`}
                    disabled={edges.start}
                    onClick={() => move(-1)}
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={arrowClass}
                    aria-label={`Next job in ${section.title}`}
                    disabled={edges.end}
                    onClick={() => move(1)}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {result.isLoading ? (
        <StudentJobGridSkeleton count={fullPage ? 6 : 3} label={`Loading ${section.title}`} />
      ) : !fullPage && !result.data && getApiErrorStatus(result.error) === 402 ? (
        // On Home the score card above already sells the membership.
        <p className="rounded-[20px] border border-[#E7E0D4] bg-white px-5 py-6 text-center text-[14px] leading-5 text-[#5F6B80]">
          You’ll see jobs here when your membership is active.
        </p>
      ) : result.error && !result.data ? (
        <StudentErrorState error={result.error} title="Jobs unavailable" fallback="Could not load recommended jobs." onRetry={result.refetch} />
      ) : !result.data?.hasBasis ? (
        <EmptyState
          title={section.basisTitle}
          message={section.basisMessage}
          action={
            <Link href={section.basisHref} className="inline-block rounded-full bg-[#5F4DB2] px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-[#4A3E8F]">
              {section.basisAction}
            </Link>
          }
        />
      ) : result.data.items.length ? (
        <div className="@container min-w-0">
          <div
            ref={railRef}
            aria-label={section.title}
            role="group"
            className={fullPage
              ? "grid auto-rows-fr gap-3 @min-[600px]:grid-cols-2 @min-[920px]:grid-cols-3 @min-[1300px]:grid-cols-4"
              : "no-scrollbar -my-2 [&_[role=button]:focus-visible]:ring-inset grid snap-x snap-mandatory auto-cols-[100%] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain py-2 motion-safe:scroll-smooth @min-[600px]:auto-cols-[calc((100%_-_0.75rem)/2)] @min-[920px]:auto-cols-[calc((100%_-_1.5rem)/3)] @min-[1300px]:auto-cols-[calc((100%_-_2.25rem)/4)]"}
          >
            {result.data.items.map((job) => (
              <div key={job.id} className="min-w-0 snap-start [&>div]:h-full">
                <RankedCard job={job}>
                  <JobCard job={job} matchedSkills={job.matchedSkills} matchReasons={job.matchReasons} />
                </RankedCard>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <EmptyState title="No matching jobs right now" message="Check back as new jobs are posted." />
      )}

    </section>
  );

  return fullPage ? <StudentPage>{content}</StudentPage> : content;
}
