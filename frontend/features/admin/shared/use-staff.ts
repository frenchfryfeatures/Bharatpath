import { mayAct, type StaffAccess } from "@/lib/auth/staff-access";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";

/** The signed-in staff member's access, or undefined while it is being read. */
export function useStaff(): StaffAccess | undefined {
  return useSessionIdentity().user?.staff;
}

/** Whether to offer the button that needs `permission`. The server still checks. */
export function useMayAct(permission: string): boolean {
  return mayAct(useStaff(), permission);
}
