import { baseApi } from "@/store/api/base-api";

/* `/admin/access/*` (2026-11-19): staff accounts, roles, permissions, history. */
export type PermissionRisk = "LOW" | "HIGH" | "CRITICAL";

export type PermissionInfo = {
  key: string;
  module: string;
  label: string;
  risk: PermissionRisk;
  super_admin_only: boolean;
  requires: string[];
  scopable: boolean;
};

export type PermissionGroup = { module: string; permissions: PermissionInfo[] };

export type StaffRole = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_system: boolean;
  status: "ACTIVE" | "ARCHIVED";
  permissions: string[];
  /** Which of them ask for a reason each time they are used. */
  asks_reason_for: string[];
  holders: number;
  created_at: string;
  updated_at: string;
};

export type RoleBody = {
  name: string;
  description: string | null;
  permissions: string[];
  asks_reason_for: string[];
};

export type RoleChangeImpact = {
  holders: number;
  added: string[];
  removed: string[];
  high_risk_added: string[];
  refusal: string | null;
};

export type StaffAssignment = {
  id: string;
  role_id: string;
  role_key: string;
  role_name: string;
  is_system: boolean;
  scope_tenant_ids: string[] | null;
  expires_at: string | null;
  expired: boolean;
  reason: string | null;
  granted_by: string | null;
  granted_at: string;
};

export type StaffMember = {
  user_id: string;
  email: string | null;
  status: "ACTIVE" | "REVOKED";
  signed_in: boolean;
  joined_at: string;
  roles: StaffAssignment[];
  effective_permissions: string[];
  /** Which of them they are asked a reason for. */
  asks_reason_for: string[];
};

export type RoleGrant = { role_id: string; expires_at: string | null };

export type AccessEvent = {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
  occurred_at: string;
};

export type StaffListQuery = { q?: string; status?: "ACTIVE" | "REVOKED"; cursor?: string; limit?: number };

const ACCESS = [{ type: "Admin" as const, id: "ACCESS" }];

export const adminAccessApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAccessPermissions: builder.query<PermissionGroup[], void>({
      query: () => "/admin/access/permissions",
    }),
    getAccessRoles: builder.query<StaffRole[], void>({
      query: () => "/admin/access/roles",
      providesTags: ACCESS,
    }),
    getAccessStaff: builder.query<{ items: StaffMember[]; next_cursor: string | null }, StaffListQuery>({
      query: (params) => ({ url: "/admin/access/staff", params }),
      providesTags: ACCESS,
    }),
    getAccessMember: builder.query<StaffMember, string>({
      query: (userId) => `/admin/access/staff/${userId}`,
      providesTags: ACCESS,
    }),
    getAccessHistory: builder.query<
      { items: AccessEvent[]; next_cursor: string | null },
      { cursor?: string; limit?: number }
    >({
      query: (params) => ({ url: "/admin/access/history", params }),
      providesTags: ACCESS,
    }),
    inviteStaff: builder.mutation<
      { member: StaffMember; invitation: "SENT" | "ALREADY_REGISTERED" },
      { email: string; roles: RoleGrant[] }
    >({
      query: (body) => ({ url: "/admin/access/staff", method: "POST", body }),
      invalidatesTags: ACCESS,
    }),
    assignStaffRole: builder.mutation<StaffMember, { userId: string; grant: RoleGrant }>({
      query: ({ userId, grant }) => ({ url: `/admin/access/staff/${userId}/roles`, method: "POST", body: grant }),
      invalidatesTags: ACCESS,
    }),
    revokeStaffRole: builder.mutation<StaffMember, { userId: string; assignmentId: string }>({
      query: ({ userId, assignmentId }) => ({
        url: `/admin/access/staff/${userId}/roles/${assignmentId}/revoke`,
        method: "POST",
      }),
      invalidatesTags: ACCESS,
    }),
    setStaffSuspended: builder.mutation<StaffMember, { userId: string; suspended: boolean }>({
      query: ({ userId, suspended }) => ({
        url: `/admin/access/staff/${userId}/${suspended ? "suspend" : "reinstate"}`,
        method: "POST",
      }),
      invalidatesTags: ACCESS,
    }),
    createStaffRole: builder.mutation<StaffRole, RoleBody>({
      query: (body) => ({ url: "/admin/access/roles", method: "POST", body }),
      invalidatesTags: ACCESS,
    }),
    updateStaffRole: builder.mutation<StaffRole, { roleId: string; body: RoleBody }>({
      query: ({ roleId, body }) => ({ url: `/admin/access/roles/${roleId}`, method: "PUT", body }),
      invalidatesTags: ACCESS,
    }),
    previewStaffRole: builder.mutation<RoleChangeImpact, { roleId: string; body: RoleBody }>({
      query: ({ roleId, body }) => ({ url: `/admin/access/roles/${roleId}/impact`, method: "POST", body }),
    }),
    duplicateStaffRole: builder.mutation<StaffRole, { roleId: string; name: string }>({
      query: ({ roleId, name }) => ({
        url: `/admin/access/roles/${roleId}/duplicate`,
        method: "POST",
        body: { name },
      }),
      invalidatesTags: ACCESS,
    }),
    archiveStaffRole: builder.mutation<StaffRole, string>({
      query: (roleId) => ({ url: `/admin/access/roles/${roleId}/archive`, method: "POST" }),
      invalidatesTags: ACCESS,
    }),
  }),
});

export const {
  useGetAccessPermissionsQuery,
  useGetAccessRolesQuery,
  useGetAccessStaffQuery,
  useGetAccessMemberQuery,
  useGetAccessHistoryQuery,
  useInviteStaffMutation,
  useAssignStaffRoleMutation,
  useRevokeStaffRoleMutation,
  useSetStaffSuspendedMutation,
  useCreateStaffRoleMutation,
  useUpdateStaffRoleMutation,
  usePreviewStaffRoleMutation,
  useDuplicateStaffRoleMutation,
  useArchiveStaffRoleMutation,
} = adminAccessApi;
