import type { AuthUser } from "@/features/auth/types";
import { canSeeAdminPath, staffHome } from "@/lib/auth/staff-access";

export type ProtectedPortal = "admin" | "employer" | "college" | "student";

/** Signed up, but never named an organisation (`/auth/me` answered 403). */
const NO_ORGANISATION = "NO_ACTIVE_MEMBERSHIP";

/** Where such an account carries on. The account itself does not say whether
 * it was meant for a college, so the door it came through decides. */
export function organisationSignUp(portal: string): string {
  return portal === "college" ? "/signup/college" : "/signup/employer";
}

export function canAccessPortalPath(user: AuthUser, portal: ProtectedPortal, pathname: string): boolean {
  const role = user.backendRole;
  if (pathname.split("/")[1] !== portal) return false;

  if (portal === "admin") return user.role === "ADMIN" && canSeeAdminPath(user.staff, pathname);
  if (portal === "employer") {
    if (pathname.split("/")[2] === "ai-search") {
      return user.role === "EMPLOYER" && (role === "EMPLOYER_OWNER" || role === "EMPLOYER_RECRUITER");
    }
    return user.role === "EMPLOYER" &&
      (role === "EMPLOYER_OWNER" || role === "EMPLOYER_RECRUITER" || role === "EMPLOYER_VIEWER");
  }
  if (portal === "college") {
    return user.role === "COLLEGE" && (role === "COLLEGE_ADMIN" || role === "COLLEGE_STAFF");
  }
  return user.role === "STUDENT" && (role === "CANDIDATE" || role === "NO_ACTIVE_MEMBERSHIP");
}

export function homeForUser(user: AuthUser, portal: ProtectedPortal): string {
  if (user.role === "EMPLOYER" && user.backendRole === NO_ORGANISATION) return organisationSignUp(portal);
  switch (user.role) {
    case "ADMIN": return staffHome(user.staff);
    case "EMPLOYER": return "/employer";
    case "COLLEGE": return "/college";
    case "STUDENT": return "/student";
  }
}
