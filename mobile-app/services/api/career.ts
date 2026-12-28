import { apiRequest } from './client';
import { Platform } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import type { UploadedFileMeta } from '@/screens/onboarding/ResumeIntakeScreen';
import { logger } from '@/utils/logger';

export type CareerDetails = Record<string, string | number | string[] | Record<string, string> | null>;
export interface ResumeDraft {
  full_name: string;
  email: string;
  details: CareerDetails;
}

/**
 * Apply non-empty facts read from a resume without erasing useful fields when
 * the parser could not find a value. This mirrors the web career form.
 */
export function mergeResumeDetails(
  current: CareerDetails,
  parsed: CareerDetails,
): CareerDetails {
  return {
    ...current,
    ...Object.fromEntries(
      Object.entries(parsed).filter(
        ([, value]) =>
          value !== '' &&
          value !== null &&
          value !== undefined &&
          (!Array.isArray(value) || value.length > 0),
      ),
    ),
  };
}
async function resumeBody(file: UploadedFileMeta) {
  if (!file.fileUri) {
    logger.error('CareerResume', 'resumeBody called without fileUri', undefined, file);
    throw new Error('Select a resume file.');
  }
  logger.step('CareerResume', `Preparing multipart resumeBody for ${file.fileName || 'resume.pdf'}`, {
    fileUri: file.fileUri,
    fileSize: file.fileSize,
    mimeType: file.mimeType,
  });
  const body = new FormData();
  if (Platform.OS === 'web')
    body.append(
      'file',
      await (await fetch(file.fileUri)).blob(),
      file.fileName,
    );
  else {
    // Expo SDK 54's native fetch path can read File objects directly. Sending
    // the old `{ uri, name, type }` descriptor can produce a multipart part
    // without the selected document bytes on newer Android runtimes, leaving
    // the preview API with nothing useful to extract.
    const selectedFile = new ExpoFile(file.fileUri);
    if (!selectedFile.exists) {
      logger.error('CareerResume', 'Selected resume file does not exist on disk', undefined, {
        fileUri: file.fileUri,
        fileName: file.fileName,
      });
      throw new Error('The selected resume is no longer available.');
    }
    body.append('file', selectedFile, file.fileName || 'resume.pdf');
  }
  return body;
}
export const previewSignupResume = async (file: UploadedFileMeta) =>
  apiRequest<ResumeDraft>('/auth/resume-preview', {
    method: 'POST',
    body: await resumeBody(file),
  });
export const intakeCareerResume = async (file: UploadedFileMeta) =>
  apiRequest<{ resume_version_id: string; resume_name_notice?: string | null }>('/candidate/resume/intake', {
    method: 'POST',
    body: await resumeBody(file),
  });
export interface CareerField {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'number' | 'month' | 'list' | 'select';
  required: boolean;
  rules?: {required_when: string; visible_when: string; education_max_years: number};
  section: 'basic' | 'employment' | 'education' | 'preferences';
  options: { value: string; label: string }[];
}
export interface ResumeImport {
  changes: Record<string, {before: unknown; after: unknown}>;
  readable: boolean;
  revision: string | null;
}

const FACT_TITLE = ["job_title", "qualification", "name", "heading", "label", "field_of_study", "role", "company",
  "institution", "issuer", "proficiency", "employment_type", "location", "grade"];
const FACT_DATES = ["start_date", "issue_date", "end_date", "expiry_date", "is_current"];
const FACT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function factDate(value: unknown): string {
  const [year, month] = String(value || "").split("-");
  return month ? `${FACT_MONTHS[Number(month) - 1]} ${year}` : year;
}

/**
 * A saved detail as a person would say it: "B.Com, Delhi University (2021 to
 * 2024)". The stored names and their order never reach the screen. The same
 * function is on the other client; `career-contract.test.mjs` runs both.
 */
export function describeFact(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.map(describeFact).filter((item) => item !== "None");
    if (value.some((item) => typeof item === "object")) return items.join(" · ") || "None";
    return items.join(items.some((item) => item.length > 30) ? "; " : ", ") || "None";
  }
  if (!value || typeof value !== "object") return String(value || "None");
  const fact = value as Record<string, unknown>;
  const title = FACT_TITLE.map((key) => fact[key]).filter(Boolean).join(", ");
  const from = factDate(fact.start_date || fact.issue_date);
  const to = fact.is_current ? "now" : factDate(fact.end_date || fact.expiry_date);
  const dates = from && to ? ` (${from} to ${to})` : from || to ? ` (${from || to})` : "";
  const rest = Object.entries(fact)
    .filter(([key, item]) => !FACT_TITLE.includes(key) && !FACT_DATES.includes(key) && item && describeFact(item) !== "None")
    .map(([, item]) => (Array.isArray(item) && typeof item[0] === "string" ? item.join("; ") : describeFact(item)))
    .join("; ");
  return [title + dates, rest].filter(Boolean).join(": ").trim() || "None";
}

export interface CareerProfile {
  details_revision?: string;
  resume_name_notice?: string | null;
  external_resume_unchanged?: boolean;
  professional?: import("./resumeBuilder").ResumeBuilderContent | null;
  details: CareerDetails;
  resume_version_id: string | null;
  resume_file_id: string | null;
  resume_filename: string | null;
  completed: boolean;
  updated_at: string | null;
}
export const getCareerFields = async (): Promise<CareerField[]> => {
  const rawFields = await apiRequest<CareerField[]>('/candidate/profile/form');
  const fields = rawFields.map((field) => {
    if (field.key === 'company_name') {
      return { ...field, label: 'Current Company' };
    }
    if (field.key === 'job_title') {
      return { ...field, label: 'Current Job Title' };
    }
    if (field.key === 'gender') {
      return { ...field, required: true };
    }
    return field;
  });
  const workStatus = fields.find((field) => field.key === 'work_status');
  const ordered = fields.filter((field) => field.key !== 'work_status');
  const employmentIndex = ordered.findIndex((field) => field.section === 'employment');
  if (workStatus) {
    ordered.splice(employmentIndex < 0 ? ordered.length : employmentIndex, 0, {
      ...workStatus,
      section: 'employment',
    });
  }
  return ordered;
};
export const getCareerProfile = () =>
  apiRequest<CareerProfile>('/candidate/profile/details');
export const getResumeImport = (id:string) =>
  apiRequest<ResumeImport>(`/candidate/profile/resume/${encodeURIComponent(id)}/changes`);
export const savePrimaryResume = (id: string,revision?:string|null) =>
  apiRequest<CareerProfile>(`/candidate/profile/resume/${encodeURIComponent(id)}/save${revision?"?revision="+encodeURIComponent(revision):""}`, { method: 'POST' });

export const prefillCareerProfile = (id: string) =>
  apiRequest<CareerProfile>(`/candidate/profile/prefill/${id}`, {
    method: 'POST',
  });
/**
 * Normalise and sanitize a city name to conform to backend validation:
 * - Letters, combining marks, spaces and `. ' -` only.
 * - Max 100 characters, at least one letter.
 * - Extracts the city part when strings like "Kanpur, India" or "Gurugram, Haryana" are provided.
 * - Returns "" if the string cannot be cleaned into a valid city.
 */
export function sanitizeCity(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Split on common city/state/country delimiters (comma, slash, pipe, semicolon, paren)
  const firstPart = raw.split(/[,/|;(]/)[0] ?? '';
  // Keep only Unicode letters, Unicode combining marks, whitespace, and . ' -
  const cleaned = firstPart.replace(/[^\p{L}\p{M}\s.'-]/gu, '');
  // Collapse whitespace
  const normalized = cleaned.replace(/\s+/g, ' ').trim();
  // Strip leading and trailing punctuation (dots, hyphens, quotes, spaces)
  const trimmed = normalized.replace(/^[\s.'-]+|[\s.'-]+$/gu, '').trim();
  if (!trimmed || trimmed.length > 100) return '';
  // Must contain at least one letter
  if (!/\p{L}/u.test(trimmed)) return '';
  // Must strictly only contain allowed characters
  if (!/^[\p{L}\p{M}\s.'-]+$/u.test(trimmed)) return '';
  return trimmed;
}

export function cleanCareerDetailsForApi(raw: CareerDetails): CareerDetails {
  const details = { ...raw };
  const cleaned: Record<string, any> = {};

  // 1. Phone: must match international format if present, else empty string
  let phoneStr = typeof details.phone === 'string' ? details.phone.trim().replace(/[\s-]/g, '') : '';
  if (!phoneStr.startsWith('+') && /^\d{10}$/.test(phoneStr)) {
    phoneStr = `+91${phoneStr}`;
  }
  if (phoneStr && !/^\+[1-9]\d{7,14}$/.test(phoneStr)) throw new Error('Enter a valid mobile number with country code.');
  cleaned.phone = phoneStr;

  // 2. Work status
  const ws = String(details.work_status || '').toUpperCase();
  cleaned.work_status = ws === 'FRESHER' || ws === 'EXPERIENCED' ? ws : '';

  // 3. Currently employed
  const ce = String(details.currently_employed || '').toUpperCase();
  cleaned.currently_employed = ce === 'YES' || ce === 'NO' ? ce : '';

  // 4. Experience duration
  if (cleaned.work_status === 'FRESHER') {
    cleaned.experience_years = 0;
    cleaned.experience_months = 0;
    cleaned.currently_employed = 'NO';
  } else {
    const yrs = Math.floor(Number(details.experience_years) || 0);
    const mos = Math.floor(Number(details.experience_months) || 0);
    cleaned.experience_years = Math.max(0, Math.min(60, yrs));
    cleaned.experience_months = Math.max(0, Math.min(11, mos));
  }

  // 5. Employment dates
  const ymRegex = /^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/;
  const startStr = typeof details.employment_start === 'string' ? details.employment_start.trim() : '';
  const endStr = typeof details.employment_end === 'string' ? details.employment_end.trim() : '';
  cleaned.employment_start = ymRegex.test(startStr) ? startStr : '';
  cleaned.employment_end = ymRegex.test(endStr) ? endStr : '';

  if (cleaned.currently_employed === 'YES') {
    cleaned.employment_end = '';
  } else if (cleaned.work_status === 'FRESHER') {
    cleaned.company_name = '';
    cleaned.job_title = '';
    cleaned.employment_start = '';
    cleaned.employment_end = '';
    cleaned.annual_salary = null;
    cleaned.notice_period = '';
    cleaned.job_role = '';
  }

  if (cleaned.employment_start && cleaned.employment_end && cleaned.employment_end <= cleaned.employment_start) {
    cleaned.employment_end = '';
  }

  // 6. Education years
  const startYearNum = Number(details.starting_year);
  cleaned.starting_year =
    Number.isInteger(startYearNum) && startYearNum >= 1950 && startYearNum <= 2100
      ? startYearNum
      : null;

  const passingYearNum = Number(details.passing_year);
  cleaned.passing_year =
    Number.isInteger(passingYearNum) && passingYearNum >= 1950 && passingYearNum <= 2100
      ? passingYearNum
      : null;

  if (cleaned.starting_year && cleaned.passing_year && cleaned.passing_year < cleaned.starting_year) {
    cleaned.passing_year = null;
  }

  // 7. Salaries
  const rawAnnual = details.annual_salary;
  if (rawAnnual !== null && rawAnnual !== undefined && rawAnnual !== '') {
    const annualSalaryNum = Number(rawAnnual);
    cleaned.annual_salary =
      Number.isInteger(annualSalaryNum) && annualSalaryNum >= 0 && annualSalaryNum <= 1_000_000_000
        ? annualSalaryNum
        : null;
  } else {
    cleaned.annual_salary = null;
  }

  const rawPref = details.preferred_salary;
  if (rawPref !== null && rawPref !== undefined && rawPref !== '') {
    const prefSalaryNum = Number(rawPref);
    cleaned.preferred_salary =
      Number.isInteger(prefSalaryNum) && prefSalaryNum >= 0 && prefSalaryNum <= 1_000_000_000
        ? prefSalaryNum
        : null;
  } else {
    cleaned.preferred_salary = null;
  }

  // A server from before 2026-12-26 does not know this answer and refuses it.
  if ('team_size_managed' in details) {
    const team = details.team_size_managed;
    cleaned.team_size_managed =
      typeof team === 'number' && Number.isInteger(team) && team >= 0 && team <= 100_000 ? team : null;
  }

  // 8. Notice period
  const np = String(details.notice_period || '');
  const validNp = [
    '',
    'IMMEDIATE',
    '15_DAYS',
    '30_DAYS',
    '60_DAYS',
    '90_DAYS',
    'MORE_THAN_90_DAYS',
    'NOT_WORKING',
  ];
  cleaned.notice_period = cleaned.currently_employed === 'NO' ? 'IMMEDIATE' : validNp.includes(np) ? np : '';
  cleaned.annual_salary_currency = details.annual_salary_currency === 'USD' ? 'USD' : 'INR';
  cleaned.preferred_salary_currency = details.preferred_salary_currency === 'USD' ? 'USD' : 'INR';

  // 9. Course type
  const ct = String(details.course_type || '');
  const validCt = ['', 'FULL_TIME', 'PART_TIME', 'DISTANCE', 'ONLINE'];
  cleaned.course_type = validCt.includes(ct) ? ct : '';

  // 10. Gender
  const g = String(details.gender || '');
  const validG = ['', 'FEMALE', 'MALE', 'NON_BINARY', 'SELF_DESCRIBE', 'PREFER_NOT_TO_SAY'];
  cleaned.gender = validG.includes(g) ? g : '';

  // 11. Key skills (max 100, each 1-80 chars)
  const skillsList = Array.isArray(details.key_skills) ? details.key_skills : [];
  cleaned.key_skills = skillsList
    .map((s) => (typeof s === 'string' ? s.trim().slice(0, 80) : ''))
    .filter((s) => s.length > 0)
    .slice(0, 100);

  // 12. Preferred locations (max 5, each 1-100 chars)
  const locsList = Array.isArray(details.preferred_locations) ? details.preferred_locations : [];
  cleaned.preferred_locations = locsList
    .map((l) => (typeof l === 'string' ? l.trim().slice(0, 100) : ''))
    .filter((l) => l.length > 0)
    .slice(0, 5);

  details.specialization = String(details.specialization || details.specialization_name || "").trim();

  // 13. Current city: must strictly follow backend city rules (letters, spaces, . ' -)
  // A phone keyboard's curly apostrophe is the same city (BP-19).
  const city = String(details.current_city || '').replace(/[‘’ʼ]/g, "'").trim().replace(/\s+/g, ' ');
  if (city && (city.length > 100 || !/\p{L}/u.test(city) || !/^[\p{L}\p{M} .'-]+$/u.test(city))) throw new Error('Enter your city name using letters, spaces, dots, apostrophes, or hyphens.');
  cleaned.current_city = city;

  // 14. Text fields (max 300 chars)
  const textFields = [
    'company_name',
    'job_title',
    'industry',
    'department',
    'role_category',
    'job_role',
    'highest_qualification',
    'course',
    'specialization',
    'institution',
    'headline',
  ];
  for (const field of textFields) {
    if (cleaned[field] === undefined) {
      const val = details[field];
      cleaned[field] = typeof val === 'string' ? val.trim().slice(0, 300) : '';
    }
  }

  for (const key of ['industry', 'department', 'role_category', 'job_role', 'highest_qualification', 'course', 'specialization']) {
    cleaned[key + '_id'] = typeof details[key + '_id'] === 'string' ? details[key + '_id'] : null;
  }
  cleaned.education_others = details.education_others && typeof details.education_others === "object" && !Array.isArray(details.education_others) ? {...details.education_others} : {};
  cleaned.taxonomy_others = details.taxonomy_others && typeof details.taxonomy_others === 'object' && !Array.isArray(details.taxonomy_others) ? details.taxonomy_others : {};
  return cleaned as CareerDetails;
}

// A successful save should bypass the jobs tab's short refresh throttle.
let matchingRevision = 0;
export const getMatchingRevision = () => matchingRevision;
function markMatchingChanged<T>(response: T): T {
  matchingRevision += 1;
  return response;
}

export const saveCareerProfile = (
  details: CareerDetails,
  resume_version_id: string | null,
  complete: boolean,
  resume_filename?: string,
  expected_details_revision?: string,
) => {
  const cleanedDetails = cleanCareerDetailsForApi(details);
  const validUuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const versionId =
    resume_version_id && validUuidRegex.test(resume_version_id)
      ? resume_version_id
      : null;

  return apiRequest<CareerProfile>('/candidate/profile/details', {
    method: 'PUT',
    body: {
      expected_details_revision,
      details: cleanedDetails,
      resume_version_id: versionId,
      complete,
      resume_filename: resume_filename
        ? String(resume_filename).slice(0, 255)
        : null,
    },
  }).then(markMatchingChanged);
};
export const getResumePreview = (id: string) =>
  apiRequest<{ pages: string[]; text: string; truncated: boolean }>(
    `/candidate/resume/versions/${id}/preview`,
  );

const inactiveEmploymentFields = [
  'company_name',
  'job_title',
  'employment_start',
  'employment_end',
  'annual_salary',
  'notice_period',
  'job_role',
];


export function careerDetailsForSave(details: CareerDetails): CareerDetails {
  const result = { ...details };
  result.specialization = result.specialization || result.specialization_name || "";
  delete result.specialization_name;
  if (details.work_status === 'FRESHER') {
    result.currently_employed = 'NO';
    result.experience_years = 0;
    result.experience_months = 0;
  }
  if (details.work_status === 'FRESHER') {
    for (const key of inactiveEmploymentFields) delete result[key];
  } else if (details.currently_employed === 'YES') {
    delete result.employment_end;
  }
  if (result.currently_employed === "NO" || result.work_status === "FRESHER") result.notice_period = "IMMEDIATE";
  result.annual_salary_currency ??= "INR";
  result.preferred_salary_currency ??= "INR";
  return result;
}

/** Mirrors the server's completion gate after mobile sanitisation. */
export function missingRequiredCareerFields(details: CareerDetails): string[] {
  const clean = cleanCareerDetailsForApi(details);
  const required = [
    'phone', 'work_status', 'current_city', 'highest_qualification',
    'course', 'course_type', 'institution', 'starting_year', 'passing_year',
    'gender',
  ];
  if (clean.work_status === 'EXPERIENCED') {
    required.push('currently_employed');
    required.push('company_name', 'job_title', 'employment_start');
    if (clean.currently_employed === 'NO') required.push('employment_end');
    else required.push('notice_period');
  }
  const missing = required.filter((key) => !clean[key]);
  if (clean.work_status === 'EXPERIENCED' && clean.annual_salary == null) missing.push('annual_salary');
  if (clean.work_status === 'EXPERIENCED' &&
    !clean.experience_years && !clean.experience_months) {
    missing.push('experience_years');
  }
  return missing;
}

function matchesRule(condition: string, details: CareerDetails): boolean {
  return condition === "ALWAYS" || (condition === "EMPLOYMENT_CHOSEN" && ["YES", "NO"].includes(String(details.currently_employed))) || (condition === "EMPLOYED" && details.currently_employed === "YES") ||
    (condition === "EXPERIENCED" && (details.work_status === "EXPERIENCED" || details.currently_employed === "YES")) ||
    (condition === "PREVIOUS" && details.work_status === "EXPERIENCED" && details.currently_employed === "NO");
}

export function fieldRequired(field: CareerField, details: CareerDetails) {
  if (field.rules) return matchesRule(field.rules.required_when, details);
  if (field.key === "preferred_salary") return false;
  if (field.key.endsWith('_salary_currency')) return true;
  if (field.key === 'annual_salary') return details.work_status === 'EXPERIENCED' || details.currently_employed === 'YES';
  if (field.key === 'key_skills') return false;
  if (field.key === 'notice_period') return details.currently_employed === 'YES';
  if (field.required || field.key === 'gender') return true;
  if (details.work_status !== 'EXPERIENCED') return false;
  return ['currently_employed', 'company_name', 'job_title', 'employment_start'].includes(field.key) ||
    (field.key === 'employment_end' && details.currently_employed === 'NO');
}
/** Asked in the profile, whoever they are, and never at sign-up. */
export const askedInProfileOnly = (field: CareerField) => field.rules?.visible_when === 'PROFILE';
export function fieldVisible(field: CareerField, details: CareerDetails) {
  if (field.key === "notice_period" && details.currently_employed === "NO") return true;
  if (field.key === "specialization_name") return false;
  if (field.rules) return matchesRule(field.rules.visible_when, details);
  if (field.key === 'key_skills') return false;
  if (field.key === 'currently_employed') return true;
  if (field.key === 'employment_end') return details.work_status === 'EXPERIENCED' && details.currently_employed === 'NO';
  if (field.key === 'notice_period') return details.currently_employed === 'YES';
  const history = ['experience_years', 'experience_months', 'company_name', 'job_title', 'employment_start',
    'annual_salary', 'annual_salary_currency', 'industry', 'department', 'role_category', 'job_role'];
  return !history.includes(field.key) || details.work_status === 'EXPERIENCED' || details.currently_employed === 'YES';
}

// ─── Job preferences (2026-11-23) ─────────────────────────────
// The profile's Preferences tab. The job engine ranks "Jobs that fit your
// profile" by these; every answer is optional.
export type WorkModePreference = "FIELD" | 'ONSITE' | 'HYBRID' | 'REMOTE';
export type JobTypePreference = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'FREELANCE' | "APPRENTICESHIP";

export interface JobPreferences {
  preferred_roles: string[];
  preferred_industries: string[];
  work_modes: WorkModePreference[];
  job_types: JobTypePreference[];
  open_to_relocation: boolean;
  relocation: string;
  shifts: string[];
  travel: string;
  commute_origin?: [number,number]|null;
  available_from: string | null;
  preferred_locations: string[];
  preferred_salary: number | null;
  preferred_salary_currency: 'INR' | 'USD';
}

export interface JobPreferencesResponse extends JobPreferences {
  notice_period: string;
  /** False until onboarding is finished; saving then answers 409. */
  profile_completed: boolean;
  updated_at: string | null;
}

export interface PreferenceOption { value: string; label: string }

export interface JobPreferenceOptions {
  work_modes: PreferenceOption[];
  job_types: PreferenceOption[];
  industries: PreferenceOption[];
  roles: PreferenceOption[];
  salary_currencies: PreferenceOption[];
}

export const getJobPreferences = () =>
  apiRequest<JobPreferencesResponse>('/candidate/profile/preferences');

export const getJobPreferenceOptions = () =>
  apiRequest<JobPreferenceOptions>('/candidate/profile/preferences/options');

export const saveJobPreferences = (preferences: JobPreferences) =>
  apiRequest<JobPreferencesResponse>('/candidate/profile/preferences', {
    method: 'PUT',
    body: preferences,
  }).then(markMatchingChanged);
