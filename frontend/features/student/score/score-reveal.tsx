"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Share2, ShieldCheck } from "lucide-react";

import {
  useGetStudentScoreQuery,
  useGetStudentScoreScaleQuery,
} from "@/store/student";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { Skeleton } from "@/components/common/loading";
import {
  EmptyState,
  PillButton,
  ScoreBandBar,
  ScoreScaleUnavailable,
  StudentErrorState,
} from "@/features/student/components";
import { ScoreRing } from "@/features/student/components/score-ring";
import { bandLabel, UI_SCORE_MAX } from "@/features/student/formatters";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import { missingScore } from "./missing-score";
import { usePendingScore } from "./use-pending-score";

export function ScoreReveal() {
  const router = useRouter();
  const score = useGetStudentScoreQuery();
  const scale = useGetStudentScoreScaleQuery();
  const gone = givesWay(score);
  const noScore = missingScore(gone ? null : score.data?.status, score.error);
  const scored = !gone && score.data?.status === "READY" && score.data.value != null;
  usePendingScore(noScore.kind === "pending", () => score.refetch());

  return (
    <StudentPage>
      <StudentTopBar
        title="Your Bharatpath Score"
        right={scored ? (
          <Link href="/student/score/share" aria-label="Share your Bharatpath Card" title="Share your Bharatpath Card"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-[#DDD6C7] bg-white text-[#0A1931] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
            <Share2 size={18} aria-hidden="true" />
          </Link>
        ) : undefined}
      />
      {score.isLoading ? (
        <div role="status" aria-label="Loading Bharatpath Score" className="mx-auto flex max-w-2xl flex-col items-center gap-5 rounded-[24px] bg-[#5F4DB2] p-6">
          <Skeleton className="opacity-55" width={190} height={190} circle />
          <Skeleton className="opacity-55" width={110} height={16} radius={7} />
        </div>
      ) : gone && noScore.kind === "unavailable" ? (
        <StudentErrorState
          title="Bharatpath Score unavailable"
          error={score.error}
          fallback="Could not load your Bharatpath Score."
          onRetry={() => void score.refetch()}
        />
      ) : !gone && score.data?.status === "READY" && score.data.value != null ? (
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-5 rounded-[24px] bg-[#5F4DB2] p-6">
          {scale.isLoading ? (
            <div role="status" aria-busy="true" className="flex flex-col items-center gap-4">
              <span className="sr-only">Loading Bharatpath Score scale</span>
              <Skeleton className="opacity-55" width={190} height={190} circle />
            </div>
          ) : scale.data ? (
            <ScoreRing
              value={score.data.value}
              min={scale.data.lowest}
              max={UI_SCORE_MAX}
            />
          ) : (
            <span className="py-10 text-[64px] font-extrabold leading-none tracking-[-0.045em] text-white">
              {score.data.value}
            </span>
          )}
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-[#F4D685]" />
            <span className="text-[13px] text-[#E0DBF4]">
              {bandLabel(score.data.band)} band
            </span>
          </div>
          {scale.data ? (
            <div className="w-full max-w-sm">
              <ScoreBandBar
                scale={scale.data}
                band={score.data.band}
                value={score.data.value}
                showLabels
              />
            </div>
          ) : scale.error ? (
            <ScoreScaleUnavailable
              onRetry={() => void scale.refetch()}
              message={getApiErrorMessage(
                scale.error,
                "The Bharatpath Score scale could not be loaded.",
              )}
            />
          ) : null}
        </div>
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
