import type { AuthUser } from "@/features/auth/types";

export type ProtectedPortal = "admin" | "employer" | "college" | "student";

const ADMIN_ROLES = ["PLATFORM_ADMIN", "KYB_REVIEWER", "INTEGRITY_REVIEWER", "SUPPORT_AGENT"];

const ADMIN_SECTIONS: Record<string, readonly string[]> = {
  "insights": ["PLATFORM_ADMIN"],
  "external-jobs": ["PLATFORM_ADMIN"],
  "government-job-sources": ["PLATFORM_ADMIN"],
  "education-taxonomy": ["PLATFORM_ADMIN"],
  "job-taxonomy": ["PLATFORM_ADMIN"],
  dashboard: ADMIN_ROLES,
  // Held equal to the backend capability `analytics` (admin.domain.CONSOLE_ROLES).
  analytics: ["PLATFORM_ADMIN"],
  queue: ["PLATFORM_ADMIN", "KYB_REVIEWER", "INTEGRITY_REVIEWER"],
  users: ["PLATFORM_ADMIN"],
  organisations: ["PLATFORM_ADMIN"],
  disputes: ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  // Held equal to the backend capability `support` (admin.domain.CONSOLE_ROLES).
  support: ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  "search-filters": ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  // Lists & options (2026-11-30): anyone who may see one of its tabs.
  lists: ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  courses: ["PLATFORM_ADMIN"],
  "discount-codes": ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  settings: ["PLATFORM_ADMIN"],
};

export function canAccessAdminQueueTab(role: string | undefined, tab: "kyb" | "integrity"): boolean {
  return role === "PLATFORM_ADMIN" || role === (tab === "kyb" ? "KYB_REVIEWER" : "INTEGRITY_REVIEWER");
}

/**
 * The tabs of Lists & options and who sees each. Skills and cities are the
 * search filters (backend capability `search_filters`: admin and support);
 * the job and education lists and their suggestions are the admin's alone.
 */
export const LISTS_TABS = ["job-roles", "education", "skills", "cities", "suggestions"] as const;
export type ListsTab = (typeof LISTS_TABS)[number];
const LISTS_TAB_ROLES: Record<ListsTab, readonly string[]> = {
  "job-roles": ["PLATFORM_ADMIN"],
  education: ["PLATFORM_ADMIN"],
  skills: ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  cities: ["PLATFORM_ADMIN", "SUPPORT_AGENT"],
  suggestions: ["PLATFORM_ADMIN"],
};

export function canAccessListsTab(role: string | undefined, tab: ListsTab): boolean {
  return !!role && LISTS_TAB_ROLES[tab].includes(role);
}

export function canAccessPortalPath(user: AuthUser, portal: ProtectedPortal, pathname: string): boolean {
  const role = user.backendRole;
  if (pathname.split("/")[1] !== portal) return false;

  if (portal === "admin") {
    if (user.role !== "ADMIN" || !role) return false;
    const section = pathname.split("/")[2] || "dashboard";
    return Boolean(ADMIN_SECTIONS[section]?.includes(role));
  }
  if (portal === "employer") {
    return user.role === "EMPLOYER" &&
      (role === "NO_ACTIVE_MEMBERSHIP" || role === "EMPLOYER_OWNER" || role === "EMPLOYER_RECRUITER" || role === "EMPLOYER_VIEWER");
  }
  if (portal === "college") {
    return user.role === "COLLEGE" && (role === "COLLEGE_ADMIN" || role === "COLLEGE_STAFF");
  }
  return user.role === "STUDENT" && (role === "CANDIDATE" || role === "NO_ACTIVE_MEMBERSHIP");
}

export function homeForUser(user: AuthUser): string {
  switch (user.role) {
    case "ADMIN": return "/admin/dashboard";
    case "EMPLOYER": return "/employer";
    case "COLLEGE": return "/college";
    case "STUDENT": return "/student";
  }
}
