"use client";

import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import { FormSkeleton } from "@/components/common/loading";
import { StructuredResumeReview } from "./structured-resume-review";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { useEditResumeVersionMutation, useGetResumeScoringWindowQuery, useGetResumeVersionQuery } from "@/store/student";

import { ErrorNote, PillButton } from "./ui";

interface ReviewStepProps {
  resumeVersionId: string;
  onConfirmed: (confirmedAt: string) => void;
  /** "Try again" saved a new copy of this resume: show that one instead. */
  onReplaced: (resumeVersionId: string) => void;
  confirmLabel: string;
  /** While a new resume waits to be saved. */
  hideScoreAction?: boolean;
}

/** One version of the resume, read back. Changes to it go through the builder. */
export function ReviewStep({ resumeVersionId, onConfirmed, onReplaced, confirmLabel, hideScoreAction }: Readonly<ReviewStepProps>) {
  const version = useGetResumeVersionQuery(resumeVersionId);
  const scoringWindow = useGetResumeScoringWindowQuery();
  const [editVersion, rereading] = useEditResumeVersionMutation();

  // Reloading would show the same saved result. Saving the same text as a new
  // copy has the server read it into sections afresh.
  const tryReadingAgain = async () => {
    const text = version.data?.parsed.raw_text;
    if (typeof text !== "string") {
      void version.refetch();
      return;
    }
    try {
      const copy = await editVersion({ resumeVersionId, edit: { text }, __suppressSuccessFeedback: true }).unwrap();
      onReplaced(copy.resumeVersionId);
    } catch (error) {
      showErrorFeedback(getApiErrorMessage(error, "We couldn't organise this resume. Please try again."));
    }
  };

  if (version.isLoading) return <FormSkeleton fields={5} actions={false} />;

  if (!version.data || givesWay(version)) {
    return (
      <div className="flex flex-col gap-5">
        <ErrorNote>
          {getApiErrorMessage(version.error, "We could not load what we read. Please try again.")}
        </ErrorNote>
        <PillButton onClick={() => void version.refetch()} className="self-start">Try again</PillButton>
      </div>
    );
  }

  if (version.data.structuredStatus !== "READY" || !version.data.structuredResume) {
    return (
      <div className="flex flex-col gap-5">
        <ResumeNameNotice message={version.data.resumeNameNotice} />
        <ErrorNote>
          We could not organise this resume into sections. Try again, or upload the file again.
        </ErrorNote>
        <PillButton onClick={() => void tryReadingAgain()} disabled={rereading.isLoading} className="self-start">
          {rereading.isLoading ? "Reading your resume..." : "Try again"}
        </PillButton>
      </div>
    );
  }

  return (
    <>
      <ResumeNameNotice message={version.data.resumeNameNotice} />
      <StructuredResumeReview
        key={version.data.resumeVersionId}
        hideScoreAction={hideScoreAction}
        version={version.data}
        onConfirmed={onConfirmed}
        confirmLabel={confirmLabel}
        scoringWindow={scoringWindow.data}
        onRefreshScoringWindow={() => { void scoringWindow.refetch(); }}
      />
    </>
  );
}
