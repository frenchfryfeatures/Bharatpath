/**
 * How much of a profile is filled in, and what is not. The server counts the
 * same way for Home (`candidate/career.py`, `progress`), and shared cases hold
 * the two equal: `backend/tests/fixtures/profile_progress.json`.
 */
import { fieldRequired, type CareerDetails, type CareerField } from '@/services/api/career';
import { educationKeys, educationOthers } from '@/services/api/educationState';

export function requires(field: CareerField, details: CareerDetails): boolean {
  if (field.key === 'experience_years') return details.work_status === 'EXPERIENCED';
  // Under a course that is not in our list, they type the rest themselves.
  const place = (educationKeys as readonly string[]).indexOf(field.key);
  const others = educationOthers(details);
  return fieldRequired(field, details) || educationKeys.slice(0, place + 1).some((key) => key in others);
}

export function lacks(field: CareerField, details: CareerDetails): boolean {
  if (!requires(field, details)) return false;
  if (field.key === 'experience_years') return !Number(details.experience_years) && !Number(details.experience_months);
  const value = details[field.key];
  if (field.key === 'annual_salary') return value == null || value === '';
  return !value || (Array.isArray(value) ? !value.length : !String(value).trim());
}

export function profileProgress(fields: CareerField[], details: CareerDetails, name: string) {
  const missing = [...(name.trim() ? [] : ['full_name']), ...fields.filter((field) => lacks(field, details)).map((field) => field.key)];
  const total = 1 + fields.filter((field) => requires(field, details)).length;
  return { missing, percent: Math.floor((100 * (total - missing.length)) / total) };
}
