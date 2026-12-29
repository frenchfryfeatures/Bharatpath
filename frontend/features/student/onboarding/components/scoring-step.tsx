"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { CircleAlert, Loader2 } from "lucide-react";

import { SCORE_FAILED } from "@/features/student/score/missing-score";
import { useAsking } from "@/hooks/use-asking";
import { backoffDelay } from "@/lib/api/backoff";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/api/error-message";
import { studentApi } from "@/store/student";

import { PillButton, StepHeader } from "./ui";

const DOING = ["Reading your resume", "Turning it into facts", "Computing your Bharatpath Score"];
/** A score takes some seconds. Asked at once, then less often, for about a minute. */
const TRIES = 12;
const wait = (attempt: number) => attempt === 0 ? 400 : backoffDelay(attempt - 1, 2_000, 8_000);

type Ended = { kind: "failed" | "membership" | "unread"; title: string; message: string };

/**
 * Their first score is being worked out. This page only waits for it: it never
 * makes a number up, and nothing is lost by leaving.
 */
export function ScoringStep({ onReady, onContinueWithoutScore }: Readonly<{ onReady: () => void; onContinueWithoutScore: () => void }>) {
  const router = useRouter();
  const [read] = studentApi.endpoints.getStudentScore.useLazyQuery();
  const [ended, setEnded] = useState<Ended | null>(null);
  const [ready, setReady] = useState(false);
  const [doing, setDoing] = useState(0);
  // They went on without it: an answer that comes later must not bring them back.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; };
  }, []);

  const { asked, startAgain } = useAsking({
    active: ended === null && !ready,
    most: TRIES,
    wait,
    ask: async (attempt) => {
      try {
        const score = await read().unwrap();
        if (left.current) return;
        if (score.status === "READY" && score.value != null) {
          setReady(true);
          onReady();
        } else if (score.status === "NOT_REQUESTED") {
          // It failed for good, so nothing is coming.
          setEnded({ kind: "failed", title: "Your resume was not scored", message: SCORE_FAILED });
        }
      } catch (error) {
        if (left.current) return;
        // Asking again cannot bring a plan back.
        if (getApiErrorStatus(error) === 402) {
          setEnded({ kind: "membership", title: "Your membership is not active", message: getApiErrorMessage(error) });
        } else if (attempt === TRIES - 1) {
          setEnded({ kind: "unread", title: "Your Bharatpath Score is not ready yet", message: getApiErrorMessage(error, "Could not read your Bharatpath Score.") });
        }
      }
    },
  });
  const stopped = ended ?? (asked >= TRIES && !ready ? {
    kind: "late",
    title: "Your Bharatpath Score is not ready yet",
    message: "Your resume is saved and confirmed, but no Bharatpath Score has been computed for it yet.",
  } : null);
  const working = stopped === null;

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => setDoing((now) => (now + 1) % DOING.length), 2_200);
    return () => window.clearInterval(timer);
  }, [working]);

  const goOn = () => {
    left.current = true;
    onContinueWithoutScore();
  };

  return (
    <div className="flex flex-col gap-5">
      <StepHeader title="Scoring your resume" subtitle="Your Bharatpath Score is computed after you confirm. This screen waits for it." />

      <Image src="/images/onboarding/pillars.webp" alt="" width={480} height={355} priority className="mx-auto h-auto w-full max-w-[300px] mix-blend-multiply" />

      <div role="status" aria-live="polite" className="flex flex-col gap-3 rounded-[24px] bg-[#5F4DB2] p-[22px] text-white">
        <span className="text-[11px] font-bold leading-4 tracking-[0.14em] text-[#E0DBF4]">{working ? "WORKING" : "NOT READY"}</span>
        <span className="text-[19px] font-bold leading-[26px] tracking-[-0.02em]">{stopped?.title ?? DOING[doing]}</span>
        {working && (
          <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-white/20">
            <span className="block h-full rounded-full bg-[#FFFCF7] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.min(92, 20 + asked * 12)}%` }} />
          </span>
        )}
      </div>

      {stopped ? (
        <p role="alert" className="m-0 flex items-start gap-2.5 rounded-[16px] border border-[#EBC7BA] bg-[#F8E6E0] px-4 py-3 text-[14px] leading-5 text-[#993A22]">
          <CircleAlert size={18} className="mt-px shrink-0" aria-hidden="true" /> {stopped.message}
        </p>
      ) : (
        <p className="m-0 rounded-[16px] bg-[#F7F4EC] px-4 py-3 text-[14px] leading-5 text-[#3A4761]">
          Your resume is confirmed. This only waits for your Bharatpath Score, and nothing you entered is lost if it takes longer.
        </p>
      )}

      <div className="flex flex-col gap-2">
        {stopped === null ? (
          <p className="m-0 flex min-h-14 items-center justify-center gap-2.5 rounded-full bg-[#5F4DB2]/55 px-5 text-[16px] font-semibold text-white">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Computing your Bharatpath Score
          </p>
        ) : stopped.kind === "failed" ? (
          <PillButton onClick={goOn} className="min-h-14 w-full">Continue</PillButton>
        ) : stopped.kind === "membership" ? (
          <PillButton onClick={() => router.push("/student/subscription")} className="min-h-14 w-full">See membership plans</PillButton>
        ) : (
          <PillButton onClick={() => { setEnded(null); startAgain(); }} className="min-h-14 w-full">Check again</PillButton>
        )}
        {stopped?.kind !== "failed" && (
          <PillButton variant="ghost" onClick={goOn} className="min-h-11 w-full">Continue without Bharatpath Score</PillButton>
        )}
      </div>
    </div>
  );
}
