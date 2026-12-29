"use client";

import { useEffect, useState } from "react";
import { Loader2, Share2 } from "lucide-react";

import { ScoreBandBar, StudentErrorState } from "@/features/student/components";
import { bandIndex, bandLabel, UI_SCORE_MAX } from "@/features/student/formatters";
import { givesWay } from "@/lib/api/error-message";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useGetStudentScoreQuery, useGetStudentScoreScaleQuery } from "@/store/student";

import { setRevealMark } from "../reveal-mark";
import { PillButton } from "./ui";

/** How far below the score the count starts. */
const COUNT_UP_SPAN = 40;

/** The score, counted up to once. Somebody who asked for less movement sees it at once. */
function CountedUp({ score, lowest }: Readonly<{ score: number; lowest: number }>) {
  const from = Math.max(lowest, score - COUNT_UP_SPAN);
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [shown, setShown] = useState(still ? score : from);
  useEffect(() => {
    if (still) return;
    let at = from;
    const timer = window.setInterval(() => {
      at = Math.min(score, at + Math.max(1, Math.round((score - at) / 5)));
      setShown(at);
      if (at >= score) window.clearInterval(timer);
    }, 32);
    return () => window.clearInterval(timer);
  }, [still, score, from]);
  return shown;
}

/**
 * The first time they see their score: the number, a marker on a flat track
 * and the band. Never a dial, and nothing about another band or about what
 * would change the score.
 */
export function FirstScoreStep({ onContinue, onShare }: Readonly<{ onContinue: () => void; onShare: () => void }>) {
  const { user } = useSessionIdentity();
  const scoreQuery = useGetStudentScoreQuery();
  const { data: scale, isLoading: scaleLoading } = useGetStudentScoreScaleQuery();
  const score = scoreQuery.data;
  const gone = givesWay(scoreQuery);
  const value = !gone && score?.status === "READY" ? score.value : null;
  const lowest = scale?.lowest ?? 0;
  const userId = user?.id;

  // Shown once, wherever they saw it first.
  useEffect(() => {
    if (value !== null) setRevealMark(userId, "seen");
  }, [value, userId]);

  if (scoreQuery.isLoading || scaleLoading) {
    return (
      <div role="status" className="grid min-h-[320px] place-items-center">
        <Loader2 size={30} className="animate-spin text-[#5F4DB2]" aria-hidden="true" />
        <span className="sr-only">Loading your Bharatpath Score</span>
      </div>
    );
  }
  if (gone) {
    return (
      <StudentErrorState title="Bharatpath Score unavailable" error={scoreQuery.error} fallback="Could not read your Bharatpath Score."
        onRetry={() => void scoreQuery.refetch()} action={<PillButton size="compact" onClick={onContinue}>Continue</PillButton>} />
    );
  }

  const reached = scale ? bandIndex(scale, score?.band, value) : -1;
  const place = value === null ? 0 : Math.min(1, Math.max(0, (value - lowest) / (UI_SCORE_MAX - lowest)));

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-7 rounded-[24px] bg-[#5F4DB2] p-6 text-white sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <h1 className="m-0 text-[26px] font-semibold leading-8 tracking-[-0.03em]">Your Bharatpath Score</h1>
          {value !== null && (
            <button type="button" onClick={onShare} aria-label="Share your Bharatpath Card"
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-white/25 bg-white/10 transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none">
              <Share2 size={17} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-2">
          <p className="sr-only">{value === null ? "Not scored yet" : `${value} out of ${UI_SCORE_MAX}`}</p>
          <span aria-hidden="true" className="text-[72px] font-bold leading-[76px] tracking-[-0.04em] tabular-nums">{value === null ? "-" : <CountedUp key={value} score={value} lowest={lowest} />}</span>
          <span aria-hidden="true" className="text-[11px] font-bold leading-4 tracking-[0.14em] text-[#DCD6F4]">{value === null ? "NOT SCORED YET" : `OUT OF ${UI_SCORE_MAX}`}</span>
          {value !== null && scale && (
            <span aria-hidden="true" className="relative mt-4 block h-2 w-full rounded-full bg-white/20">
              <span className="absolute -top-1 -ml-2 size-4 rounded-full border-2 border-white bg-[#D4AF37]" style={{ left: `${place * 100}%` }} />
            </span>
          )}
        </div>

        {value !== null && scale && reached >= 0 && (
          <div className="flex flex-col gap-2.5 text-center">
            <p className="m-0 flex flex-wrap items-center justify-center gap-2.5">
              <span className="text-[24px] font-semibold leading-7 tracking-[-0.03em]">{bandLabel(scale.bands[reached].band)}</span>
              <span className="rounded-full bg-[#F4D685]/15 px-2.5 py-1 text-[10px] font-bold leading-3 tracking-[0.1em] text-[#F4D685]">{`BAND ${reached + 1} OF ${scale.bands.length}`}</span>
            </p>
            <ScoreBandBar scale={scale} band={score?.band} value={value} />
            <p className="m-0 text-[13px] leading-[18px] text-[#DCD6F4]">Employers filter by band</p>
          </div>
        )}
      </section>

      <p className="m-0 rounded-[16px] bg-[#F7F4EC] px-4 py-3 text-[14px] leading-5 text-[#3A4761]">
        {value === null
          ? "Your resume is confirmed, but no Bharatpath Score has been computed yet. Nothing is shown here until there is a real one."
          : "This is the Bharatpath Score employers see, with your band. There is no category breakdown: it is shown as a single value."}
      </p>
      <PillButton onClick={onContinue} className="min-h-14 w-full">Continue</PillButton>
    </div>
  );
}
