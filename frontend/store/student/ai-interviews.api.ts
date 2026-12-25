import type { AskedQuestion } from "@/features/student/ai-interviews/interview-run";
import type { InterviewKind, InterviewState } from "@/features/student/ai-interviews/interview-words";
import { baseApi } from "@/store/api/base-api";

/** An invitation to an employer's AI Interview, as the list shows it. */
export interface MyAiInterviewSummary {
  id: string;
  state: InterviewState;
  offered_kind: InterviewKind;
  /** Set once started: a student may answer a video interview in audio. */
  kind: InterviewKind | null;
  job_id: string;
  job_title: string | null;
  employer_name: string | null;
  employer_logo_url: string | null;
  invited_at: string;
  expires_at: string;
  finish_by: string | null;
  submitted_at: string | null;
}

/** What is agreed to for this company, in the server's words. */
export interface InterviewConsent {
  kind: InterviewKind;
  version: string;
  statements: string[];
  confirmations: string[];
}

export interface MyAiInterview extends MyAiInterviewSummary {
  consents: InterviewConsent[];
  questions_total: number;
  answer_seconds: number;
  read_seconds: number;
  finish_hours: number;
  can_continue: boolean;
  questions: AskedQuestion[];
  resume_at: number | null;
}

interface AnswerUpload {
  url: string;
  max_bytes: number;
}

type Question = { id: string; index: number };

const BASE = "/candidate/ai-interviews";
const MINE = { type: "Application" as const, id: "MY_AI_INTERVIEWS" };
/** A lost connection should be noticed, not waited on. */
const SOON = 20_000;
/** Listening to the last answer and writing a question takes a while. */
const WRITING = 90_000;
const question = ({ id, index }: Question) => `${BASE}/${id}/questions/${index}`;

export const studentAiInterviewsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMyAiInterviews: builder.query<MyAiInterviewSummary[], void>({
      query: () => BASE,
      transformResponse: (response: { items: MyAiInterviewSummary[] }) => response.items,
      providesTags: [MINE],
    }),
    getMyAiInterview: builder.query<MyAiInterview, string>({
      query: (id) => `${BASE}/${id}`,
      providesTags: (_result, _error, id) => [{ type: "Application", id: `MY_AI_INTERVIEW_${id}` }],
    }),
    // A refusal means what is on screen is out of date, so it is read again either way.
    declineAiInterview: builder.mutation<MyAiInterview, string>({
      query: (id) => ({ url: `${BASE}/${id}/decline`, method: "POST" }),
      invalidatesTags: (_result, _error, id) => [MINE, { type: "Application", id: `MY_AI_INTERVIEW_${id}` }],
    }),
    startAiInterview: builder.mutation<MyAiInterview, { id: string; kind: InterviewKind; consent_version: string }>({
      query: ({ id, ...body }) => ({ url: `${BASE}/${id}/start`, method: "POST", body }),
      invalidatesTags: [MINE],
    }),
    // While it runs nothing on the page is read again: the run keeps count.
    nextAiInterviewQuestion: builder.mutation<MyAiInterview, string>({
      query: (id) => ({ url: `${BASE}/${id}/next-question`, method: "POST", timeout: WRITING }),
    }),
    beginAiInterviewAnswer: builder.mutation<MyAiInterview, Question>({
      query: (at) => ({ url: `${question(at)}/begin`, method: "POST", timeout: SOON }),
    }),
    endAiInterviewAnswer: builder.mutation<MyAiInterview, Question>({
      query: (at) => ({ url: `${question(at)}/recorded`, method: "POST", timeout: SOON }),
    }),
    issueAiInterviewUpload: builder.mutation<AnswerUpload, Question>({
      query: (at) => ({ url: `${question(at)}/upload`, method: "POST", timeout: SOON }),
    }),
    storeAiInterviewAnswer: builder.mutation<MyAiInterview, Question & { durationMs: number }>({
      query: ({ durationMs, ...at }) => ({ url: question(at), method: "PUT", body: { duration_ms: durationMs }, timeout: SOON }),
    }),
    getAiInterviewQuestionAudio: builder.query<{ url: string }, Question>({
      query: (at) => `${question(at)}/audio`,
      keepUnusedDataFor: 0,
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetMyAiInterviewsQuery,
  useGetMyAiInterviewQuery,
  useDeclineAiInterviewMutation,
  useStartAiInterviewMutation,
  useNextAiInterviewQuestionMutation,
  useBeginAiInterviewAnswerMutation,
  useEndAiInterviewAnswerMutation,
  useIssueAiInterviewUploadMutation,
  useStoreAiInterviewAnswerMutation,
  useGetAiInterviewQuestionAudioQuery,
} = studentAiInterviewsApi;
