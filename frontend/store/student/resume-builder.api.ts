import { baseApi } from "@/store/api/base-api";
import type { StructuredResume } from "@/components/resume/structured-resume";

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
}

const BASE = "/candidate/resume-builder";

export const studentResumeBuilderApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBuilderTemplates: builder.query<
      { templates: BuilderTemplate[]; default: BuilderTemplateKey; fonts: BuilderFont[]; accents: BuilderAccent[] },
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
      query: (body) => ({ url: `${BASE}/draft`, method: "PUT", body }),
      invalidatesTags: [{ type: "Student", id: "BUILDER_DRAFT" }],
    }),

    resetBuilderDraft: builder.mutation<BuilderDraft, void>({
      query: () => ({ url: `${BASE}/draft/reset`, method: "POST" }),
      invalidatesTags: [{ type: "Student", id: "BUILDER_DRAFT" }],
    }),

    /** "Keep my draft": stop offering the newer upload. The draft is untouched. */
    keepBuilderDraft: builder.mutation<unknown, void>({
      query: () => ({ url: `${BASE}/draft/keep`, method: "POST" }),
      invalidatesTags: [{ type: "Student", id: "BUILDER_DRAFT" }],
    }),

    previewBuilder: builder.mutation<BuilderPreview, BuilderDraftBody>({
      query: (body) => ({ url: `${BASE}/preview`, method: "POST", body }),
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
      invalidatesTags: [{ type: "Student", id: "PROFILE" }, { type: "Student", id: "CAREER" }, { type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "RESUME_FILES" }, { type: "Student", id: "BUILDER_DRAFT" }],
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetBuilderTemplatesQuery,
  useGetBuilderSkillsQuery,
  useGetBuilderDraftQuery,
  useSaveBuilderDraftMutation,
  useResetBuilderDraftMutation,
  useKeepBuilderDraftMutation,
  usePreviewBuilderMutation,
  useDownloadBuilderMutation,
  usePushBuilderMutation,
} = studentResumeBuilderApi;
