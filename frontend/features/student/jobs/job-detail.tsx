"use client";

import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, ExternalLink } from "lucide-react";

import {
  useApplyToStudentJobMutation,
  useGetStudentApplicationsQuery,
  useGetStudentJobQuery,
  useGetStudentJobsQuery,
  useSetStudentJobSavedMutation,
} from "@/store/student";
import {
  candidateDetailsWithDefaults,
  JobDescriptionView,
} from "@/features/jobs";
import { formatSalary } from "@/features/student/formatters";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import {
  interactiveCardClass,
  PillButton,
  StudentCard,
  StudentErrorState,
} from "@/features/student/components";
import { StudentJobDetailSkeleton } from "@/features/student/loading";
import { StudentPage } from "@/features/student/shell";
import type { JobListing } from "@/features/student/types";
import { Modal } from "@/components/ui/modal";
import {
  carryOverAnswers,
  toSubmission,
  type CandidateScreening,
  type ScreeningAnswers,
} from "@/features/jobs/screening";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import {
  PROFILE_REVIEW_MESSAGE,
  PROFILE_REVIEW_SUPPORT_HREF,
} from "@/features/student/support/links";
import { classifyApplyError, ScreeningForm } from "./screening-controls";
import { JobFooterWave } from "./job-hero-art";
import { JobFacts, JobHero } from "./job-hero";

export function JobDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const job = useGetStudentJobQuery(params.id);
  const applications = useGetStudentApplicationsQuery({ limit: 100 });
  const [apply, applyState] = useApplyToStudentJobMutation();
  const [setSaved, saveState] = useSetStudentJobSavedMutation();
  const [formOpen, setFormOpen] = useState(false);
  const [answers, setAnswers] = useState<ScreeningAnswers>({});
  const [highlight, setHighlight] = useState<string[]>([]);
  const [serverProblems, setServerProblems] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  // The questions the candidate is answering. Kept apart from the job query
  // so a refetch never swaps the form under them without saying so.
  const [asked, setAsked] = useState<CandidateScreening | null>(null);
  const previousApplication = applications.data?.items.find(
    (application) =>
      application.jobId === params.id &&
      !["WITHDRAWN", "REJECTED", "EXPIRED"].includes(application.stage),
  );

  const applicationStage = job.data?.applicationStage === undefined ? previousApplication?.stage : job.data.applicationStage;
  const applied = !!applicationStage && !["WITHDRAWN", "REJECTED", "EXPIRED"].includes(applicationStage);

  if (job.isLoading) {
    return <StudentJobDetailSkeleton />;
  }

  if (!job.data || job.error) {
    return (
      <StudentPage>
        <StudentErrorState
          title="Job unavailable"
          error={job.error}
          fallback="This job may have been closed."
        />
        <PillButton
          className="mt-4 w-full"
          onClick={() => router.push("/student/jobs")}
        >
          Back to jobs
        </PillButton>
      </StudentPage>
    );
  }

  const listing = job.data;
  const details = listing.details ?? candidateDetailsWithDefaults({});
  const experienceMet = listing.experienceMet !== false;
  const eligible = listing.eligibility === "ELIGIBLE" && experienceMet;
  const canSubmitApplication = eligible && !applyState.isLoading && !applications.isLoading;
  const external =
    listing.canApplyExternally &&
    details.application.method === "EXTERNAL" &&
    details.application.external_url;

  const questions = listing.screening?.questions ?? [];

  const submitApplication = async () => {
    if (questions.length > 0 && !formOpen) {
      // Jobs with screening questions ask them first; the application and
      // the answers are sent together.
      setAsked(listing.screening ?? null);
      setNotice(null);
      setHighlight([]);
      setServerProblems({});
      setFormOpen(true);
      return;
    }
    try {
      await apply(
        asked ? { jobId: listing.id, screening: toSubmission(asked, answers) } : listing.id,
      ).unwrap();
      setFormOpen(false);
      router.push("/student/board");
    } catch (error) {
      const failure = classifyApplyError(error);
      if (failure.kind === "questions_changed") {
        // The employer edited the questions while they were answering: show
        // the new ones with every answer that still fits, before sending.
        const fresh = await job.refetch();
        const next = fresh.data?.screening;
        if (!next) return;
        const carried = carryOverAnswers(asked?.questions ?? [], next.questions, answers);
        setAsked(next);
        setAnswers(carried.answers);
        setHighlight(carried.changed);
        setServerProblems({});
        setNotice("The employer updated these questions. Review your answers, then submit again.");
        setFormOpen(next.questions.length > 0);
        if (next.questions.length === 0) {
          setNotice(null);
          setAsked(null);
        }
      } else if (failure.kind === "answers_invalid") {
        setServerProblems(failure.problems);
      } else if (failure.kind === "under_review") {
        // Held for a review (2026-11-26): say so, and where to get help.
        setFormOpen(false);
        showErrorFeedback(PROFILE_REVIEW_MESSAGE, {
          label: "Contact support",
          href: PROFILE_REVIEW_SUPPORT_HREF,
        });
      }
      // Anything else: the mutation state renders the backend-mapped error.
    }
  };

  // The bookmark (saved jobs, 2026-12-01): flips at once and goes back,
  // with a message, if the server refuses.
  const saved = listing.saved ?? false;
  const toggleSaved = async () => {
    if (saveState.isLoading) return;
    try {
      await setSaved({ jobId: listing.id, saved: !saved }).unwrap();
      showSuccessFeedback(saved ? "Removed from saved jobs" : "Saved to your jobs");
    } catch (error) {
      const status = (error as { status?: unknown } | null)?.status;
      const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
      showErrorFeedback(
        status === 402
          ? "A membership is needed to save jobs."
          : code === "job_not_found"
            ? "This job is no longer open, so it cannot be saved."
            : status === 404
              ? "Saving jobs is not available yet. Please try again later."
              : saved
                ? "Could not remove this job. Try again."
                : "Could not save this job. Try again.",
      );
    }
  };

  const ctaClass =
    "inline-flex min-h-[60px] w-full items-center justify-center gap-3 rounded-full px-6 py-4 text-[18px] font-semibold leading-6 transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60";
  const primaryCta = `${ctaClass} bg-[#5F4DB2] text-white shadow-[0_6px_14px_rgba(95,77,178,0.25)] hover:bg-[#4A3E8F]`;
  const applyButton = applied ? (
    <button
      type="button"
      className={`${ctaClass} bg-[#1F6B45] text-white hover:bg-[#185638]`}
      onClick={() => router.push("/student/board")}
    >
      <CheckCircle2 size={20} aria-hidden="true" />
      View application
    </button>
  ) : !experienceMet ? (
    <button
      type="button"
      className={`${ctaClass} border border-[#E7E0D4] bg-white text-[17px] text-[#0A1931] hover:bg-[#FBF8F2]`}
      onClick={() => router.push("/student/jobs")}
    >
      Needs more experience
    </button>
  ) : listing.eligibility === "BELOW_THRESHOLD" ? (
    <button
      type="button"
      className={`${ctaClass} border border-[#E7E0D4] bg-white text-[17px] text-[#0A1931] hover:bg-[#FBF8F2]`}
      onClick={() => router.push("/student/jobs")}
    >
      Keep looking
    </button>
  ) : listing.eligibility === "SCORE_PENDING" ? (
    <button type="button" disabled className={`${ctaClass} border border-[#E7E0D4] bg-white text-[15px] text-[#5F6B80]`}>
      Bharatpath Score being prepared
    </button>
  ) : external ? (
    <a
      href={details.application.external_url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={primaryCta}
    >
      Apply on company site
      <ExternalLink size={20} aria-hidden="true" />
    </a>
  ) : (
    <button
      type="button"
      className={primaryCta}
      disabled={!canSubmitApplication}
      onClick={() => void submitApplication()}
    >
      {applications.isLoading
        ? "Checking applications…"
        : applyState.isLoading
          ? "Applying…"
          : (
            <>
              Apply now
              <ArrowRight size={22} strokeWidth={2.4} aria-hidden="true" />
            </>
          )}
    </button>
  );

  return (
    <StudentPage>

      <Modal
        open={formOpen && !!asked}
        variant="student"
        title={`Apply to ${listing.title}`}
        description={`${listing.employerName ?? "The employer"} asks a few questions. Your answers are sent with your application.`}
        onClose={() => setFormOpen(false)}
        closeDisabled={applyState.isLoading}
      >
        {asked ? (
          <ScreeningForm
            screening={asked}
            answers={answers}
            onAnswersChange={setAnswers}
            highlight={highlight}
            serverProblems={serverProblems}
            notice={notice}
            submitting={applyState.isLoading}
            onSubmit={() => void submitApplication()}
            onCancel={() => setFormOpen(false)}
          />
        ) : null}
        {formOpen && applyState.error && classifyApplyError(applyState.error).kind === "failed" ? (
          <StudentErrorState
            variant="inline"
            error={applyState.error}
            fallback="Could not submit your application. Your answers are kept; try again."
          />
        ) : null}
      </Modal>

      <JobDescriptionView
        tone="student"
        salaryText={formatSalary(listing)}
        job={{
          title: listing.title,
          employerName: listing.employerName,
          employerLogoUrl: listing.employerLogoUrl,
          location: listing.location,
          workMode: listing.workMode,
          experienceMinMonths: listing.experienceMinMonths,
          salaryMinMinor: listing.salaryMinMinor,
          salaryMaxMinor: listing.salaryMaxMinor,
          description: listing.description ?? "",
          skills: listing.skills,
          details,
          postedAt: listing.publishedAt,
        }}
        header={
          <>
            <JobHero
              listing={listing}
              details={details}
              applied={applied}
              applicationStage={applicationStage}
              saved={saved}
              savePending={saveState.isLoading}
              onBack={() => router.push("/student/jobs")}
              onToggleSaved={() => void toggleSaved()}
              onApply={canSubmitApplication && !external ? () => void submitApplication() : undefined}
              onViewApplication={() => router.push("/student/board")}
            />
            <JobFacts listing={listing} details={details} />
          </>
        }
        aside={
          <>
            {applyState.error && !formOpen && !["questions_changed", "answers_invalid"].includes(classifyApplyError(applyState.error).kind) ? (
              <StudentErrorState
                variant="inline"
                error={applyState.error}
                fallback="Could not submit your application."
              />
            ) : null}
            {applyState.error && classifyApplyError(applyState.error).kind === "under_review" ? (
              <Link
                href={PROFILE_REVIEW_SUPPORT_HREF}
                className="inline-flex w-full items-center justify-center rounded-full bg-[#5F4DB2] px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-[#4E3EA0]"
              >
                Contact support
              </Link>
            ) : null}
            <SimilarJobs
              jobId={listing.id}
              skill={details.skills.primary || listing.skills[0]}
            />
          </>
        }
      />

      {/* The apply button stays put, on a soft wave. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-8 bg-[#F1EDFB] px-4 pb-4 pt-2">
        <JobFooterWave />
        <div className="mx-auto flex max-w-[560px] flex-col gap-2">
          {applyButton}
          {applied || listing.eligibility !== "ELIGIBLE" || external ? (
          <p className="text-center text-[13px] leading-[18px] text-[#5F6B80]">
            {applied
              ? "See it on your Application Board"
              : listing.eligibility === "BELOW_THRESHOLD"
                ? "There are other jobs that fit your profile"
                : listing.eligibility === "SCORE_PENDING"
                  ? "We'll let you know when it's ready"
                  : external
                    ? "Opens the employer's application in a new tab"
                    : null}
          </p>
          ) : null}
        </div>
      </div>
    </StudentPage>
  );
}

/** Other published jobs asking for this job's main skill. */
function SimilarJobs({
  jobId,
  skill,
}: {
  jobId: string;
  skill: string | undefined;
}) {
  const router = useRouter();
  const similar = useGetStudentJobsQuery({ skill, limit: 6 });
  const jobs = (similar.data?.items ?? [])
    .filter((item) => item.id !== jobId)
    .slice(0, 5);
  return (
    <StudentCard className="!p-5">
      <h2 className="mb-3 text-[16px] font-semibold text-[#0A1931]">
        Jobs you might be interested in
      </h2>
      {similar.isLoading ? (
        <p className="text-[13px] text-[#5F6B80]">Finding similar jobs…</p>
      ) : similar.isError ? (
        <div className="text-[13px] text-[#5F6B80]">
          <p>We couldn’t load recommended jobs.</p>
          <button type="button" className="mt-2 text-[#5F4DB2]" onClick={() => void similar.refetch()}>Try again</button>
        </div>
      ) : jobs.length === 0 ? (
        <p className="text-[13px] text-[#5F6B80]">No recommendations right now. Browse all jobs for more opportunities.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEE9F3]">
          {jobs.map((item) => (
            <li key={item.id}>
              <SimilarJobRow
                job={item}
                onOpen={() => router.push(`/student/jobs/${item.id}`)}
              />
            </li>
          ))}
        </ul>
      )}
      <PillButton className="mt-4" onClick={() => router.push('/student/jobs')}>See all jobs</PillButton>
    </StudentCard>
  );
}

function SimilarJobRow({
  job,
  onOpen,
}: {
  job: JobListing;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full flex-col gap-1 rounded-xl px-1 py-3 text-left ${interactiveCardClass} hover:translate-y-0 hover:shadow-none`}
    >
      <span className="text-[14px] font-semibold leading-5 text-[#0A1931]">
        {job.title}
      </span>
      <span className="flex items-center gap-2 text-[12px] text-[#5F6B80]">
        <Avatar name={job.employerName ?? "Employer"} src={job.employerLogoUrl} fit="contain" size="sm" />
        {job.employerName ?? "Employer"}
      </span>
      <span className="text-[12px] text-[#3A4761]">
        {[job.location, formatSalary(job)].filter(Boolean).join(" · ")}
      </span>
    </button>
  );
}
