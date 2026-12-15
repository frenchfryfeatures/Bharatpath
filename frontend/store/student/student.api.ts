import type { ExternalJobSummary } from "@/features/jobs/external-job-summary";
import { baseApi } from "@/store/api/base-api";
import type { CandidateScreening, ScreeningSubmission } from "@/features/jobs/screening";
import {
  candidateDetailsWithDefaults,
  type CandidateJobDetails,
} from "@/features/jobs/job-details";
import type {
  CollegeLink,
  Course,
  InterviewOffer,
  JobApplication,
  JobListing,
  JobSort,
  Page,
  ProfileView,
  QuestionnaireView,
  RecommendedJobs,
  ScoreScale,
  StreakCalendar,
  StreakCalendarDayStatus,
  StudentProfile,
  StudentScore,
  StudentStreak,
  StudentStreakCheckIn,
} from "@/features/student/types";

interface StudentScoreResponse {
  status: StudentScore["status"];
  value: number | null;
  band: string | null;
  computed_at: string | null;
}

interface ScoreScaleResponse {
  lowest: number;
  highest: number;
  bands: Array<{ band: string; lowest: number; highest: number }>;
}

interface StudentProfileResponse {
  full_name: string | null;
  city: string | null;
  state_code: string | null;
  updated_at: string | null;
}

interface StreakMilestoneResponse {
  days: number;
  points: number;
}

interface StreakResponse {
  status: StudentStreak["status"];
  current_streak: number;
  longest_streak: number;
  last_active_on: string | null;
  today: string;
  points_balance: number;
  next_milestone: StreakMilestoneResponse | null;
  milestones: StreakMilestoneResponse[];
  break_penalty: number;
  rules_version: string;
}

interface StreakPointsChangeResponse {
  kind: StudentStreakCheckIn["changes"][number]["kind"];
  points: number;
  balance_after: number;
  streak_length: number;
  milestone_days: number | null;
  activity_on: string;
  created_at: string | null;
}

interface StreakCheckInResponse {
  counted: boolean;
  streak: StreakResponse;
  changes: StreakPointsChangeResponse[];
}

/** `GET /candidate/profile/views`: one entry per organisation, latest first. */
interface ProfileViewResponse {
  employer_name: string;
  employer_logo_url?: string | null;
  logo_url?: string | null;
  last_viewed_at: string;
}

interface StreakCalendarDayResponse {
  date: string;
  status: StreakCalendarDayStatus;
  milestone_days: number | null;
}

interface StreakCalendarResponse {
  start: string;
  end: string;
  today: string;
  days: StreakCalendarDayResponse[];
  active_days: number;
  missed_days: number;
  longest_run: number;
}

export interface JobResponse {
  id: string;
  title: string;
  employer_name: string | null;
  employer_logo_url?: string | null;
  description?: string;
  details?: Partial<CandidateJobDetails>;
  skills: string[];
  location: string | null;
  work_mode: JobListing["workMode"];
  experience_min_months: number | null;
  salary_min_minor: number;
  salary_max_minor: number;
  salary_disclosed?: boolean;
  can_apply_externally?: boolean;
  published_at: string;
  deadline?: string | null;
  eligibility: JobListing["eligibility"];
  experience_met?: boolean;
  application_id?: string | null;
  application_stage?: JobListing["applicationStage"];
  screening?: CandidateScreening;
  saved?: boolean;
}

interface RecommendedJobsResponse {
  items: Array<JobResponse & { matched_skills: string[]; match_reasons?: string[] }>;
  has_basis: boolean;
}

export interface ApplicationResponse {
  id: string;
  job_id: string;
  job_title: string | null;
  employer_name: string | null;
  employer_logo_url?: string | null;
  logo_url?: string | null;
  stage: JobApplication["stage"];
  hire_confirmation: JobApplication["hireConfirmation"];
  interview: {
    interview_at: string;
    meeting_url: string;
  } | null;
  created_at: string;
  updated_at: string;
  history?: Array<{
    kind: NonNullable<JobApplication["history"]>[number]["kind"];
    from_stage: JobApplication["stage"] | null;
    to_stage: JobApplication["stage"];
    by: NonNullable<JobApplication["history"]>[number]["by"];
    occurred_at: string;
  }>;
}

interface ApiPage<T> {
  items: T[];
  next_cursor: string | null;
  total: number | null;
}

interface QuestionnaireResponse {
  bank_version: string;
  sections: Array<{
    code: string;
    questions: Array<{
      code: string;
      key: string;
      prompt: string;
      type: QuestionnaireView["sections"][number]["questions"][number]["type"];
      options: Array<{ code: string; label: string }>;
      required: boolean;
      help_text: string | null;
    }>;
  }>;
  answers: Record<string, unknown>;
  submitted: boolean;
  submitted_at: string | null;
  updated_at: string | null;
}

interface InterviewOfferResponse {
  on_sale: boolean;
  price_minor: number | null;
  currency: string;
  will_increase_score: boolean;
  requires_acknowledgement: boolean;
  device_check_passed: boolean;
  device_check_valid_until: string | null;
  sessions_available: number;
  open_session_id: string | null;
}

interface CourseResponse {
  id: string;
  code: string;
  title: string;
  price_minor: number;
  currency: string;
  purchased: boolean;
  completed: boolean;
  locked: boolean;
  lessons_total: number;
  lessons_completed: number;
  percent_complete: number;
}

interface CollegeLinkResponse {
  college_id: string;
  college_name: string | null;
  college_logo_url?: string | null;
  logo_url?: string | null;
  scope: CollegeLink["scope"];
  granted_via: CollegeLink["grantedVia"];
  granted_at: string;
  revoked_at: string | null;
  seat_held: boolean;
}

interface CollegeConsentTermsResponse {
  consent_version: string;
  scope: "ROSTER" | "INDIVIDUAL";
  key: string;
  text: string;
}

function mapProfile(response: StudentProfileResponse): StudentProfile {
  return {
    fullName: response.full_name,
    city: response.city,
    stateCode: response.state_code,
    updatedAt: response.updated_at,
  };
}

function mapScore(response: StudentScoreResponse): StudentScore {
  return {
    status: response.status,
    value: response.value,
    band: response.band,
    computedAt: response.computed_at,
  };
}

function mapStreak(response: StreakResponse): StudentStreak {
  return {
    status: response.status,
    currentStreak: response.current_streak,
    longestStreak: response.longest_streak,
    lastActiveOn: response.last_active_on,
    today: response.today,
    pointsBalance: response.points_balance,
    nextMilestone: response.next_milestone,
    milestones: response.milestones,
    breakPenalty: response.break_penalty,
    rulesVersion: response.rules_version,
  };
}

function mapStreakPointsChange(
  change: StreakPointsChangeResponse,
): StudentStreakCheckIn["changes"][number] {
  return {
    kind: change.kind,
    points: change.points,
    balanceAfter: change.balance_after,
    streakLength: change.streak_length,
    milestoneDays: change.milestone_days,
    activityOn: change.activity_on,
    createdAt: change.created_at,
  };
}

export function mapJob(response: JobResponse): JobListing {
  return {
    id: response.id,
    title: response.title,
    employerName: response.employer_name,
    employerLogoUrl: response.employer_logo_url ?? null,
    description: response.description,
    details: response.details
      ? candidateDetailsWithDefaults(response.details)
      : undefined,
    skills: response.skills,
    location: response.location,
    workMode: response.work_mode,
    experienceMinMonths: response.experience_min_months,
    salaryMinMinor: response.salary_min_minor,
    salaryMaxMinor: response.salary_max_minor,
    salaryDisclosed: response.salary_disclosed ?? true,
    canApplyExternally: response.can_apply_externally ?? false,
    publishedAt: response.published_at,
    deadline: response.deadline ?? null,
    eligibility: response.eligibility,
    experienceMet: response.experience_met,
    applicationId: response.application_id,
    applicationStage: response.application_stage,
    screening: response.screening,
    saved: response.saved ?? false,
  };
}

function mapRecommendedJobs(response: RecommendedJobsResponse): RecommendedJobs {
  return {
    items: response.items.map((job) => ({
      ...mapJob(job),
      matchedSkills: job.matched_skills,
      matchReasons: job.match_reasons ?? [],
    })),
    hasBasis: response.has_basis,
  };
}

export function mapApplication(response: ApplicationResponse): JobApplication {
  return {
    id: response.id,
    jobId: response.job_id,
    jobTitle: response.job_title,
    employerName: response.employer_name,
    employerLogoUrl: response.employer_logo_url ?? response.logo_url ?? null,
    stage: response.stage,
    hireConfirmation: response.hire_confirmation,
    interview: response.interview
      ? {
          interviewAt: response.interview.interview_at,
          meetingUrl: response.interview.meeting_url,
        }
      : null,
    createdAt: response.created_at,
    updatedAt: response.updated_at,
    history: response.history?.map((item) => ({
      kind: item.kind,
      fromStage: item.from_stage,
      toStage: item.to_stage,
      by: item.by,
      occurredAt: item.occurred_at,
    })),
  };
}

function mapQuestionnaire(
  response: QuestionnaireResponse,
): QuestionnaireView {
  return {
    bankVersion: response.bank_version,
    sections: response.sections.map((section) => ({
      code: section.code,
      questions: section.questions.map((question) => ({
        code: question.code,
        key: question.key,
        prompt: question.prompt,
        type: question.type,
        options: question.options,
        required: question.required,
        helpText: question.help_text,
      })),
    })),
    answers: response.answers,
    submitted: response.submitted,
    submittedAt: response.submitted_at,
    updatedAt: response.updated_at,
  };
}

export const studentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getStudentProfile: builder.query<StudentProfile, void>({
      query: () => "/candidate/profile",
      transformResponse: mapProfile,
      providesTags: [{ type: "Student", id: "PROFILE" }],
    }),
    updateStudentName: builder.mutation<StudentProfile, string>({
      query: (fullName) => ({
        url: "/candidate/profile/name",
        method: "PUT",
        body: { full_name: fullName },
      }),
      transformResponse: mapProfile,
      invalidatesTags: [{ type: "Student", id: "PROFILE" }],
    }),
    updateStudentLocation: builder.mutation<
      StudentProfile,
      { city: string | null; stateCode: string | null }
    >({
      query: ({ city, stateCode }) => ({
        url: "/candidate/profile/location",
        method: "PUT",
        body: { city, state_code: stateCode },
      }),
      transformResponse: mapProfile,
      invalidatesTags: [{ type: "Student", id: "PROFILE" }],
    }),
    getStudentProfileViews: builder.query<
      Page<ProfileView>,
      { cursor?: string; limit?: number } | void
    >({
      query: (args) => ({
        url: "/candidate/profile/views",
        params: args
          ? { cursor: args.cursor, limit: args.limit }
          : undefined,
      }),
      transformResponse: (
        response: ApiPage<ProfileViewResponse>,
      ): Page<ProfileView> => ({
        items: response.items.map((view) => ({
          employerName: view.employer_name,
          employerLogoUrl: view.employer_logo_url ?? view.logo_url ?? null,
          lastViewedAt: view.last_viewed_at,
        })),
        nextCursor: response.next_cursor,
        total: response.total,
      }),
      providesTags: [{ type: "Student", id: "PROFILE_VIEWS" }],
    }),
    getStudentScore: builder.query<StudentScore, void>({
      query: () => "/candidate/score/me",
      transformResponse: mapScore,
      providesTags: [{ type: "Student", id: "SCORE" }],
    }),
    getStudentScoreScale: builder.query<ScoreScale, void>({
      query: () => "/candidate/score/scale",
      transformResponse: (response: ScoreScaleResponse): ScoreScale => ({
        lowest: response.lowest,
        highest: response.highest,
        bands: [...response.bands].sort((a, b) => a.lowest - b.lowest),
      }),
      providesTags: [{ type: "Student", id: "SCORE_SCALE" }],
    }),
    getStudentStreakSession: builder.query<StudentStreak, void>({
      query: () => ({
        url: "/candidate/streak/me/check-in",
        method: "POST",
      }),
      transformResponse: (response: StreakCheckInResponse) =>
        mapStreak(response.streak),
      providesTags: [{ type: "Student", id: "STREAK_SESSION" }],
    }),
    getStudentStreakPoints: builder.query<
      StudentStreakCheckIn["changes"],
      number | void
    >({
      query: (limit) => ({
        url: "/candidate/streak/me/points",
        params: { limit: limit ?? 200 },
      }),
      transformResponse: (response: StreakPointsChangeResponse[]) =>
        response.map(mapStreakPointsChange),
      providesTags: [{ type: "Student", id: "STREAK_POINTS" }],
    }),
    getStudentStreakCalendar: builder.query<
      StreakCalendar,
      {
        period?: "week" | "month" | "year";
        /** The server's IST day the period is around. Never the browser's. */
        date?: string;
        /** With `to`, an explicit range instead of a period (the year view). */
        from?: string;
        to?: string;
      }
    >({
      query: (args) => ({
        url: "/candidate/streak/me/calendar",
        params: {
          period: args.period,
          date: args.date,
          from: args.from,
          to: args.to,
        },
      }),
      transformResponse: (response: StreakCalendarResponse): StreakCalendar => ({
        start: response.start,
        end: response.end,
        today: response.today,
        days: response.days.map((day) => ({
          date: day.date,
          status: day.status,
          milestoneDays: day.milestone_days,
        })),
        activeDays: response.active_days,
        missedDays: response.missed_days,
        longestRun: response.longest_run,
      }),
      providesTags: [{ type: "Student", id: "STREAK_CALENDAR" }],
    }),
    getStudentJobs: builder.query<
      Page<JobListing>,
      {
        q?: string;
        location?: string;
        workMode?: string;
        skill?: string;
        minSalaryMinor?: number;
        eligibleOnly?: boolean;
        cursor?: string;
        limit?: number;
      } | void
    >({
      query: (args) => ({
        url: "/candidate/jobs",
        params: args
          ? {
              q: args.q || undefined,
              location: args.location || undefined,
              work_mode: args.workMode || undefined,
              skill: args.skill || undefined,
              min_salary_minor: args.minSalaryMinor,
              eligible_only: args.eligibleOnly,
              cursor: args.cursor,
              limit: args.limit,
            }
          : undefined,
      }),
      transformResponse: (response: ApiPage<JobResponse>) => ({
        items: response.items.map(mapJob),
        nextCursor: response.next_cursor,
        total: response.total,
      }),
      providesTags: [{ type: "Job", id: "STUDENT_LIST" }, { type: "Application", id: "STUDENT_LIST" }],
    }),
    // How many jobs the feed lists for a set of filters (2026-12-15): the number on the filter
    // sheet's button. The same filters as the feed, so it is what scrolling will reach.
    getStudentJobFeedCount: builder.query<
      number,
      {
        q?: string;
        location?: string;
        workMode?: string;
        skill?: string;
        minSalaryMinor?: number;
        eligibleOnly?: boolean;
      }
    >({
      query: (args) => ({
        url: "/candidate/job-feed/count",
        params: {
          q: args.q || undefined,
          location: args.location || undefined,
          work_mode: args.workMode || undefined,
          skill: args.skill || undefined,
          min_salary_minor: args.minSalaryMinor,
          eligible_only: args.eligibleOnly,
        },
      }),
      transformResponse: (response: { count: number }) => response.count,
      keepUnusedDataFor: 30,
      providesTags: [{ type: "Job", id: "STUDENT_LIST" }, { type: "Application", id: "STUDENT_LIST" }],
    }),
    getStudentJobFeed: builder.query<
      Page<JobListing | ExternalJobSummary>,
      {
        q?: string;
        location?: string;
        workMode?: string;
        skill?: string;
        minSalaryMinor?: number;
        eligibleOnly?: boolean;
        /** The order to read in; the job engine's own ("relevant") when left out. */
        sort?: JobSort;
        cursor?: string;
        limit?: number;
      } | void
    >({
      query: (args) => ({
        url: "/candidate/job-feed",
        params: args
          ? {
              q: args.q || undefined,
              location: args.location || undefined,
              work_mode: args.workMode || undefined,
              skill: args.skill || undefined,
              min_salary_minor: args.minSalaryMinor,
              eligible_only: args.eligibleOnly,
              sort: args.sort && args.sort !== "relevant" ? args.sort : undefined,
              cursor: args.cursor,
              limit: args.limit,
            }
          : undefined,
      }),
      transformResponse: (response: ApiPage<JobResponse | ExternalJobSummary>) => ({
        items: response.items.map((job) => "provider" in job ? job : mapJob(job)),
        nextCursor: response.next_cursor,
        total: response.total,
      }),
      providesTags: [{ type: "Job", id: "STUDENT_LIST" }, { type: "Application", id: "STUDENT_LIST" }],
    }),
    // The curated Indian city catalogue for city fields (2026-11-23). Public.
    getReferenceCities: builder.query<Array<{ key: string; label: string; state_code: string }>, string>({
      query: (q) => ({ url: "/reference/cities", params: { q, limit: 8 } }),
      transformResponse: (response: { items: Array<{ key: string; label: string; state_code: string }> }) =>
        response.items,
      keepUnusedDataFor: 600,
    }),
    // Skills live jobs ask for, for the board's skill filter (2026-11-23).
    getStudentJobSkills: builder.query<string[], { q?: string; limit?: number } | void>({
      query: (args) => ({
        url: "/candidate/jobs/skills",
        params: { q: args?.q || undefined, limit: args?.limit ?? 40 },
      }),
      transformResponse: (response: { items: string[] }) => response.items,
      providesTags: [{ type: "Job", id: "STUDENT_SKILLS" }],
    }),
    getJobsSimilarToApplied: builder.query<RecommendedJobs, { limit: number; eligibleOnly?: boolean }>({
      query: ({ limit, eligibleOnly }) => ({
        url: "/candidate/recommended-jobs/similar-to-applied",
        params: { limit, eligible_only: eligibleOnly },
      }),
      transformResponse: mapRecommendedJobs,
      providesTags: [
        { type: "Job", id: "RECOMMENDED_SIMILAR" },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    getJobsMatchingProfile: builder.query<RecommendedJobs, { limit: number; eligibleOnly?: boolean }>({
      query: ({ limit, eligibleOnly }) => ({
        url: "/candidate/recommended-jobs/matching-profile",
        params: { limit, eligible_only: eligibleOnly },
      }),
      transformResponse: mapRecommendedJobs,
      providesTags: [
        { type: "Job", id: "RECOMMENDED_PROFILE" },
        { type: "Student", id: "CAREER" },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    getStudentJob: builder.query<JobListing, string>({
      query: (jobId) => `/candidate/jobs/${jobId}`,
      transformResponse: mapJob,
      providesTags: (_result, _error, jobId) => [
        { type: "Job", id: jobId },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    /**
     * The bookmark (2026-12-01): `PUT`/`DELETE /candidate/jobs/{id}/saved`.
     * Optimistic: the job's cached `saved` flips at once and is put back if
     * the request fails. Saving needs a subscription; removing never does.
     */
    setStudentJobSaved: builder.mutation<
      { job_id: string; saved: boolean; saved_at: string | null },
      { jobId: string; saved: boolean }
    >({
      query: ({ jobId, saved }) => ({
        url: `/candidate/jobs/${jobId}/saved`,
        method: saved ? "PUT" : "DELETE",
      }),
      async onQueryStarted({ jobId, saved }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          studentApi.util.updateQueryData("getStudentJob", jobId, (draft) => {
            draft.saved = saved;
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),
    getStudentApplications: builder.query<
      Page<JobApplication>,
      { cursor?: string; limit?: number; status?: "ACTIVE" | "CLOSED" } | void
    >({
      query: (args) => ({
        url: "/candidate/applications",
        params: args ?? undefined,
      }),
      transformResponse: (response: ApiPage<ApplicationResponse>) => ({
        items: response.items.map(mapApplication),
        nextCursor: response.next_cursor,
        total: response.total,
      }),
      providesTags: [{ type: "Application", id: "STUDENT_LIST" }],
    }),
    getStudentApplicationCount: builder.query<
      { count: number; hasMore: boolean },
      "ALL" | "ACTIVE" | "CLOSED"
    >({
      query: (status) => ({
        url: "/candidate/applications",
        params: { limit: 100, status: status === "ALL" ? undefined : status },
      }),
      transformResponse: (page: ApiPage<ApplicationResponse>) => ({
        count: page.items.length,
        hasMore: Boolean(page.next_cursor),
      }),
      providesTags: [{ type: "Application", id: "STUDENT_LIST" }],
    }),
    getStudentApplication: builder.query<JobApplication, string>({
      query: (applicationId) =>
        `/candidate/applications/${applicationId}`,
      transformResponse: mapApplication,
      providesTags: (_result, _error, applicationId) => [
        { type: "Application", id: applicationId },
      ],
    }),
    /** A job id alone for a job with no questions, or the id and the
     * answers (`toSubmission`). A repeat is safe: 200 and the same one. */
    applyToStudentJob: builder.mutation<
      JobApplication,
      string | { jobId: string; screening?: ScreeningSubmission | null }
    >({
      query: (arg) => {
        const { jobId, screening } = typeof arg === "string" ? { jobId: arg, screening: null } : arg;
        return {
          url: "/candidate/applications",
          method: "POST",
          body: screening ? { job_id: jobId, screening } : { job_id: jobId },
        };
      },
      transformResponse: mapApplication,
      invalidatesTags: (_result, _error, arg) => [
        { type: "Application", id: "STUDENT_LIST" },
        { type: "Job", id: typeof arg === "string" ? arg : arg.jobId },
      ],
    }),
    withdrawStudentApplication: builder.mutation<JobApplication, string>({
      query: (applicationId) => ({
        url: `/candidate/applications/${applicationId}/withdraw`,
        method: "POST",
      }),
      transformResponse: mapApplication,
      invalidatesTags: (_result, _error, applicationId) => [
        { type: "Application", id: applicationId },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    confirmStudentHire: builder.mutation<JobApplication, string>({
      query: (applicationId) => ({
        url: `/candidate/applications/${applicationId}/hire/confirm`,
        method: "POST",
      }),
      transformResponse: mapApplication,
      invalidatesTags: (_result, _error, applicationId) => [
        { type: "Application", id: applicationId },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    disputeStudentHire: builder.mutation<JobApplication, string>({
      query: (applicationId) => ({
        url: `/candidate/applications/${applicationId}/hire/dispute`,
        method: "POST",
      }),
      transformResponse: mapApplication,
      invalidatesTags: (_result, _error, applicationId) => [
        { type: "Application", id: applicationId },
        { type: "Application", id: "STUDENT_LIST" },
      ],
    }),
    getQuestionnaire: builder.query<QuestionnaireView, void>({
      query: () => "/candidate/questionnaire",
      transformResponse: mapQuestionnaire,
      providesTags: [{ type: "Student", id: "QUESTIONNAIRE" }],
    }),
    saveQuestionnaireAnswers: builder.mutation<
      QuestionnaireView,
      {
        answers: Record<string, unknown>;
        __suppressSuccessFeedback?: boolean;
      }
    >({
      query: (payload) => ({
        url: "/candidate/questionnaire/answers",
        method: "PUT",
        body: { answers: payload.answers },
      }),
      transformResponse: mapQuestionnaire,
      invalidatesTags: [{ type: "Student", id: "QUESTIONNAIRE" }],
    }),
    submitQuestionnaire: builder.mutation<QuestionnaireView, void>({
      query: () => ({
        url: "/candidate/questionnaire/submit",
        method: "POST",
      }),
      transformResponse: mapQuestionnaire,
      invalidatesTags: [{ type: "Student", id: "QUESTIONNAIRE" }],
    }),
    getInterviewOffer: builder.query<InterviewOffer, string | void>({
      query: (scope) => ({
        url: "/candidate/interview/offer",
        headers: scope ? { "X-Interview-Device": scope } : undefined,
      }),
      transformResponse: (response: InterviewOfferResponse) => ({
        onSale: response.on_sale,
        priceMinor: response.price_minor,
        currency: response.currency,
        willIncreaseScore: response.will_increase_score,
        requiresAcknowledgement: response.requires_acknowledgement,
        deviceCheckPassed: response.device_check_passed,
        deviceCheckValidUntil: response.device_check_valid_until,
        sessionsAvailable: response.sessions_available,
        openSessionId: response.open_session_id,
      }),
      providesTags: [{ type: "Student", id: "INTERVIEW_OFFER" }],
    }),
    getStudentCourses: builder.query<Course[], void>({
      query: () => "/candidate/courses",
      transformResponse: (response: CourseResponse[]) =>
        response.map((course) => ({
          id: course.id,
          code: course.code,
          title: course.title,
          priceMinor: course.price_minor,
          currency: course.currency,
          purchased: course.purchased,
          completed: course.completed,
          locked: course.locked,
          lessonsTotal: course.lessons_total,
          lessonsCompleted: course.lessons_completed,
          percentComplete: course.percent_complete,
        })),
      providesTags: [{ type: "Student", id: "COURSES" }],
    }),
    getStudentCollegeLinks: builder.query<CollegeLink[], void>({
      query: () => "/candidate/colleges",
      transformResponse: (response: CollegeLinkResponse[]) =>
        response.map((link) => ({
          collegeId: link.college_id,
          collegeName: link.college_name,
          collegeLogoUrl: link.college_logo_url ?? link.logo_url ?? null,
          scope: link.scope,
          grantedVia: link.granted_via,
          grantedAt: link.granted_at,
          revokedAt: link.revoked_at,
          seatHeld: link.seat_held,
        })),
      providesTags: [{ type: "Student", id: "COLLEGES" }],
    }),
    getCollegeConsentTerms: builder.query<CollegeConsentTermsResponse, "ROSTER" | "INDIVIDUAL">({
      query: (scope) => ({ url: "/candidate/colleges/consent-terms", params: { scope } }),
    }),
    linkStudentCollegeByReferral: builder.mutation<CollegeLink, { code: string; consentVersion: string }>({
      query: ({ code, consentVersion }) => ({
        url: "/candidate/colleges/link",
        method: "POST",
        body: { code, consent_version: consentVersion },
      }),
      transformResponse: (link: CollegeLinkResponse) => ({
        collegeId: link.college_id,
        collegeName: link.college_name,
        collegeLogoUrl: link.college_logo_url ?? link.logo_url ?? null,
        scope: link.scope,
        grantedVia: link.granted_via,
        grantedAt: link.granted_at,
        revokedAt: link.revoked_at,
        seatHeld: link.seat_held,
      }),
      invalidatesTags: [{ type: "Student", id: "COLLEGES" }, { type: "Billing" }],
    }),
    getCollegeInvitations: builder.query<CollegeInvitation[], void>({
      query: () => "/candidate/colleges/invitations",
      transformResponse: (response: { id: string; college_name: string; college_logo_url?: string | null; logo_url?: string | null; sent_at: string; expires_at: string }[]) =>
        response.map((item) => ({ id: item.id, collegeName: item.college_name, collegeLogoUrl: item.college_logo_url ?? item.logo_url ?? null, sentAt: item.sent_at, expiresAt: item.expires_at })),
      providesTags: [{ type: "Student", id: "COLLEGE_INVITATIONS" }],
    }),
    acceptCollegeInvitation: builder.mutation<void, { id: string; consentVersion: string }>({
      query: ({ id, consentVersion }) => ({ url: `/candidate/colleges/invitations/${id}/accept`, method: "POST", body: { consent_version: consentVersion } }),
      invalidatesTags: [{ type: "Student", id: "COLLEGES" }, { type: "Student", id: "COLLEGE_INVITATIONS" }, { type: "Billing" }],
    }),
    declineCollegeInvitation: builder.mutation<void, string>({
      query: (id) => ({ url: `/candidate/colleges/invitations/${id}/decline`, method: "POST" }),
      invalidatesTags: [{ type: "Student", id: "COLLEGE_INVITATIONS" }],
    }),
    grantCollegeIndividualVisibility: builder.mutation<void, { collegeId: string; consentVersion: string }>({
      query: ({ collegeId, consentVersion }) => ({ url: `/candidate/colleges/${collegeId}/individual-visibility`, method: "POST", body: { consent_version: consentVersion } }),
      invalidatesTags: [{ type: "Student", id: "COLLEGES" }],
    }),
    revokeCollegeConsent: builder.mutation<void, { collegeId: string; scope: "ROSTER" | "INDIVIDUAL" }>({
      query: ({ collegeId, scope }) => ({ url: `/candidate/colleges/${collegeId}/revoke`, method: "POST", body: { scope } }),
      invalidatesTags: [{ type: "Student", id: "COLLEGES" }, { type: "Billing" }],
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetStudentProfileQuery,
  useUpdateStudentNameMutation,
  useUpdateStudentLocationMutation,
  useGetStudentScoreQuery,
  useGetStudentScoreScaleQuery,
  useGetStudentStreakSessionQuery,
  useGetStudentStreakPointsQuery,
  useGetStudentStreakCalendarQuery,
  useGetStudentProfileViewsQuery,
  useGetStudentJobsQuery,
  useGetStudentJobSkillsQuery,
  useGetReferenceCitiesQuery,
  useGetJobsSimilarToAppliedQuery,
  useGetJobsMatchingProfileQuery,
  useLazyGetStudentJobsQuery,
  useLazyGetStudentJobFeedQuery,
  useGetStudentJobFeedCountQuery,
  useGetStudentJobQuery,
  useLazyGetStudentJobQuery,
  useGetStudentApplicationsQuery,
  useGetStudentApplicationCountQuery,
  useLazyGetStudentApplicationsQuery,
  useGetStudentApplicationQuery,
  useApplyToStudentJobMutation,
  useSetStudentJobSavedMutation,
  useWithdrawStudentApplicationMutation,
  useConfirmStudentHireMutation,
  useDisputeStudentHireMutation,
  useGetQuestionnaireQuery,
  useSaveQuestionnaireAnswersMutation,
  useSubmitQuestionnaireMutation,
  useGetInterviewOfferQuery,
  useGetStudentCoursesQuery,
  useGetStudentCollegeLinksQuery,
  useGetCollegeConsentTermsQuery,
  useLinkStudentCollegeByReferralMutation,
  useGetCollegeInvitationsQuery,
  useAcceptCollegeInvitationMutation,
  useDeclineCollegeInvitationMutation,
  useGrantCollegeIndividualVisibilityMutation,
  useRevokeCollegeConsentMutation,
} = studentApi;

export interface CollegeInvitation {
  id: string;
  collegeName: string;
  collegeLogoUrl?: string | null;
  sentAt: string;
  expiresAt: string;
}
