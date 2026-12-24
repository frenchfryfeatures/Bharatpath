"use client";

import { useState } from "react";
import { Bell, CheckCheck, ChevronRight, LoaderCircle, X } from "lucide-react";

import {
  dayGroup,
  formatTime,
  getIconStyles,
  NOTIFICATION_ICONS,
  headingFor,
  type DayGroup,
} from "../presentation";
import type { Notification } from "../types/notification.types";
import { DailySummary } from "./daily-summary";
import { useNotificationInbox } from "../use-notification-inbox";

/*
 * The "See all" screen behind the bell, in all four dashboards. One layout,
 * two palettes: the student portal is warmer than the other three.
 */

const PAGE_SIZE = 20;

const TONES = {
  portal: {
    ink: "text-[#151b2b]",
    muted: "text-[#5d6673]",
    border: "border-[#e7e9ee]",
    divide: "divide-[#eef0f4]",
    unread: "bg-[#f5f8fd]",
    hover: "hover:bg-[#f8f9fb]",
    dot: "bg-[#315c9f]",
    selected: "bg-[#eef1f6] text-[#151b2b]",
    action: "text-[#315c9f] hover:bg-[#eef3fb]",
    outline: "focus-visible:outline-[#315c9f]",
  },
  student: {
    ink: "text-[#0A1931]",
    muted: "text-[#5F6B80]",
    border: "border-[#E7E0D4]",
    divide: "divide-[#F0EAE0]",
    unread: "bg-[#FAF7FD]",
    hover: "hover:bg-[#FFFCF7]",
    dot: "bg-[#5F4DB2]",
    selected: "bg-[#F1EAF7] text-[#5F4DB2]",
    action: "text-[#5F4DB2] hover:bg-[#F1EAF7]",
    outline: "focus-visible:outline-[#5F4DB2]",
  },
} as const;

type Tone = (typeof TONES)[keyof typeof TONES];
type Inbox = ReturnType<typeof useNotificationInbox>;

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2";

function Row({
  notification,
  tone,
  inbox,
}: {
  readonly notification: Notification;
  readonly tone: Tone;
  readonly inbox: Inbox;
}) {
  const Icon = NOTIFICATION_ICONS[notification.type];
  const icon = getIconStyles(notification.type);
  const { observeNotice } = inbox;
  const actionable = !notification.read || Boolean(notification.href);

  return (
    <li
      ref={observeNotice}
      data-campaign-notice={
        notification.templateCode === "IN_APP_ADMIN_SERVICE" ? notification.id : undefined
      }
      className={`flex items-stretch ${notification.read ? "" : tone.unread}`}
    >
      <button
        type="button"
        onClick={() => void inbox.open(notification)}
        className={`flex min-w-0 flex-1 items-start gap-3 py-4 pl-3 pr-1 text-left transition-colors sm:gap-4 sm:pl-5 ${tone.hover} ${FOCUS} ${tone.outline} ${actionable ? "cursor-pointer" : "cursor-default"}`}
      >
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl sm:h-10 sm:w-10"
          style={{ background: icon.background }}
        >
          <Icon size={17} strokeWidth={2.1} style={{ color: icon.color }} aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-start gap-2">
            <span className={`text-[14px] font-semibold leading-5 ${tone.ink}`}>
              {notification.heading ?? headingFor(notification.templateCode)}
            </span>
            {!notification.read && (
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone.dot}`}>
                <span className="sr-only">Unread</span>
              </span>
            )}
          </span>
          <span className={`text-[13px] leading-[19px] [overflow-wrap:anywhere] ${tone.muted}`}>
            {notification.title}
          </span>
          <span className={`text-[11px] leading-4 ${tone.muted} opacity-80`}>
            {formatTime(notification.timestamp)}
          </span>
        </span>
        {notification.href && (
          <ChevronRight
            size={16}
            aria-hidden="true"
            className={`mt-3 hidden shrink-0 sm:block ${tone.muted}`}
          />
        )}
      </button>
      <button
        type="button"
        aria-label="Delete notification"
        title="Delete notification"
        onClick={() => void inbox.dismiss(notification.id)}
        className={`grid w-11 shrink-0 cursor-pointer place-items-center transition-colors ${tone.muted} ${tone.hover} ${FOCUS} ${tone.outline}`}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </li>
  );
}

function Loading({ tone }: { readonly tone: Tone }) {
  return (
    <div
      role="status"
      aria-label="Loading notifications"
      className={`divide-y rounded-2xl border bg-white ${tone.border} ${tone.divide}`}
    >
      {[0, 1, 2, 3, 4].map((index) => (
        <div key={index} className="flex items-start gap-3 p-4 sm:gap-4 sm:px-5">
          <span className="bp-skeleton h-10 w-10 shrink-0 rounded-xl" />
          <span className="flex flex-1 flex-col gap-2 pt-1">
            <span className="bp-skeleton h-3 w-40 max-w-full rounded" />
            <span className="bp-skeleton h-3 w-4/5 rounded" />
            <span className="bp-skeleton h-2 w-14 rounded" />
          </span>
        </div>
      ))}
    </div>
  );
}

function Message({
  title,
  detail,
  tone,
  action,
}: {
  readonly title: string;
  readonly detail: string;
  readonly tone: Tone;
  readonly action?: { label: string; run: () => void };
}) {
  return (
    <div className={`rounded-2xl border bg-white px-5 py-12 text-center ${tone.border}`}>
      <Bell size={24} aria-hidden="true" className={`mx-auto mb-3 opacity-50 ${tone.muted}`} />
      <p className={`text-[14px] font-semibold ${tone.ink}`}>{title}</p>
      <p className={`mt-1 text-[13px] ${tone.muted}`}>{detail}</p>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className={`mt-4 h-9 cursor-pointer rounded-full border px-4 text-[13px] font-semibold ${tone.border} ${tone.ink} ${tone.hover}`}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export function NotificationsScreen() {
  const inbox = useNotificationInbox(PAGE_SIZE);
  const tone = TONES[inbox.portal === "student" ? "student" : "portal"];
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const shown =
    filter === "unread"
      ? inbox.notifications.filter((notification) => !notification.read)
      : inbox.notifications;
  const groups = (["Today", "Yesterday", "Earlier"] satisfies DayGroup[])
    .map((label) => ({
      label,
      items: shown.filter((notification) => dayGroup(notification.timestamp) === label),
    }))
    .filter((group) => group.items.length > 0);

  const failed = inbox.isError && inbox.notifications.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-6">
      {inbox.portal === "employer" && <DailySummary />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Show"
          className={`inline-flex rounded-full border bg-white p-1 ${tone.border}`}
        >
          {(["all", "unread"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`h-8 cursor-pointer rounded-full px-4 text-[13px] font-semibold transition-colors ${filter === key ? tone.selected : tone.muted}`}
            >
              {key === "all" ? "All" : "Unread"}
              {key === "unread" && inbox.unreadTotal > 0 && (
                <span className="ml-1.5 tabular-nums">{inbox.unreadTotal}</span>
              )}
            </button>
          ))}
        </div>
        {inbox.unreadTotal > 0 && (
          <button
            type="button"
            onClick={() => void inbox.markAllRead()}
            disabled={inbox.isMarkingAllRead}
            className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full px-3 text-[13px] font-semibold transition-colors disabled:cursor-default disabled:opacity-60 ${tone.action}`}
          >
            <CheckCheck size={16} aria-hidden="true" />
            {inbox.isMarkingAllRead ? "Marking…" : "Mark all as read"}
          </button>
        )}
      </div>

      {inbox.isLoading ? (
        <Loading tone={tone} />
      ) : failed ? (
        <Message
          tone={tone}
          title="Couldn't load your notifications"
          detail="Please try again in a moment."
          action={{ label: "Try again", run: () => void inbox.refetch() }}
        />
      ) : groups.length === 0 ? (
        <Message
          tone={tone}
          title={filter === "unread" ? "No unread notifications" : "No notifications"}
          detail={inbox.nextCursor ? "There are older ones further back." : "You're all caught up."}
        />
      ) : (
        groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2
              className={`mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.1em] ${tone.muted}`}
            >
              {group.label}
            </h2>
            <ul
              className={`divide-y overflow-hidden rounded-2xl border bg-white ${tone.border} ${tone.divide}`}
            >
              {group.items.map((notification) => (
                <Row key={notification.id} notification={notification} tone={tone} inbox={inbox} />
              ))}
            </ul>
          </section>
        ))
      )}

      {!inbox.isLoading && inbox.nextCursor && (
        <div className="flex flex-col items-center gap-2">
          {inbox.loadMoreFailed && (
            <p role="alert" className={`text-[12px] ${tone.muted}`}>
              Couldn&apos;t load more.
            </p>
          )}
          <button
            type="button"
            onClick={() => void inbox.loadMore()}
            disabled={inbox.isLoadingMore}
            className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border bg-white px-5 text-[13px] font-semibold transition-colors disabled:cursor-default disabled:opacity-60 ${tone.border} ${tone.ink} ${tone.hover}`}
          >
            {inbox.isLoadingMore && (
              <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
            )}
            {inbox.loadMoreFailed ? "Try again" : "Show older notifications"}
          </button>
        </div>
      )}
    </div>
  );
}
