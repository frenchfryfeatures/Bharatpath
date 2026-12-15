"use client";

import { type FormEvent, useState } from "react";
import { Archive, ShieldCheck } from "lucide-react";

import { Button, ConfirmModal, Modal } from "@/components/ui";
import { Drawer } from "@/features/admin/shared/admin-shell";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { reasonChanges, reasonsAfterToggle, togglePermission, toggleReason } from "@/lib/auth/access-admin";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { showAdminFeedback } from "@/store/admin";
import {
  type RoleChangeImpact,
  type StaffRole,
  useArchiveStaffRoleMutation,
  useCreateStaffRoleMutation,
  useDuplicateStaffRoleMutation,
  useGetAccessPermissionsQuery,
  usePreviewStaffRoleMutation,
  useUpdateStaffRoleMutation,
} from "@/store/api/admin-access-api";
import { useAppDispatch } from "@/store/hooks";

import { FormField, INPUT_HEIGHT, inputClass } from "../shared/form";
import { FormError, RiskTag } from "./parts";

export function RoleDrawer({
  role,
  onClose,
  onOpen,
}: {
  /** Null while making a new role. */
  readonly role: StaffRole | null;
  readonly onClose: () => void;
  readonly onOpen: (roleId: string) => void;
}) {
  const dispatch = useAppDispatch();
  const canManage = useMayAct("roles.manage");
  // A built-in role keeps its name, and Super Admin keeps every permission.
  const builtIn = Boolean(role?.is_system);
  const isSuperAdmin = role?.key === "SUPER_ADMIN";
  const renamable = canManage && !builtIn;
  const { data: groups = [] } = useGetAccessPermissionsQuery();
  const catalogue = groups.flatMap((group) => group.permissions);
  const [create, creating] = useCreateStaffRoleMutation();
  const [update, updating] = useUpdateStaffRoleMutation();
  const [preview, previewing] = usePreviewStaffRoleMutation();
  const [duplicate, duplicating] = useDuplicateStaffRoleMutation();
  const [archive, archiving] = useArchiveStaffRoleMutation();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? []);
  const [asks, setAsks] = useState<string[]>(role?.asks_reason_for ?? []);
  const [failure, setFailure] = useState<string | null>(null);
  const [impact, setImpact] = useState<RoleChangeImpact | null>(null);
  const [copyName, setCopyName] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const saving = creating.isLoading || updating.isLoading || previewing.isLoading;

  const body = () => ({
    name: builtIn ? role!.name : name.trim(),
    description: builtIn ? role!.description : description.trim() || null,
    permissions,
    asks_reason_for: asks,
  });
  const changes = reasonChanges(role?.asks_reason_for ?? [], asks, permissions);
  const fail = (problem: unknown, fallback: string) => setFailure(getApiErrorMessage(problem, fallback));
  const labelOf = (key: string) => catalogue.find((permission) => permission.key === key)?.label ?? key;

  function tick(key: string, on: boolean) {
    const next = togglePermission(permissions, key, on, catalogue);
    setPermissions(next);
    setAsks(reasonsAfterToggle(asks, permissions, next, catalogue));
  }

  function done(message: string) {
    dispatch(showAdminFeedback(message));
    onClose();
  }

  async function save() {
    try {
      if (role) await update({ roleId: role.id, body: body() }).unwrap();
      else await create(body()).unwrap();
      done(role ? "Role saved." : "Role created.");
    } catch (problem) {
      fail(problem, "The role could not be saved.");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (!name.trim()) return setFailure("Give the role a name.");
    if (!permissions.length) return setFailure("Tick at least one permission.");
    if (!role || role.holders === 0) return save();
    // People hold it: say what changes for them before saving.
    try {
      setImpact(await preview({ roleId: role.id, body: body() }).unwrap());
    } catch (problem) {
      fail(problem, "The change could not be checked.");
    }
  }

  async function makeCopy(event: FormEvent) {
    event.preventDefault();
    try {
      const copy = await duplicate({ roleId: role!.id, name: copyName!.trim() }).unwrap();
      dispatch(showAdminFeedback("Role copied. You can edit the copy now."));
      setCopyName(null);
      onOpen(copy.id);
    } catch (problem) {
      setCopyName(null);
      fail(problem, "The role could not be copied.");
    }
  }

  return (
    <Drawer open title={role ? role.name : "New role"} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-4">
        {builtIn && canManage ? (
          <p className="rounded-lg bg-[#eef0ff] px-3 py-2 text-[12px] text-[#385da8]">
            {isSuperAdmin
              ? "Super Admin always has every permission. You can choose what it is asked a reason for."
              : "Built-in role. You can change what it may do and when it asks why. It can't be archived."}
          </p>
        ) : null}
        {renamable ? (
          <>
            <FormField id="role-name" label="Name">
              <input
                id="role-name"
                maxLength={80}
                className={inputClass(false, INPUT_HEIGHT)}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </FormField>
            <FormField id="role-description" label="Description (optional)">
              <input
                id="role-description"
                maxLength={500}
                className={inputClass(false, INPUT_HEIGHT)}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </FormField>
          </>
        ) : (
          <p className="text-[13px] text-[#5F6B80]">{role?.description}</p>
        )}

        <p className="text-[12px] text-[#5F6B80]">
          Where “Ask for a reason” is ticked, people say why each time. Someone with another role that leaves it
          unticked is not asked.
        </p>

        {groups.map((group) => (
          <fieldset key={group.module}>
            <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#7b8494]">{group.module}</legend>
            {group.permissions.map((permission) => {
              const locked = !canManage || isSuperAdmin || permission.super_admin_only;
              const held = permissions.includes(permission.key);
              return (
                <div key={permission.key} className="py-1">
                  <label className={`flex items-start gap-2.5 ${locked ? "" : "cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[#5b4fcf]"
                      disabled={locked}
                      checked={held}
                      onChange={(event) => tick(permission.key, event.target.checked)}
                    />
                    <span className="flex flex-wrap items-center gap-2 text-[13px] text-[#344054]">
                      {permission.label}
                      <RiskTag risk={permission.risk} asksReason={false} />
                      {permission.super_admin_only ? (
                        <span className="text-[11px] text-[#7b8494]">Super Admin only</span>
                      ) : null}
                    </span>
                  </label>
                  {held && permission.risk !== "LOW" ? (
                    <label
                      className={`ml-[26px] mt-1 flex w-fit items-center gap-2 text-[12px] text-[#5F6B80] ${canManage ? "cursor-pointer" : ""}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Ask for a reason: ${permission.label}`}
                        className="h-3.5 w-3.5 accent-[#5b4fcf]"
                        disabled={!canManage}
                        checked={asks.includes(permission.key)}
                        onChange={(event) =>
                          setAsks((current) => toggleReason(current, permission.key, event.target.checked))
                        }
                      />
                      Ask for a reason
                    </label>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        ))}

        <FormError message={failure} />
        {canManage ? (
          <div className="flex flex-wrap justify-end gap-2 border-t border-[#e5e8ee] pt-4">
            {role && !role.is_system ? (
              <Button type="button" variant="outline" onClick={() => setConfirmArchive(true)} disabled={archiving.isLoading}>
                Archive
              </Button>
            ) : null}
            {role ? (
              <Button type="button" variant="outline" onClick={() => setCopyName(`Copy of ${role.name}`)}>
                Duplicate
              </Button>
            ) : null}
            <Button type="submit" disabled={saving}>
              {role ? "Save changes" : "Create role"}
            </Button>
          </div>
        ) : null}
      </form>

      <ConfirmModal
        open={Boolean(impact)}
        icon={<ShieldCheck size={18} strokeWidth={1.8} />}
        title="Save this change?"
        description={`${impact?.holders ?? 0} ${impact?.holders === 1 ? "person has" : "people have"} this role. The change applies from their next action.`}
        confirmLabel="Save"
        confirmLoading={updating.isLoading}
        onClose={() => setImpact(null)}
        onConfirm={() => {
          setImpact(null);
          void save();
        }}
      >
        <div className="mt-3 space-y-1 text-[12px] text-[#344054]">
          {impact?.added.length ? <p>Adds: {impact.added.map(labelOf).join("; ")}</p> : null}
          {impact?.removed.length ? <p>Removes: {impact.removed.map(labelOf).join("; ")}</p> : null}
          {changes.starts.length ? <p>Starts asking a reason for: {changes.starts.map(labelOf).join("; ")}</p> : null}
          {changes.stops.length ? <p>Stops asking a reason for: {changes.stops.map(labelOf).join("; ")}</p> : null}
          {impact?.high_risk_added.length ? <p className="font-semibold text-[#b42318]">Includes sensitive access.</p> : null}
        </div>
      </ConfirmModal>
      <ConfirmModal
        open={confirmArchive}
        tone="danger"
        icon={<Archive size={18} strokeWidth={1.8} />}
        title="Archive this role?"
        description="It can no longer be given to anyone. A role somebody still holds cannot be archived."
        confirmLabel="Archive"
        confirmLoading={archiving.isLoading}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => {
          setConfirmArchive(false);
          archive(role!.id)
            .unwrap()
            .then(() => done("Role archived."))
            .catch((problem: unknown) => fail(problem, "The role could not be archived."));
        }}
      />
      {copyName !== null ? (
        <Modal open title="Duplicate role" onClose={() => setCopyName(null)} closeDisabled={duplicating.isLoading}>
          <form noValidate onSubmit={makeCopy} className="space-y-4">
            <FormField id="copy-name" label="Name of the copy">
              <input
                id="copy-name"
                maxLength={80}
                className={inputClass(false, INPUT_HEIGHT)}
                value={copyName}
                onChange={(event) => setCopyName(event.target.value)}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCopyName(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={duplicating.isLoading || !copyName.trim()}>
                Duplicate
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </Drawer>
  );
}
