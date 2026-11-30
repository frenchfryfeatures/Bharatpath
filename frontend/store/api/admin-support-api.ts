import { baseApi } from "@/store/api/base-api";

import type {
  SupportThreadState,
  SupportTopic,
} from "@/store/student/support.api";

/* `/admin/support/*` (2026-11-26; tickets 2026-11-27), capability `support`. */
export type SupportPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type StaffSupportThreadRow = {
  id: string;
  ticket_number: number;
  /** `BP-000042` */
  reference: string;
  priority: SupportPriority;
  assigned_to: string | null;
  assigned_to_email: string | null;
  user_id: string;
  candidate_name: string | null;
  candidate_email: string | null;
  subject: string;
  topic: SupportTopic;
  state: SupportThreadState;
  created_at: string;
  last_message_at: string;
  last_author: "USER" | "STAFF";
  /** The candidate wrote since staff last opened it. */
  unread: boolean;
  closed_at: string | null;
};

export type StaffSupportThread = StaffSupportThreadRow & {
  messages: Array<{
    id: string;
    author: "USER" | "STAFF";
    author_id: string;
    body: string;
    created_at: string;
  }>;
  live_integrity_signals: Record<string, number>;
  history: StaffSupportHistoryItem[];
  /** The candidate's other tickets, newest first. */
  other_tickets: Array<{
    id: string;
    reference: string;
    subject: string;
    state: SupportThreadState;
    created_at: string;
  }>;
};

export type StaffSupportHistoryItem = {
  id: string;
  kind:
    | "CREATED"
    | "USER_MESSAGE"
    | "STAFF_REPLY"
    | "CLOSED"
    | "REOPENED"
    | "PRIORITY_CHANGED"
    | "ASSIGNED"
    | "NOTE";
  actor: "USER" | "STAFF";
  actor_id: string;
  actor_email: string | null;
  from_state: SupportThreadState | null;
  to_state: SupportThreadState | null;
  detail: { from: string | null; to: string | null } | null;
  /** An internal note's words. Never shown to the candidate. */
  note: string | null;
  created_at: string;
};

export type SupportCounts = {
  open: number;
  unread: number;
  unassigned: number;
  mine: number;
  urgent: number;
};

export type StaffSupportQuery = {
  state?: SupportThreadState;
  topic?: SupportTopic;
  priority?: SupportPriority;
  /** `me`, `none`, or a staff user id. */
  assignee?: string;
  q?: string;
  cursor?: string;
  limit?: number;
};

export const adminSupportApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getStaffSupportThreads: builder.query<
      { items: StaffSupportThreadRow[]; next_cursor: string | null },
      StaffSupportQuery
    >({
      query: (params) => ({ url: "/admin/support/threads", params }),
      providesTags: ["Support"],
    }),
    getStaffSupportCounts: builder.query<SupportCounts, void>({
      query: () => "/admin/support/counts",
      providesTags: ["Support"],
    }),
    getStaffSupportThread: builder.query<StaffSupportThread, string>({
      query: (id) => `/admin/support/threads/${id}`,
      providesTags: ["Support"],
    }),
    replyStaffSupport: builder.mutation<
      StaffSupportThread,
      { id: string; body: string; close: boolean }
    >({
      query: ({ id, ...body }) => ({
        url: `/admin/support/threads/${id}/reply`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Support"],
    }),
    getSupportAgents: builder.query<
      Array<{ user_id: string; email: string | null }>,
      void
    >({
      query: () => "/admin/support/agents",
    }),
    updateStaffSupportTicket: builder.mutation<
      StaffSupportThread,
      {
        id: string;
        priority?: SupportPriority;
        assigned_to?: string;
        unassign?: boolean;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/admin/support/threads/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Support"],
    }),
    addStaffSupportNote: builder.mutation<
      StaffSupportThread,
      { id: string; note: string }
    >({
      query: ({ id, note }) => ({
        url: `/admin/support/threads/${id}/notes`,
        method: "POST",
        body: { note },
      }),
      invalidatesTags: ["Support"],
    }),
    setStaffSupportClosed: builder.mutation<
      StaffSupportThread,
      { id: string; closed: boolean }
    >({
      query: ({ id, closed }) => ({
        url: `/admin/support/threads/${id}/${closed ? "close" : "reopen"}`,
        method: "POST",
      }),
      invalidatesTags: ["Support"],
    }),
  }),
});

export const {
  useGetStaffSupportThreadsQuery,
  useGetStaffSupportCountsQuery,
  useGetStaffSupportThreadQuery,
  useReplyStaffSupportMutation,
  useSetStaffSupportClosedMutation,
  useGetSupportAgentsQuery,
  useUpdateStaffSupportTicketMutation,
  useAddStaffSupportNoteMutation,
} = adminSupportApi;
