import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

import { getFreshToken } from "@/lib/auth/refresh-session";
import { PROFILE_REVIEW_SUPPORT_HREF } from "@/features/student/support/links";

import type {
  Notification,
  NotificationInboxItem,
  NotificationInboxPage,
  NotificationPreferenceChanges,
  NotificationPreferences,
  NotificationResponse,
  NotificationType,
} from "@/features/notifications/types/notification.types";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "https://bharatpath-api.duckdns.org/api/v1";

function notificationType(templateCode: string): NotificationType {
  if (templateCode.includes("SHORTLIST_INVITED")) return "JOB";
  if (templateCode.includes("APPLICATION")) return "HIRING";
  if (templateCode.includes("PAYMENT") || templateCode.includes("DEBIT")) {
    return "PAYMENT";
  }
  if (templateCode.includes("COLLEGE_STUDENT")) return "STUDENT_LINKED";
  if (templateCode.includes("KYB") || templateCode.includes("DISPUTE")) {
    return "SECURITY";
  }
  if (templateCode.includes("INTERVIEW")) return "JOB";
  return "SYSTEM";
}

function toNotification(item: NotificationInboxItem): Notification {
  return {
    id: item.id,
    heading: item.heading,
    templateCode: item.template_code,
    type: notificationType(item.template_code),
    title: item.subject ? `${item.subject} — ${item.body}` : item.body,
    timestamp: item.created_at,
    read: item.read_at !== null,
    href: notificationHref(item),
    destination: item.destination,
  };
}

export type NotificationPortal = "student" | "employer" | "college" | "admin";

/** Billing is the one destination every paying dashboard has its own page for. */
const BILLING_HREF: Record<NotificationPortal, string | undefined> = {
  student: "/student/subscription",
  employer: "/employer/settings",
  college: "/college/settings?tab=billing",
  admin: undefined,
};

/** Where tapping a notification goes, for the templates that have a destination. */
export function notificationHref(
  item: Pick<NotificationInboxItem, "template_code" | "destination">,
  portal: NotificationPortal = "student",
): string | undefined {
  const { destination, template_code: templateCode } = item;
  const id = destination?.id ? encodeURIComponent(destination.id) : undefined;
  if (destination?.kind === "SUBSCRIPTION") return BILLING_HREF[portal];
  if (portal === "employer" && destination?.kind === "APPLICATION") {
    return id ? `/employer/applications?application=${id}` : "/employer/applications";
  }
  if (portal === "student" && templateCode === "IN_APP_PROFILE_UNDER_REVIEW")
    return PROFILE_REVIEW_SUPPORT_HREF;
  if (portal === "admin" && templateCode === "IN_APP_INTEGRITY_REVIEW")
    return "/admin/queue?tab=integrity";
  if (portal === "admin" && templateCode === "IN_APP_SUPPORT_ESCALATION") return "/admin/support";
  if (portal === "admin" && destination?.kind === "STAFF_SUPPORT")
    return id ? `/admin/support?thread=${id}` : "/admin/support";
  if (portal === "admin" && destination?.kind === "DISPUTES") return "/admin/disputes";
  if (portal === "college" && destination?.kind === "ROSTER") return "/college/students";
  if (portal === "employer" && destination?.kind === "HIRING") return "/employer/applications";
  // Every other server destination is a candidate's screen.
  if (portal !== "student" && destination && destination.kind !== "INBOX") return undefined;
  // Business templates keep their portal routes even when the server sends INBOX.
  if (destination && destination.kind !== "INBOX") {
    switch (destination.kind) {
      case "JOBS":
        return "/student/jobs";
      case "COLLEGE_INVITATIONS":
        return "/student/college";
      case "INVITES":
        return "/student/invites";
      case "COURSES":
        return "/student/courses";
      case "COURSE":
        return id ? `/student/courses/${id}` : "/student/courses";
      case "INTERVIEWS":
        return "/student/interview";
      case "PRIVACY":
        return "/student/profile/privacy-policy#your-data";
      case "DISPUTES":
        return "/student/support";
      case "APPLICATION":
        return id ? `/student/board/${id}` : "/student/board";
      case "APPLICATIONS":
        return "/student/board";
      case "JOB":
        return id ? `/student/jobs/${id}` : "/student/jobs";
      case "AI_INTERVIEW":
        return id ? `/student/ai-interviews/${id}` : "/student/ai-interviews";
      case "INTERVIEW_REPORT":
        return id ? `/student/interview/${id}/feedback` : "/student/interview";
      case "PROFILE":
        return "/student/profile";
      case "STREAK":
        return "/student/streak";
      case "SUPPORT":
        return id ? `/student/support?thread=${id}` : "/student/support";
    }
  }
  if (destination?.kind === "INBOX" && !templateCode.startsWith("IN_APP_KYB_")) return undefined;
  switch (templateCode) {
    case "IN_APP_SHORTLIST_INVITED":
      return "/student/invites";
    // Staff: a new or corrected verification is waiting in the KYB queue.
    case "IN_APP_KYB_SUBMITTED":
    case "IN_APP_KYB_RESUBMITTED":
      return "/admin/queue?tab=kyb";
    // Owner: sent back or rejected, the fix happens on the verification page.
    case "IN_APP_KYB_APPROVED":
    case "IN_APP_KYB_NEEDS_INFO":
    case "IN_APP_KYB_REJECTED":
      return "/employer/settings";
    default:
      return undefined;
  }
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_BASE_URL,

  credentials: "include",

  prepareHeaders: async (headers) => {
    headers.set("Accept", "application/json");

    const bearerToken = (await getFreshToken()) ?? process.env.NEXT_PUBLIC_API_BEARER_TOKEN;
    if (bearerToken) {
      headers.set("Authorization", `Bearer ${bearerToken}`);
    }

    return headers;
  },
});

export const notificationApi = createApi({
  refetchOnFocus: true,
  refetchOnReconnect: true,
  refetchOnMountOrArgChange: 30,

  reducerPath: "notificationApi",

  baseQuery: rawBaseQuery,

  tagTypes: ["Notifications", "NotificationPreferences"],

  endpoints: (builder) => ({
    getNotifications: builder.query<
      NotificationResponse,
      {
        limit?: number;
        cursor?: string;
      }
    >({
      query: ({ limit = 10, cursor } = {}) => ({
        url: "/notifications",
        method: "GET",
        params: {
          limit,
          ...(cursor ? { cursor } : {}),
        },
      }),

      transformResponse: (response: NotificationInboxPage): NotificationResponse => ({
        notifications: response.items.map(toNotification),
        unreadCount: response.unread,
        nextCursor: response.next_cursor,
      }),

      providesTags: ["Notifications"],
    }),

    readThrough: builder.mutation<void, string>({
      query: (through) => ({ url: "/notifications/read-all", method: "POST", params: { through } }),
      invalidatesTags: ["Notifications"],
    }),
    engageNotice: builder.mutation<
      Notification,
      { id: string; action: "OPEN" | "DISMISS" | "DISPLAY" }
    >({
      query: ({ id, action }) => ({
        url: `/notifications/${id}/engagement`,
        method: "POST",
        params: { action },
      }),
      transformResponse: (response: NotificationInboxItem) => toNotification(response),
      invalidatesTags: (_, __, { action }) => (action === "DISPLAY" ? [] : ["Notifications"]),
    }),
    markNotificationRead: builder.mutation<Notification, string>({
      query: (notificationId) => ({
        url: `/notifications/${notificationId}/read`,
        method: "POST",
      }),

      transformResponse: (response: NotificationInboxItem) => toNotification(response),

      invalidatesTags: ["Notifications"],
    }),

    getNotificationPreferences: builder.query<NotificationPreferences, void>({
      query: () => ({
        url: "/notifications/preferences",
        method: "GET",
      }),

      providesTags: ["NotificationPreferences"],
    }),

    updateNotificationPreferences: builder.mutation<
      NotificationPreferences,
      NotificationPreferenceChanges
    >({
      query: (changes) => ({
        url: "/notifications/preferences",
        method: "PATCH",
        body: changes,
      }),

      invalidatesTags: ["NotificationPreferences"],

      // A switch moves at once, and moves back when it was not saved.
      async onQueryStarted(changes, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          notificationApi.util.updateQueryData("getNotificationPreferences", undefined, (draft) => {
            Object.assign(draft, changes, { options: { ...draft.options, ...changes.options } });
          }),
        );
        await queryFulfilled.catch(patch.undo);
      },
    }),
  }),
});

export const {
  useEngageNoticeMutation,
  useReadThroughMutation,
  useGetNotificationsQuery,
  useGetNotificationPreferencesQuery,
  useLazyGetNotificationsQuery,
  useMarkNotificationReadMutation,
  useUpdateNotificationPreferencesMutation,
} = notificationApi;
