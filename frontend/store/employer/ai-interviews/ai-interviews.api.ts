import type {
  ApplicantInterview,
  EmployerQuestion,
  InterviewFeedback,
  InterviewKind,
  InterviewRecordings,
  JobInterview,
  PackageOffer,
} from "@/features/employer/ai-interviews/types";
import { baseApi } from "@/store/api/base-api";
import type { CheckoutResponse } from "@/store/employer/billing/billing.api";

const BASE = "/employer/ai-interviews";
const jobTag = (jobId: string) => ({ type: "Job" as const, id: `AI_INTERVIEW_${jobId}` });
const applicantTag = (applicationId: string) => ({
  type: "Application" as const,
  id: `AI_INTERVIEW_${applicationId}`,
});

export const employerAiInterviewsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    /** What a package costs, for a job nobody has saved yet. */
    getInterviewPrices: builder.query<PackageOffer[], void>({
      query: () => `${BASE}/offers`,
      transformResponse: (response: { offers: PackageOffer[] }) => response.offers,
    }),
    getJobInterview: builder.query<JobInterview, string>({
      query: (jobId) => `${BASE}/jobs/${jobId}`,
      providesTags: (_result, _error, jobId) => [jobTag(jobId)],
    }),
    /** Opens a payment and gives nothing: the seats arrive once it is confirmed. */
    checkoutInterviewPackage: builder.mutation<
      CheckoutResponse,
      { jobId: string; kind: InterviewKind }
    >({
      query: ({ jobId, kind }) => ({
        url: `${BASE}/jobs/${jobId}/checkout`,
        method: "POST",
        body: { kind },
      }),
    }),
    saveInterviewQuestions: builder.mutation<
      JobInterview,
      { jobId: string; questions: EmployerQuestion[]; language: string }
    >({
      query: ({ jobId, questions, language }) => ({
        url: `${BASE}/jobs/${jobId}/questions`,
        method: "PUT",
        body: { questions, language },
      }),
      invalidatesTags: (_result, error, { jobId }) => (error ? [] : [jobTag(jobId)]),
    }),
    getApplicantInterview: builder.query<ApplicantInterview, string>({
      query: (applicationId) => `${BASE}/applications/${applicationId}`,
      providesTags: (_result, _error, applicationId) => [applicantTag(applicationId)],
    }),
    // A refusal means what is on screen is out of date, so both are read again
    // whether or not it worked.
    inviteToInterview: builder.mutation<unknown, { applicationId: string; kind: InterviewKind }>({
      query: ({ applicationId, kind }) => ({
        url: `${BASE}/applications/${applicationId}/invitation`,
        method: "POST",
        body: { kind },
      }),
      invalidatesTags: (_result, _error, { applicationId }) => [
        applicantTag(applicationId),
        { type: "Application", id: "EMPLOYER_LIST" },
      ],
    }),
    cancelInterviewInvitation: builder.mutation<unknown, string>({
      query: (applicationId) => ({
        url: `${BASE}/applications/${applicationId}/invitation`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, _error, applicationId) => [applicantTag(applicationId)],
    }),
    // Each answer to this is recorded as an opening, and its links stop working
    // after ten minutes, so it is never kept once the window is closed.
    getApplicantRecordings: builder.query<InterviewRecordings, string>({
      query: (applicationId) => `${BASE}/applications/${applicationId}/recordings`,
      keepUnusedDataFor: 0,
    }),
    // Recorded as an opening too: asked for when the window opens, and never kept.
    getApplicantFeedback: builder.query<InterviewFeedback, string>({
      query: (applicationId) => `${BASE}/applications/${applicationId}/feedback`,
      keepUnusedDataFor: 0,
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetInterviewPricesQuery,
  useGetJobInterviewQuery,
  useCheckoutInterviewPackageMutation,
  useSaveInterviewQuestionsMutation,
  useGetApplicantInterviewQuery,
  useInviteToInterviewMutation,
  useCancelInterviewInvitationMutation,
  useGetApplicantRecordingsQuery,
  useGetApplicantFeedbackQuery,
} = employerAiInterviewsApi;
