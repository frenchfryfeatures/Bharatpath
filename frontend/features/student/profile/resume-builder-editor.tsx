"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";

import { ResumeBuilderStep } from "@/features/student/onboarding/components/resume-builder-step";
import { useComparedResume } from "@/features/student/onboarding/components/resume-draft-changes";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useGetBuilderDraftQuery, useGetResumeVersionQuery, useGetResumeVersionsQuery, type BuilderTemplateKey } from "@/store/student";

export function ResumeBuilderEditor({ templateKey, section, resumeVersionId, returnTo = "profile" }: { templateKey?: BuilderTemplateKey; section?: string; resumeVersionId?: string; returnTo?: "profile" | "resume-details" }) {
  const router = useRouter();
  const draft = useGetBuilderDraftQuery();
  const selectedVersion = useGetResumeVersionQuery(resumeVersionId || "", {skip:!resumeVersionId});
  const versions = useGetResumeVersionsQuery();
  const currentResume = versions.data?.find((version) => version.current) ?? versions.data?.[0];
  const { compareWith } = useComparedResume(versions.data);
  const finish = () => {
    showSuccessFeedback("Primary resume saved.");
    router.replace("/student/profile/resume");
  };

  const loading = (Boolean(resumeVersionId) && selectedVersion.isLoading) || draft.isLoading || (!draft.data && !draft.isError);
  const loadFailed = !loading && (draft.isError || Boolean(resumeVersionId && (selectedVersion.isError || selectedVersion.data?.structuredStatus !== "READY")));

  useEffect(() => {
    if (loadFailed) showErrorFeedback("Your resume details could not be loaded.");
  }, [loadFailed]);

  if (loading) {
    return <div className="grid min-h-full place-items-center text-sm text-[#5F4DB2]"><span className="inline-flex items-center gap-2"><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Loading your resume…</span></div>;
  }

  if (loadFailed) {
    return <div className="mx-auto max-w-lg p-8 text-center"><button type="button" onClick={() => { void draft.refetch(); if (resumeVersionId) void selectedVersion.refetch(); }} className="mt-3 rounded-full bg-[#5F4DB2] px-4 py-2 text-sm font-semibold text-white">Try again</button><button type="button" onClick={() => router.replace("/student/profile#profile-reports")} className="ml-3 text-sm underline">Back to profile</button></div>;
  }

  const selectedTemplate = templateKey ?? draft.data?.template_key ?? "classic";
  return (
    <div className="h-full min-h-0">
      <ResumeBuilderStep
        // Keyed on the URL's template only: keyed on the draft's, saving a newly
        // chosen template would reload the whole editor.
        key={templateKey ?? "draft"}
        initialTemplate={selectedTemplate}
        fromUpload={Boolean(currentResume) && currentResume?.source !== "BUILDER"}
        compareWith={compareWith}
        initialContent={resumeVersionId ? selectedVersion.data?.structuredResume ?? undefined : undefined}
        focusSection={section}
        profileMode
        profileSubmissionLabel="Save resume"
        onBack={() => router.replace(returnTo === "resume-details" ? "/student/profile/resume" : "/student/profile#profile-reports")}
        onSubmitted={finish}
      />
    </div>
  );
}
