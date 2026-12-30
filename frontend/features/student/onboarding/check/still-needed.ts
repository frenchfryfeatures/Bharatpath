import type { MissingField } from "@/store/student/onboarding.api";

export type Part = "about" | "jobs" | "internships" | "projects" | "education" | "skills" | "certifications" | "languages" | "more";

/** The section that holds each answer the profile still lacks. The app has the same (`CheckDetailsScreen.tsx`). */
const HOLDS: Record<string, Part> = {
  company_name: "jobs", job_title: "jobs", employment_start: "jobs", employment_end: "jobs", currently_employed: "jobs", experience_years: "jobs",
  annual_salary: "jobs", annual_salary_currency: "jobs", notice_period: "jobs", industry: "jobs", department: "jobs", role_category: "jobs", job_role: "jobs",
  highest_qualification: "education", course: "education", specialization: "education", course_type: "education", institution: "education", starting_year: "education", passing_year: "education",
};

/** A salary or a course type has its box with its own job or course. The rest is asked at the end of the page. */
export function sortMissing(missing: MissingField[]): { inPart: (part: Part) => string; atEnd: Set<string> } {
  const inSections = missing.filter(({ key, held_by }) => key in HOLDS || (held_by === "RESUME" && key !== "full_name"));
  return {
    inPart: (part) => inSections.filter(({ key }) => (HOLDS[key] ?? "about") === part).map(({ label }) => label).join(", "),
    atEnd: new Set(missing.filter((field) => field.held_by === "DETAILS" && !inSections.includes(field)).map(({ key }) => key)),
  };
}
