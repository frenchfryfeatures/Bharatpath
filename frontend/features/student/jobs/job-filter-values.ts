/** What the job list can be filtered by. The same choices as the app's JobFiltersSheet.tsx. */

/** Cities and skills are comma-separated, as the server takes them. */
export interface JobFilterValues {
  verifiedOnly: boolean;
  qualifiedOnly: boolean;
  workMode: string | null;
  location: string;
  skill: string;
  minSalaryMinor: number | null;
}

/** The same choices while they are being made. */
export interface JobFilterDraft extends Omit<JobFilterValues, "location" | "skill"> {
  cities: string[];
  skills: string[];
}

export const NO_JOB_FILTERS: JobFilterValues = {
  verifiedOnly: false, qualifiedOnly: false, workMode: null, location: "", skill: "", minSalaryMinor: null,
};

export const MAX_CITIES = 5;
/** The longest list of skills the server reads in one search. */
export const MAX_SKILLS_LENGTH = 300;

export const WORK_MODES = [
  { label: "Onsite", value: "ONSITE" },
  { label: "Field job", value: "FIELD" },
  { label: "Hybrid", value: "HYBRID" },
  { label: "Remote", value: "REMOTE" },
];

/** Pay for a month in paise, as the server compares it. */
export const SALARIES = [
  { label: "₹10k", value: 1_000_000 },
  { label: "₹15k", value: 1_500_000 },
  { label: "₹20k", value: 2_000_000 },
  { label: "₹25k+", value: 2_500_000 },
];

const toList = (value: string) => value.split(",").map((part) => part.trim()).filter(Boolean);
export const has = (list: string[], item: string) => list.some((entry) => entry.toLowerCase() === item.toLowerCase());
export const without = (list: string[], item: string) => list.filter((entry) => entry.toLowerCase() !== item.toLowerCase());

/** The skills with one more, or null when they are more than one search can carry. */
export function withSkill(skills: string[], typed: string): string[] | null {
  const skill = typed.trim();
  if (!skill || has(skills, skill)) return skills;
  const next = [...skills, skill];
  return next.join(", ").length > MAX_SKILLS_LENGTH ? null : next;
}

export const toDraft = ({ location, skill, ...rest }: JobFilterValues): JobFilterDraft => ({ ...rest, cities: toList(location), skills: toList(skill) });
export const toValues = ({ cities, skills, ...rest }: JobFilterDraft): JobFilterValues => ({ ...rest, location: cities.join(", "), skill: skills.join(", ") });

export const sameFilters = (a: JobFilterValues, b: JobFilterValues) =>
  (Object.keys(NO_JOB_FILTERS) as (keyof JobFilterValues)[]).every((key) => a[key] === b[key]);
