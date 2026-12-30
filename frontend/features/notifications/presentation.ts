import {
  Bell,
  BriefcaseBusiness,
  Clock3,
  Link2,
  Receipt,
  ShieldCheck,
  Upload,
  type LucideIcon,
} from "lucide-react";

import type { NotificationType } from "./types/notification.types";

/* How a notification looks, shared by the bell's panel and the full screen. */

export const NOTIFICATION_ICONS: Record<NotificationType, LucideIcon> = {
  STUDENT_LINKED: Link2,
  CONSENT_PENDING: Clock3,
  PAYMENT: Receipt,
  ROSTER: Upload,
  HIRING: BriefcaseBusiness,
  JOB: BriefcaseBusiness,
  SECURITY: ShieldCheck,
  SYSTEM: Bell,
};

export function getIconStyles(type: NotificationType): {
  background: string;
  color: string;
} {
  switch (type) {
    case "CONSENT_PENDING":
      return { background: "var(--amber-bg)", color: "var(--amber-ink)" };
    case "PAYMENT":
    case "HIRING":
    case "JOB":
      return { background: "var(--green-bg)", color: "var(--green-ink)" };
    case "SECURITY":
      return { background: "#fceeee", color: "#b42318" };
    default:
      return { background: "var(--indigo-bg)", color: "var(--indigo)" };
  }
}

export function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";

  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 60) return `${Math.max(minutes, 1)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const HEADINGS: Record<string, string> = {
  IN_APP_STAGE_SHORTLISTED: "Shortlisted",
  IN_APP_STAGE_INTERVIEW: "Interview stage",
  IN_APP_STAGE_REJECTED: "Application outcome",
  IN_APP_STAGE_DECISION: "Decision pending",
  IN_APP_HIRE_PROPOSED: "Confirm a hiring update",
  IN_APP_INTERVIEW_BOOKED: "Interview schedule updated",
  IN_APP_ADMIN_SERVICE: "Service notice",
  IN_APP_EXPORT_READY: "Your data is ready",
  IN_APP_MANUAL_RENEWAL: "Manual renewal needed",
  IN_APP_EXPIRED: "Application expired",
  IN_APP_TEAM_APPLICANTS: "New applicants",
  IN_APP_TEAM_DISPUTED: "Review a disputed hire",
  IN_APP_TEAM_ANSWERED: "Invitation answered",
  IN_APP_TEAM_CONFIRMED: "Hire confirmed",
  IN_APP_TEAM_WITHDRAWN: "Application withdrawn",
  IN_APP_COLLEGE_INVITATION: "College invitation",
  IN_APP_COLLEGE_IMPORT: "Roster import complete",
  IN_APP_COLLEGE_SEATS: "Seat allocation changed",
  IN_APP_ACCESS_GRANTED: "Access granted",
  IN_APP_DISPUTE_OPENED: "New dispute",
  IN_APP_APPLICATION_SENT: "Application sent",
  IN_APP_APPLICATION_UPDATE: "Application update",
  IN_APP_EMPLOYER_MESSAGE: "Message from an employer",
  IN_APP_SHORTLIST_INVITED: "Job invitation",
  IN_APP_INTERVIEW_INVITATION: "Interview invitation",
  IN_APP_ASSESSMENT_INVITATION: "Assessment invitation",
  IN_APP_AI_INTERVIEW_INVITED: "AI Interview invitation",
  IN_APP_AI_INTERVIEW_REMINDER: "Your AI Interview closes soon",
  IN_APP_AI_INTERVIEW_CANCELLED: "AI Interview cancelled",
  IN_APP_AI_INTERVIEW_EXPIRED: "AI Interview closed",
  IN_APP_AI_INTERVIEW_READY: "AI Interview ready to play",
  IN_APP_AI_INTERVIEW_FEEDBACK: "AI Interview feedback ready",
  IN_APP_AI_INTERVIEW_NOT_TAKEN: "AI Interview not taken",
  IN_APP_AI_INTERVIEW_UNANSWERED: "AI Interview not answered",
  IN_APP_INTERVIEW_FEEDBACK_READY: "Interview feedback ready",
  IN_APP_PAYMENT_RECEIVED: "Payment received",
  IN_APP_PAYMENT_FAILED: "Payment failed",
  IN_APP_ACCESS_ENDED: "Access ended",
  IN_APP_PRE_DEBIT: "Upcoming payment",
  IN_APP_KYB_APPROVED: "Organisation verified",
  IN_APP_KYB_NEEDS_INFO: "Changes needed on your verification",
  IN_APP_KYB_REJECTED: "Verification not approved",
  IN_APP_KYB_SUBMITTED: "New verification to review",
  IN_APP_KYB_RESUBMITTED: "Verification corrected and resubmitted",
  IN_APP_COLLEGE_STUDENT_DISCONNECTED: "College connection update",
  IN_APP_COLLEGE_STUDENT_STOPPED_SHARING: "Sharing update",
  IN_APP_DISPUTE_ANSWERED: "Dispute answered",
  IN_APP_SUPPORT_MESSAGE: "New help request message",
  IN_APP_SUPPORT_REPLIED: "Support replied",
  IN_APP_PROFILE_UNDER_REVIEW: "Profile under review",
  IN_APP_PROFILE_INCOMPLETE: "Complete your profile",
  IN_APP_DAILY_REMINDER: "Daily reminder",
  IN_APP_COURSE_CONTINUE: "Continue your course",
  IN_APP_COURSE_FINISH_CHECKOUT: "Finish checking out",
  IN_APP_COURSE_VIEWED: "A course you looked at",
};

export function headingFor(templateCode: string): string {
  return HEADINGS[templateCode] ?? "BharatPath update";
}

export type DayGroup = "Today" | "Yesterday" | "Earlier";

export function dayGroup(timestamp: string, now: Date = new Date()): DayGroup {
  const date = new Date(timestamp);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= startOfToday) return "Today";
  if (date.getTime() >= startOfToday - 86_400_000) return "Yesterday";
  return "Earlier";
}
