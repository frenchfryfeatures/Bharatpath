"use client";
import { useState } from "react";
import { useConfirmResumeVersionMutation, useGetResumeScoringWindowQuery } from "@/store/student";
import { describeFact, useGetResumeImportQuery, useSavePrimaryResumeMutation } from "@/features/student/profile/career-api";
import { PAID_STEP, paidStep } from "@/features/student/score/missing-score";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { PillButton } from "./ui";
import { StudentBackButton } from "@/features/student/components/student-back-button";

/**
 * The step after paying. Asking for the score is the main button, because it is
 * what was paid for and nobody can apply without one; it used to be a second
 * "Save and score" under "Save and continue" (2026-12-22). Saving alone stays a
 * choice, and the note says what a score costs.
 */
export function PaidScoringStep({ versionId, onConfirmed, onContinue, onBack }: {
  versionId: string;
  onConfirmed: (at: string) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const review = useGetResumeImportQuery(versionId);
  const allowance = useGetResumeScoringWindowQuery(undefined, { refetchOnMountOrArgChange: true });
  const [save] = useSavePrimaryResumeMutation();
  const [confirm] = useConfirmResumeVersionMutation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const offer = paidStep(allowance.currentData);
  const changes = Object.entries(review.currentData?.changes ?? {});
  const waiting = busy || !review.currentData || review.isFetching;

  const finish = async (score: boolean) => {
    setBusy(true);
    setError("");
    try {
      await save({ id: versionId, revision: review.currentData?.revision ?? null }).unwrap();
      if (score) onConfirmed((await confirm(versionId).unwrap()).confirmedAt);
      else onContinue();
    } catch (failure) {
      void review.refetch();
      void allowance.refetch();
      setError(getApiErrorMessage(failure, "Could not finish. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">{PAID_STEP.title}</h1>
      <p className="text-[15px] leading-6 text-[#3A4761]">{PAID_STEP.message}</p>
      {givesWay(review) ? (
        <p role="alert" className="text-sm text-red-700">
          We could not load your resume.{" "}
          <button type="button" className="font-semibold underline" onClick={() => void review.refetch()}>Try again</button>
        </p>
      ) : review.currentData && !review.currentData.readable ? (
        <p className="text-sm text-[#5F6B80]">{PAID_STEP.unreadable}</p>
      ) : changes.length > 0 ? (
        <details className="rounded-[14px] border border-[#E7E0D4] bg-white px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">{PAID_STEP.changes}</summary>
          {changes.map(([key, value]) => {
            const before = describeFact(value.before);
            return (
              <div key={key} className="mt-3 break-words text-[13px] leading-5 text-[#3A4761]">
                <p className="font-semibold capitalize text-[#0A1931]">{key.replaceAll("_", " ")}</p>
                {before !== "None" && <p>Before · {before}</p>}
                <p>{before !== "None" && "After · "}{describeFact(value.after)}</p>
              </div>
            );
          })}
        </details>
      ) : null}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <p className="text-[13px] leading-5 text-[#5F6B80]">{offer.note}</p>
      <PillButton disabled={waiting} isLoading={busy} onClick={() => void finish(offer.canScore)}>
        {offer.canScore ? PAID_STEP.score : PAID_STEP.save}
      </PillButton>
      {offer.canScore && (
        <div className="flex flex-col gap-2 text-center">
          <PillButton variant="outline" disabled={waiting} onClick={() => void finish(false)}>{PAID_STEP.skip}</PillButton>
          <p className="text-[13px] leading-5 text-[#5F6B80]">{PAID_STEP.skipNote}</p>
        </div>
      )}
      <StudentBackButton onClick={onBack} disabled={busy} />
    </div>
  );
}
