"use client";
/* eslint-disable @next/next/no-img-element -- Pages drawn by the server and held in memory. */

/**
 * After "Check your details": the resume as it will look, and what our AI says
 * about it. Only to read. Nothing is edited, asked for again or downloaded
 * here, and nothing on it may stop somebody going on.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import { ResumePreviewDialog } from "@/features/student/components/resume-preview-dialog";
import { ResumePreviewViewer } from "@/features/student/components/resume-preview-viewer";
import { studentResumeBuilderApi, usePreviewBuilderMutation, useRequestResumePointsMutation, type BuilderPreview } from "@/store/student/resume-builder.api";
import { StepTop } from "./step-top";
import { PillButton } from "./ui";

/** The layout every new resume starts in. It is never named here. */
const LAYOUT = "classic";
/** A4, so nothing jumps when the page arrives. */
const PAGE = "aspect-[210/297] w-full border border-[#E7E0D4] bg-white";
const HINT = "text-[13px] leading-[19px] text-[#5F6B80]";

/** The pages bigger, starting at the one they pressed. */
function FromPage({ index, children }: { index: number; children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => { place.current?.querySelectorAll("img")[index]?.scrollIntoView({ block: "start" }); }, [index]);
  return <div ref={place} className="flex min-h-0 flex-1 flex-col">{children}</div>;
}

export function CommentsStep({ onBack, onNothing, onContinue }: Readonly<{
  onBack: () => void;
  /** A file used as it is: there is no resume of ours to draw or to comment on. */
  onNothing: () => void;
  onContinue: () => void;
}>) {
  const [readDraft] = studentResumeBuilderApi.endpoints.getBuilderDraft.useLazyQuery();
  const [preview] = usePreviewBuilderMutation();
  const [requestPoints] = useRequestResumePointsMutation();
  const [resume, setResume] = useState<BuilderPreview | null>(null);
  const [lost, setLost] = useState(false);
  /** Null while they are being written. */
  const [comments, setComments] = useState<string[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const pinnedBar = usePinnedBar();

  const draw = useCallback(async () => {
    setLost(false);
    try {
      const { content } = await readDraft().unwrap();
      if (!content.experience?.length && !content.projects?.length && !content.education?.length && !content.skills?.length) { onNothing(); return; }
      setResume(await preview({ template_key: LAYOUT, content, __suppressSuccessFeedback: true }).unwrap());
    } catch { setLost(true); }
  }, [readDraft, preview, onNothing]);
  const asked = useRef(false);
  useEffect(() => {
    // Once a visit: only ten an hour are written.
    if (asked.current) return;
    asked.current = true;
    window.scrollTo(0, 0);
    void Promise.resolve().then(draw);
    // The ones an upload brought are given back as they are, unless something was changed since.
    void requestPoints().unwrap()
      .then(({ status, points }) => (status === "READY" ? points.map(({ advice }) => advice) : []), () => [])
      .then(setComments);
  }, [draw, requestPoints]);

  const mime = resume?.mime ?? "image/png";
  return (
    <div className="@container mx-auto flex w-full max-w-[1080px] flex-col gap-5">
      <StepTop title="Your resume" onBack={onBack} />
      <div className="grid items-start gap-5 @3xl:grid-cols-[360px_minmax(0,1fr)] @3xl:gap-8">
        <div className="flex min-w-0 flex-col gap-4 @3xl:sticky @3xl:top-20">
          <section aria-labelledby="ai-comments" className="flex flex-col gap-3 rounded-[20px] bg-[#F1EAF7] p-4 sm:p-5">
            <h2 id="ai-comments" className="text-[18px] font-semibold leading-[25px] text-[#0A1931]">AI comments</h2>
            <div aria-live="polite">
              {comments === null ? (
                <p className="flex items-center gap-2.5 text-[14px] font-medium leading-[21px] text-[#0A1931]">
                  <Loader2 size={20} className="shrink-0 animate-spin text-[#5F4DB2]" aria-hidden="true" />Reading your resume.
                </p>
              ) : comments.length ? (
                <ol className="flex list-none flex-col gap-3 p-0">
                  {comments.map((comment, index) => (
                    <li key={index} className="flex items-start gap-2.5">
                      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-[#5F4DB2] text-[13px] font-bold text-white">{index + 1}</span>
                      <span className="min-w-0 text-[14px] font-medium leading-[21px] text-[#0A1931] [overflow-wrap:anywhere]">{comment}</span>
                    </li>
                  ))}
                </ol>
              ) : <p className={HINT}>There are no comments right now. You can go on.</p>}
            </div>
          </section>
          <PillButton size="compact" onClick={onContinue} className="@max-3xl:hidden">Continue</PillButton>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          {resume ? resume.pages.map((page, index) => (
            <button key={index} type="button" onClick={() => setOpen(index)} aria-label={`Your resume, page ${index + 1} of ${resume.page_count}. Open it bigger`}
              className="block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
              <img src={`data:${mime};base64,${page}`} alt="" className={`${PAGE} bp-true-colour object-contain`} />
            </button>
          )) : (
            <div className={`${PAGE} flex flex-col items-center justify-center gap-2.5 p-5 text-center`}>
              {lost ? <>
                <p role="alert" className={HINT}>Your resume could not be shown. It is saved.</p>
                <PillButton variant="ghost" onClick={() => void draw()} className="min-h-11 !font-semibold text-[#5F4DB2]">Try again</PillButton>
              </> : <span role="status"><Loader2 size={32} className="animate-spin text-[#5F4DB2]" aria-hidden="true" /><span className="sr-only">Opening your resume</span></span>}
            </div>
          )}
        </div>
      </div>
      <div ref={pinnedBar} data-pinned-bar className="sticky bottom-0 z-20 border-t border-[#E7E0D4] bg-[#FFFCF7]/95 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur @3xl:hidden">
        <PillButton size="compact" onClick={onContinue} className="w-full">Continue</PillButton>
      </div>
      <ResumePreviewDialog open={Boolean(resume) && open !== null} title="Your resume" onClose={() => setOpen(null)}>
        {resume && open !== null && <FromPage index={open}><ResumePreviewViewer pages={resume.pages} mime={mime} /></FromPage>}
      </ResumePreviewDialog>
    </div>
  );
}
