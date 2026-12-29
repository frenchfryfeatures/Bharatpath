"use client";

/** A resume read back to the student: every part it can have, said even when it is empty, with the score action under it. */
import { useState, type ReactNode } from "react";
import { Award, BriefcaseBusiness, Download, Eye, FileText, FolderKanban, GraduationCap, Heart, IdCard, Languages, List, Loader2, Trophy, UserRound, Wrench, type LucideIcon } from "lucide-react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import { EntryList } from "@/components/resume/career-entries";
import { CertificationList, type StructuredResume } from "@/components/resume/structured-resume";
import { ResumePreviewDialog } from "@/features/student/components/resume-preview-dialog";
import { ResumePreviewViewer } from "@/features/student/components/resume-preview-viewer";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import { basicRows, everySection, type ResumePart } from "@/lib/career/structuredResume";
import { useConfirmResumeVersionMutation, usePreviewResumeDocumentMutation, useRenderResumeDocumentMutation, type ResumeScoringWindow, type ResumeVersionDetail } from "@/store/student";
import { Card, DoneDot, ErrorNote, OUTLINE_BUTTON, PillButton } from "./ui";

const ICONS: Record<ResumePart["key"], LucideIcon> = {
  basics: UserRound, summary: FileText, experience: BriefcaseBusiness, internships: IdCard, projects: FolderKanban, education: GraduationCap,
  skills: Wrench, certifications: Award, languages: Languages, achievements: Trophy, interests: Heart, other: List,
};
/** The short ones sit side by side on a wide page. */
const SHORT = new Set<ResumePart["key"]>(["certifications", "languages", "achievements", "interests", "other"]);
const NOT_ADDED = <span className="text-[14px] text-[#5F6B80]">Not added yet</span>;

function formatScoringTimeInIst(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(date)} IST`;
}

export function StructuredResumeReview({ hideScoreAction = false, version, onConfirmed, confirmLabel, scoringWindow, onRefreshScoringWindow }: {
  hideScoreAction?: boolean;
  version: ResumeVersionDetail; onConfirmed: (confirmedAt: string) => void;
  confirmLabel: string;
  /** Undefined until it is known. */
  scoringWindow?: ResumeScoringWindow; onRefreshScoringWindow: () => void;
}) {
  const resume = version.structuredResume!;
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [renderDocument, renderState] = useRenderResumeDocumentMutation();
  const [renderPreview, previewState] = usePreviewResumeDocumentMutation();
  const [previewDocument, setPreviewDocument] = useState<{ pages: string[]; truncated: boolean } | null>(null);
  const [confirmVersion, confirmState] = useConfirmResumeVersionMutation();
  const opening = renderState.isLoading || previewState.isLoading;

  const unknown = !scoringWindow;
  const waiting = !unknown && scoringWindow.intervalDays !== 0 && (cooldown || scoringWindow.canConfirmNow === false);
  const canScore = !hideScoreAction && !confirmed && (!version.confirmed || version.scoreRetryable);
  const remaining = hideScoreAction ? null : scoringWindow?.remaining;

  const confirm = async () => {
    setError(null);
    try {
      const result = await confirmVersion(version.resumeVersionId).unwrap();
      setConfirmed(true);
      onConfirmed(result.confirmedAt);
    } catch (failure) {
      const code = getApiErrorCode(failure);
      // At once, and even when the answer names no date: the window asked for below has it.
      if (code === "resume_scoring_cooldown") setCooldown(true);
      else setError(code === "resume_version_superseded" ? "This resume changed in another tab. Reload the latest version." : getApiErrorMessage(failure, "The resume could not be saved. Please try again."));
    } finally {
      onRefreshScoringWindow();
    }
  };
  const openDocument = async (download: boolean) => {
    try {
      if (download) {
        const result = await renderDocument(version.resumeVersionId).unwrap();
        const link = document.createElement("a");
        link.href = result.url;
        link.download = result.filename;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(result.url), 60_000);
      } else {
        const result = await renderPreview(version.resumeVersionId).unwrap();
        if (result.originalUrl) window.location.assign(result.originalUrl);
        else setPreviewDocument(result);
      }
    } catch (failure) { setError(getApiErrorMessage(failure, "Your resume could not be opened. Please try again.")); }
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[20px] font-semibold leading-7 tracking-[-0.01em] text-[#0A1931]">Your details</h2>
        <div className="flex shrink-0 gap-2">
          {[
            { download: false, label: "Preview resume", Icon: Eye, loading: previewState.isLoading },
            { download: true, label: "Download resume", Icon: Download, loading: renderState.isLoading },
          ].map(({ download, label, Icon, loading }) => (
            <button key={label} type="button" aria-label={label} aria-busy={loading} title={label} disabled={opening} onClick={() => void openDocument(download)}
              className={`grid h-11 w-11 place-items-center rounded-full disabled:cursor-not-allowed aria-busy:opacity-100 ${OUTLINE_BUTTON}`}>
              {loading ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </header>
      {previewDocument && <ResumePreviewDialog onClose={() => setPreviewDocument(null)}>
        <ResumePreviewViewer pages={previewDocument.pages} truncated={previewDocument.truncated} />
      </ResumePreviewDialog>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid gap-3 xl:grid-cols-2">
        {everySection(resume, version.studyLevels).map((part, index) => {
          const Icon = ICONS[part.key];
          return (
            <Card key={index} className={`min-w-0 p-4 ${SHORT.has(part.key) ? "" : "xl:col-span-2"}`}>
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-[#F1EAF7] text-[#5F4DB2]"><Icon size={18} aria-hidden="true" /></span>
                <h3 className="m-0 min-w-0 flex-1 break-words text-[15px] font-semibold leading-5 text-[#0A1931]">{part.heading}</h3>
                {part.filled && <DoneDot />}
              </div>
              <div className="mt-4"><Part part={part} resume={resume} /></div>
            </Card>
          );
        })}
      </div>
      {(remaining != null || canScore) && (
        <ScoreBar>
          {remaining != null && <p className="m-0 text-center text-xs text-[#5F6B80]">{remaining} of 10 score updates remaining{scoringWindow?.resetsAt ? ` · Resets ${formatScoringTimeInIst(scoringWindow.resetsAt)}` : ""}</p>}
          {canScore && <PillButton onClick={() => void confirm()} isLoading={confirmState.isLoading} disabled={confirmState.isLoading || unknown || waiting} className="w-full py-[18px] lg:py-3 lg:text-[14px]">
            {unknown ? "Checking Bharatpath Score availability" : waiting ? "Bharatpath Score update unavailable" : confirmLabel}
          </PillButton>}
        </ScoreBar>
      )}
    </div>
  );
}

function ScoreBar({ children }: { children: ReactNode }) {
  const bar = usePinnedBar();
  return <div ref={bar} data-pinned-bar className="sticky bottom-0 -mx-1 flex flex-col gap-3 border-t border-[#E7E0D4] bg-[#FFFCF7]/95 px-1 pb-3.5 pt-4 backdrop-blur">{children}</div>;
}

function Part({ part: { key, filled, group, items }, resume }: { part: ResumePart; resume: StructuredResume }) {
  if (!filled && key !== "basics") return <p className="m-0">{NOT_ADDED}</p>;
  if (group) return <EntryList group={group} />;
  switch (key) {
    case "basics":
      return (
        <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {basicRows(resume).map(({ label, value }, index) => (
            <div key={index} className="min-w-0">
              <dt className="text-[12px] font-medium text-[#5F6B80]">{label}</dt>
              <dd className="m-0 mt-0.5 break-words text-[14px] font-medium leading-5 text-[#0A1931]">{value || NOT_ADDED}</dd>
            </div>
          ))}
        </dl>
      );
    case "skills": return <Chips words={resume.skills} />;
    case "interests": return <Chips words={resume.interests} />;
    case "languages": return <Chips words={resume.languages.map(({ name, proficiency }) => [name, proficiency].filter(Boolean).join(" · "))} />;
    case "certifications": return <CertificationList certifications={resume.certifications} />;
    case "summary": return <p className="m-0 whitespace-pre-line break-words text-[14px] leading-[22px] text-[#3A4761]">{resume.summary}</p>;
    default:
      return (
        <ul className="m-0 list-disc space-y-1.5 pl-4 text-[14px] leading-[21px] text-[#3A4761]">
          {(items ?? resume.achievements).map((line, index) => <li key={index} className="break-words">{line}</li>)}
        </ul>
      );
  }
}

function Chips({ words }: { words: string[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
      {words.filter((word) => word.trim()).map((word, index) => <li key={index} className="max-w-full break-words rounded-full bg-[#F7EFD6] px-3 py-1.5 text-[13px] font-medium text-[#0A1931]">{word}</li>)}
    </ul>
  );
}
