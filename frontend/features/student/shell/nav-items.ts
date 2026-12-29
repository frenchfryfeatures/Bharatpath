import {
  House,
  Mail,
  Briefcase,
  ListChecks,
  MicVocal,
  BookOpen,
  User,
  CreditCard,
  FileText,
  GraduationCap,
  ClipboardCheck,
  LifeBuoy,
  type LucideIcon,
} from "lucide-react";

/*
 * ==========================================================================
 * STUDENT NAVIGATION - shared by the desktop sidebar and the mobile top nav.
 * ==========================================================================
 */

export interface StudentNavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
}

export const studentNavItems: StudentNavItem[] = [
  { key: "home", label: "Home", href: "/student", icon: House },
  { key: "jobs", label: "Jobs", href: "/student/jobs", icon: Briefcase },
  { key: "invites", label: "Invites", href: "/student/invites", icon: Mail },
  { key: "board", label: "Board", href: "/student/board", icon: ListChecks },
  { key: "interview", label: "Interview", href: "/student/interview", icon: MicVocal },
  { key: "courses", label: "Courses", href: "/student/courses", icon: BookOpen },
  { key: "subscription", label: "Subscription", href: "/student/subscription", icon: CreditCard },
  { key: "support", label: "Support", href: "/student/support", icon: LifeBuoy },
  { key: "profile", label: "Profile", href: "/student/profile", icon: User },
];

/** The whole menu of somebody who has not reached Home yet: every other page is closed to them. */
export function unfinishedNavItems(step: "RESUME" | "REVIEW" | "PAYMENT"): StudentNavItem[] {
  return [
    step === "PAYMENT"
      ? { key: "sign-up", label: "Choose a plan", href: "/signup/student", icon: CreditCard }
      : { key: "sign-up", label: "Continue sign-up", href: "/signup/student", icon: ClipboardCheck },
    { key: "college", label: "My college", href: "/student/college", icon: GraduationCap },
    { key: "support", label: "Help and support", href: "/student/support", icon: LifeBuoy },
    { key: "policy", label: "Privacy policy", href: "/student/profile/privacy-policy", icon: FileText },
  ];
}

/** Whether a nav item is active for the current pathname. */
export function isNavItemActive(href: string, pathname: string): boolean {
  if (href === "/student") {
    return pathname === "/student" || pathname.startsWith("/student/recommended-jobs/");
  }
  // An employer's AI Interview is an invitation, not practice.
  if (href === "/student/invites" && pathname.startsWith("/student/ai-interviews")) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}
