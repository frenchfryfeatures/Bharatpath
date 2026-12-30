import { baseApi } from "@/store/api/base-api";
import type {
  Advice,
  Comparison,
  DocumentView,
  HistoryList,
  RestoreResult,
  Selection,
} from "@/lib/resume/history";

const path = "/candidate/resume/history";
const historyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    savedResumes: builder.query<HistoryList, void>({
      query: () => path,
      providesTags: [{ type: "Student", id: "RESUME_VERSIONS" }],
      keepUnusedDataFor: 0,
    }),
    labelResume: builder.mutation<
      unknown,
      { id: string; name?: string; bookmarked?: boolean }
    >({
      query: ({ id, ...body }) => ({
        url: path + "/" + id,
        method: "PATCH",
        body,
      }),
      invalidatesTags: [{ type: "Student", id: "RESUME_VERSIONS" }],
    }),
    compareSaved: builder.query<Comparison, Selection>({
      query: ({ id, current_id }) => ({
        url: path + "/" + id + "/compare",
        params: { current_id },
      }),
      keepUnusedDataFor: 0,
    }),
    explainSaved: builder.mutation<Advice, Selection>({
      query: ({ id, current_id }) => ({
        url: path + "/" + id + "/explain",
        method: "POST",
        body: { current_id },
      }),
    }),
    savedPreview: builder.query<DocumentView, string>({
      query: (id) => path + "/" + id + "/preview",
      keepUnusedDataFor: 0,
    }),
    restoreSaved: builder.mutation<RestoreResult, Selection>({
      query: ({ id, current_id }) => ({
        url: path + "/" + id + "/restore",
        method: "POST",
        body: { current_id },
      }),
      invalidatesTags: [
        "CAREER",
        "PROFILE",
        "RESUME_VERSIONS",
        "RESUME_FILES",
        "BUILDER_DRAFT",
        "CAREER_LISTS",
        "ONBOARDING",
      ].map((id) => ({ type: "Student" as const, id })),
    }),
  }),
});
export const {
  useSavedResumesQuery,
  useLabelResumeMutation,
  useCompareSavedQuery,
  useExplainSavedMutation,
  useSavedPreviewQuery,
  useRestoreSavedMutation,
} = historyApi;
