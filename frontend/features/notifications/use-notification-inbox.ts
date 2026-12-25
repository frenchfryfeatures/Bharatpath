"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  notificationHref,
  useGetNotificationsQuery,
  useLazyGetNotificationsQuery,
  useEngageNoticeMutation,
  useReadThroughMutation,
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

function mergeNotifications(current: Notification[], incoming: Notification[]): Notification[] {
  const byId = new Map(current.map((notification) => [notification.id, notification]));
  incoming.forEach((notification) => {
    byId.set(notification.id, notification);
  });
  return Array.from(byId.values()).sort(
    (left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime(),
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
  const [engage] = useEngageNoticeMutation();
  const observeNotice = useCallback(
    (node: HTMLElement | null) => {
      const id = node?.dataset.campaignNotice;
      if (!node || !id || typeof IntersectionObserver === "undefined") return;
      let visible = false;
      let sent = false;
      let timer: number | undefined;
      function track() {
        window.clearTimeout(timer);
        if (!visible || document.hidden || sent) return;
        timer = window.setTimeout(() => {
          if (!id || document.hidden || !node?.isConnected) return;
          sent = true;
          void engage({ id, action: "DISPLAY" });
        }, 1000);
      }
      const observer = new IntersectionObserver(
        (entries) => {
          visible = entries[entries.length - 1].intersectionRatio >= 0.5;
          track();
        },
        { threshold: 0.5 },
      );
      observer.observe(node);
      document.addEventListener("visibilitychange", track);
      return () => {
        observer.disconnect();
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", track);
      };
    },
    [engage],
  );
  const [readThrough] = useReadThroughMutation();

  const all: Notification[] = mergeNotifications(data?.notifications ?? [], additional).map(
    (notification) => ({
      ...notification,
      read: notification.read || readIds.has(notification.id),
      href: notificationHref(
        { template_code: notification.templateCode, destination: notification.destination },
        portal,
      ),
    }),
  );
  const nextCursor = cursorOverride === undefined ? (data?.nextCursor ?? null) : cursorOverride;

  const open = async (notification: Notification) => {
    setReadIds((current) => new Set(current).add(notification.id));
    if (notification.href) {
      options.onNavigate?.();
      // Employer settings keeps its open tab in the store, not in the address.
      if (portal === "employer" && notification.href === "/employer/settings") {
        dispatch(
          setActiveTab(
            notification.destination?.kind === "SUBSCRIPTION" ? "subscription" : "company",
          ),
        );
      }
      router.push(notification.href);
    }

    try {
      await engage({ id: notification.id, action: "OPEN" }).unwrap();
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
      if (!all.length) return;
      await readThrough(all[0].timestamp).unwrap();
      setReadIds(new Set(all.map((item) => item.id)));
      showSuccessFeedback("All notifications marked as read.");
    } catch (error) {
      console.error("Failed to mark all notifications as read:", error);
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  const dismiss = async (notificationId: string) => {
    try {
      await engage({ id: notificationId, action: "DISMISS" }).unwrap();
      dismissNotification(notificationId);
      showSuccessFeedback("Notification dismissed.");
    } catch {
      void refetch();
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
        mergeNotifications(
          mergeNotifications(current, data?.notifications ?? []),
          page.notifications,
        ),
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
    observeNotice,
    markAllRead,
    isMarkingAllRead,
    dismiss,
  };
}
