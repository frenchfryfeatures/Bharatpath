import type { AnswerValue, AssessmentState, DraftAnswers } from "@/features/student/courses/assessment-answers";
import { baseApi } from "@/store/api/base-api";

export type CourseLesson = { id: string; title: string; description: string | null; media_kind: "YOUTUBE" | "UPLOAD"; media_url: string | null; position_seconds: number; duration_seconds: number; completed: boolean };
export type CourseDetail = {
  id: string; title: string; price_minor: number; currency: string; purchased: boolean; locked: boolean; completed: boolean; lessons_total: number; lessons_completed: number; percent_complete: number;
  /** Required assessments, and how many of them are passed. */
  assessments_total: number; assessments_passed: number;
  modules: Array<{ id: string; title: string; lessons: CourseLesson[]; assessments: AssessmentSummary[] }>;
  course_assessments: AssessmentSummary[];
};
export type AssessmentSummary = {
  id: string; title: string; anchor_kind: "LESSON" | "MODULE" | "COURSE"; lesson_id: string | null; required: boolean;
  state: AssessmentState; pass_percent: number; attempts_left: number; available_at: string | null; best_percent: number | null; question_count: number;
};
/** A question as it is asked. It never says which answer is right. */
export type AssessmentQuestion = { key: string; type: "SINGLE" | "MULTI" | "NUMBER"; prompt: string; options: Array<{ key: string; text: string }>; unit: string | null; marks: number };
export type AttemptQuestions = { attempt_id: string; number: number; questions: AssessmentQuestion[] };
export type QuestionReview = { question_key: string; correct: boolean; correct_answer: AnswerValue; reason: string | null };
export type AttemptResult = { percent: number; passed: boolean; attempts_left: number; available_at: string | null; course_completed: boolean; review: QuestionReview[] | null };
export type LessonProgress = { lesson_id: string; position_seconds: number; completed: boolean; lessons_total: number; lessons_completed: number; percent_complete: number; course_completed: boolean };
export type PaymentCheckout = { payment_id: string; redirect_url: string | null; status: string; amount_minor: number; list_amount_minor: number | null; currency: string };
export type InterviewHistory = { id: string; session_number: number; state: string; created_at: string; completed_at: string | null; question_set_title: string; questions_asked: number; answers_stored: number; report_status: string };
export type InterviewSession = {
  id: string;
  state: string;
  question_set_code: string;
  questions_total: number;
  questions: Array<{
    index: number;
    key?: string | null;
    audio_offered?: boolean;
    prompt: string;
    preparation_seconds: number;
    answer_seconds: number;
  }>;
  answers: Array<{ question_index: number; upload_state: string }>;
};
export type DeviceProbe = { id: string; url: string; size_bytes: number };
export type DeviceCheckReadings = {
  mic_ok: boolean;
  audio_out_ok: boolean;
  quiet_env_ok: boolean;
  storage_mb: number | null;
  probe_id?: string;
  upload_elapsed_ms?: number;
};
const deviceHeaders = (scope: string) => ({ "X-Interview-Device": scope });
export type InterviewQuestionAudio = { url: string; expires_in_seconds: number; mime: string };
export type FeedbackLevel = "STRONG" | "DEVELOPING" | "FOCUS_AREA";
type Insight = { observation: string; question_codes: string[] };
type StarPart = { status: "Present" | "Partial" | "Missing"; observation: string };

export type AnswerCoach = {
  question_code: string;
  evidence: string | null;
  strength: string | null;
  gap: string | null;
  interviewer_perspective: string;
  next_step: string;
  improved_answer: string;
  follow_up: string;
  star: Record<"situation" | "task" | "action" | "result", StarPart> | null;
  role_skills: Array<{ name: string; level: FeedbackLevel; reasoning: string }>;
};

export type Coaching = {
  dimensions: Record<string, Insight>;
  summary: string;
  strengths: Insight[];
  priorities: Insight[];
  practice_plan: string[];
  answers: AnswerCoach[];
};

export type InterviewReport = {
  coaching?: Coaching | null;
  session_id: string;
  status: "PENDING" | "READY" | "FAILED";
  failure_reason: string | null;
  evaluated_at: string | null;
  report_version: string | null;
  dimensions: Array<{ code: string; label: string; level: "STRONG" | "DEVELOPING" | "FOCUS_AREA"; what_good_looks_like: string }>;
  strengths: string[];
  focus_areas: string[];
  questions: Array<{ index: number; code: string; prompt: string; looking_for: string; transcript: string; spoken: boolean; levels?: Record<string, FeedbackLevel>; comment: string | null }>;
};

export const learningApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCourseDetail: builder.query<CourseDetail, string>({
      query: (id) => `/candidate/courses/${id}`,
      // The web can be out before the server that knows assessments.
      transformResponse: (course: CourseDetail) => ({
        ...course,
        assessments_total: course.assessments_total ?? 0,
        assessments_passed: course.assessments_passed ?? 0,
        course_assessments: course.course_assessments ?? [],
        modules: course.modules.map((module) => ({ ...module, assessments: module.assessments ?? [] })),
      }),
      providesTags: ["Student"],
    }),
    checkoutCourse: builder.mutation<PaymentCheckout, string>({ query: (id) => ({ url: `/candidate/courses/${id}/checkout`, method: "POST" }) }),
    updateLessonProgress: builder.mutation<LessonProgress, { courseId: string; lessonId: string; positionSeconds: number }>({
      query: ({ courseId, lessonId, positionSeconds }) => ({ url: `/candidate/courses/${courseId}/lessons/${lessonId}/progress`, method: "POST", body: { position_seconds: positionSeconds } }),
      invalidatesTags: ["Student"],
    }),
    // Starting again returns the attempt already open, so a closed tab loses nothing.
    startAssessmentAttempt: builder.mutation<AttemptQuestions, { courseId: string; assessmentId: string }>({
      query: ({ courseId, assessmentId }) => ({ url: `/candidate/courses/${courseId}/assessments/${assessmentId}/attempts`, method: "POST" }),
      invalidatesTags: ["Student"],
    }),
    submitAssessmentAttempt: builder.mutation<AttemptResult, { courseId: string; assessmentId: string; attemptId: string; answers: DraftAnswers }>({
      query: ({ courseId, assessmentId, attemptId, answers }) => ({ url: `/candidate/courses/${courseId}/assessments/${assessmentId}/attempts/${attemptId}/submit`, method: "POST", body: { answers } }),
      invalidatesTags: ["Student"],
    }),
    getInterviewHistory: builder.query<InterviewHistory[], void>({ query: () => "/candidate/interview/history", providesTags: ["Student"] }),
    getInterviewRecordings: builder.query<Array<{ question_index: number; prompt: string; url: string; transcript: string | null }>, string>({ query: (id) => `/candidate/interview/sessions/${id}/recordings` }),
    getInterviewReport: builder.query<InterviewReport, string>({ query: (id) => `/candidate/interview/sessions/${id}/report` }),
    getApplicationMessages: builder.query<Array<{ id: string; kind: string; body: string; scheduled_at: string | null; link: string | null; employer_name: string | null; created_at: string }>, string>({ query: (id) => `/candidate/applications/${id}/messages` }),
    checkoutInterview: builder.mutation<PaymentCheckout, { scope: string; acknowledge_no_score_increase: boolean }>({
      query: ({ scope, ...body }) => ({ url: "/candidate/interview/checkout", method: "POST", headers: deviceHeaders(scope), body }),
    }),
    issueInterviewDeviceProbe: builder.mutation<DeviceProbe, string>({
      query: (scope) => ({ url: "/candidate/interview/device-checks/upload", timeout: 12_000, method: "POST", headers: deviceHeaders(scope) }),
    }),
    checkInterviewDevice: builder.mutation<{ passed: boolean; failures: string[]; valid_until: string | null }, { scope: string; readings: DeviceCheckReadings }>({
      query: ({ scope, readings }) => ({ url: "/candidate/interview/device-checks", timeout: 12_000, method: "POST", headers: deviceHeaders(scope), body: readings }),
      invalidatesTags: [{ type: "Student", id: "INTERVIEW_OFFER" }],
    }),
    startInterview: builder.mutation<InterviewSession, string>({
      query: (scope) => ({ url: "/candidate/interview/sessions", method: "POST", headers: deviceHeaders(scope) }),
      invalidatesTags: ["Student"],
    }),
    getInterviewSession: builder.query<InterviewSession, string>({ query: (id) => `/candidate/interview/sessions/${id}`, providesTags: ["Student"] }),
    getInterviewUpload: builder.mutation<{ url: string; accepted_types: string[]; max_bytes: number; max_duration_ms: number }, { id: string; index: number }>({ query: ({ id, index }) => ({ url: `/candidate/interview/sessions/${id}/answers/${index}/upload`, method: "POST" }) }),
    completeInterviewAnswer: builder.mutation<unknown, { id: string; index: number; durationMs: number }>({ query: ({ id, index, durationMs }) => ({ url: `/candidate/interview/sessions/${id}/answers/${index}/complete`, method: "POST", body: { duration_ms: durationMs } }) }),
    getInterviewQuestionAudio: builder.query<InterviewQuestionAudio, { id: string; index: number }>({ query: ({ id, index }) => `/candidate/interview/sessions/${id}/questions/${index}/audio`, keepUnusedDataFor: 0 }),
    nextInterviewQuestion: builder.mutation<InterviewSession, string>({ query: (id) => ({ url: `/candidate/interview/sessions/${id}/next-question`, method: "POST" }), invalidatesTags: ["Student"] }),
    completeInterview: builder.mutation<InterviewSession, string>({ query: (id) => ({ url: `/candidate/interview/sessions/${id}/complete`, method: "POST" }), invalidatesTags: ["Student"] }),
  }),
});

export const { useGetCourseDetailQuery, useCheckoutCourseMutation, useUpdateLessonProgressMutation, useStartAssessmentAttemptMutation, useSubmitAssessmentAttemptMutation, useGetInterviewHistoryQuery, useGetInterviewRecordingsQuery, useGetInterviewReportQuery, useGetApplicationMessagesQuery, useCheckoutInterviewMutation, useIssueInterviewDeviceProbeMutation, useCheckInterviewDeviceMutation, useStartInterviewMutation, useGetInterviewSessionQuery, useGetInterviewUploadMutation, useGetInterviewQuestionAudioQuery, useCompleteInterviewAnswerMutation, useNextInterviewQuestionMutation, useCompleteInterviewMutation } = learningApi;
