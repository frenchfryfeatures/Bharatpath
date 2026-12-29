/**
 * How much of a profile is filled in, and what is not. The server counts the
 * same way for Home (`candidate/career.py`, `progress`), and shared cases hold
 * them equal: `backend/tests/fixtures/profile_progress.json`.
 */
import { careerFieldRequired, type CareerDetails, type CareerField } from "@/features/student/profile/career-api";
import { educationKeys, educationOthers } from "@/features/student/profile/education-state";
import { profileFieldLabel } from "@/features/student/salary";

export function requires(field: CareerField, details: CareerDetails): boolean {
  if (field.key === "experience_years") return details.work_status === "EXPERIENCED";
  // Under a course that is not in our list, they type the rest themselves.
  const place = (educationKeys as readonly string[]).indexOf(field.key);
  const others = educationOthers(details);
  return careerFieldRequired(field, details) || educationKeys.slice(0, place + 1).some((key) => key in others);
}

export function lacks(field: CareerField, details: CareerDetails): boolean {
  if (!requires(field, details)) return false;
  if (field.key === "experience_years") return !Number(details.experience_years) && !Number(details.experience_months);
  const value = details[field.key];
  if (field.key === "annual_salary") return value == null || value === "";
  return !value || (Array.isArray(value) ? !value.length : !String(value).trim());
}

/** `missing` names each box as the profile's own form does, in the order of the form. */
export function profileProgress(fields: CareerField[], details: CareerDetails, name: string): { missing: { key: string; label: string }[]; percent: number } {
  const missing = fields.filter((field) => lacks(field, details)).map(({ key, label }) => ({
    key,
    label: key === "experience_years" ? "Total work experience" : profileFieldLabel(key, label, details),
  }));
  if (!name.trim()) missing.unshift({ key: "full_name", label: "Full name" });
  const total = 1 + fields.filter((field) => requires(field, details)).length;
  return { missing, percent: Math.floor((100 * (total - missing.length)) / total) };
}
