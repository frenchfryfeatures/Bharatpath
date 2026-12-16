"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  notificationHref,
  useGetNotificationsQuery,
  useLazyGetNotificationsQuery,
  useMarkNotificationReadMutation,
  type NotificationPortal,
} from "@/store/api/notification-api";
import { useAppDispatch } from "@/store/hooks";
import { setActiveTab } from "@/store/employer/settings";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";

import { dismissNotification, useDismissedNotifications } from "./dismissed";
import type { Notification } from "./types/notification.types";

/** Which dashboard the person is in: the first part of every portal address. */
export function portalOf(pathname: string): NotificationPortal {
  const first = pathname.split("/")[1];
  return first === "employer" || first === "college" || first === "admin" ? first : "student";
}

function mergeNotifications(
  current: Notification[],
  incoming: Notification[],
): Notification[] {
  const byId = new Map(current.map((notification) => [notification.id, notification]));
  incoming.forEach((notification) => {
    byId.set(notification.id, notification);
  });
  return Array.from(byId.values()).sort(
    (left, right) =>
      new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime(),
  );
}

/**
 * Everything a notification list does: paging, reading, deleting and opening.
 * The bell's panel and the full screen both use it, so they cannot disagree.
 */
export function useNotificationInbox(pageSize: number, options: { onNavigate?: () => void } = {}) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const portal = portalOf(usePathname());

  const [additional, setAdditional] = useState<Notification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [cursorOverride, setCursorOverride] = useState<string | null | undefined>(undefined);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const dismissedIds = useDismissedNotifications();

  const { data, isLoading, isError, refetch } = useGetNotificationsQuery({ limit: pageSize });
  const [getNotifications] = useLazyGetNotificationsQuery();
  const [markNotificationRead] = useMarkNotificationReadMutation();

  const all: Notification[] = mergeNotifications(data?.notifications ?? [], additional).map((notification) => ({
    ...notification,
    read: notification.read || readIds.has(notification.id),
    href: notificationHref(
      { template_code: notification.templateCode, destination: notification.destination },
      portal,
    ),
  }));
  const nextCursor = cursorOverride === undefined ? data?.nextCursor ?? null : cursorOverride;

  const open = async (notification: Notification) => {
    const go = () => {
      if (!notification.href) return;
      options.onNavigate?.();
      // Employer settings keeps its open tab in the store, not in the address.
      if (portal === "employer" && notification.href === "/employer/settings") {
        dispatch(setActiveTab(
          notification.destination?.kind === "SUBSCRIPTION" ? "subscription" : "company",
        ));
      }
      router.push(notification.href);
    };

    if (notification.read) {
      go();
      return;
    }

    setReadIds((current) => new Set(current).add(notification.id));
    try {
      await markNotificationRead(notification.id).unwrap();
      go();
    } catch (error) {
      setReadIds((current) => {
        const updated = new Set(current);
        updated.delete(notification.id);
        return updated;
      });
      console.error("Failed to mark notification as read:", error);
    }
  };

  const markAllRead = async () => {
    if (isMarkingAllRead) return;
    setIsMarkingAllRead(true);

    try {
      let everything = all;
      let cursor = nextCursor;

      while (cursor) {
        const page = await getNotifications({ limit: 100, cursor }).unwrap();
        everything = mergeNotifications(everything, page.notifications);
        cursor = page.nextCursor;
      }

      setAdditional(everything);
      setReadIds(new Set(everything.map((notification) => notification.id)));
      setCursorOverride(null);

      await Promise.all(
        everything
          .filter((notification) => !notification.read)
          .map((notification) => markNotificationRead(notification.id).unwrap()),
      );
      showSuccessFeedback("All notifications marked as read.");
    } catch (error) {
      console.error("Failed to mark all notifications as read:", error);
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  const dismiss = async (notificationId: string) => {
    const notification = all.find((item) => item.id === notificationId);
    dismissNotification(notificationId);
    showSuccessFeedback("Notification dismissed.");

    if (notification && !notification.read) {
      try {
        await markNotificationRead(notificationId).unwrap();
      } catch (error) {
        console.error("Failed to mark dismissed notification as read:", error);
      }
    }
  };

  const loadMore = async () => {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    setLoadMoreFailed(false);

    try {
      const page = await getNotifications({ limit: pageSize, cursor: nextCursor }).unwrap();
      // Keep the first page too: a new arrival would otherwise push its last row out.
      setAdditional((current) =>
        mergeNotifications(mergeNotifications(current, data?.notifications ?? []), page.notifications),
      );
      setCursorOverride(page.nextCursor);
    } catch (error) {
      setLoadMoreFailed(true);
      console.error("Failed to load more notifications:", error);
    } finally {
      setIsLoadingMore(false);
    }
  };

  return {
    portal,
    notifications: all.filter((notification) => !dismissedIds.has(notification.id)),
    /** Every unread message, including ones not loaded yet. */
    unreadTotal: data?.unreadCount ?? 0,
    isLoading,
    isError,
    refetch,
    nextCursor,
    loadMore,
    isLoadingMore,
    loadMoreFailed,
    open,
    markAllRead,
    isMarkingAllRead,
    dismiss,
  };
}
