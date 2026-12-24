"use client";

import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import { FormSkeleton } from "@/components/common/loading";
import { StructuredResumeReview } from "./structured-resume-review";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { useEditResumeVersionMutation, useGetResumeScoringWindowQuery, useGetResumeVersionQuery } from "@/store/student";

import { ErrorNote, PillButton, StepHeader } from "./ui";

interface ReviewStepProps {
  resumeVersionId: string;
  onConfirmed: (confirmedAt: string) => void;
  /** Leaves this resume. Without it there is nothing to go back to, and no button. */
  onStartOver?: () => void;
  /** "Try again" saved a new copy of this resume: show that one instead. */
  onReplaced: (resumeVersionId: string) => void;
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  startOverLabel?: string;
  restoreFromHistory?: boolean;
  /** Per-section edit buttons. Off on Resume details (2026-11-23), where
   *  changes go through Edit resume and the Bharatpath Builder. */
  hideScoreAction?: boolean;
  allowSectionEdits?: boolean;
}

/* -------------------------------------------------------------------------
 * Review the structured resume -> edit a section in the drawer -> confirm
 * ---------------------------------------------------------------------- */
export function ReviewStep({
  resumeVersionId,
  onConfirmed,
  onStartOver,
  onReplaced,
  title = "Review details",
  subtitle = "Nothing is scored until you confirm. Tap anything that looks wrong.",
  confirmLabel = "Confirm",
  startOverLabel = "Use a different resume",
  restoreFromHistory = false,
  hideScoreAction = false,
  allowSectionEdits = true,
}: Readonly<ReviewStepProps>) {
  const version = useGetResumeVersionQuery(resumeVersionId);
  // This deliberately lives in the review screen only. Uploading, pasting,
  // editing, and using the builder remain available during a scoring cooldown.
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

  if (version.isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <StepHeader title="Review details" subtitle="Nothing is scored until you confirm." />
        <FormSkeleton fields={5} actions={false} />
      </div>
    );
  }

  if (!version.data || givesWay(version)) {
    return (
      <div className="flex flex-col gap-5">
        <StepHeader title="Review details" />
        <ErrorNote>
          {getApiErrorMessage(version.error, "We could not load what we read. Please try again.")}
        </ErrorNote>
        <div className="flex gap-2">
          {onStartOver && (
            <PillButton variant="outline" onClick={onStartOver} className="flex-1">
              Start over
            </PillButton>
          )}
          <PillButton onClick={() => void version.refetch()} className="flex-1">
            Try again
          </PillButton>
        </div>
      </div>
    );
  }

  if (version.data.structuredStatus !== "READY" || !version.data.structuredResume) {
    return (
      <div className="flex flex-col gap-5">
        <StepHeader title={title} />
        <ResumeNameNotice message={version.data.resumeNameNotice} />
        <ErrorNote>
          We could not organise this resume into sections. Try again, or upload the file again.
        </ErrorNote>
        <div className="flex gap-2">
          {onStartOver && (
            <PillButton variant="outline" onClick={onStartOver} className="flex-1">
              {startOverLabel}
            </PillButton>
          )}
          <PillButton onClick={() => void tryReadingAgain()} disabled={rereading.isLoading} className="flex-1">
            {rereading.isLoading ? "Reading your resume..." : "Try again"}
          </PillButton>
        </div>
      </div>
    );
  }

  return (
    <>
    <ResumeNameNotice message={version.data.resumeNameNotice} />
    <StructuredResumeReview
      key={version.data.resumeVersionId}
      hideScoreAction={hideScoreAction}
      allowSectionEdits={allowSectionEdits && version.data.source !== "UPLOAD"}
      version={version.data}
      onConfirmed={onConfirmed}
      onStartOver={onStartOver}
      title={title}
      subtitle={subtitle}
      confirmLabel={confirmLabel}
      startOverLabel={startOverLabel}
      restoreFromHistory={restoreFromHistory}
      scoringWindow={scoringWindow.data}
      scoringWindowKnown={Boolean(scoringWindow.data)}
      scoringWindowError={scoringWindow.isError}
      onRefreshScoringWindow={() => { void scoringWindow.refetch(); }}
    />
    </>
  );
}
