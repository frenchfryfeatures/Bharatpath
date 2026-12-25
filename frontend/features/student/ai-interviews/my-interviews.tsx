"use client";

/** Every employer's AI Interview this student was invited to. */
import { ChevronRight, MessageSquareText } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/common/loading";
import { EmptyState, interactiveCardClass, MonogramTile, StatusChip, StudentErrorState } from "@/features/student/components";
import { employerMonogram } from "@/features/student/formatters";
import { StudentPage } from "@/features/student/shell";
import { givesWay } from "@/lib/api/error-message";
import { useGetMyAiInterviewsQuery } from "@/store/student/ai-interviews.api";

import { company, standing } from "./interview-words";

const TONES = { info: "progress", warning: "expiring", success: "match", neutral: "neutral" } as const;

export function MyAiInterviews() {
  const list = useGetMyAiInterviewsQuery(undefined, { refetchOnMountOrArgChange: true });
  // Those that need something come first; the server sends the newest first.
  const items = [...(list.data ?? [])]
    .map((interview) => ({ interview, now: standing(interview) }))
    .sort((a, b) => Number(b.now.next !== null) - Number(a.now.next !== null));
  return (
    <StudentPage>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        {list.isLoading ? (
          <div role="status" aria-label="Loading your interviews" className="space-y-3">
            {[0, 1, 2].map((n) => <Skeleton key={n} width="100%" height={92} radius={20} />)}
          </div>
        ) : givesWay(list) ? (
          <StudentErrorState title="Your interviews could not be loaded" error={list.error}
            fallback="Check your connection and try again." onRetry={() => void list.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon={<MessageSquareText size={22} />} title="No invitations yet"
            message="Some employers interview the applicants they shortlist this way. When one invites you, it appears here and we notify you." />
        ) : items.map(({ interview, now }) => (
          <Link key={interview.id} href={`/student/ai-interviews/${interview.id}`}
            className={`flex items-center gap-4 rounded-[20px] border border-[#E7E0D4] bg-white p-4 ${interactiveCardClass}`}>
            <MonogramTile logoUrl={interview.employer_logo_url}>{employerMonogram(interview.employer_name)}</MonogramTile>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-semibold leading-[22px] text-[#0A1931]">{interview.job_title ?? "AI Interview"}</span>
              <span className="block truncate text-[14px] leading-5 text-[#5F6B80]">{company(interview)}</span>
              <span className="mt-1.5 block text-[14px] leading-5 text-[#3A4761]">{now.next ? now.body : now.title}</span>
            </span>
            {now.next && <StatusChip tone={TONES[now.tone]}>{now.next === "answer" ? "Invited" : "Not finished"}</StatusChip>}
            <ChevronRight size={18} className="shrink-0 text-[#6E7889]" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </StudentPage>
  );
}
