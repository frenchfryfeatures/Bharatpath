"use client";

/** Where a student comes across an AI Interview: the application it belongs
 * to, and the page of their invitations. */
import { ChevronRight, MessageSquareText } from "lucide-react";
import Link from "next/link";

import { interactiveCardClass } from "@/features/student/components";
import { useGetMyAiInterviewsQuery } from "@/store/student/ai-interviews.api";

import { standing } from "./interview-words";

const LIST = "/student/ai-interviews";

function WayIn({ href, title, body, wanted }: { href: string; title: string; body: string; wanted: boolean }) {
  return (
    <Link href={href}
      className={`flex items-center gap-4 rounded-2xl border p-4 sm:p-5 ${wanted ? "border-[#C9BEEB] bg-[#F1EAF7]" : "border-[#E7E0D4] bg-white"} ${interactiveCardClass}`}>
      <MessageSquareText size={22} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-[21px] text-[#0A1931]">{title}</span>
        <span className="mt-0.5 block text-[14px] leading-5 text-[#3A4761]">{body}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-[#6E7889]" aria-hidden="true" />
    </Link>
  );
}

export function ApplicationInterview({ jobId }: { jobId: string }) {
  const { data } = useGetMyAiInterviewsQuery();
  // An expired invitation can be followed by another for the same job.
  const mine = data?.filter((interview) => interview.job_id === jobId)
    .sort((a, b) => Date.parse(b.invited_at) - Date.parse(a.invited_at))[0];
  if (!mine) return null;
  const now = standing(mine);
  const title = now.next === "answer" ? "You are invited to an AI Interview"
    : now.next === "continue" ? "Finish your AI Interview"
    : "Your AI Interview";
  return <WayIn href={`${LIST}/${mine.id}`} title={title} body={now.next ? now.body : `${now.title}.`} wanted={now.next !== null} />;
}

export function InterviewInvitations() {
  const { data } = useGetMyAiInterviewsQuery();
  if (!data?.length) return null;
  const waiting = data.filter((interview) => standing(interview).next).length;
  return (
    <WayIn
      href={LIST}
      title={waiting ? `${waiting} AI ${waiting === 1 ? "Interview is" : "Interviews are"} waiting for you` : "Your AI Interviews"}
      body="Interviews that employers you applied to have invited you to."
      wanted={waiting > 0}
    />
  );
}
