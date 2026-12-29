/**
 * A resume's entries as the portals list them (2026-12-29): jobs, internships,
 * projects and education, in the order the server prints them. An older server
 * sends jobs unsorted, so their order is worked out again here; a study's level
 * comes from the server alone, so studies stay as they came.
 */
import type { StructuredResume } from "@/components/resume/structured-resume";
import type { EntryType } from "./entryFields";
import { entryView, moreFacts, type EntryView } from "./entryView";
import { isBlank, kindOf, workOrder, type EntryRow } from "./quickResume";

export type CareerLists = Pick<StructuredResume, "experience" | "projects" | "education">;
export interface CareerEntry { row: EntryRow; level: string; view: EntryView }
export interface CareerGroup { type: EntryType; title: string; entries: CareerEntry[] }

export function careerGroups(resume: Partial<CareerLists>, studyLevels: string[] = []): CareerGroup[] {
  const work = (resume.experience ?? []) as EntryRow[];
  const ordered = workOrder(work).map((index) => work[index]);
  const studies = (resume.education ?? []) as EntryRow[];
  const levels = studyLevels.length === studies.length ? studyLevels : [];
  const listed = (type: EntryType, rows: EntryRow[]): CareerEntry[] => rows
    .map((row, index) => ({ row, level: type === "study" ? levels[index] ?? "" : "" }))
    .filter(({ row }) => !isBlank({ ...row, is_current: false }))
    .map(({ row, level }) => ({ row, level, view: entryView(type, row, { level }) }));
  return ([
    ["job", "Jobs", ordered.filter((row) => kindOf(row) === "job")],
    ["internship", "Internships", ordered.filter((row) => kindOf(row) === "internship")],
    ["project", "Projects", (resume.projects ?? []) as EntryRow[]],
    ["study", "Education", studies],
  ] as [EntryType, string, EntryRow[]][]).map(([type, title, rows]) => ({ type, title, entries: listed(type, rows) }));
}

/** What an entry still has to say after its first two lines, without what only the student and our team read. */
export const openFacts = (type: EntryType, view: EntryView) => moreFacts(type, view).filter((fact) => !fact.private);
