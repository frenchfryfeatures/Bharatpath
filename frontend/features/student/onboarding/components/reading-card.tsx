import { Circle, FileText, Loader2, TriangleAlert } from "lucide-react";

import type { ResumeSection } from "@/store/student";
import { Card, DoneDot } from "./ui";

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const linesIn = (sections: ResumeSection[], kinds: ResumeSection["kind"][]): number =>
  sections
    .filter((section) => kinds.includes(section.kind))
    .flatMap((section) => section.body.split("\n"))
    .filter((line) => line.trim()).length;
const itemsIn = (sections: ResumeSection[], kind: ResumeSection["kind"]): number =>
  sections
    .filter((section) => section.kind === kind)
    .reduce((total, section) => total + (section.items?.length ?? 0), 0);

const ROWS: Array<{ label: string; count: (s: ResumeSection[]) => number; unit?: boolean }> = [
  { label: "Contact details", count: (s) => linesIn(s, ["header"]) },
  { label: "Education", count: (s) => linesIn(s, ["education"]) },
  { label: "Experience", count: (s) => linesIn(s, ["experience", "summary"]) },
  { label: "Skills and projects", count: (s) => itemsIn(s, "skills") + linesIn(s, ["projects"]), unit: true },
  { label: "Certificates", count: (s) => itemsIn(s, "certifications"), unit: true },
];

/** The file being read, and what was really found in it, section by section. */
export function ReadingCard({ name, detail, state, sections }: {
  name: string;
  /** Its size and what is happening to it. */
  detail: string;
  /** `waiting`: sent, and not being read yet. `read`: done, and its sections did not arrive. */
  state: "waiting" | "reading" | "read" | "found" | "failed";
  /** Once `found`. */
  sections?: ResumeSection[] | null;
}) {
  const found = state === "found" ? ROWS.map((row) => row.count(sections ?? [])) : null;
  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="grid h-9 w-9 flex-none place-items-center rounded-[10px] bg-[#E7E3F6]">
          <FileText className="h-[18px] w-[18px] text-[#5E4DB2]" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] font-semibold leading-5 text-[#0A1931]">{name}</span>
          <span className="text-[12px] leading-4 text-[#5F6B80]">{detail}</span>
        </span>
        {found && <span className="flex-none text-[12px] font-bold text-[#0A1931]">{found.filter(Boolean).length} / {ROWS.length}</span>}
      </div>

      <div className="relative h-[3px] flex-none overflow-hidden bg-[#F0EBDF]" aria-hidden="true">
        {state === "found" || state === "read" ? (
          <div className="absolute inset-0 bg-[#5F4DB2]" />
        ) : state === "failed" ? (
          <div className="absolute inset-0 bg-[#993A22]" />
        ) : (
          <div className="absolute inset-y-0 left-0 w-1/3 animate-[bpSweep_1.4s_ease-in-out_infinite] bg-[#5F4DB2] motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
        )}
      </div>

      <ul className="m-0 flex list-none flex-col p-0" aria-live="polite">
        {ROWS.map((row, index) => {
          // The server reads in one go and does not say how far it is, so only
          // the first row spins: a timer that ticked the others would be made up.
          const active = state === "reading" && index === 0;
          return (
            <li key={row.label} className={`flex items-center gap-3 px-4 py-3.5 ${index > 0 ? "border-t border-[#F7EFD6]" : ""} ${active ? "bg-[#F7EFD6]" : ""} ${!found && !active ? "opacity-60" : ""}`}>
              {found ? (
                found[index] ? <DoneDot /> : <TriangleAlert className="h-3.5 w-3.5 flex-none text-[#7A5C0E]" aria-hidden="true" />
              ) : active ? (
                <Loader2 className="h-5 w-5 flex-none animate-spin text-[#0A1931]" aria-hidden="true" />
              ) : (
                <Circle className="h-5 w-5 flex-none text-[#C6BFAF]" aria-hidden="true" />
              )}
              <span className="flex-1 text-[15px] font-medium leading-5 text-[#0A1931]">{row.label}</span>
              <span className="text-[12px] leading-4 text-[#5F6B80]">
                {found ? (!found[index] ? "not found" : row.unit ? `${found[index]} found` : "found") : active ? "reading" : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
