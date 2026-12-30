/** What Profile details says about each answer, and which part of the page it belongs to. */
import { formatSalaryDisplay } from "@/lib/career/salaryInput";
import { lacks, requires } from "@/lib/career/profile-progress";
import { isProfileSalary, profileFieldLabel } from "../salary";
import { askedInProfileOnly, visibleCareerField, type CareerDetails, type CareerField, type CareerLists } from "./career-api";
import { profileValueText } from "./profile-display";

export interface DetailRow { key: string; label: string; value: string | null; required: boolean; needed: boolean }

export type ProfileTab = "basic" | "employment" | "education" | "preferences" | "more";
export const PROFILE_TABS: readonly { key: ProfileTab; title: string; tab: string }[] = [
  { key: "basic", title: "Basic details", tab: "Basic" },
  { key: "employment", title: "Employment details", tab: "Work" },
  { key: "education", title: "Education details", tab: "Education" },
  { key: "preferences", title: "About you", tab: "About you" },
  /** Kept with the jobs and studies: only where the server takes them there. */
  { key: "more", title: "More", tab: "More" },
];

/** Where an answer is changed. Skills are about all their work, so they stand beside it only where a job has no entry of its own. */
export function tabOf(fields: readonly CareerField[], key: string, listed: boolean): ProfileTab | null {
  if (key === "full_name") return "basic";
  const section = fields.find((field) => field.key === key)?.section;
  return section && listed && key === "key_skills" ? "preferences" : section ?? null;
}

/** The answers of one part of the page that apply to them, the needed ones of "About you" first. */
export function fieldsOf(tab: ProfileTab, fields: readonly CareerField[], details: CareerDetails, listed: boolean): CareerField[] {
  const shown = fields.filter((field) => tabOf(fields, field.key, listed) === tab &&
    (visibleCareerField(field, details) || field.key === "key_skills" || askedInProfileOnly(field)));
  return tab === "preferences" ? shown.sort((one, other) => Number(requires(other, details)) - Number(requires(one, details))) : shown;
}

/** As the entries call it, whose boxes these answers open. */
export const labelOf = ({ key, label }: CareerField, details: CareerDetails) =>
  key === "experience_years" ? "Total work experience" : key === "passing_year" ? label : profileFieldLabel(key, label, details);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plural = (count: number, word: string) => (count ? `${count} ${word}${count === 1 ? "" : "s"}` : "");

/** Null where they have not answered: "N/A" would look like an answer. */
export function shownValue(field: CareerField, details: CareerDetails): string | null {
  const value = details[field.key];
  if (field.key === "experience_years") return [plural(Number(value), "year"), plural(Number(details.experience_months), "month")].filter(Boolean).join(" ") || null;
  if (isProfileSalary(field.key)) return typeof value === "number" ? formatSalaryDisplay(value, details[`${field.key}_currency`]) : null;
  const text = profileValueText(value, field.options);
  if (text === "N/A") return null;
  const [year, month] = field.type === "month" ? text.split("-") : [];
  return month ? `${MONTHS[Number(month) - 1]} ${year}` : text;
}

export function rowsOf(tab: ProfileTab, { fields, details, name, email, listed }: {
  fields: readonly CareerField[]; details: CareerDetails; name: string; email: string; listed: boolean;
}): DetailRow[] {
  const rows = fieldsOf(tab, fields, details, listed)
    // Said together with the years, and with the amount.
    .filter(({ key }) => key !== "experience_months" && !key.endsWith("_salary_currency"))
    .map((field) => ({ key: field.key, label: labelOf(field, details), value: shownValue(field, details), required: requires(field, details), needed: lacks(field, details) }));
  if (tab !== "basic") return rows;
  return [
    { key: "full_name", label: "Full name", value: name.trim() || null, required: true, needed: !name.trim() },
    ...(email ? [{ key: "email", label: "Email", value: email, required: false, needed: false }] : []),
    ...rows,
  ];
}

/** What is said of their work or studies as a whole, and what the latest job or the highest study still needs. */
export const aboutAll = (rows: DetailRow[]) =>
  rows.filter((row) => row.needed || (row.value && (row.key === "experience_years" || row.key === "team_size_managed")));

/** One line for each part of the resume builder's "More". A key is the part it opens. */
export function moreRows({ certifications, languages, achievements, interests, other_sections }: CareerLists): DetailRow[] {
  const row = (key: string, label: string, said: (string | null | undefined)[]): DetailRow =>
    ({ key, label, value: said.map((each) => each?.trim()).filter(Boolean).join(", ") || null, required: false, needed: false });
  return [
    row("certifications", "Certifications", (certifications ?? []).map((each) => each.name)),
    row("languages", "Languages", (languages ?? []).map((each) => each.name && (each.proficiency ? `${each.name} (${each.proficiency})` : each.name))),
    row("achievements", "Achievements", achievements ?? []),
    row("interests", "Interests", interests ?? []),
    ...(other_sections?.length
      ? other_sections.map((each) => row("other_sections", each.heading?.trim() || "Additional information", each.items ?? []))
      : [row("other_sections", "Additional information", [])]),
  ];
}
