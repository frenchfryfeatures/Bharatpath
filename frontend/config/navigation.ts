import {
  BarChart3,
  Building2,
  LayoutGrid,
  Settings,
  UserCog,
  Users,
  BriefcaseBusiness,
  Grid2X2,
  UserRoundSearch,
  Sparkles,
  ClipboardList,
  ShieldCheck,
  LayoutDashboard,
  Gavel,
  ListTree,
  BadgePercent,
  BookOpen,
  LifeBuoy, Send,
} from "lucide-react";

export const employerNavigation = [
  {
    key: "dashboard",
    label: "Dashboard",
    href: "/employer",
    icon: Grid2X2,
  },
  {
    key: "jobs",
    label: "Jobs",
    href: "/employer/jobs",
    icon: BriefcaseBusiness,
  },
  {
    key: "candidates",
    label: "Candidates",
    href: "/employer/candidates",
    icon: UserRoundSearch,
  },
  {
    key: "ai-search",
    label: "AI Candidate Search",
    href: "/employer/ai-search",
    icon: Sparkles,
  },
  {
    key: "applications",
    label: "Applications",
    href: "/employer/applications",
    icon: ClipboardList,
  },
  {
    key: "settings",
    label: "Settings & Billing",
    href: "/employer/settings",
    icon: Settings,
  },
] as const;

export const collegeNavigation = [
  {
    key: "dashboard",
    label: "Dashboard",
    href: "/",
    icon: LayoutGrid,
  },
  {
    key: "students",
    label: "Students",
    href: "/students",
    icon: Users,
  },
  {
    key: "analytics",
    label: "Analytics & Outcomes",
    href: "/analytics",
    icon: BarChart3,
  },
  {
    key: "settings",
    label: "Settings & Billing",
    href: "/settings",
    icon: Settings,
  },
] as const;

/**
 * The admin console (restructured 2026-11-30 so management can read it):
 * five groups, plain names. `group` draws a heading above the first item of
 * each group. Paths stay as they were; Lists & options and Settings hold
 * the pages that used to be their own tabs (taxonomy, insights), and the
 * old paths redirect there.
 */
export const adminNavigation = [
  { key: "dashboard", group: "Overview", label: "Home", href: "/admin/dashboard", icon: LayoutDashboard },
  { key: "analytics", group: "Overview", label: "Analytics", href: "/admin/analytics", icon: BarChart3 },
  { key: "queue", group: "Reviews", label: "Approvals & flags", href: "/admin/queue", icon: ShieldCheck },
  { key: "disputes", group: "Reviews", label: "Disputes", href: "/admin/disputes", icon: Gavel },
  { key: "support", group: "Reviews", label: "Help requests", href: "/admin/support", icon: LifeBuoy },
  { key: "users", group: "People", label: "People", href: "/admin/users", icon: Users },
  { key: "organisations", group: "People", label: "Companies & colleges", href: "/admin/organisations", icon: Building2 },
  { key: "external-jobs", group: "Content", label: "External jobs", href: "/admin/external-jobs", icon: BriefcaseBusiness },
  { key: "government-job-sources", group: "Content", label: "Government job sources", href: "/admin/government-job-sources", icon: BriefcaseBusiness },
  { key: "lists", group: "Content", label: "Lists & options", href: "/admin/lists", icon: ListTree },
  { key: "courses", group: "Content", label: "Courses", href: "/admin/courses", icon: BookOpen },
  { key: "discount-codes", group: "Content", label: "Discount codes", href: "/admin/discount-codes", icon: BadgePercent },
  { key: "access", group: "Admin", label: "Staff & roles", href: "/admin/access", icon: UserCog },
  { key: "communications", group: "Admin", label: "Communications", href: "/admin/communications", icon: Send },
  { key: "settings", group: "Admin", label: "Settings", href: "/admin/settings", icon: Settings },
] as const;
