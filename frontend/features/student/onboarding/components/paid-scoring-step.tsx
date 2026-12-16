"use client";
import { useState } from "react";
import { useConfirmResumeVersionMutation } from "@/store/student";
import { useGetResumeImportQuery,describeFact,useSavePrimaryResumeMutation } from "@/features/student/profile/career-api";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { PillButton } from "./ui";
import { StudentBackButton } from "@/features/student/components/student-back-button";

export function PaidScoringStep({ versionId, onConfirmed, onContinue, onBack }: {
  versionId: string;
  onConfirmed: (at: string) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const review=useGetResumeImportQuery(versionId);
  const [save] = useSavePrimaryResumeMutation();
  const [confirm] = useConfirmResumeVersionMutation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const finish = async (score: boolean) => {
    setBusy(true);
    setError("");
    try {
      await save({id:versionId,revision:review.currentData?.revision ?? null}).unwrap();
      if (score) onConfirmed((await confirm(versionId).unwrap()).confirmedAt);
      else onContinue();
    } catch (failure) {
      void review.refetch();
      setError(getApiErrorMessage(failure, "Could not finish. Please try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">Save your primary resume</h1>
      <p>This document will be used for new applications. Saving also updates shared profile details.</p>
      {review.isError ? <button onClick={()=>review.refetch()}>Couldn’t compare profile details. Try again</button> :
        review.currentData && !review.currentData.readable ? <p>We couldn’t read the file. Only your resume will change.</p> :
        Object.entries(review.currentData?.changes ?? {}).map(([key,value])=><details key={key}>
          <summary className="capitalize">{key.replaceAll("_"," ")}</summary>
          <p>Before · {describeFact(value.before)}</p><p>After · {describeFact(value.after)}</p>
        </details>)}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <PillButton disabled={busy || !review.currentData || review.isFetching} onClick={() => void finish(false)}>Save and continue</PillButton>
      <PillButton variant="outline" disabled={busy || !review.currentData || review.isFetching} onClick={() => void finish(true)}>Save and score · 1 update</PillButton>
      <StudentBackButton onClick={onBack} disabled={busy} />
    </div>
  );
}
