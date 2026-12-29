"use client";

import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { ResumeBuilderStep } from "@/features/student/onboarding/components/resume-builder-step";
import { useComparedResume } from "@/features/student/onboarding/components/resume-draft-changes";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useGetResumeVersionsQuery } from "@/store/student";

/** The resume builder, opened from their profile. */
export function ResumeBuilderEditor({ section, returnTo = "profile" }: { section?: string; returnTo?: "profile" | "resume-details" }) {
  const router = useRouter();
  const versions = useGetResumeVersionsQuery();
  const current = versions.data?.find((version) => version.current) ?? versions.data?.[0];
  const { compareWith } = useComparedResume(versions.data);

  // Without them it still opens: only what the draft would change is not said.
  if (versions.isLoading)
    return <div role="status" className="grid min-h-full place-items-center text-sm text-[#5F4DB2]"><span className="inline-flex items-center gap-2"><Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> Preparing your resume…</span></div>;

  return (
    <div className="h-full min-h-0">
      <ResumeBuilderStep
        focusSection={section}
        fromUpload={Boolean(current) && current?.source !== "BUILDER"}
        compareWith={compareWith}
        onBack={() => router.replace(returnTo === "resume-details" ? "/student/profile/resume" : "/student/profile#profile-reports")}
        onSubmitted={() => {
          showSuccessFeedback("Primary resume saved.");
          router.replace("/student/profile/resume");
        }}
      />
    </div>
  );
}
