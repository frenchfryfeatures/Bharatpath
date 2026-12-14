import { baseApi } from "@/store/api/base-api";

/* `support.domain` on the backend (2026-11-26). */
export type SupportTopic = "PROFILE_REVIEW" | "APPLICATION" | "PAYMENT" | "ACCOUNT" | "OTHER";
export type SupportThreadState = "OPEN" | "ANSWERED" | "CLOSED";

export type SupportThreadSummary = {
  id: string;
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

export type SupportThread = SupportThreadSummary & { messages: SupportMessage[] };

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
  }),
});

export const {
  useGetSupportThreadsQuery,
  useGetSupportThreadQuery,
  useStartSupportThreadMutation,
  usePostSupportMessageMutation,
} = supportApi;
