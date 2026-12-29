import type { ThunkDispatch, UnknownAction } from "@reduxjs/toolkit";

import { baseApi } from "@/store/api/base-api";
import type { StructuredResume } from "@/components/resume/structured-resume";
import type { CareerRecords } from "@/lib/career/careerRecords";

/*
 * The resume builder - `/candidate/resume-builder/*` (backend-guide/18).
 * The draft is the review screen's `StructuredResume`; nothing here scores.
 */

import type { BuilderTemplateKey } from "./resume-builder-keys";

export { BUILDER_TEMPLATE_KEYS, type BuilderTemplateKey } from "./resume-builder-keys";

/** A family from `GET /templates` `fonts`; the server refuses any other. */
export type BuilderFontFamily = string;
export type BuilderAccentKey = "navy" | "royal_blue" | "teal" | "forest" | "maroon" | "indigo" | "charcoal" | "black";

export interface BuilderTemplate {
  key: BuilderTemplateKey;
  name: string;
  description: string;
  columns: number;
  /** The layout has a place for the profile photo. */
  supports_photo: boolean;
  /** The template's own font and colour, used when the candidate picks none. */
  font: BuilderFontFamily;
  accent: BuilderAccentKey;
}

export interface BuilderFont {
  family: BuilderFontFamily;
  category: "sans-serif" | "serif";
}

export interface BuilderAccent {
  key: BuilderAccentKey;
  name: string;
  hex: string;
}

/** The candidate's look for this resume. `null` means the template's own. */
export interface BuilderStyle {
  font: BuilderFontFamily | null;
  accent: BuilderAccentKey | null;
  /** Print the profile photo. Only the PDF carries it, never a list or card. */
  show_photo: boolean;
  hidden_sections?: string[];
  section_order?: string[];
  two_columns?: boolean;
  sidebar_sections?: string[];
  hidden_projects?: string[];
}

export const DEFAULT_BUILDER_STYLE: BuilderStyle = { font: null, accent: null, show_photo: false };

/** One way to improve how it is written. Theirs only, and never about the score. */
export interface ResumePoint {
  section: "summary" | "experience" | "projects" | "education" | "skills" | "certifications" | "achievements";
  /** The position in that list, or null for all of it. */
  entry: number | null;
  advice: string;
}

/** The last four are absent on a server from before them. */
export interface BuilderDraft {
  template_key: BuilderTemplateKey;
  content: StructuredResume;
  saved: boolean;
  updated_at: string | null;
  profile_revision?: string | null;
  download_count: number;
  pushed_version_id: string | null;
  pushed_at: string | null;
  pushed_is_current: boolean;
  draft_conflicts?: string[];
  /** A newer upload exists than the one this draft was filled from. */
  out_of_date?: boolean;
  style: BuilderStyle;
  /** The candidate has a profile photo the resume could print. */
  photo_available: boolean;
  /** The quick screen they are on, 1 to 5. Null when they are not in them. */
  quick_step?: number | null;
  /** What each job and study holds beside the resume. Theirs only, never printed. */
  records?: CareerRecords;
  points?: ResumePoint[];
  /** False once they edited what the points are about. */
  points_current?: boolean;
}

export interface BuilderPreview {
  pages: string[];
  mime: "image/png";
  page_count: number;
}

export interface BuilderPush {
  resume_version_id: string;
  resume_file_id: string | null;
  created: boolean;
  confirmed: boolean;
}

export interface BuilderDraftBody {
  expected_updated_at?: string | null;
  expected_profile_revision?: string | null;
  template_key: BuilderTemplateKey;
  content: StructuredResume;
  /** Omitted keeps the saved look (an older client never sends it). */
  style?: BuilderStyle;
  /** Omitted keeps the saved screen; null says they are past the quick screens. */
  quick_step?: number | null;
  /** Only when the draft we were sent has them: a guess of ours would clear their salaries. */
  records?: CareerRecords;
  __suppressSuccessFeedback?: boolean;
}

export interface ResumeInDraft {
  /** False: the file has no sections we can show, and `draft` is null. */
  readable: boolean;
  draft: BuilderDraft | null;
}

const BASE = "/candidate/resume-builder";
const ONBOARDING = { type: "Student", id: "ONBOARDING" } as const;

export const studentResumeBuilderApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBuilderTemplates: builder.query<
      { version: string; templates: BuilderTemplate[]; default: BuilderTemplateKey; fonts: BuilderFont[]; accents: BuilderAccent[] },
      void
    >({ query: () => `${BASE}/templates` }),

    /** Names for the skills box: the employer catalogue, then known spellings. */
    getBuilderSkills: builder.query<string[], string>({
      query: (q) => ({ url: `${BASE}/skills`, params: { q } }),
      transformResponse: (response: { items: string[] }) => response.items,
      keepUnusedDataFor: 600,
    }),

    getBuilderDraft: builder.query<BuilderDraft, void>({
      query: () => `${BASE}/draft`,
      keepUnusedDataFor: 0,
      providesTags: [{ type: "Student", id: "BUILDER_DRAFT" }],
    }),

    saveBuilderDraft: builder.mutation<BuilderDraft, BuilderDraftBody>({
      query: ({ template_key, content, style, expected_updated_at, expected_profile_revision, quick_step, records }) => ({
        url: `${BASE}/draft`,
        method: "PUT",
        // One left undefined is not sent, and the server keeps what it has.
        body: { template_key, content, style, expected_updated_at, expected_profile_revision, quick_step, records },
      }),
      // No tag: this runs while they type, so nothing on the page may be asked again.
      onQueryStarted: (_body, { dispatch, queryFulfilled }) => keepDraft(dispatch, queryFulfilled.then(({ data }) => data)),
    }),

    /** Fill the draft from one resume, for "Check your details". 409 `draft_has_answers`: ask which to use, then send `replace`. */
    openResumeInDraft: builder.mutation<
      ResumeInDraft,
      { resume_version_id: string; replace?: boolean; __suppressSuccessFeedback?: boolean }
    >({
      query: ({ resume_version_id, replace }) => ({ url: `${BASE}/draft/from-resume`, method: "POST", body: { resume_version_id, replace } }),
      onQueryStarted: (_which, { dispatch, queryFulfilled }) => keepDraft(dispatch, queryFulfilled.then(({ data }) => data.draft)),
      invalidatesTags: (_opened, error) => error ? [] : [ONBOARDING],
    }),

    /** Three points on the saved draft. `UNAVAILABLE`: show none. */
    requestResumePoints: builder.mutation<{ status: "READY" | "UNAVAILABLE"; points: ResumePoint[] }, void>({
      query: () => ({ url: `${BASE}/points`, method: "POST" }),
    }),

    /** Start again from their newest resume, or with PROFILE from what the profile says. */
    resetBuilderDraft: builder.mutation<BuilderDraft, { source?: "PROFILE" | "RESUME"; __suppressSuccessFeedback?: boolean } | void>({
      query: (from) => ({ url: `${BASE}/draft/reset${from?.source === "PROFILE" ? "?source=PROFILE" : ""}`, method: "POST" }),
      invalidatesTags: [{ type: "Student", id: "BUILDER_DRAFT" }, ONBOARDING],
    }),

    /** "Keep my draft": stop offering the newer upload. The draft is untouched. */
    keepBuilderDraft: builder.mutation<unknown, void>({
      query: () => ({ url: `${BASE}/draft/keep`, method: "POST" }),
      invalidatesTags: [{ type: "Student", id: "BUILDER_DRAFT" }, ONBOARDING],
    }),

    /** The page alone: a salary or a notice period is never on it, so never sent. */
    previewBuilder: builder.mutation<
      BuilderPreview,
      Pick<BuilderDraftBody, "template_key" | "content" | "style" | "__suppressSuccessFeedback">
    >({
      query: ({ template_key, content, style }) => ({ url: `${BASE}/preview`, method: "POST", body: { template_key, content, style } }),
    }),

    /** The saved draft as a PDF, handed back as an object URL to click. */
    downloadBuilder: builder.mutation<{ url: string; filename: string }, void>({
      queryFn: async (_arg, api, extra, baseQuery) => {
        const result = await baseQuery({
          url: `${BASE}/download`,
          method: "POST",
          responseHandler: (response: Response) => (response.ok ? response.blob() : response.json()),
        });
        if (result.error) return { error: result.error };
        const disposition = result.meta?.response?.headers.get("content-disposition") ?? "";
        const filename = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? "Resume_BharatPath.pdf";
        return { data: { url: URL.createObjectURL(result.data as Blob), filename } };
      },
    }),

    pushBuilder: builder.mutation<BuilderPush, {resolution?: "draft" | "profile"; expected_updated_at?: string}>({
      query: (params) => ({ url: `${BASE}/push`, method: "POST", params }),
      invalidatesTags: [{ type: "Student", id: "PROFILE" }, { type: "Student", id: "CAREER" }, { type: "Student", id: "CAREER_LISTS" }, { type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "RESUME_FILES" }, { type: "Student", id: "BUILDER_DRAFT" }, ONBOARDING],
    }),
  }),
  overrideExisting: false,
});

/** The newest draft. Held until it has answered: the page before this one lets go of it as it closes, and one nobody holds is cancelled. */
export const readBuilderDraft = () => async (dispatch: ThunkDispatch<unknown, unknown, UnknownAction>): Promise<BuilderDraft> => {
  const asked = dispatch(studentResumeBuilderApi.endpoints.getBuilderDraft.initiate(undefined, { forceRefetch: true }));
  try { return await asked.unwrap(); } finally { asked.unsubscribe(); }
};

/** The draft the server answered with, for the next page that reads it. No request is made. */
async function keepDraft(
  dispatch: ThunkDispatch<unknown, unknown, UnknownAction>,
  answered: PromiseLike<BuilderDraft | null>,
): Promise<void> {
  try {
    const draft = await answered;
    if (draft) dispatch(studentResumeBuilderApi.util.upsertQueryEntries([{ endpointName: "getBuilderDraft", arg: undefined, value: draft }]));
  } catch { /* Whoever saved shows why. */ }
}

export const {
  useGetBuilderTemplatesQuery,
  useGetBuilderSkillsQuery,
  useGetBuilderDraftQuery,
  useSaveBuilderDraftMutation,
  useOpenResumeInDraftMutation,
  useRequestResumePointsMutation,
  useResetBuilderDraftMutation,
  useKeepBuilderDraftMutation,
  usePreviewBuilderMutation,
  useDownloadBuilderMutation,
  usePushBuilderMutation,
} = studentResumeBuilderApi;
