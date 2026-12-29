"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useRouter } from "next/navigation";

import { getRevealMark, setRevealMark } from "@/features/student/onboarding/reveal-mark";
import type { MissingScore } from "@/features/student/score/missing-score";
import { usePendingScore } from "@/features/student/score/use-pending-score";
import { useFinishOnboardingMutation, useGetOnboardingStateQuery, type OnboardingState } from "@/store/student/onboarding.api";

/** What Home still has to do for a member: the score that starts after paying, and its first showing. */
export function useHomeSetup({ userId, noScore, scorePage, refreshScore }: {
  userId: string | undefined;
  /** Why there is no score to show. Null: there is one. Undefined: not known yet. */
  noScore: MissingScore | null | undefined;
  scorePage: string;
  refreshScore: () => unknown;
}): { state: OnboardingState | undefined; pressScore: () => void } {
  const router = useRouter();
  const { data: state } = useGetOnboardingStateQuery();
  const [finish] = useFinishOnboardingMutation();

  // They paid and approved a resume, and the page closed before it was sent to be scored.
  const due = state?.score_due === true;
  const asked = useRef(false);
  const sendResume = useEffectEvent(async () => {
    try {
      await finish().unwrap(); // It reads the score again by itself.
      setRevealMark(userId, "waiting");
    } catch { /* Nothing changed, and the next visit asks again. */ }
  });
  useEffect(() => {
    // Once, although React runs an effect twice in development.
    if (!due || !userId || asked.current) return;
    asked.current = true;
    void sendResume();
  }, [due, userId]);

  // Decided by the first answer about their score, and never by a failed one.
  const first = noScore === null ? "seen" : noScore?.kind === "pending" || noScore?.kind === "ask" ? "waiting" : null;
  useEffect(() => {
    if (userId && first && !getRevealMark(userId)) setRevealMark(userId, first);
  }, [userId, first]);

  usePendingScore(noScore?.kind === "pending", refreshScore);

  const pressScore = () => {
    const unseen = noScore === null && userId && getRevealMark(userId) === "waiting";
    router.push(unseen ? "/signup/student?step=score" : scorePage);
  };
  return { state, pressScore };
}
