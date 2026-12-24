/*
 * What a member of staff is shown in the console, from `/auth/me`'s `staff`.
 * The server checks every request; this only decides what to draw.
 * No imports: `npm test` loads this file straight into Node.
 */

export type StaffAccess = {
  roles: string[];
  /** Held for every organisation. */
  permissions: string[];
  /** Held only for some organisations. */
  scopedPermissions: string[];
  isSuperAdmin: boolean;
};

export type ListsTab = "job-roles" | "education" | "skills" | "cities" | "suggestions";
export type SettingsTabKey = "approval" | "insights" | "account";

export function readStaffAccess(value: unknown): StaffAccess | undefined {
  if (!value || typeof value !== "object") return undefined;
  const staff = value as Record<string, unknown>;
  const list = (item: unknown): string[] =>
    Array.isArray(item) ? item.filter((entry): entry is string => typeof entry === "string") : [];
  return {
    roles: list(staff.roles),
    permissions: list(staff.permissions),
    scopedPermissions: list(staff.scoped_permissions),
    isSuperAdmin: staff.is_super_admin === true,
  };
}

/** Every one of these, for every organisation: what a list or a page needs. */
export function holds(staff: StaffAccess | undefined, ...permissions: string[]): boolean {
  return Boolean(staff) && permissions.every((permission) => staff!.permissions.includes(permission));
}

/** Whether to offer a button on one record. A scoped grant may cover it; the server decides. */
export function mayAct(staff: StaffAccess | undefined, permission: string): boolean {
  return holds(staff, permission) || Boolean(staff?.scopedPermissions.includes(permission));
}

/* A page opens with any one of these sets. `[[]]` is every member of staff. */
const CATALOGUES = [["catalogues.view"]];
const SEARCH_FILTERS = [["taxonomy.view"]];
const LEADS = ["candidates.leads", "candidate_contact.view"];

const SECTIONS: Record<string, string[][]> = {
  dashboard: [["dashboard.view"]],
  analytics: [["analytics.view"]],
  queue: [["kyb.view"], ["integrity.view"]],
  disputes: [["disputes.view"]],
  support: [["support.view"]],
  communications: [["communications.view"]],
  users: [["candidates.view"], LEADS],
  organisations: [["organisations.view"]],
  lists: [...CATALOGUES, ...SEARCH_FILTERS],
  "job-taxonomy": CATALOGUES,
  "education-taxonomy": CATALOGUES,
  "search-filters": SEARCH_FILTERS,
  courses: [["courses.view"]],
  "external-jobs": [["external_jobs.manage"]],
  "government-job-sources": [["government_sources.manage"]],
  "discount-codes": [["discounts.view"]],
  insights: [["insights.configure"]],
  access: [["admins.view"]],
  notifications: [[]],
  settings: [[]],
};

/* The menu's order, for choosing where somebody lands. */
const HOME_ORDER = [
  "dashboard", "analytics", "queue", "disputes", "support", "communications", "users",
  "organisations", "lists", "courses", "discount-codes",
];

export function canSeeAdminPath(staff: StaffAccess | undefined, pathname: string): boolean {
  if (!staff) return false;
  const [, , section, child] = pathname.split("/");
  // One candidate's page, unlike the list of leads, reads the candidate.
  if (section === "users" && child && child !== "analytics") return holds(staff, "candidates.view");
  return (SECTIONS[section || "dashboard"] ?? []).some((needed) => holds(staff, ...needed));
}

export function canSeeLeads(staff: StaffAccess | undefined): boolean {
  return holds(staff, ...LEADS);
}

export function canSeeQueueTab(staff: StaffAccess | undefined, tab: "kyb" | "integrity"): boolean {
  return holds(staff, tab === "kyb" ? "kyb.view" : "integrity.view");
}

const LISTS_TAB_PERMISSION: Record<ListsTab, string> = {
  "job-roles": "catalogues.view",
  education: "catalogues.view",
  skills: "taxonomy.view",
  cities: "taxonomy.view",
  suggestions: "catalogues.view",
};

export function canSeeListsTab(staff: StaffAccess | undefined, tab: ListsTab): boolean {
  return holds(staff, LISTS_TAB_PERMISSION[tab]);
}

export function canSeeSettingsTab(staff: StaffAccess | undefined, tab: SettingsTabKey): boolean {
  if (tab === "approval") return holds(staff, "kyb.view");
  if (tab === "insights") return holds(staff, "insights.configure");
  return Boolean(staff);
}

/** The first page they can open. Sending somebody to one they cannot loops the guard. */
export function staffHome(staff: StaffAccess | undefined): string {
  const first = HOME_ORDER.find((section) => canSeeAdminPath(staff, `/admin/${section}`));
  return `/admin/${first ?? "settings"}`;
}

function roleName(key: string): string {
  const words = key.toLowerCase().split("_").join(" ");
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(/^Kyb\b/, "KYB");
}

export function staffRoleLabel(staff: StaffAccess | undefined): string {
  const [first, ...rest] = staff?.roles ?? [];
  if (!first) return "Staff";
  return rest.length ? `${roleName(first)} +${rest.length}` : roleName(first);
}
