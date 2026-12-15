"use client";

import { useState } from "react";
import { Ban, Trash2 } from "lucide-react";

import { Button, ConfirmModal, ErrorState, SelectDropdown } from "@/components/ui";
import { DatePicker } from "@/components/ui/date-time-picker";
import { StatusBadge } from "@/components/ui/status-badge";
import { Drawer } from "@/features/admin/shared/admin-shell";
import { INPUT_HEIGHT, inputClass } from "@/features/admin/shared/form";
import { ADMIN_STYLE, formatAdminDate } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { expiryFromDate, groupsHeld } from "@/lib/auth/access-admin";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { showAdminFeedback } from "@/store/admin";
import {
  type StaffAssignment,
  useAssignStaffRoleMutation,
  useGetAccessMemberQuery,
  useGetAccessPermissionsQuery,
  useGetAccessRolesQuery,
  useRevokeStaffRoleMutation,
  useSetStaffSuspendedMutation,
} from "@/store/api/admin-access-api";
import { useAppDispatch } from "@/store/hooks";

import { FormError, RiskTag } from "./parts";

export function StaffMemberDrawer({ userId, onClose }: { readonly userId: string; readonly onClose: () => void }) {
  const dispatch = useAppDispatch();
  const me = useSessionIdentity().user?.id;
  const canManage = useMayAct("admins.manage");
  const { data: member, error } = useGetAccessMemberQuery(userId);
  const { data: roles = [] } = useGetAccessRolesQuery();
  const { data: catalogue = [] } = useGetAccessPermissionsQuery();
  const [assign, assigning] = useAssignStaffRoleMutation();
  const [revoke, revoking] = useRevokeStaffRoleMutation();
  const [setSuspended, suspending] = useSetStaffSuspendedMutation();
  const [roleId, setRoleId] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, setRemoving] = useState<StaffAssignment | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  const self = userId === me;
  const editable = canManage && !self;
  const active = member?.status === "ACTIVE";
  const offered = roles.filter((role) => !member?.roles.some((held) => held.role_id === role.id));
  const person = member?.email ?? "This person";

  async function run(action: () => Promise<unknown>, done: string) {
    setFailure(null);
    try {
      await action();
      dispatch(showAdminFeedback(done));
    } catch (problem) {
      setFailure(getApiErrorMessage(problem, "That change could not be saved."));
    }
  }

  async function addRole() {
    const expiry = expiryFromDate(expiresOn, new Date());
    if (!roleId) return setFailure("Choose a role to add.");
    if (expiry.problem) return setFailure(expiry.problem);
    await run(async () => {
      await assign({ userId, grant: { role_id: roleId, expires_at: expiry.value } }).unwrap();
      setRoleId("");
      setExpiresOn("");
    }, "Role added.");
  }

  return (
    <Drawer open title={member?.email ?? "Staff member"} onClose={onClose}>
      {error ? <ErrorState error={error} fallback="This person could not be loaded." /> : null}
      {member ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#7b8494]">
            <StatusBadge label={active ? "Active" : "Suspended"} tone={active ? "success" : "danger"} />
            <span>{member.signed_in ? "Has signed in" : "Not signed in yet"}</span>
            <span>· Added {formatAdminDate(member.joined_at)}</span>
          </div>
          {self ? (
            <p className="rounded-lg bg-[#eef0ff] px-3 py-2 text-[12px] text-[#385da8]">
              This is you. Nobody can change their own access; another Super Admin has to.
            </p>
          ) : null}
          <FormError message={failure} />

          <section className="space-y-2">
            <h3 className={ADMIN_STYLE.heading}>Roles</h3>
            {member.roles.length === 0 ? <p className={ADMIN_STYLE.muted}>No role, so they can do nothing here.</p> : null}
            {member.roles.map((role) => (
              <div key={role.id} className={`${ADMIN_STYLE.card} flex items-start justify-between gap-3 p-3`}>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[#172033]">{role.role_name}</p>
                  <p className="text-[11px] text-[#7b8494]">
                    {role.expires_at ? `${role.expired ? "Ended" : "Ends"} ${formatAdminDate(role.expires_at)}` : "No end date"}
                    {role.scope_tenant_ids ? ` · Only ${role.scope_tenant_ids.length} organisation(s)` : ""}
                    {` · Added ${formatAdminDate(role.granted_at)}`}
                  </p>
                  {role.reason ? <p className="text-[11px] text-[#7b8494]">Reason: {role.reason}</p> : null}
                </div>
                {editable ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => setRemoving(role)}>
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
            {editable && active ? (
              <div className="grid gap-2 pt-1 sm:grid-cols-[1fr_180px_auto]">
                <SelectDropdown
                  ariaLabel="Role to add"
                  placeholder="Choose a role to add"
                  options={offered.map((role) => ({ value: role.id, label: role.name }))}
                  value={roleId}
                  onChange={setRoleId}
                />
                <DatePicker
                  ariaLabel="Role ends on"
                  value={expiresOn}
                  onChange={setExpiresOn}
                  placeholder="No end date"
                  className={inputClass(false, INPUT_HEIGHT)}
                />
                <Button type="button" onClick={addRole} disabled={assigning.isLoading}>
                  Add role
                </Button>
              </div>
            ) : null}
          </section>

          <section className="space-y-3">
            <h3 className={ADMIN_STYLE.heading}>What they can do</h3>
            {!active ? <p className={ADMIN_STYLE.muted}>Nothing while suspended.</p> : null}
            {groupsHeld(catalogue, member.effective_permissions).map((group) => (
              <div key={group.module}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7b8494]">{group.module}</p>
                <ul className="mt-1 space-y-1">
                  {group.permissions.map((permission) => (
                    <li key={permission.key} className="flex flex-wrap items-center gap-2 text-[13px] text-[#344054]">
                      {permission.label}
                      <RiskTag risk={permission.risk} asksReason={member.asks_reason_for.includes(permission.key)} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          {editable ? (
            <div className="border-t border-[#e5e8ee] pt-4">
              {active ? (
                <Button type="button" variant="outline" onClick={() => setConfirmSuspend(true)} disabled={suspending.isLoading}>
                  Suspend access
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={suspending.isLoading}
                  onClick={() => run(() => setSuspended({ userId, suspended: false }).unwrap(), "Access restored.")}
                >
                  Restore access
                </Button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <ConfirmModal
        open={Boolean(removing)}
        tone="danger"
        icon={<Trash2 size={18} strokeWidth={1.8} />}
        title="Remove this role?"
        description={`${person} loses what ${removing?.role_name ?? "the role"} allows, from their next action.`}
        confirmLabel="Remove role"
        confirmLoading={revoking.isLoading}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const assignmentId = removing!.id;
          setRemoving(null);
          void run(() => revoke({ userId, assignmentId }).unwrap(), "Role removed.");
        }}
      />
      <ConfirmModal
        open={confirmSuspend}
        tone="danger"
        icon={<Ban size={18} strokeWidth={1.8} />}
        title="Suspend this person?"
        description={`${person} is signed out and can do nothing until restored. Their roles are kept.`}
        confirmLabel="Suspend"
        confirmLoading={suspending.isLoading}
        onClose={() => setConfirmSuspend(false)}
        onConfirm={() => {
          setConfirmSuspend(false);
          void run(() => setSuspended({ userId, suspended: true }).unwrap(), "Access suspended.");
        }}
      />
    </Drawer>
  );
}
