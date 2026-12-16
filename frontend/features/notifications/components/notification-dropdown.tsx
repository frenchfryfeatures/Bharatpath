"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { Bell, LoaderCircle, X } from "lucide-react";

import { useAppDispatch } from "@/store/hooks";
import { closeNotifications } from "@/store/common/slices/notification-slice";

import { formatTime, getIconStyles, NOTIFICATION_ICONS } from "../presentation";
import { useNotificationInbox } from "../use-notification-inbox";

const PAGE_SIZE = 10;

export function NotificationDropdown() {
  const dispatch = useAppDispatch();
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  // The panel hangs from the bell's right edge. Where the bell is not the last
  // thing in the header (the student's avatar follows it), a narrow screen
  // would cut off the left side, so it is moved back into view.
  useLayoutEffect(() => {
    const panel = containerRef.current;
    if (!panel) return;
    const overflow = 8 - panel.getBoundingClientRect().left;
    if (overflow > 0) panel.style.right = `${-overflow}px`;
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        const bell = (event.target as HTMLElement)?.closest(
          'button[aria-label="Notifications"]',
        );
        if (!bell) {
          dispatch(closeNotifications());
        }
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dispatch]);

  const close = () => {
    dispatch(closeNotifications());
  };

  const {
    portal,
    notifications,
    isLoading,
    isError,
    nextCursor,
    loadMore,
    isLoadingMore,
    loadMoreFailed,
    open,
    markAllRead,
    isMarkingAllRead,
    dismiss,
  } = useNotificationInbox(PAGE_SIZE, { onNavigate: close });

  const unreadCount = notifications.filter(
    (notification) => !notification.read,
  ).length;

  const loadMoreFromObserver = useEffectEvent(loadMore);

  useEffect(() => {
    const root = scrollContainerRef.current;
    const sentinel = loadMoreSentinelRef.current;
    if (!root || !sentinel || !nextCursor) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          void loadMoreFromObserver();
        }
      },
      { root, rootMargin: "48px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [nextCursor]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        right: 0,
        top: 44,
        width: "min(320px, calc(100vw - 32px))",
        background: "rgb(255, 255, 255)",
        border: "1px solid var(--border-card)",
        borderRadius: 12,
        boxShadow: "rgba(19, 26, 38, 0.28) 0px 12px 28px -14px",
        padding: 8,
        display: "flex",
        flexDirection: "column",
        gap: 0,
        zIndex: 30,
        animation: "0.15s ease 0s 1 normal both running bpFadeUp",
      }}
    >
      {/* HEADER */}
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "4px 8px 6px",
        }}
      >
        <span
          style={{
            font: '700 10px / 13px "General Sans", sans-serif',
            letterSpacing: "0.14em",
            color: "var(--ink-muted)",
          }}
        >
          NOTIFICATIONS
        </span>

        {unreadCount > 0 && (
          <span
            role="button"
            tabIndex={0}
            onClick={() => void markAllRead()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                void markAllRead();
              }
            }}
            style={{
              font: '600 11px / 14px "General Sans", sans-serif',
              color: "var(--indigo)",
              cursor: isMarkingAllRead ? "default" : "pointer",
              opacity: isMarkingAllRead ? 0.6 : 1,
            }}
          >
            {isMarkingAllRead ? "Marking..." : "Mark all as read"}
          </span>
        )}
      </span>

      {/* BODY */}
      <div
        ref={scrollContainerRef}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          maxHeight: 208,
          overflowY: "auto",
          overflowX: "hidden",
          overscrollBehavior: "contain",
        }}
        className="bp-scrollbar"
      >
        {isLoading && (
          <div aria-label="Loading notifications" style={{ padding: "4px 0" }}>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 8px",
                }}
              >
                <span
                  className="bp-skeleton"
                  style={{ width: 32, height: 32, borderRadius: 8, flex: "0 0 auto" }}
                />
                <span style={{ display: "flex", flex: 1, flexDirection: "column", gap: 7 }}>
                  <span
                    className="bp-skeleton"
                    style={{ width: `${78 - index * 9}%`, height: 10, borderRadius: 4 }}
                  />
                  <span
                    className="bp-skeleton"
                    style={{ width: 48, height: 8, borderRadius: 4 }}
                  />
                </span>
              </div>
            ))}
          </div>
        )}

        {isError && notifications.length === 0 && (
          <div style={{ padding: "24px 8px", textAlign: "center" }}>
            <p
              style={{
                font: '500 12px / 16px "General Sans", sans-serif',
                color: "var(--navy)",
              }}
            >
              Unable to load notifications
            </p>
          </div>
        )}

        {!isLoading && !isError && notifications.length === 0 && (
          <div style={{ padding: "24px 8px", textAlign: "center" }}>
            <Bell
              size={20}
              style={{
                margin: "0 auto 6px",
                color: "var(--ink-muted)",
                opacity: 0.5,
              }}
            />
            <p
              style={{
                font: '500 12px / 16px "General Sans", sans-serif',
                color: "var(--navy)",
              }}
            >
              No notifications
            </p>
            <p
              style={{
                font: '400 11px / 14px "General Sans", sans-serif',
                color: "var(--ink-muted)",
                marginTop: 2,
              }}
            >
              You&apos;re all caught up.
            </p>
          </div>
        )}

        {notifications.map((notification, index) => {
          const Icon = NOTIFICATION_ICONS[notification.type];
          const iconStyles = getIconStyles(notification.type);

          return (
            <div
              key={notification.id}
              role="button"
              tabIndex={0}
              aria-label={`${notification.read ? "Read" : "Unread"} notification: ${notification.title}`}
              className="transition-colors hover:bg-[#f8f9fb]"
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                padding: "10px 8px",
                borderRadius: 8,
                borderTop:
                  index === 0
                    ? "none"
                    : "1px solid var(--border-hair)",
                cursor: "pointer",
                animation: "bpFadeUp 180ms ease both",
                animationDelay: `${Math.min(index, 6) * 24}ms`,
              }}
              onClick={() => void open(notification)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  void open(notification);
                }
              }}
            >
              {/* ICON */}
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: iconStyles.background,
                  display: "grid",
                  placeItems: "center",
                  flex: "0 0 auto",
                }}
              >
                <Icon
                  size={14}
                  strokeWidth={2.2}
                  style={{ color: iconStyles.color }}
                />
              </span>

              {/* CONTENT */}
              <span
                style={{
                  flex: "1 1 0%",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  paddingTop: 2,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    font: '500 12px / 16px "General Sans", sans-serif',
                    color: "var(--navy)",
                    wordBreak: "break-word",
                  }}
                >
                  {notification.title}
                </span>

                <span
                  style={{
                    font: '400 11px / 14px "General Sans", sans-serif',
                    color: "var(--ink-muted)",
                  }}
                >
                  {formatTime(notification.timestamp)}
                </span>
              </span>

              {/* UNREAD DOT */}
              {!notification.read && (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: "var(--indigo)",
                    flex: "0 0 auto",
                    marginTop: 4,
                  }}
                />
              )}

              {/* CLEAR BUTTON */}
              <button
                type="button"
                aria-label="Delete notification"
                title="Delete notification"
                onClick={(event) => {
                  event.stopPropagation();
                  void dismiss(notification.id);
                }}
                className="transition-colors hover:bg-[#f2f3f5]"
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 8,
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                  flex: "0 0 auto",
                }}
              >
                <X
                  size={12}
                  strokeWidth={2.2}
                  style={{ color: "var(--ink-muted)" }}
                />
              </button>
            </div>
          );
        })}

        <div ref={loadMoreSentinelRef} style={{ minHeight: nextCursor ? 1 : 0 }} />

        {isLoadingMore && (
          <div
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "12px 8px",
              color: "var(--ink-muted)",
              font: '500 11px / 14px "General Sans", sans-serif',
            }}
          >
            <LoaderCircle className="animate-spin" size={14} aria-hidden="true" />
            Loading more
          </div>
        )}

        {loadMoreFailed && !isLoadingMore && (
          <button
            type="button"
            onClick={() => void loadMore()}
            style={{
              alignSelf: "center",
              margin: "8px",
              color: "var(--indigo)",
              font: '600 11px / 14px "General Sans", sans-serif',
            }}
          >
            Couldn&apos;t load more. Try again
          </button>
        )}
      </div>

      <Link
        href={`/${portal}/notifications`}
        onClick={close}
        className="mt-1 block rounded-lg py-2.5 text-center transition-colors hover:bg-[#f8f9fb]"
        style={{
          borderTop: "1px solid var(--border-hair)",
          font: '600 12px / 16px "General Sans", sans-serif',
          color: "var(--indigo)",
        }}
      >
        See all notifications
      </Link>
    </div>
  );
}
