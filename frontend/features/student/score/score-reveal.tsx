"use client";

import { useRouter } from "next/navigation";
import { useGetStudentScoreQuery } from "@/store/student";
import { givesWay } from "@/lib/api/error-message";
import { Skeleton } from "@/components/common/loading";
import { EmptyState, PillButton, StudentErrorState } from "@/features/student/components";
import { ShareCard } from "./share-card";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import { missingScore } from "./missing-score";
import { usePendingScore } from "./use-pending-score";

/** `backHref` is for the page sign-up opens in a tab of its own, with nothing to go back to. */
export function ScoreReveal({ backHref }: { backHref?: string }) {
  const router = useRouter();
  const score = useGetStudentScoreQuery();
  const gone = givesWay(score);
  const noScore = missingScore(gone ? null : score.data?.status, score.error);
  usePendingScore(noScore.kind === "pending", () => score.refetch());

  if (!gone && score.data?.status === "READY" && score.data.value != null) {
    return <ShareCard score={score.data} backHref={backHref} />;
  }

  return (
    <StudentPage>
      <StudentTopBar title="Your Bharatpath Score" backHref={backHref} />
      {score.isLoading ? (
        <div role="status" aria-label="Loading your card" className="mx-auto w-full max-w-[380px]">
          <Skeleton width="100%" height={460} radius={26} />
        </div>
      ) : gone && noScore.kind === "unavailable" ? (
        <StudentErrorState
          title="Bharatpath Score unavailable"
          error={score.error}
          fallback="Could not load your Bharatpath Score."
          onRetry={() => void score.refetch()}
        />
      ) : (
        <EmptyState
          title={noScore.title}
          message={noScore.message}
          action={
            noScore.action ? (
              <PillButton onClick={() => (noScore.href ? router.push(noScore.href) : void score.refetch())}>
                {noScore.action}
              </PillButton>
            ) : undefined
          }
        />
      )}
    </StudentPage>
  );
}
