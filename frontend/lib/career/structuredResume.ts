/**
 * A resume as the student reads it back: every part it can have, in the order
 * of the page, said even when it is empty. The app shows the same parts in the
 * same order (`services/profile/structuredResume.ts`), held equal by a test.
 */
import type { StructuredResume } from "@/components/resume/structured-resume";
import { careerGroups, type CareerGroup } from "./careerGroups";
import type { EntryType } from "./entryFields";
import { entryView, moreFacts } from "./entryView";
import { kindOf, type EntryRow } from "./quickResume";

export interface ResumePart {
  /** The list on the resume, "internships" apart from the jobs they are kept with, "basics", or "other" for a heading of their own. */
  key: Exclude<keyof StructuredResume, "full_name" | "headline" | "location" | "contacts" | "other_sections"> | "basics" | "internships" | "other";
  heading: string;
  filled: boolean;
  /** The entries of a job, an internship, a project or a study, ready for `EntryList`. */
  group?: CareerGroup;
  /** The lines under a heading of their own. */
  items?: string[];
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const has = (value: unknown): boolean => Array.isArray(value) ? value.some(has)
  : value !== null && typeof value === "object" ? Object.values(value).some(has) : Boolean(text(value));

/** The server's own order (`professional.study_order`): the highest first, the
 * later of two at one level, and the student's own while one is unknown. */
const RANKS: Record<string, number> = {
  PhD: 8, "Master’s degree": 7, "Bachelor’s degree": 6, "Professional Qualification": 5,
  "Diploma / Polytechnic": 4, "ITI / Vocational": 4, "12th Pass": 3, "10th Pass": 2, "Below 10th": 1,
};
export function studyOrder(rows: EntryRow[], levels: string[]): number[] {
  const own = rows.map((_, i) => i);
  const rank = own.map((i) => RANKS[levels[i]] ?? 0);
  if (rank.includes(0)) return own;
  const ended = (i: number) => Number(String(rows[i].end_date ?? "").slice(0, 4)) || 0;
  return own.sort((a, b) => rank[b] - rank[a] || ended(b) - ended(a));
}

/** Every part a resume can have. `studyLevels` is a heading for each study; an older server sends none. */
export function everySection(resume: StructuredResume, studyLevels: string[] = []): ResumePart[] {
  const studies = resume.education ?? [];
  const levels = studyLevels.length === studies.length ? studyLevels : [];
  const order = studyOrder(studies as EntryRow[], levels);
  const [job, internship, project, study] = careerGroups({
    experience: resume.experience ?? [],
    // An older resume may hold a project as plain words.
    projects: (resume.projects ?? []).map((item: unknown) => (typeof item === "string" ? { name: item } : item)) as StructuredResume["projects"],
    education: order.map((i) => studies[i]),
  }, levels.length ? order.map((i) => levels[i]) : []);

  const listed = (key: ResumePart["key"], heading: string, group: CareerGroup): ResumePart => ({ key, heading, filled: group.entries.length > 0, group });
  const plain = (key: "summary" | "skills" | "certifications" | "languages" | "achievements" | "interests", heading: string): ResumePart => ({ key, heading, filled: has(resume[key]) });
  const parts: ResumePart[] = [
    { key: "basics", heading: "Basics", filled: basicRows(resume).some(({ value }) => value) },
    plain("summary", "Summary"),
    listed("experience", "Experience", job),
    listed("internships", "Internships", internship),
    listed("projects", "Projects", project),
    listed("education", "Education", study),
    plain("skills", "Skills"),
    plain("certifications", "Certifications"),
    plain("languages", "Languages"),
    plain("achievements", "Achievements"),
    plain("interests", "Interests"),
  ];

  for (const { heading, items } of resume.other_sections ?? []) {
    const own: ResumePart = { key: "other", heading: heading || "Other", filled: true, items: (items ?? []).map(text).filter(Boolean) };
    if (!own.items?.length) continue;
    // A CV that calls its own section "Achievements" is not told it has none.
    const empty = parts.findIndex((part) => !part.filled && part.heading === own.heading && !["basics", "internships"].includes(part.key));
    if (empty < 0) parts.push(own);
    else parts[empty] = own;
  }
  return parts;
}

/** Who they are and how to reach them, the usual ones said even when they are missing. */
export function basicRows(resume: StructuredResume): { label: string; value: string }[] {
  const contacts: Partial<StructuredResume["contacts"]> = resume.contacts ?? {};
  const row = ([label, value]: readonly [string, unknown]) => ({ label, value: text(value) });
  const usual = [
    ["Name", resume.full_name], ["Headline", resume.headline], ["Email", contacts.email], ["Phone", contacts.phone], ["City", resume.location],
    ["LinkedIn", contacts.linkedin], ["GitHub", contacts.github], ["Website", contacts.website],
  ] as const;
  const rest = [
    ["Behance", contacts.behance], ["Instagram", contacts.instagram], ["TikTok", contacts.tiktok], ["Pinterest", contacts.pinterest],
    ["X / Twitter", contacts.x_twitter], ["Medium", contacts.medium], ["DEV Community", contacts.dev_to], ["Stack Overflow", contacts.stack_overflow],
    ...(contacts.others ?? []).map(({ label, url }) => [text(label) || "Link", url] as const),
  ] as const;
  return [...usual.map(row), ...rest.map(row).filter(({ value }) => value)];
}

const ENTRY_LISTS: Record<string, EntryType> = { experience: "job", projects: "project", education: "study" };

/** What a new resume changes on the profile, an entry on its own lines. `otherwise` says anything that is not an entry. */
export function describeChange(key: string, value: unknown, otherwise: (value: unknown) => string): string {
  if (!Object.hasOwn(ENTRY_LISTS, key) || !Array.isArray(value)) return otherwise(value);
  return (value as EntryRow[]).map((row) => {
    const type = key === "experience" ? kindOf(row) : ENTRY_LISTS[key];
    const view = entryView(type, row, { level: "" });
    const [title, detail = "", ...rest] = [
      view.title, view.detail, ...view.lines.map((line) => `• ${line}`),
      ...moreFacts(type, view).map(({ label, value: said }) => `${label}: ${said}`),
    ].filter(Boolean);
    return [[title, detail].filter(Boolean).join(" · "), ...rest].join("\n");
  }).filter(Boolean).join("\n") || "None";
}
