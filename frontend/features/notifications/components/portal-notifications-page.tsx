"use client";

import { usePageHeader } from "@/components/layout/header-context";

import { NotificationsScreen } from "./notifications-screen";

/** The screen inside the employer, college and admin shells. */
export function PortalNotificationsPage() {
  usePageHeader("Notifications", "Updates about your account and activity");
  return <NotificationsScreen />;
}
