import type { ThunkDispatch, UnknownAction } from "@reduxjs/toolkit";

import type { CareerDetails } from "@/features/student/profile/career-api";
import { baseApi } from "@/store/api/base-api";

/*
 * Where a student goes next, decided by the server: the same answer opens the
 * site, follows sign-up and stands before Home. `docs/backend-guide/05`,
 * `GET /candidate/onboarding`. The app reads the same routes.
 */
export type OnboardingNextStep = "RESUME" | "REVIEW" | "PAYMENT" | "HOME";

export interface MissingField {
  key: string;
  label: string;
  /** Asked in the resume's own section, or among "A few more details". */
  held_by: "RESUME" | "DETAILS";
}

export interface OnboardingState {
  next_step: OnboardingNextStep;
  /** NONE: no resume. WAITING: one to check. SAVED: one they approved. */
  resume_state: "NONE" | "WAITING" | "SAVED";
  /** The resume to open on "Check your details". Null: show the draft. */
  review_version_id: string | null;
  /** The quick screen they stopped at. */
  quick_step: number | null;
  has_access: boolean;
  through_college: boolean;
  profile_percent: number;
  missing_fields: MissingField[];
  /** They paid and approved a resume, and nothing has been scored yet. */
  score_due: boolean;
  /** Null: draw no strip. Never a number of our own. */
  applications_yesterday: number | null;
}

export interface ApproveResumeRequest {
  /** The draft the student is looking at: 409 when another device changed it. */
  expected_updated_at?: string | null;
  /** Only for "Use my file as it is", when the file could not be read. */
  resume_version_id?: string;
  /** Only the answers they gave: the server keeps the rest as they are. */
  details?: CareerDetails;
  __suppressSuccessFeedback?: boolean;
}

export const studentOnboardingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getOnboardingState: builder.query<OnboardingState, boolean | void>({
      // True on Check your details: what is missing from the page, not from the saved profile.
      query: (check) => check ? "/candidate/onboarding?check=true" : "/candidate/onboarding",
      // Billing too: whatever settles a payment, on any page, opens the next step.
      providesTags: [{ type: "Student", id: "ONBOARDING" }, { type: "Billing", id: "CANDIDATE_SUBSCRIPTION" }],
    }),

    /** "This is right, continue". Safe to send twice. */
    approveResume: builder.mutation<OnboardingState, ApproveResumeRequest>({
      query: ({ expected_updated_at, resume_version_id, details }) => ({
        url: "/candidate/onboarding/approve",
        method: "POST",
        body: { expected_updated_at, resume_version_id, details },
      }),
      onQueryStarted: (_request, { dispatch, queryFulfilled }) => keepAnswer(dispatch, queryFulfilled),
      // A refusal changed nothing, and they are still on the page they typed in.
      invalidatesTags: (_state, error) => error ? [] : [
        { type: "Student", id: "PROFILE" },
        { type: "Student", id: "CAREER" },
        { type: "Student", id: "CAREER_LISTS" },
        { type: "Student", id: "BUILDER_DRAFT" },
        { type: "Student", id: "RESUME_VERSIONS" },
        { type: "Student", id: "RESUME_FILES" },
        { type: "Student", id: "RESUME_SCORING_WINDOW" },
        { type: "Student", id: "SCORE" },
        { type: "Job", id: "STUDENT_LIST" },
      ],
    }),

    /** After paying, or a college seat: sends the approved resume to be scored. */
    finishOnboarding: builder.mutation<OnboardingState, void>({
      query: () => ({ url: "/candidate/onboarding/finish", method: "POST" }),
      onQueryStarted: (_nothing, { dispatch, queryFulfilled }) => keepAnswer(dispatch, queryFulfilled),
      invalidatesTags: (_state, error) => error ? [] : [
        { type: "Student", id: "RESUME_VERSIONS" },
        { type: "Student", id: "RESUME_FILES" },
        { type: "Student", id: "RESUME_SCORING_WINDOW" },
        { type: "Student", id: "SCORE" },
      ],
    }),
  }),
  overrideExisting: false,
});

/**
 * Both answer with the next step, so nobody waits for a second request. One
 * asked before them would land later with the old step, so it is stopped.
 */
async function keepAnswer(
  dispatch: ThunkDispatch<unknown, unknown, UnknownAction>,
  answered: PromiseLike<{ data: OnboardingState }>,
): Promise<void> {
  let state: OnboardingState;
  try {
    state = (await answered).data;
  } catch {
    return; // Whoever asked shows why.
  }
  const older = dispatch(studentOnboardingApi.util.getRunningQueryThunk("getOnboardingState", undefined));
  older?.abort();
  await older;
  dispatch(studentOnboardingApi.util.upsertQueryEntries([{ endpointName: "getOnboardingState", arg: undefined, value: state }]));
}

export const {
  useGetOnboardingStateQuery,
  useLazyGetOnboardingStateQuery,
  useApproveResumeMutation,
  useFinishOnboardingMutation,
} = studentOnboardingApi;
