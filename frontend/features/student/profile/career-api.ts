import type { StructuredResume } from "@/components/resume/structured-resume";
import type { CareerRecords } from "@/lib/career/careerRecords";
import { baseApi } from "@/store/api/base-api";

export type CareerDetails = Record<string, string | number | string[] | Record<string, string> | null>;
export interface CareerField {
  key: string;
  label: string;
  type: "text" | "tel" | "number" | "month" | "list" | "select";
  required: boolean;
  rules?: {required_when: string; visible_when: string; education_max_years: number};
  section: "basic" | "employment" | "education" | "preferences";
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
  professional?: StructuredResume | null;
  details: CareerDetails;
  resume_version_id: string | null;
  resume_file_id: string | null;
  resume_filename: string | null;
  completed: boolean;
  updated_at: string | null;
}
/** Every job, internship, project and study of the student: one read, one save (`docs/backend-guide/05` §10b). */
export interface CareerListsBody extends Pick<StructuredResume, "experience" | "projects" | "education"> {
  records: CareerRecords;
  team_size_managed: number | null;
  /** Each absent from a server that does not take it here yet. Never send one it did not send: it would be refused. */
  certifications?: StructuredResume["certifications"];
  languages?: StructuredResume["languages"];
  achievements?: string[];
  interests?: string[];
  other_sections?: StructuredResume["other_sections"];
}
export interface CareerLists extends CareerListsBody {
  /** The level of each qualification, in words. */
  study_levels: string[];
  revision: string;
  /** What a changed list does: nothing is published yet, ours is made again, or they are asked about their own file or text. */
  resume: "NONE" | "BUILT" | "FILE" | "TEXT";
}
export interface SaveCareerListsRequest extends CareerListsBody {
  expected_revision: string;
  no_job_yet?: boolean;
  /** The answer to 409 `resume_choice_needed`: make our own resume, or keep the one they gave us. */
  resume_choice?: "NEW" | "KEEP";
}
export interface ResumeDraft {
  full_name: string;
  email: string;
  details: CareerDetails;
}
/** What reads the same answers as the profile, and is out of date once it is saved. */
const CHANGED_WITH_THE_PROFILE = [
  { type: "Job", id: "STUDENT_LIST" },
  { type: "Student", id: "RESUME_VERSIONS" },
  { type: "Student", id: "BUILDER_DRAFT" },
  { type: "Student", id: "RESUME_FILES" },
  { type: "Student", id: "CAREER" },
  { type: "Student", id: "PROFILE" },
  { type: "Student", id: "ONBOARDING" },
] as const;

export const careerApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    previewSignupResume: builder.mutation<ResumeDraft, File>({
      query: (file) => {
        const body = new FormData();
        body.append("file", file);
        return { url: "/auth/resume-preview", method: "POST", body };
      },
    }),
    intakeCareerResume: builder.mutation<{ resume_version_id: string; resume_name_notice?: string | null }, File>({
      query: (file) => {
        const body = new FormData();
        body.append("file", file);
        return { url: "/candidate/resume/intake", method: "POST", body };
      },
      invalidatesTags: [{ type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "ONBOARDING" }],
    }),
    getCareerIdentity: builder.query<
      { email: string | null; full_name: string | null },
      void
    >({ query: () => "/auth/me" }),
    getCareerFields: builder.query<CareerField[], void>({
      query: () => "/candidate/profile/form",
      transformResponse: (fields: CareerField[]) => {
        const workStatus = fields.find((field) => field.key === "work_status");
        const ordered = fields.filter((field) => field.key !== "work_status");
        const employmentIndex = ordered.findIndex((field) => field.section === "employment");
        if (workStatus)
          ordered.splice(employmentIndex < 0 ? ordered.length : employmentIndex, 0, {
            ...workStatus,
            section: "employment",
          });
        return ordered;
      },
    }),
    getCareerProfile: builder.query<CareerProfile, void>({
      query: () => "/candidate/profile/details",
      providesTags: [{ type: "Student", id: "CAREER" }],
    }),
    /** Null on a server from before this route. Asked again on every visit, because the resume builder changes it too. */
    getCareerLists: builder.query<CareerLists | null, void>({
      queryFn: async (_nothing, _api, _extra, baseQuery) => {
        const { data, error } = await baseQuery("/candidate/profile/career");
        if (error) return error.status === 404 ? { data: null } : { error };
        const lists = data as CareerLists | null;
        return { data: Array.isArray(lists?.experience) ? lists : null };
      },
      keepUnusedDataFor: 0,
      providesTags: [{ type: "Student", id: "CAREER_LISTS" }],
    }),
    saveCareerLists: builder.mutation<CareerLists & { profile: CareerProfile }, SaveCareerListsRequest>({
      query: (body) => ({ url: "/candidate/profile/career", method: "PUT", body }),
      // A refusal ("which resume should change?") leaves them on the form with what they typed.
      invalidatesTags: (_saved, error) => error ? [] : [{ type: "Student", id: "CAREER_LISTS" }, ...CHANGED_WITH_THE_PROFILE],
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        try {
          const { profile } = (await queryFulfilled).data;
          dispatch(careerApi.util.upsertQueryEntries([{ endpointName: "getCareerProfile", arg: undefined, value: profile }]));
        } catch { /* The form shows why. */ }
      },
    }),
    getResumeImport: builder.query<ResumeImport,string>({
      query: id=>`/candidate/profile/resume/${id}/changes`,
      keepUnusedDataFor:0,
    }),
    savePrimaryResume: builder.mutation<CareerProfile, string | {id:string;revision:string|null}>({
      query: input => ({
        url: `/candidate/profile/resume/${typeof input==="string"?input:input.id}/save`,
        params:typeof input==="string" || !input.revision ? undefined : {revision:input.revision},
        method:"POST"
      }),
      invalidatesTags: [{type:"Student",id:"CAREER"}, {type:"Student",id:"PROFILE"}, {type:"Student",id:"RESUME_VERSIONS"},{type:"Student",id:"BUILDER_DRAFT"},{type:"Student",id:"RESUME_FILES"},{type:"Student",id:"CAREER_LISTS"},{type:"Student",id:"ONBOARDING"}],
    }),
    prefillCareerProfile: builder.mutation<CareerProfile, string>({
      query: (id) => ({
        url: `/candidate/profile/prefill/${id}`,
        method: "POST",
      }),
      invalidatesTags: [{ type: "Student", id: "CAREER" }, { type: "Student", id: "CAREER_LISTS" }, { type: "Student", id: "ONBOARDING" }],
    }),
    saveCareerProfile: builder.mutation<
      CareerProfile,
      {
        expected_details_revision?: string;
        details: CareerDetails;
        resume_version_id?: string | null;
        resume_filename?: string;
        complete: boolean;
      }
    >({
      query: (body) => ({
        url: "/candidate/profile/details",
        method: "PUT",
        body,
      }),
      invalidatesTags: [{ type: "Student", id: "CAREER_LISTS" }, ...CHANGED_WITH_THE_PROFILE],
    }),
    // The profile's Preferences tab (2026-11-23). Saving also refreshes the
    // profile and the "fits your profile" jobs, which read the same data.
    getJobPreferences: builder.query<JobPreferencesResponse, void>({
      query: () => "/candidate/profile/preferences",
      providesTags: [{ type: "Student", id: "PREFERENCES" }, {type:"Student",id:"CAREER"}],
    }),
    getJobPreferenceOptions: builder.query<JobPreferenceOptions, void>({
      query: () => "/candidate/profile/preferences/options",
      keepUnusedDataFor: 600,
    }),
    saveJobPreferences: builder.mutation<JobPreferencesResponse, JobPreferences>({
      query: (body) => ({ url: "/candidate/profile/preferences", method: "PUT", body }),
      invalidatesTags: [
        { type: "Student", id: "PREFERENCES" },
        { type: "Job", id: "STUDENT_LIST" },
        { type: "Student", id: "CAREER" },
        { type: "Student", id: "ONBOARDING" },
      ],
    }),
    getProfileResumeDocument: builder.query<{ url: string | null }, string>({
      query: (id) => `/candidate/resume/versions/${id}/document`,
      keepUnusedDataFor: 0,
    }),
  }),
});
export const {
  usePreviewSignupResumeMutation,
  useIntakeCareerResumeMutation,
  useGetCareerIdentityQuery,
  useGetCareerFieldsQuery,
  useGetCareerProfileQuery,
  useLazyGetCareerProfileQuery,
  useGetCareerListsQuery,
  useSaveCareerListsMutation,
  useGetResumeImportQuery,
  useSavePrimaryResumeMutation,
  usePrefillCareerProfileMutation,
  useSaveCareerProfileMutation,
  useLazyGetProfileResumeDocumentQuery,
  useGetJobPreferencesQuery,
  useGetJobPreferenceOptionsQuery,
  useSaveJobPreferencesMutation,
} = careerApi;

export type WorkModePreference = "FIELD" | "ONSITE" | "HYBRID" | "REMOTE";
export type JobTypePreference = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERNSHIP" | "FREELANCE" | "APPRENTICESHIP";

/** What the job engine ranks by, beyond the profile itself. */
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
  preferred_salary_currency: "INR" | "USD";
}

export interface JobPreferencesResponse extends JobPreferences {
  notice_period: string;
  profile_completed: boolean;
  updated_at: string | null;
}

export interface PreferenceOption {
  value: string;
  label: string;
}

export interface JobPreferenceOptions {
  work_modes: PreferenceOption[];
  job_types: PreferenceOption[];
  industries: PreferenceOption[];
  roles: PreferenceOption[];
  salary_currencies: PreferenceOption[];
}

const inactiveEmploymentFields = [
  "company_name",
  "job_title",
  "employment_start",
  "employment_end",
  "annual_salary",
  "notice_period",
  "job_role",
];


export function careerDetailsForSave(details: CareerDetails): CareerDetails {
  const result = { ...details };
  result.specialization = result.specialization || result.specialization_name || "";
  delete result.specialization_name;
  if (result.work_status === "FRESHER") {
    result.currently_employed = "NO";
    result.experience_years = 0;
    result.experience_months = 0;
  }
  if (result.work_status === "FRESHER") {
    for (const key of inactiveEmploymentFields) delete result[key];
  } else if (result.currently_employed === "YES") {
    delete result.employment_end;
  }
  if (result.currently_employed === "NO" || result.work_status === "FRESHER") result.notice_period = "IMMEDIATE";
  result.annual_salary_currency ??= "INR";
  result.preferred_salary_currency ??= "INR";
  return result;
}

function matchesRule(condition: string, details: CareerDetails): boolean {
  return condition === "ALWAYS" || (condition === "EMPLOYMENT_CHOSEN" && ["YES", "NO"].includes(String(details.currently_employed))) || (condition === "EMPLOYED" && details.currently_employed === "YES") ||
    (condition === "EXPERIENCED" && (details.work_status === "EXPERIENCED" || details.currently_employed === "YES")) ||
    (condition === "PREVIOUS" && details.work_status === "EXPERIENCED" && details.currently_employed === "NO");
}

export function careerFieldRequired(field: CareerField, details: CareerDetails) {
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
export const askedInProfileOnly = (field: CareerField) => field.rules?.visible_when === "PROFILE";
export function visibleCareerField(field: CareerField, details: CareerDetails) {
  if (field.key === "notice_period" && details.currently_employed === "NO") return true;
  if (field.key === "specialization_name") return false;
  if (field.rules) return matchesRule(field.rules.visible_when, details);
  if (field.key === 'key_skills') return false;
  if (field.key === 'currently_employed') return true;
  if (field.key === 'employment_end') return details.work_status === 'EXPERIENCED' && details.currently_employed === 'NO';
  if (field.key === 'notice_period') return details.currently_employed === 'YES';
  const history = ['experience_years','experience_months','company_name','job_title','employment_start',
    'annual_salary','annual_salary_currency','industry','department','role_category','job_role'];
  return !history.includes(field.key) || details.work_status === 'EXPERIENCED' || details.currently_employed === 'YES';
}
