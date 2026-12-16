import { humanizeCode } from "@/lib/format/labels";

/**
 * How a resume version came to exist, as the portals name it. A BUILDER
 * resume is a PDF drawn by our builder in one of its templates -- possibly
 * with the candidate's photo, which they chose to print (2026-12-03).
 */
const LABELS: Record<string, string> = {
  UPLOAD: "Uploaded CV",
  PASTE: "Pasted text",
  MANUAL: "Profile form",
  EDIT: "Edited CV",
  BUILDER: "Built on Bharatpath",
};

export function resumeSourceLabel(source: string | null | undefined): string {
  return (source && LABELS[source]) || humanizeCode(source);
}
