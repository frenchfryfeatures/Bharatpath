import { baseApi } from "@/store/api/base-api";
import type { StructuredResume, StructuredStatus } from "@/components/resume/structured-resume";

/*
 * Candidate resume intake, review and confirm - `/candidate/resume/*`.
 *
 * Every route needs a signed-in candidate (there is no guest upload). The
 * flow is: create a version (upload, paste or form) -> review it -> correct
 * it (which creates a new version) -> confirm. Only a confirmed version is
 * ever scored (SRS 1.4.4).
 */

export type ResumeVersionSource = "UPLOAD" | "PASTE" | "MANUAL" | "EDIT" | "BUILDER";
export type ResumeParseStatus = "QUEUED" | "DONE" | "FAILED" | "BLOCKED";
export type ResumeSectionKind =
  | "header"
  | "summary"
  | "experience"
  | "projects"
  | "education"
  | "skills"
  | "certifications"
  | "languages"
  | "achievements"
  | "activities"
  | "personal";

export interface ResumeUploadTicket {
  uploadId: string;
  url: string;
  method: "PUT";
  expiresInSeconds: number;
  maxBytes: number;
  acceptedTypes: string[];
}

export interface ResumeUploadAccepted {
  resumeFileId: string;
  scanStatus: string;
  parseStatus: ResumeParseStatus;
}

export interface ResumeFileStatus {
  resumeFileId: string;
  scanStatus: string;
  parseStatus: ResumeParseStatus;
  parseErrorCode: string | null;
  terminal: boolean;
  uploadedAt: string;
  resumeVersionId: string | null;
}

export interface ResumeVersionCreated {
  resumeVersionId: string;
  source: ResumeVersionSource;
  confirmed: boolean;
  createdAt: string;
}

export interface ResumeVersionSummary extends ResumeVersionCreated {
  filename: string | null;
  confirmedAt: string | null;
  supersedesId: string | null;
  superseded: boolean;
  /** The server's answer to "which version is mine now"; never infer it. */
  current: boolean;
}

/** One row per uploaded file, for the resume history. */
export interface ResumeFileRow {
  resumeFileId: string | null;
  name: string;
  status: string;
  current: boolean;
  latestVersionId: string | null;
  uploadedAt: string | null;
}

export interface ResumeUploadCompleteArgs {
  uploadId: string;
  filename: string;
}

export interface ResumeSectionItem {
  text: string;
  unclear: boolean;
  suggestion: string | null;
}

export interface ResumeSection {
  kind: ResumeSectionKind;
  heading: string | null;
  body: string;
  items: ResumeSectionItem[] | null;
}

export interface ManualExperience {
  employer: string;
  title: string;
  start_year: number;
  end_year: number | null;
  summary: string | null;
}

export interface ManualEducation {
  institution: string;
  qualification: string;
  completed_year: number | null;
}

/** The structured form, sent as-is (the backend's field names). */
export interface ManualResume {
  full_name: string;
  headline: string | null;
  experience: ManualExperience[];
  education: ManualEducation[];
  skills: string[];
}

export interface ResumeVersionDetail {
  resumeNameNotice?: string | null;
  scoreRetryable?: boolean;
  resumeVersionId: string;
  source: ResumeVersionSource;
  parsed: Record<string, unknown>;
  /** Null for a structured (form) version, whose `parsed` holds the fields. */
  sections: ResumeSection[] | null;
  structuredResume: StructuredResume | null;
  /** A heading for each study of `structuredResume`. An older server sends none. */
  studyLevels?: string[];
  structuredStatus: StructuredStatus;
  confirmed: boolean;
  confirmedAt: string | null;
  supersedesId: string | null;
  superseded: boolean;
  createdAt: string;
}

export interface ResumeConfirmed {
  resumeVersionId: string;
  confirmedAt: string;
  alreadyConfirmed: boolean;
}

/** The candidate's eligibility to confirm a resume for scoring. */
export interface ResumeScoringWindow {
  remaining?: number | null;
  resetsAt?: string | null;
  intervalDays: number;
  lastConfirmedAt: string | null;
  nextScoringAt: string | null;
  canConfirmNow: boolean;
}

export type ResumeEdit =
  | { structured_resume: StructuredResume }
  | { sections: Array<Pick<ResumeSection, "kind" | "heading" | "body">> }
  | { structured: ManualResume }
  | { text: string };

/* Wire shapes ---------------------------------------------------------- */

interface VersionCreatedResponse {
  resume_version_id: string;
  source: ResumeVersionSource;
  confirmed: boolean;
  created_at: string;
}

interface VersionSummaryResponse extends VersionCreatedResponse {
  filename?: string | null;
  confirmed_at: string | null;
  supersedes_id: string | null;
  superseded: boolean;
  current: boolean;
}

interface VersionDetailResponse extends VersionSummaryResponse {
  resume_name_notice?: string | null;
  score_retryable?: boolean;
  parsed: Record<string, unknown>;
  sections: ResumeSection[] | null;
  structured_resume: StructuredResume | null;
  study_levels?: string[];
  structured_status: StructuredStatus;
}

const mapCreated = (response: VersionCreatedResponse): ResumeVersionCreated => ({
  resumeVersionId: response.resume_version_id,
  source: response.source,
  confirmed: response.confirmed,
  createdAt: response.created_at,
});

const mapSummary = (response: VersionSummaryResponse): ResumeVersionSummary => ({
  ...mapCreated(response),
  filename: response.filename ?? null,
  confirmedAt: response.confirmed_at,
  supersedesId: response.supersedes_id,
  superseded: response.superseded,
  current: response.current === true,
});

interface ResumeFileRowResponse {
  resume_file_id?: string | null;
  name?: string | null;
  filename?: string | null;
  status?: string | null;
  current?: boolean;
  latest_version_id?: string | null;
  uploaded_at?: string | null;
  created_at?: string | null;
}

export const studentResumeApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    createResumeUpload: builder.mutation<ResumeUploadTicket, void>({
      query: () => ({ url: "/candidate/resume/uploads", method: "POST" }),
      transformResponse: (response: {
        upload_id: string;
        url: string;
        method: "PUT";
        expires_in_seconds: number;
        max_bytes: number;
        accepted_types: string[];
      }) => ({
        uploadId: response.upload_id,
        url: response.url,
        method: response.method,
        expiresInSeconds: response.expires_in_seconds,
        maxBytes: response.max_bytes,
        acceptedTypes: response.accepted_types,
      }),
    }),

    /*
     * PUTs the raw bytes to the presigned S3 URL. A plain fetch, not the API
     * base query: S3 must never see our Authorization header.
     */
    uploadResumeFile: builder.mutation<
      null,
      { ticket: ResumeUploadTicket; file: File }
    >({
      queryFn: async ({ ticket, file }) => {
        try {
          const response = await fetch(ticket.url, {
            method: ticket.method,
            body: file,
            headers: file.type ? { "Content-Type": file.type } : undefined,
          });

          if (!response.ok) {
            return {
              error: { status: response.status, data: await response.text() },
            };
          }

          return { data: null };
        } catch (error) {
          return {
            error: { status: "FETCH_ERROR" as const, error: String(error) },
          };
        }
      },
    }),

    completeResumeUpload: builder.mutation<ResumeUploadAccepted, ResumeUploadCompleteArgs>({
      query: ({ uploadId, filename }) => ({
        url: `/candidate/resume/uploads/${uploadId}/complete`,
        method: "POST",
        body: { filename },
      }),
      invalidatesTags: [
        { type: "Student", id: "RESUME_FILES" },
        { type: "Student", id: "BUILDER_DRAFT" },
        { type: "Student", id: "ONBOARDING" },
      ],
      transformResponse: (response: {
        resume_file_id: string;
        scan_status: string;
        parse_status: ResumeParseStatus;
      }) => ({
        resumeFileId: response.resume_file_id,
        scanStatus: response.scan_status,
        parseStatus: response.parse_status,
      }),
    }),

    getResumeFileStatus: builder.query<ResumeFileStatus, string>({
      query: (resumeFileId) => `/candidate/resume/files/${resumeFileId}`,
      transformResponse: (response: {
        resume_file_id: string;
        scan_status: string;
        parse_status: ResumeParseStatus;
        parse_error_code: string | null;
        terminal: boolean;
        uploaded_at: string;
        resume_version_id: string | null;
      }) => ({
        resumeFileId: response.resume_file_id,
        scanStatus: response.scan_status,
        parseStatus: response.parse_status,
        parseErrorCode: response.parse_error_code,
        terminal: response.terminal,
        uploadedAt: response.uploaded_at,
        resumeVersionId: response.resume_version_id,
      }),
      keepUnusedDataFor: 0,
    }),

    submitResumeText: builder.mutation<ResumeVersionCreated, string>({
      query: (text) => ({
        url: "/candidate/resume/text",
        method: "POST",
        body: { text },
      }),
      transformResponse: mapCreated,
      invalidatesTags: [{ type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "RESUME_FILES" }, { type: "Student", id: "BUILDER_DRAFT" }, { type: "Student", id: "ONBOARDING" }],
    }),

    submitManualResume: builder.mutation<ResumeVersionCreated, ManualResume>({
      query: (resume) => ({
        url: "/candidate/resume/manual",
        method: "POST",
        body: resume,
      }),
      transformResponse: mapCreated,
      invalidatesTags: [{ type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "ONBOARDING" }],
    }),

    // The candidate's own uploaded PDF first (2026-11-23); `/render`
    // re-typesets into our template, which changed an uploaded CV's format.
    previewResumeDocument: builder.mutation<{pages:string[];truncated:boolean;originalUrl?:string}, string>({
      queryFn: async (id, _api, _extra, baseQuery) => {
        const key=encodeURIComponent(id);
        const original=await baseQuery(`/candidate/resume/versions/${key}/preview`);
        if(original.error)return {error:original.error};
        const pages=(original.data as {pages?:string[];truncated?:boolean}|undefined)?.pages;
        if(!original.error&&Array.isArray(pages)&&pages.length)
          return {data:{pages,truncated:Boolean((original.data as {truncated?:boolean}).truncated)}};
        if ((original.data as {has_file?:boolean}).has_file) {
          const source = await baseQuery(`/candidate/resume/versions/${key}/document`);
          if (!source.error && (source.data as {url?:string|null})?.url) {
            return {data:{pages:[],truncated:false,originalUrl:(source.data as {url:string}).url}};
          }
          const missing = (source.error?.data as {code?:string}|undefined)?.code === "resume_upload_not_found";
          if (source.error && !missing) return {error: source.error};
        }
        const rendered=await baseQuery(`/candidate/resume/versions/${key}/render?format=png`);
        if(rendered.error)return {error:rendered.error};
        return {data:rendered.data as {pages:string[];truncated:boolean}};
      },
    }),
    // Download: the exact uploaded file (PDF or Word) when there is one.
    renderResumeDocument: builder.mutation<{url:string;filename:string}, string>({
      queryFn: async (id, _api, _extra, baseQuery) => {
        const key=encodeURIComponent(id);
        const original=await baseQuery(`/candidate/resume/versions/${key}/document`);
        const missing = (original.error?.data as {code?:string}|undefined)?.code === "resume_upload_not_found";
        if(original.error && !missing)return {error:original.error};
        const file=original.data as {url?:string|null;filename?:string|null;download_filename?:string|null}|undefined;
        // First_Last_BharatPath.<ext>, whatever the uploaded file was called (2026-11-30).
        const name=file?.download_filename||"Resume_BharatPath.pdf";
        if(!original.error&&file?.url){
          try{
            const fetched=await fetch(file.url);
            if(fetched.ok)return {data:{url:URL.createObjectURL(await fetched.blob()),filename:name}};
          }catch{/* Open the signed original when storage blocks a cross-origin read. */}
          return {data:{url:file.url,filename:name}};
        }
        const result=await baseQuery({url:`/candidate/resume/versions/${key}/render`,responseHandler:(response: Response) => (response.ok ? response.blob() : response.json())});
        if(result.error)return {error:result.error};
        return {data:{url:URL.createObjectURL(result.data as Blob),filename:name.replace(/\.[^.]+$/,".pdf")}};
      },
    }),
    submitResumeDocument: builder.mutation<ResumeVersionCreated, StructuredResume>({
      query: document=>({url:"/candidate/resume/document",method:"POST",body:document}),
      transformResponse:mapCreated,
      invalidatesTags:[{type:"Student",id:"RESUME_VERSIONS"},{type:"Student",id:"BUILDER_DRAFT"},{ type: "Student", id: "ONBOARDING" }],
    }),

    getResumeVersions: builder.query<ResumeVersionSummary[], void>({
      query: () => "/candidate/resume/versions",
      transformResponse: (response: VersionSummaryResponse[]) =>
        response.map(mapSummary),
      providesTags: [{ type: "Student", id: "RESUME_VERSIONS" }],
    }),

    getResumeFiles: builder.query<ResumeFileRow[], void>({
      query: () => "/candidate/resume/files",
      transformResponse: (response: ResumeFileRowResponse[]) =>
        response.map((row) => ({
          resumeFileId: row.resume_file_id ?? null,
          name: row.name ?? row.filename ?? "Resume",
          status: row.status ?? "",
          current: row.current === true,
          latestVersionId: row.latest_version_id ?? null,
          uploadedAt: row.uploaded_at ?? row.created_at ?? null,
        })),
      providesTags: [{ type: "Student", id: "RESUME_FILES" }],
    }),

    getResumeVersion: builder.query<ResumeVersionDetail, string>({
      query: (resumeVersionId) =>
        `/candidate/resume/versions/${resumeVersionId}`,
      transformResponse: (response: VersionDetailResponse) => ({
        ...mapSummary(response),
        resumeNameNotice: response.resume_name_notice,
        scoreRetryable: response.score_retryable,
        parsed: response.parsed ?? {},
        sections: response.sections,
        structuredResume: response.structured_resume,
        studyLevels: response.study_levels,
        structuredStatus: response.structured_status,
      }),
      providesTags: (_result, _error, id) => [
        { type: "Student", id: `RESUME_VERSION_${id}` },
      ],
    }),

    getResumeScoringWindow: builder.query<ResumeScoringWindow, void>({
      query: () => "/candidate/resume/scoring-window",
      transformResponse: (response: {
        remaining?: number | null;
        resets_at?: string | null;
        interval_days: number;
        last_confirmed_at: string | null;
        next_scoring_at: string | null;
        can_confirm_now: boolean;
      }) => ({
        remaining: response.remaining,
        resetsAt: response.resets_at,
        intervalDays: response.interval_days,
        lastConfirmedAt: response.last_confirmed_at,
        nextScoringAt: response.next_scoring_at,
        canConfirmNow: response.can_confirm_now,
      }),
      providesTags: [{ type: "Student", id: "RESUME_SCORING_WINDOW" }],
    }),

    editResumeVersion: builder.mutation<
      ResumeVersionCreated,
      {
        resumeVersionId: string;
        edit: ResumeEdit;
        __suppressSuccessFeedback?: boolean;
      }
    >({
      query: ({ resumeVersionId, edit }) => ({
        url: `/candidate/resume/versions/${resumeVersionId}/edit`,
        method: "POST",
        body: edit,
      }),
      transformResponse: mapCreated,
      invalidatesTags: [{ type: "Student", id: "RESUME_VERSIONS" }, { type: "Student", id: "RESUME_FILES" }, { type: "Student", id: "BUILDER_DRAFT" }, { type: "Student", id: "ONBOARDING" }],
    }),

    confirmResumeVersion: builder.mutation<ResumeConfirmed, string>({
      query: (resumeVersionId) => ({
        url: `/candidate/resume/versions/${resumeVersionId}/confirm`,
        method: "POST",
      }),
      transformResponse: (response: {
        resume_version_id: string;
        confirmed_at: string;
        already_confirmed: boolean;
      }) => ({
        resumeVersionId: response.resume_version_id,
        confirmedAt: response.confirmed_at,
        alreadyConfirmed: response.already_confirmed,
      }),
      invalidatesTags: (_result, _error, id) => [
        { type: "Student", id: "RESUME_VERSIONS" },
        { type: "Student", id: "RESUME_FILES" },
        { type: "Student", id: "BUILDER_DRAFT" },
        { type: "Student", id: `RESUME_VERSION_${id}` },
        { type: "Student", id: "SCORE" },
        { type: "Student", id: "RESUME_SCORING_WINDOW" },
        { type: "Student", id: "ONBOARDING" },
      ],
    }),
  }),
  overrideExisting: false,
});

export const {
  useCreateResumeUploadMutation,
  useUploadResumeFileMutation,
  useCompleteResumeUploadMutation,
  useGetResumeFileStatusQuery,
  useSubmitResumeTextMutation,
  useSubmitManualResumeMutation,
  useSubmitResumeDocumentMutation,
  useRenderResumeDocumentMutation,
  usePreviewResumeDocumentMutation,
  useGetResumeVersionsQuery,
  useLazyGetResumeVersionsQuery,
  useGetResumeFilesQuery,
  useGetResumeVersionQuery,
  useLazyGetResumeVersionQuery,
  useGetResumeScoringWindowQuery,
  useEditResumeVersionMutation,
  useConfirmResumeVersionMutation,
} = studentResumeApi;
