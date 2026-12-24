"use client";

import { useEffect, useRef, useState } from "react";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import { useRecordSearchImpressionsMutation } from "@/features/student/insights/api";
import {
  useLazyRevealEmployerCandidateQuery,
  type RevealedCandidateResponse,
} from "@/store/employer/candidates";
import { CandidateCard } from "./candidate-card";
import { CandidateDetailsDialog } from "./candidate-details-dialog";
import { CandidateListSkeleton } from "./candidate-list-skeleton";
import type { Candidate } from "./types";

interface Props {
  candidates: Candidate[];
  loading: boolean;
  error?: unknown;
  pageSize: number;
  emptyMessage: string;
  explain?: (candidate: Candidate) => string;
}

export function CandidateList({ candidates, loading, error, pageSize, emptyMessage, explain }: Props) {
  const impressionRoot = useRef<HTMLDivElement>(null);
  const seenReceipts = useRef(new Set<string>());
  const [recordImpressions] = useRecordSearchImpressionsMutation();
  useEffect(() => {
    const seen = seenReceipts.current;
    const root = impressionRoot.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const timers = new Map<Element, ReturnType<typeof setTimeout>>();
    const pending = new Set<string>();
    let batch: ReturnType<typeof setTimeout> | undefined;
    const queue = (receipt: string) => {
      pending.add(receipt);
      if (batch) return;
      batch = setTimeout(() => {
        const receipts = Array.from(pending);
        pending.clear();
        batch = undefined;
        if (receipts.length)
          void recordImpressions({ receipts })
            .unwrap()
            .catch(() => {
              receipts.forEach((item) => seen.delete(item));
            });
      }, 150);
    };
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          const receipt = (entry.target as HTMLElement).dataset.insightReceipt;
          if (!receipt || seen.has(receipt)) return;
          if (!entry.isIntersecting || entry.intersectionRatio < 0.5) {
            const timer = timers.get(entry.target);
            if (timer) clearTimeout(timer);
            timers.delete(entry.target);
            return;
          }
          if (timers.has(entry.target)) return;
          timers.set(
            entry.target,
            setTimeout(() => {
              timers.delete(entry.target);
              if (
                entry.target.isConnected &&
                document.visibilityState === "visible" &&
                !seen.has(receipt)
              ) {
                seen.add(receipt);
                queue(receipt);
              }
            }, 500),
          );
        }),
      { threshold: 0.5 },
    );
    const observe = () =>
      root.querySelectorAll("[data-insight-receipt]").forEach((node) => observer.observe(node));
    const visibilityChanged = () => {
      timers.forEach(clearTimeout);
      timers.clear();
      observer.disconnect();
      if (document.visibilityState === "visible") observe();
    };
    observe();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibilityChanged);
      timers.forEach(clearTimeout);
      if (batch) clearTimeout(batch);
      const receipts = Array.from(pending);
      if (receipts.length)
        void recordImpressions({ receipts })
          .unwrap()
          .catch(() => {
            receipts.forEach((item) => seen.delete(item));
          });
    };
  }, [candidates, recordImpressions]);

  const [revealCandidate, revealState] = useLazyRevealEmployerCandidateQuery();
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RevealedCandidateResponse | null>(null);
  const [openedCandidates, setOpenedCandidates] = useState<Record<string, RevealedCandidateResponse>>(
    {},
  );
  const profileRequest = useRef(0);

  async function openCandidateProfile(candidateId: string) {
    const request = ++profileRequest.current;
    setSelectedCandidateId(candidateId);
    setRevealed(null);
    revealState.reset();

    const result = await revealCandidate(candidateId);
    if (result.data) {
      if (request === profileRequest.current) setRevealed(result.data);
      setOpenedCandidates((previous) => ({ ...previous, [candidateId]: result.data! }));
    }
  }

  function closeCandidateProfile() {
    profileRequest.current += 1;
    setSelectedCandidateId(null);
    setRevealed(null);
    revealState.reset();
  }

  return (
    <div ref={impressionRoot} className="flex min-h-full flex-col gap-3">
      {loading && <CandidateListSkeleton count={Math.min(pageSize, 10)} />}
      {/* The cards stay when only a refresh failed. */}
      {!loading &&
        candidates.map((candidate) => (
          <div
            key={candidate.candidateId}
            data-insight-receipt={candidate.impressionReceipt || undefined}
          >
            <CandidateCard
              candidate={{
                ...candidate,
                fullName: openedCandidates[candidate.candidateId]?.full_name ?? candidate.fullName,
              }}
              onReveal={() => void openCandidateProfile(candidate.candidateId)}
              matchReason={explain?.(candidate)}
            />
          </div>
        ))}
      {!loading && Boolean(error) && (
        <EmployerErrorState
          error={error}
          fallback="Candidates could not be loaded. Please try again."
        />
      )}
      {!loading && !error && candidates.length === 0 && (
        <div className="rounded-xl border border-dashed border-[#dfe3e9] bg-white p-10 text-center text-xs text-[#737d8c]">
          {emptyMessage}
        </div>
      )}
      <CandidateDetailsDialog
        open={selectedCandidateId !== null}
        candidate={revealed}
        isLoading={revealState.isFetching}
        error={revealState.error}
        onRetry={() => {
          if (selectedCandidateId) {
            void openCandidateProfile(selectedCandidateId);
          }
        }}
        onClose={closeCandidateProfile}
      />
    </div>
  );
}
