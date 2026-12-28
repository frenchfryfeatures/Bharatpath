"use client";

import { createContext, useContext } from "react";

import type { ComparedResume, ResumeChange } from "@/lib/resume/draft-changes";
import {
  useGetResumeVersionQuery,
  type ResumeVersionSummary,
} from "@/store/student";

/**
 * The resume on the profile (the confirmed, current one) as the comparison
 * reads it. `compareWith` is undefined when there is none or it has not
 * loaded, and null when it was never read line by line.
 */
export function useComparedResume(
  versions: ResumeVersionSummary[] | undefined,
): { compareWith: ComparedResume | null | undefined; isComparing: boolean } {
  const onProfile = versions?.find((version) => version.current);
  const detail = useGetResumeVersionQuery(onProfile?.resumeVersionId ?? "", {
    skip: !onProfile,
  });
  const version = detail.currentData;
  return {
    compareWith:
      version &&
      (version.structuredStatus === "READY" && version.structuredResume
        ? {
            content: version.structuredResume,
            source: version.source,
            extractor: version.parsed.extractor,
          }
        : null),
    isComparing: Boolean(onProfile) && !version && detail.isFetching,
  };
}

export const DraftDiff = createContext<ResumeChange[]>([]);
export const EntryDiff = createContext<{
  section: string;
  index: number;
} | null>(null);

/** Jobs and internships are one list in this builder, and two in what changed. */
const about = (label: string, wanted: string) =>
  label === wanted || label === wanted.replace(/^Experience/, "Internships");

export function FieldDiff({ field }: { field: string }) {
  const entry = useContext(EntryDiff);
  const changes = useContext(DraftDiff).filter((change) => {
    if (!entry)
      return change.entryIndex === undefined && about(change.label, field);
    return (
      change.entryIndex === entry.index &&
      about(change.label, entry.section + (field ? " · " + field : ""))
    );
  });
  if (!changes.length) return null;
  return (
    <div className="min-w-0 space-y-1 text-xs leading-[18px]">
      {changes.map(({ before, after }, index) => (
        <div
          key={index}
          className="grid grid-cols-2 overflow-hidden rounded-lg border border-[#E6E3E9] [overflow-wrap:anywhere]"
        >
          <div
            className={
              "px-2.5 py-2 " +
              (before
                ? "bg-[#FFF0EF] text-[#923039]"
                : "bg-slate-50 text-slate-600")
            }
          >
            <span className="block text-[11px] font-semibold">
              {before ? "− " : ""}Saved resume
            </span>
            <span className="whitespace-pre-line">
              {before || "Not listed"}
            </span>
          </div>
          <div
            className={
              "px-2.5 py-2 " +
              (after
                ? "bg-[#E8F8F0] text-[#106042]"
                : "bg-slate-50 text-slate-600")
            }
          >
            <span className="block text-[11px] font-semibold">
              {after ? "+ " : ""}Current draft
            </span>
            <span className="whitespace-pre-line">{after || "Removed"}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
