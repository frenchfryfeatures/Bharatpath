"use client";

import { useEffect, useState } from "react";

import { givesWay } from "@/lib/api/error-message";
import {
  useGetResumeFileStatusQuery,
  useGetResumeVersionQuery,
} from "@/store/student";

import { parseFailureMessage } from "../constants";
import { ReadingCard, formatSize } from "./reading-card";
import { ErrorNote, PillButton, StepHeader } from "./ui";

export type UploadPhase = "uploading" | "checking" | "reading";

interface ParsingStepProps {
  fileName: string;
  fileSize: number;
  phase: UploadPhase;
  resumeFileId?: string;
  /** The upload could not be checked; `onRetry` checks it again. */
  error?: string;
  onRetry?: () => void;
  onReview: (resumeVersionId: string) => void;
  onTryAnother: () => void;
  onPaste: () => void;
  /**
   * Leave for an earlier resume. Only the profile's update flow has one, so
   * the sign-up flow passes nothing and no button is shown there.
   */
  onCancel?: () => void;
}

const LONG_WAIT_SECONDS = 45;

/* -------------------------------------------------------------------------
 * 05 Parsing - upload, then poll the file until the parse is terminal.
 * ---------------------------------------------------------------------- */
export function ParsingStep({
  fileName,
  fileSize,
  phase,
  resumeFileId,
  error,
  onRetry,
  onReview,
  onTryAnother,
  onPaste,
  onCancel,
}: Readonly<ParsingStepProps>) {
  const [stopPolling, setStopPolling] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const status = useGetResumeFileStatusQuery(resumeFileId ?? "", {
    skip: !resumeFileId,
    // Quick at first (most CVs read in seconds), then gentler: 2s for the
    // first ~20s, 4s up to ~1 minute, then 8s.
    pollingInterval: stopPolling ? 0 : elapsed < 15 ? 2000 : elapsed < 45 ? 4000 : 8000,
    skipPollingIfUnfocused: false,
  });

  if (status.data?.terminal && !stopPolling) {
    setStopPolling(true);
  }

  const versionId =
    status.data?.parseStatus === "DONE" ? status.data.resumeVersionId : null;
  const version = useGetResumeVersionQuery(versionId ?? "", { skip: !versionId });

  const failed =
    status.data?.terminal && status.data.parseStatus !== "DONE" ? status.data : null;
  const finished = Boolean(versionId && version.data);
  // The parse is done once there is a version; loading its details for the
  // checklist is a nicety, and a failure there must not strand anyone.
  const readable = Boolean(versionId) && (finished || version.isError);

  useEffect(() => {
    if (readable || failed || error) return;
    const timer = window.setInterval(() => {
      setElapsed((seconds) => seconds + 1);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [readable, failed, error]);

  const phaseLabel =
    phase === "uploading"
      ? "uploading"
      : phase === "checking"
        ? "checking the file"
        : readable
          ? "read"
          : "reading";

  return (
    <div className="flex flex-col gap-5">
      <StepHeader
        title="Reading your resume"
        subtitle="This takes about ten seconds. Nothing is scored until you confirm it."
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {failed && (
        <ErrorNote>
          {failed.parseStatus === "BLOCKED"
            ? "This file was held by our safety check, so we could not read it. Try a different file, or paste the text instead."
            : parseFailureMessage(failed.parseErrorCode)}
        </ErrorNote>
      )}

      {givesWay(status) && !failed && (
        <ErrorNote>We lost track of your upload. Try uploading it again.</ErrorNote>
      )}

      <ReadingCard
        name={fileName}
        detail={`${formatSize(fileSize)} · ${phaseLabel}`}
        // A structured version never reaches this screen, so no sections means
        // nothing recognisable was found - still worth showing the candidate.
        state={finished ? "found" : failed ? "failed" : readable ? "read" : phase === "reading" && !error && !givesWay(status) ? "reading" : "waiting"}
        sections={version.data?.sections}
      />

      {!readable && !failed && elapsed * 1.4 > LONG_WAIT_SECONDS && (
        <p className="m-0 rounded-[16px] bg-[#F7F4EC] px-4 py-3 text-[13px] leading-5 text-[#3A4761]">
          This is taking longer than usual. You can keep waiting, or{" "}
          <button
            type="button"
            onClick={onPaste}
            className="cursor-pointer font-semibold text-[#5F4DB2] underline underline-offset-2 transition-colors hover:text-[#4A3E8F]"
          >
            paste the text instead
          </button>
          .
        </p>
      )}

      <div className="flex flex-col gap-3">
        {error ? (
          <div className="flex gap-2">
            <PillButton variant="secondary" onClick={onTryAnother} className="flex-1">
              Try another file
            </PillButton>
            {onRetry && (
              <PillButton onClick={onRetry} className="flex-1">
                Try again
              </PillButton>
            )}
          </div>
        ) : failed || givesWay(status) ? (
          <div className="flex gap-2">
            <PillButton variant="secondary" onClick={onPaste} className="flex-1">
              Paste text instead
            </PillButton>
            <PillButton onClick={onTryAnother} className="flex-1">
              Try another file
            </PillButton>
          </div>
        ) : (
          <PillButton
            onClick={() => versionId && onReview(versionId)}
            disabled={!readable}
            className="w-full py-[18px]"
          >
            {readable ? "Review what we found" : "Reading…"}
          </PillButton>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer self-center px-3 py-1 text-[12px] font-semibold text-[#5F6B80] hover:text-[#0A1931]"
          >
            Cancel and return to previous resume
          </button>
        )}
      </div>
    </div>
  );
}
