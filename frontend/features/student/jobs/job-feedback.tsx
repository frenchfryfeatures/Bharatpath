"use client";

import { Building2, ThumbsDown } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { useRankEventMutation } from "@/store/student";

export function JobFeedback() {
  return (
    <Suspense fallback={null}>
      <FeedbackActions />
    </Suspense>
  );
}

function FeedbackActions() {
  const exposure = useSearchParams().get("exposure");
  const router = useRouter();
  const [send, status] = useRankEventMutation();

  // Ranking events belong to the specific impression that opened this job.
  if (!exposure) return null;

  async function submit(event: "dismiss" | "hide_company") {
    if (!exposure || status.isLoading) return;
    const result = await send({ event, exposure_ids: [exposure] });
    if ("data" in result) router.replace("/student/jobs");
  }

  const buttonClass = "inline-flex min-h-10 items-center gap-2 rounded-full border border-[#E7E0D4] bg-white px-4 text-[13px] font-medium text-[#47556D] hover:border-[#C9BEEB] hover:text-[#4A3E8F] disabled:opacity-50";
  return (
    <div className="mt-5 flex flex-wrap justify-center gap-2" role="group" aria-label="Job preferences">
      <button type="button" className={buttonClass} disabled={status.isLoading} onClick={() => submit("dismiss")}>
        <ThumbsDown size={15} aria-hidden="true" /> Not interested
      </button>
      <button type="button" className={buttonClass} disabled={status.isLoading} onClick={() => submit("hide_company")}>
        <Building2 size={15} aria-hidden="true" /> Hide employer
      </button>
      {status.isError && <p role="alert" className="w-full text-center text-sm text-red-700">Could not update preferences. Try again.</p>}
    </div>
  );
}
