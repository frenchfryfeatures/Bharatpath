export type NotificationType =
  | "STUDENT_LINKED"
  | "CONSENT_PENDING"
  | "PAYMENT"
  | "ROSTER"
  | "HIRING"
  | "JOB"
  | "SECURITY"
  | "SYSTEM";

export interface Notification {
  id: string;

  heading?: string | null;
  templateCode: string;

  type: NotificationType;

  title: string;

  message?: string | null;

  timestamp: string;

  read: boolean;

  href?: string | null;

  /** Kept so the link can be worked out for whichever dashboard is showing it. */
  destination?: NotificationInboxItem["destination"];

  metadata?: Record<string, unknown>;
}

export interface NotificationResponse {
  notifications: Notification[];

  unreadCount: number;

  nextCursor: string | null;
}

export interface NotificationInboxItem {
  id: string;

  heading?: string | null;
  template_code: string;
  subject?: string | null;

  destination?: {
    kind:
      | "JOBS"
      | "COLLEGE_INVITATIONS"
      | "INVITES"
      | "INTERVIEWS"
      | "COURSES"
      | "COURSE"
      | "PRIVACY"
      | "ROSTER"
      | "STAFF_SUPPORT"
      | "DISPUTES"
      | "HIRING"
      | "VERIFICATION"
      | "APPLICATION"
      | "APPLICATIONS"
      | "JOB"
      | "AI_INTERVIEW"
      | "INTERVIEW_REPORT"
      | "SUBSCRIPTION"
      | "PROFILE"
      | "STREAK"
      | "SUPPORT"
      | "INBOX";
    id?: string | null;
  } | null;

  body: string;

  created_at: string;

  read_at: string | null;
}

export interface NotificationInboxPage {
  items: NotificationInboxItem[];

  next_cursor: string | null;

  unread: number;
}

export interface NotificationPreferences {
  locale: string;

  sms_enabled: boolean;

  email_enabled: boolean;

  push_enabled: boolean;

  nudges_enabled: boolean;
  options?: Record<string, boolean | string | number>;
  devices?: number;
}

export type NotificationPreferenceChanges = Partial<
  Pick<
    NotificationPreferences,
    "locale" | "sms_enabled" | "email_enabled" | "push_enabled" | "nudges_enabled" | "options"
  >
>;
