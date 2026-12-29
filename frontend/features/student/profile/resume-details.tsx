"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, FilePenLine, FileText, History, Upload } from "lucide-react";

import { FormSkeleton } from "@/components/common/loading";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { StudentErrorState } from "@/features/student/components";

import { PasteStep, resumeFileProblem } from "@/features/student/onboarding/components/intake-steps";
import { ParsingStep, type UploadPhase } from "@/features/student/onboarding/components/parsing-step";
import { ReviewStep } from "@/features/student/onboarding/components/review-step";
import { OUTLINE_BUTTON } from "@/features/student/onboarding/components/ui";
import { parseFailureMessage } from "@/features/student/onboarding/constants";
import { StudentPage } from "@/features/student/shell";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { getApiErrorCode, getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { profileFieldHref } from "@/lib/career/profile-field-href";
import { lacks } from "@/lib/career/profile-progress";
import { describeChange } from "@/lib/career/structuredResume";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useComparedResume } from "@/features/student/onboarding/components/resume-draft-changes";
import { draftChanges } from "@/lib/resume/draft-changes";
import { useCompleteResumeUploadMutation, useCreateResumeUploadMutation, useGetBuilderDraftQuery, useGetBuilderTemplatesQuery, useGetResumeVersionsQuery, useRenderResumeDocumentMutation, useUploadResumeFileMutation } from "@/store/student";
import { useGetResumeImportQuery, describeFact, useSavePrimaryResumeMutation, useGetCareerFieldsQuery, useGetCareerProfileQuery, useLazyGetProfileResumeDocumentQuery, type CareerDetails } from "./career-api";
import { BackLink } from "@/components/common/back-link";

type View =
  | { name: "review"; versionId: string }
  | { name: "paste" }
  | { name: "parsing"; fileName: string; fileSize: number; phase: UploadPhase; resumeFileId?: string; uploadId?: string; error?: string };

/** Upload new, Edit resume and Open resume. */
const EDIT_HREF = "/student/profile/resume/edit?from=resume-details";
const ACTION_BUTTON = `inline-flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[12px] font-semibold disabled:cursor-wait sm:flex-none ${OUTLINE_BUTTON}`;

/** The server's name for a part of the profile, as they would say it. */
const inWords = (key: string) => (key === "experience" ? "Jobs and internships" : key[0].toUpperCase() + key.slice(1).replaceAll("_", " "));

export function ResumeDetails() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const versions = useGetResumeVersionsQuery();
  const builderDraft = useGetBuilderDraftQuery();
  const profile = useGetCareerProfileQuery();
  const [getDocument, documentState] = useLazyGetProfileResumeDocumentQuery();
  const [renderDocument, renderState] = useRenderResumeDocumentMutation();
  const opening = documentState.isFetching || renderState.isLoading;
  const [createUpload] = useCreateResumeUploadMutation();
  const [uploadFile] = useUploadResumeFileMutation();
  const [completeUpload] = useCompleteResumeUploadMutation();
  const current = useMemo(
    // The server says which version is current; confirmed && !superseded can match two after a builder push.
    () => versions.data?.find((version) => version.current) ?? versions.data?.[0],
    [versions.data],
  );

  const templates = useGetBuilderTemplatesQuery();
  const { compareWith, isComparing } = useComparedResume(versions.data);
  // A saved draft that would change nothing on the profile is not waiting.
  const nothingDiffers = Boolean(builderDraft.data && compareWith && templates.data && draftChanges(compareWith, { content: builderDraft.data.content, templateKey: builderDraft.data.template_key, style: builderDraft.data.style, photoAvailable: builderDraft.data.photo_available }, templates.data.templates).length === 0);
  const [view, setView] = useState<View | null>(null);
  const activeView: View | null =
    view ?? (current ? { name: "review", versionId: current.resumeVersionId } : null);
  const [savePrimary, saving] = useSavePrimaryResumeMutation();
  const reviewing = activeView?.name === "review" && activeView.versionId !== current?.resumeVersionId;
  const review=useGetResumeImportQuery(reviewing ? activeView.versionId : "",{skip:!reviewing});
  const proposed=review.currentData;
  // A new resume is theirs only once it is saved, so leaving it asks first.
  const guard = useLeaveGuard(reviewing, { onLeave: () => setView(null) });
  const goTo = (href: string) => { if (reviewing) guard.ask(href); else router.push(href); };
  /** What their profile says since the save, to see which answers it still needs. */
  const [savedDetails, setSavedDetails] = useState<CareerDetails | null>(null);
  const fields = useGetCareerFieldsQuery(undefined, { skip: !savedDetails });
  const needed = savedDetails && fields.data?.find((field) => (field.section === "employment" || field.section === "education") && lacks(field, savedDetails));
  const saveReviewed = async (id: string) => {
    try {
      if (!proposed) return;
      const { details } = await savePrimary({id,revision:proposed.revision}).unwrap();
      setSavedDetails(details);
      await versions.refetch();
      setView(null);
      showSuccessFeedback("Primary resume saved.");
    } catch (failure) {
      void review.refetch();
      showErrorFeedback(getApiErrorMessage(failure, "Unable to save your resume."));
    }
  };

  const cancelUpdate = () => {
    setView(null);
  };

  const openResume = async () => {

    const versionId = activeView?.name === "review" ? activeView.versionId : current?.resumeVersionId ?? profile.data?.resume_version_id;
    if (!versionId) return;
    const preview = window.open("about:blank", "_blank");
    if (preview) preview.opener = null;
    const show = (url: string) => {
      if (preview) preview.location.href = url;
      else window.location.assign(url);
    };
    try {
      const result = await getDocument(versionId).unwrap();
      if (result.url) {
        show(result.url);
      } else {
        // No original file (typed or pasted, or the file is gone): open a PDF
        // made from the saved details, as Download does.
        show((await renderDocument(versionId).unwrap()).url);
        showSuccessFeedback("There's no original file for this resume, so we opened a copy made from your saved details.");
      }
    } catch (error) {
      preview?.close();
      showErrorFeedback(getApiErrorMessage(error, "We couldn't open your resume. Please try again."));
    }
  };

  const finishUpload = async (uploadId: string, fileName: string, fileSize: number) => {
    setView({ name: "parsing", fileName, fileSize, phase: "checking" });
    try {
      const accepted = await completeUpload({ uploadId, filename: fileName }).unwrap();
      setView({ name: "parsing", fileName, fileSize, phase: "reading", resumeFileId: accepted.resumeFileId });
    } catch (error) {
      const code = getApiErrorCode(error);
      setView({ name: "parsing", fileName, fileSize, phase: "checking", uploadId, error: code?.startsWith("upload_") || code === "resume_upload_rejected" ? parseFailureMessage(code) : getApiErrorMessage(error, "We could not check your file. Please try again.") });
    }
  };

  const startUpload = async (file: File) => {
    const localProblem = resumeFileProblem(file);
    if (localProblem) {
      setView({ name: "parsing", fileName: file.name, fileSize: file.size, phase: "uploading", error: localProblem });
      return;
    }
    setView({ name: "parsing", fileName: file.name, fileSize: file.size, phase: "uploading" });
    try {
      const ticket = await createUpload().unwrap();
      const problem = resumeFileProblem(file, ticket.maxBytes);
      if (problem) throw new Error(problem);
      await uploadFile({ ticket, file }).unwrap();
      await finishUpload(ticket.uploadId, file.name, file.size);
    } catch (error) {
      setView({ name: "parsing", fileName: file.name, fileSize: file.size, phase: "uploading", error: error instanceof Error ? error.message : getApiErrorMessage(error, "The upload did not finish. Please try again.") });
    }
  };

  return (
    <StudentPage className="lg:h-full lg:pb-0">
      <div className="w-full lg:flex lg:h-full lg:flex-col">
        <input ref={fileInput} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" aria-label="Upload a new resume" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void startUpload(file); }} />
        <BackLink href="/student/profile#profile-reports" tone="student" className="mb-3 self-start">
          Back to profile
        </BackLink>

        <div className="grid grid-cols-1 lg:min-h-0 lg:flex-1 lg:grid-rows-1">
          <main className="bp-scrollbar min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden lg:px-1">
            {versions.isLoading ? (
              <FormSkeleton fields={6} actions />
            ) : givesWay(versions) ? (
              <StudentErrorState
                error={versions.error}
                title="Resume details could not be loaded"
                onRetry={() => void versions.refetch()}
              />
            ) : !current || !activeView ? (
              <div className="rounded-[24px] border border-dashed border-[#CFC6B4] bg-white p-8 text-center sm:p-12">
                <FileText className="mx-auto h-10 w-10 text-[#5F4DB2]" aria-hidden="true" />
                <h1 className="mx-auto mt-4 max-w-md text-xl font-semibold leading-7 text-[#0A1931]">No resume found on your profile yet.</h1>
                <button
                  type="button"
                  onClick={() => router.push("/signup/student")}
                  className="mt-6 cursor-pointer rounded-full bg-[#5F4DB2] px-6 py-3 text-[14px] font-semibold text-white hover:bg-[#4A3E8F]"
                >
                  Upload a Resume
                </button>
              </div>
            ) : activeView.name === "parsing" ? (
              <ParsingStep key={activeView.resumeFileId ?? activeView.fileName} fileName={activeView.fileName} fileSize={activeView.fileSize} phase={activeView.phase} resumeFileId={activeView.resumeFileId} error={activeView.error} onRetry={activeView.uploadId ? () => void finishUpload(activeView.uploadId!, activeView.fileName, activeView.fileSize) : undefined} onReview={(versionId) => { setView({ name: "review", versionId }); void versions.refetch(); }} onTryAnother={() => fileInput.current?.click()} onPaste={() => setView({ name: "paste" })} onCancel={cancelUpdate} />
            ) : activeView.name === "paste" ? (
              <PasteStep onBack={() => { if (current) setView({ name: "review", versionId: current.resumeVersionId }); }} onCreated={(versionId) => { setView({ name: "review", versionId }); void versions.refetch(); }} />
            ) : (
              <div className="flex flex-col gap-4">
                <section aria-label="Resume workspace" className="relative border-b border-[#E6DFEE] pb-4 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
                  {/* Never narrower than its words: when the buttons don't fit
                      beside the title, they go under it. */}
                  <header className="flex-1 whitespace-nowrap border-l-[3px] border-[#7B61C5] pl-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.035em] text-[#0A1931]">Your resume</h1>
                    </div>
                    <p className="text-xs text-[#5F6B80]">{reviewing ? "Review before saving" : "Primary resume"}</p>
                  </header>
                  <div role="group" aria-label="Resume actions" className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    {!reviewing && <button type="button" onClick={() => router.push("/student/profile/resume/history")} className={ACTION_BUTTON}>
                      <History className="h-4 w-4" aria-hidden="true" /> Version history
                    </button>}
                    <button type="button" onClick={() => fileInput.current?.click()} className={ACTION_BUTTON}>
                      <Upload className="h-4 w-4" aria-hidden="true" /> Upload new
                    </button>
                    {/* Edit resume, after Upload new (2026-11-23): every change goes
                        through the Bharatpath Builder, where the template is chosen too. */}
                    <button type="button" onClick={() => goTo(EDIT_HREF)} className={ACTION_BUTTON}>
                      <FilePenLine className="h-4 w-4" aria-hidden="true" /> {current.source === "UPLOAD" ? "Use a template" : "Edit resume"}
                    </button>
                    <button type="button" onClick={() => void openResume()} disabled={opening} aria-busy={opening} className={ACTION_BUTTON}>
                      {opening ? "Opening..." : "Open resume"}<ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  </div>
                  {/* `saved`: with nothing saved the server still sends a draft,
                      filled in from the resume, and none of it is a change. */}
                  {builderDraft.data?.saved && !builderDraft.data.pushed_is_current && !isComparing && !nothingDiffers && (
                    <div role="status" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-4 text-[#796A92]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#A28ABD]" aria-hidden="true" />
                      <p className="text-[11px] leading-5 text-[#796A92]">Draft changes waiting</p>
                      <button type="button" onClick={() => goTo(EDIT_HREF)} className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold ${OUTLINE_BUTTON}`}>
                        Review draft <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </section>
                {needed && !reviewing && (
                  <p role="status" className="m-0 rounded-[14px] bg-[#F1EAF7] p-3.5 text-[14px] leading-5 text-[#3A4761]">
                    Your new resume is saved. A few answers about it are still missing.{" "}
                    <Link href={profileFieldHref(needed.key)} className="inline-block font-semibold text-[#5F4DB2] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[#5F4DB2]">Add them</Link>
                  </p>
                )}
                {reviewing && (
                  <section className="space-y-3 rounded-[14px] bg-[#F1EAF7] p-4 text-[14px] leading-[21px] text-[#3A4761]">
                    <h2 className="m-0 text-[15px] font-semibold text-[#0A1931]">Changes to your profile</h2>
                    {!proposed ? review.isError
                      ? <button type="button" onClick={() => void review.refetch()} className="min-h-11 cursor-pointer font-semibold text-[#5F4DB2] underline underline-offset-2">Couldn’t compare. Try again</button>
                      : <p role="status" className="m-0">Comparing details…</p>
                      : !proposed.readable ? <p className="m-0">We couldn’t read this file. Saving will only replace your resume.</p>
                      : !Object.keys(proposed.changes).length ? <p className="m-0">No profile changes.</p>
                      : <>
                        <p className="m-0">Saving applies these changes. Missing details and account contacts stay as they are.</p>
                        {Object.entries(proposed.changes).map(([key, value]) => (
                          <div key={key} className="space-y-1.5">
                            <h3 className="m-0 text-[14px] font-semibold text-[#0A1931]">{inWords(key)}</h3>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {([["Before", value.before], ["After", value.after]] as const).map(([when, said]) => (
                                <p key={when} className="m-0 min-w-0 whitespace-pre-line break-words rounded-[10px] bg-white px-3 py-2 text-[13px] leading-5">
                                  <span className="font-semibold text-[#5F6B80]">{when} · </span>{describeChange(key, said, describeFact)}
                                </p>
                              ))}
                            </div>
                          </div>
                        ))}
                      </>}
                  </section>
                )}
                <ReviewStep key={activeView.versionId} resumeVersionId={activeView.versionId}
                  hideScoreAction={reviewing} confirmLabel="Update Bharatpath Score"
                  onReplaced={(versionId) => setView({ name: "review", versionId })}
                  onConfirmed={() => { showSuccessFeedback("Score update started."); void versions.refetch(); }} />
                {reviewing && current.current && (
                  <p className="text-sm leading-5 text-[#5F6B80]">Your new resume will be used for future applications. Previously submitted applications will remain unchanged.</p>
                )}
                {reviewing && <div className="flex flex-wrap items-center justify-end gap-3 pb-5">
                  <button type="button" disabled={saving.isLoading} onClick={() => guard.ask()} className={ACTION_BUTTON}>Cancel</button>
                  <button type="button" disabled={saving.isLoading || !proposed || review.isFetching} onClick={() => void saveReviewed(activeView.versionId)}
                    className="min-h-11 flex-1 cursor-pointer rounded-full bg-[#5F4DB2] px-5 text-sm font-semibold text-white hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">{saving.isLoading ? "Saving…" : "Save resume"}</button>
                </div>}
              </div>
            )}
          </main>
        </div>
      </div>
      <ConfirmModal open={guard.asked} variant="student" title="Not on your profile yet" description={'Your previous resume stays in use until you choose "Save resume".'}
        cancelLabel="Stay" confirmLabel="Leave" onClose={guard.stay} onConfirm={guard.go} />
    </StudentPage>
  );
}
