import {
  BarChart3,
  Building2,
  LayoutGrid,
  Settings,
  Users,
  BriefcaseBusiness,
  Grid2X2,
  UserRoundSearch,
  ClipboardList,
  ShieldCheck,
  LayoutDashboard,
  Gavel,
  ScrollText,
  Tags,
  BadgePercent,
  BookOpen,
  LifeBuoy,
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

export const adminNavigation = [
  {key:"insights",label:"Insights Config",href:"/admin/insights",icon:BarChart3},
  {key: "education-taxonomy", label: "Education Taxonomy", href: "/admin/education-taxonomy", icon: Tags},
  { key: "job-taxonomy", label: "Job Taxonomy", href: "/admin/job-taxonomy", icon: Tags },
  {
    key: "operations",
    label: "Operations",
    href: "/admin/dashboard",
    icon: LayoutDashboard,
  },
  {
    key: "kyb-integrity",
    label: "KYB & Integrity",
    href: "/admin/queue",
    icon: ShieldCheck,
    badge: 10,
  },
  {
    key: "users",
    label: "Users",
    href: "/admin/users",
    icon: Users,
  },
  {
    key: "organisations",
    label: "Organisation",
    href: "/admin/organisations",
    icon: Building2,
  },
  {
    key: "disputes",
    label: "Disputes",
    href: "/admin/disputes",
    icon: Gavel,
    badge: 3,
  },
  {
    key: "support",
    label: "Support",
    href: "/admin/support",
    icon: LifeBuoy,
  },
  {
    key: "audit",
    label: "Audit trail",
    href: "/admin/audit",
    icon: ScrollText,
  },
  {
    key: "search-filters",
    label: "Attributes",
    href: "/admin/search-filters",
    icon: Tags,
  },
  {
    key: "courses",
    label: "Courses",
    href: "/admin/courses",
    icon: BookOpen,
  },
  {
    key: "discount-codes",
    label: "Discount codes",
    href: "/admin/discount-codes",
    icon: BadgePercent,
  },
  {
    key: "settings",
    label: "Settings",
    href: "/admin/settings",
    icon: Settings,
  },
];
