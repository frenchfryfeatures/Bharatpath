import { baseApi } from "@/store/api/base-api";

/* `support.domain` on the backend (2026-11-26). */
export type SupportTopic = "PROFILE_REVIEW" | "APPLICATION" | "PAYMENT" | "ACCOUNT" | "OTHER";
export type SupportThreadState = "OPEN" | "ANSWERED" | "CLOSED";

export type SupportThreadSummary = {
  id: string;
  /** The ticket number to quote, `BP-000042`. */
  reference: string;
  subject: string;
  topic: SupportTopic;
  state: SupportThreadState;
  created_at: string;
  last_message_at: string;
  /** Support wrote since you last opened it. */
  unread: boolean;
};

export type SupportMessage = {
  id: string;
  /** SUPPORT is BharatPath, never a named person. */
  author: "USER" | "SUPPORT";
  body: string;
  created_at: string;
};

/** When it was opened, closed and opened again. */
export type SupportHistoryItem = {
  kind: "CREATED" | "CLOSED" | "REOPENED";
  by: "YOU" | "SUPPORT";
  at: string;
};

export type SupportThread = SupportThreadSummary & {
  messages: SupportMessage[];
  history: SupportHistoryItem[];
  closed_at: string | null;
};

/* `MyDisputeResponse` on the backend. */
export type MyDispute = {
  id: string;
  kind: "HIRE" | "PAYMENT" | "ACCOUNT" | "OTHER";
  /** HIRE_DISPUTE: they disputed a hire, and the server wrote the description about them. */
  source: "RAISED" | "HIRE_DISPUTE";
  application_id: string | null;
  description: string;
  state: "OPEN" | "IN_REVIEW" | "RESOLVED" | "REJECTED";
  /** Our reply. It and `resolved_at` are there once RESOLVED or REJECTED, never before. */
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type EmployerBlock = { job_id: string; name: string };

export const supportApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSupportThreads: builder.query<{ items: SupportThreadSummary[]; unread_count: number }, void>({
      query: () => "/candidate/support/threads",
      providesTags: ["Support"],
    }),
    getSupportThread: builder.query<SupportThread, string>({
      query: (id) => `/candidate/support/threads/${id}`,
      providesTags: ["Support"],
    }),
    startSupportThread: builder.mutation<
      SupportThread,
      { topic: SupportTopic; subject: string; body: string }
    >({
      query: (body) => ({ url: "/candidate/support/threads", method: "POST", body }),
      invalidatesTags: ["Support"],
    }),
    postSupportMessage: builder.mutation<SupportThread, { id: string; body: string }>({
      query: ({ id, body }) => ({
        url: `/candidate/support/threads/${id}/messages`,
        method: "POST",
        body: { body },
      }),
      invalidatesTags: ["Support"],
    }),
    /** They say it is solved. Writing again reopens it. */
    closeSupportThread: builder.mutation<SupportThread, string>({
      query: (id) => ({ url: `/candidate/support/threads/${id}/close`, method: "POST" }),
      invalidatesTags: ["Support"],
    }),
    employerBlocks: builder.query<EmployerBlock[], string | void>({
      query: (job) => ({
        url: "/candidate/applications/employer-blocks",
        params: job ? { job_id: job } : undefined,
      }),
      providesTags: [{ type: "Student", id: "EMPLOYER_BLOCKS" }],
    }),
    changeEmployerBlock: builder.mutation<void, { job: string; block: boolean }>({
      query: ({ job, block }) => ({
        url: "/candidate/applications/employer-blocks/" + encodeURIComponent(job),
        method: block ? "PUT" : "DELETE",
      }),
      invalidatesTags: (_data, error) => error ? [] : ["Application", "Job", "Student"],
    }),
    reportMessage: builder.mutation<MyDispute, string>({
      query: (description) => ({
        url: "/disputes",
        method: "POST",
        body: { kind: "OTHER", description },
      }),
      invalidatesTags: ["Support"],
    }),
    getMyDisputes: builder.query<MyDispute[], void>({
      query: () => "/disputes",
      providesTags: ["Support"],
    }),
  }),
});

export const {
  useGetSupportThreadsQuery,
  useGetSupportThreadQuery,
  useStartSupportThreadMutation,
  usePostSupportMessageMutation,
  useCloseSupportThreadMutation,
  useGetMyDisputesQuery,
  useReportMessageMutation,
  useLazyEmployerBlocksQuery,
  useChangeEmployerBlockMutation,
} = supportApi;
