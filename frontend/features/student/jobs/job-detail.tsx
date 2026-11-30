"use client";

import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink } from "lucide-react";

import {
  useApplyToStudentJobMutation,
  useGetStudentApplicationsQuery,
  useGetStudentJobQuery,
  useGetStudentJobsQuery,
} from "@/store/student";
import {
  candidateDetailsWithDefaults,
  JobDescriptionView,
} from "@/features/jobs";
import { formatSalary } from "@/features/student/formatters";
import {
  interactiveCardClass,
  PillButton,
  StatusChip,
  StudentCard,
  StudentErrorState,
} from "@/features/student/components";
import { StudentJobDetailSkeleton } from "@/features/student/loading";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import type { JobListing } from "@/features/student/types";
import { stageLabel } from "@/features/student/formatters";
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

export function JobDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const job = useGetStudentJobQuery(params.id);
  const applications = useGetStudentApplicationsQuery({ limit: 100 });
  const [apply, applyState] = useApplyToStudentJobMutation();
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
  const eligible = listing.eligibility === "ELIGIBLE";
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

  const applyButton = applied ? (
    <PillButton
      variant="secondary"
      className="min-w-[180px] !py-3"
      onClick={() => router.push("/student/board")}
    >
      Applied · see my board
    </PillButton>
  ) : (
    <PillButton
      className="min-w-[140px] !py-3"
      disabled={!eligible || applyState.isLoading || applications.isLoading}
      onClick={() => void submitApplication()}
    >
      {applications.isLoading
        ? "Checking applications…"
        : applyState.isLoading
          ? "Applying…"
          : "Apply now"}
    </PillButton>
  );

  return (
    <StudentPage>
      <StudentTopBar title={listing.title} />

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
        badges={
          <StatusChip
            tone={eligible ? "match" : "waiting"}
            icon={eligible ? <CheckCircle2 size={12} /> : undefined}
          >
            {applicationStage ? applicationStage === "SUBMITTED" ? "Applied" : stageLabel(applicationStage) : eligible
              ? "Eligible to apply"
              : listing.eligibility === "SCORE_PENDING"
                ? "Bharatpath Score pending"
                : "Not eligible"}
          </StatusChip>
        }
        actions={
          external ? (
            <>
              <a
                href={details.application.external_url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-full bg-[#5F4DB2] px-4 py-3 text-[15px] font-semibold leading-5 text-white transition-all hover:bg-[#4A3E8F] active:scale-[.98]"
              >
                Apply on company site
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </>
          ) : (
            applyButton
          )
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
