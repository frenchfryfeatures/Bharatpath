"use client";

import type { ReactNode } from "react";
import {
  Bell,
  BriefcaseBusiness,
  Eye,
  Receipt,
  ShieldCheck,
} from "lucide-react";

import type {
  Notification,
  NotificationType,
} from "@/features/notifications";
import { formatTime, headingFor } from "@/features/notifications/presentation";

import { interactiveCardClass } from "./primitives";

/*
 * ==========================================================================
 * NOTIFICATION CARD
 *
 * Tapping an unread card delegates to the inbox API owner.
 * ==========================================================================
 */

const ICONS: Record<NotificationType, ReactNode> = {
  STUDENT_LINKED: <Eye size={20} className="text-[#5E4DB2]" />,
  CONSENT_PENDING: <ShieldCheck size={20} className="text-[#0A1931]" />,
  PAYMENT: <Receipt size={20} className="text-[#0A1931]" />,
  ROSTER: <BriefcaseBusiness size={20} className="text-[#0A1931]" />,
  HIRING: <BriefcaseBusiness size={20} className="text-[#0A1931]" />,
  JOB: <BriefcaseBusiness size={20} className="text-[#0A1931]" />,
  SECURITY: <ShieldCheck size={20} className="text-[#0A1931]" />,
  SYSTEM: <Bell size={20} className="text-[#0A1931]" />,
};

export function NotificationCard({
  notification,
  onRead,
}: {
  notification: Notification;
  onRead: (notification: Notification) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onRead(notification)}
      className={`flex w-full items-start gap-3 rounded-2xl border border-[#E7E0D4] bg-white p-4 text-left hover:bg-[#FFFDF9] ${interactiveCardClass}`}
    >
      <span className="mt-0.5 shrink-0">{ICONS[notification.type]}</span>

      <span className="flex flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          <span className="text-[14px] font-semibold leading-5 text-[#0A1931]">
            {headingFor(notification.templateCode)}
          </span>
          {!notification.read ? (
            <span
              aria-label="Unread"
              className="h-2 w-2 shrink-0 rounded-full bg-[#B23A1E]"
            />
          ) : null}
        </span>
        <span className="text-[13px] leading-[18px] text-[#5F6B80]">
          {notification.title}
        </span>
        <span className="text-[11px] leading-4 text-[#9AA3B2]">
          {formatTime(notification.timestamp)}
        </span>
      </span>
    </button>
  );
}
