"use client";

import { EmployerSafety } from "@/features/student/support/employer-safety";
import { jobDetailHref } from "@/features/student/jobs/job-detail-href";
import { RankedCard } from "@/features/student/jobs/ranked-card";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, ExternalLink } from "lucide-react";

import {
  useApplyToStudentJobMutation,
  useGetResumeVersionsQuery,
  useRenderResumeDocumentMutation,
  useGetStudentApplicationsQuery,
  useGetStudentJobQuery,
  useGetRelatedJobsQuery,
  useGetStudentScoreQuery,
  useSetStudentJobSavedMutation,
} from "@/store/student";
import {
  candidateDetailsWithDefaults,
  JobDescriptionView,
} from "@/features/jobs";
import { AiInterviewNotice } from "@/features/jobs/ai-interview-label";
import { formatSalary } from "@/features/student/formatters";
import { getApiErrorCode, getApiErrorStatus, givesWay } from "@/lib/api/error-message";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import {
  interactiveCardClass,
  PillButton,
  StudentCard,
  StudentErrorState,
} from "@/features/student/components";
import { StudentJobDetailSkeleton } from "@/features/student/loading";
import { fieldClass } from "@/features/student/onboarding/components/ui";
import { scoreForJob } from "@/features/student/score/missing-score";
import { StudentPage } from "@/features/student/shell";
import type { JobListing, RecommendedJobs } from "@/features/student/types";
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
import { JobFooter, ctaClass, primaryCta } from "./job-footer";
import { JobFeedback } from "./job-feedback";
import { JobFacts, JobHero } from "./job-hero";

export function JobDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const job = useGetStudentJobQuery(params.id);
  // Why there is no score, asked only when that is what is in the way.
  const score = useGetStudentScoreQuery(undefined, {
    skip: job.data?.eligibility !== "SCORE_PENDING",
    refetchOnMountOrArgChange: true,
  });
  const noScore = scoreForJob(score.data?.status);
  const similar = useGetRelatedJobsQuery(params.id, { skip: !job.data });
  const applications = useGetStudentApplicationsQuery({ limit: 100 });
  const versions = useGetResumeVersionsQuery(undefined, {refetchOnMountOrArgChange: true});
  const primary = versions.data?.find(version => version.current);
  const [openDocument, documentState] = useRenderResumeDocumentMutation();
  const [apply, applyState] = useApplyToStudentJobMutation();
  const [setSaved, saveState] = useSetStudentJobSavedMutation();
  const [adjustments,setAdjustments]=useState("");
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

  if (!job.data || givesWay(job)) {
    const closed = getApiErrorStatus(job.error) === 404;
    return (
      <StudentPage>
        <StudentErrorState
          title={closed ? "Job unavailable" : "Could not load this job"}
          error={job.error}
          message={closed ? "This job may have been closed." : undefined}
          onRetry={closed ? undefined : () => void job.refetch()}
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
  const similarJobs = (similar.data?.items ?? []).filter((item) => item.id !== listing.id).slice(0, 5);
  const applyProblem = applyState.error ? classifyApplyError(applyState.error).kind : null;
  // The form shows its own problems with the answers.
  const applyProblemShown =
    applyProblem !== null && !formOpen && !["questions_changed", "answers_invalid"].includes(applyProblem);

  const submitApplication = async () => {
    if (!formOpen) {
      // Jobs with screening questions ask them first; the application and
      // the answers are sent together.
      setAdjustments("");
      setAsked(questions.length ? listing.screening ?? null : null);
      setNotice(null);
      setHighlight([]);
      setServerProblems({});
      setFormOpen(true);
      return;
    }
    try {
      if (!primary) return;
      await apply({
        jobId: listing.id,
        expectedResumeVersionId: primary.resumeVersionId,
        interviewAdjustments:adjustments,
        screening: asked ? toSubmission(asked, answers) : null,
      }).unwrap();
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
      } else if (getApiErrorCode(error) === "primary_resume_changed") {
        // The window has to show the resume that will now be sent.
        void versions.refetch();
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
      Experience requirement unmet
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
    noScore.action ? (
      <button type="button" className={primaryCta} onClick={() => router.push("/student/profile/resume")}>
        {noScore.action}
      </button>
    ) : (
      <button type="button" disabled className={`${ctaClass} border border-[#E7E0D4] bg-white text-[15px] text-[#5F6B80]`}>
        {noScore.title}
      </button>
    )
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
        open={formOpen}
        variant="student"
        title={`Apply to ${listing.title}`}
        description="The employer will receive your profile summary, contact details, primary resume, screening answers and any available score. Later edits won't change this application."
        onClose={() => setFormOpen(false)}
        closeDisabled={applyState.isLoading}
      >
        {primary ? <div className="mb-4 rounded-xl bg-[#F7F4EC] p-4 text-sm">
          <p className="break-words font-semibold">{primary.filename || "Primary resume"}</p>
          <button type="button" className="mt-2 underline" disabled={documentState.isLoading} onClick={async () => {
            const tab = window.open("about:blank", "_blank");
            if (tab) tab.opener = null;
            try {
              const {url} = await openDocument(primary.resumeVersionId).unwrap();
              if (tab) tab.location.href = url;
              else window.location.assign(url);
              if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 60000);
            } catch { tab?.close(); }
          }}>Open resume</button>
          {documentState.isError && <p role="alert">Could not open this document. Please try again.</p>}
        </div> : givesWay(versions) ? <StudentErrorState variant="inline" error={versions.error} onRetry={() => void versions.refetch()} className="mb-4" />
          : <p>{versions.isFetching ? "Loading resume…" : "Save your primary resume before applying."}</p>}
        <Link className="mb-4 block text-sm underline" href="/student/profile/resume">Review resume details</Link>
        {primary && !external && <label className="mb-4 grid gap-1 text-sm font-medium">Interview adjustments (optional)
          <span className="text-xs font-normal text-slate-600">Shared with this employer for this application only. Describe what would help, without medical details.</span>
          <textarea className={`${fieldClass} min-h-24 resize-y border-[#E7E0D4]`} rows={2} maxLength={500} placeholder="For example, live captions" value={adjustments} onChange={e=>setAdjustments(e.target.value)} disabled={applyState.isLoading}/>
        </label>}
        {primary && asked ? (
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
        ) : primary ? <PillButton disabled={applyState.isLoading} onClick={() => void submitApplication()}>
          Confirm and apply
        </PillButton> : null}
        {formOpen && (applyProblem === "failed" || applyProblem === "not_eligible") ? (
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
              noScore={noScore}
              applied={applied}
              applicationStage={applicationStage}
              saved={saved}
              savePending={saveState.isLoading}
              onBack={() => router.push("/student/jobs")}
              onToggleSaved={() => void toggleSaved()}
              onApply={canSubmitApplication && !external ? () => void submitApplication() : undefined}
              onViewApplication={() => router.push("/student/board")}
            />
            {listing.aiInterview ? <AiInterviewNotice kind={listing.aiInterview} /> : null}
            <EmployerSafety
              jobId={listing.id}
              name={listing.employerName || "Employer"}
              content={listing.title + "\n" + (listing.description ?? "")}
              onChange={(blocked) => { if (blocked) router.push("/student/jobs"); }}
            />
            <JobFacts listing={listing} details={details} />
          </>
        }
        // No column without anything in it. It is kept while similar jobs load,
        // so the page does not narrow when they arrive.
        aside={applyProblemShown || similar.isLoading || similarJobs.length > 0 ? (
          <>
            {applyProblemShown ? (
              <StudentErrorState
                variant="inline"
                error={applyState.error}
                fallback="Could not submit your application."
              />
            ) : null}
            {applyProblem === "under_review" ? (
              <Link
                href={PROFILE_REVIEW_SUPPORT_HREF}
                className="inline-flex w-full items-center justify-center rounded-full bg-[#5F4DB2] px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-[#4E3EA0]"
              >
                Contact support
              </Link>
            ) : null}
            {similarJobs.length > 0 ? <SimilarJobs jobs={similarJobs} /> : null}
          </>
        ) : undefined}
      />

      <JobFeedback />
      <JobFooter>
        {applyButton}
        {applied || listing.eligibility !== "ELIGIBLE" || external ? (
          <p className="text-center text-[13px] leading-[18px] text-[#5F6B80]">
            {applied
              ? "See it on your Application Board"
              : listing.eligibility === "BELOW_THRESHOLD"
                ? "There are other jobs that fit your profile"
                : listing.eligibility === "SCORE_PENDING"
                  ? noScore.message
                  : external
                    ? "Opens the employer's application in a new tab"
                    : null}
          </p>
        ) : null}
      </JobFooter>
    </StudentPage>
  );
}

/** Other published jobs asking for this job's main skill. */
function SimilarJobs({ jobs }: { jobs: RecommendedJobs["items"] }) {
  const router = useRouter();
  return (
    <StudentCard className="!p-5">
      <h2 className="mb-3 text-[16px] font-semibold text-[#0A1931]">
        Jobs you might be interested in
      </h2>
      <ul className="flex flex-col divide-y divide-[#EEE9F3]">
        {jobs.map((item) => (
          <li key={item.id}><RankedCard job={item}>
            <SimilarJobRow
              job={item}
              onOpen={() => router.push(jobDetailHref(item))}
            /></RankedCard>
          </li>
        ))}
      </ul>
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
      data-open-job onClick={onOpen}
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
