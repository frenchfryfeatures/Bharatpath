"use client";

import type { ReactNode } from "react";

import type { RenderChange } from "@/features/student/career/entry-parts";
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

/** `draftChanges` names a box of an entry this way. */
const named = (key: string) => (key === "is_current" ? "Current role" : key[0].toUpperCase() + key.slice(1).replace(/_/g, " "));
/** Jobs and internships are one list in the draft, and two in what changed. */
const listOf = (label: string) => label.split(" · ")[0].replace(/^Internships$/, "Experience");

/** For the lists of the resume: what the draft changed on one answer, one entry, or the list itself. */
export function changeRenderer(changes: ResumeChange[]): RenderChange {
  return ({ section, index, key }) => drawChanges(changes.filter(({ label, entryIndex }) => {
    if (index === null) return entryIndex === undefined && label === (key ? `${section} · ${named(key)}` : section);
    return entryIndex === index && listOf(label) === section && (key ? label.endsWith(` · ${named(key)}`) : !label.includes(" · "));
  }));
}

/** The same for a box outside those lists, by the names `draftChanges` gives them. `titled`: several at once, each under its own name. */
export const changesTo = (changes: ResumeChange[], labels: string[], titled = false): ReactNode =>
  drawChanges(changes.filter((change) => change.entryIndex === undefined && labels.includes(change.label)), titled);

/** Null, and not an empty element, where nothing changed: a closed entry counts these. */
function drawChanges(changes: ResumeChange[], titled = false): ReactNode {
  if (!changes.length) return null;
  return (
    <div className="min-w-0 space-y-1.5 text-[13px] leading-[18px]">
      {changes.map(({ label, before, after }, index) => (
        <div key={index} className="space-y-1">
          {titled && <p className="m-0 font-semibold text-[#0A1931]">{label.split(" · ").pop()}</p>}
          <div className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-[#E6E3E9] [overflow-wrap:anywhere]">
            <Side title="Saved resume" sign="−" value={before} none="Not listed" tone="bg-[#FFF0EF] text-[#923039]" />
            <Side title="Current draft" sign="+" value={after} none="Removed" tone="bg-[#E8F8F0] text-[#106042]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Side({ title, sign, value, none, tone }: { title: string; sign: string; value: string; none: string; tone: string }) {
  return (
    <div className={`px-2.5 py-2 ${value ? tone : "bg-slate-50 text-slate-600"}`}>
      <span className="block text-[11px] font-semibold">{value ? `${sign} ${title}` : title}</span>
      <span className="whitespace-pre-line">{value || none}</span>
    </div>
  );
}
