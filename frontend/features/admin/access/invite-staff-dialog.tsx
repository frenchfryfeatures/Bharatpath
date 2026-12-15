"use client";

import { type FormEvent, useState } from "react";

import { Button, Modal } from "@/components/ui";
import { DatePicker } from "@/components/ui/date-time-picker";
import { expiryFromDate, inviteProblems, type InviteProblems } from "@/lib/auth/access-admin";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/api/error-message";
import { showAdminFeedback } from "@/store/admin";
import { useGetAccessRolesQuery, useInviteStaffMutation } from "@/store/api/admin-access-api";
import { useAppDispatch } from "@/store/hooks";

import { FieldError, FormField, INPUT_HEIGHT, a11y, inputClass } from "../shared/form";
import { FormError } from "./parts";

export function InviteStaffDialog({ onClose }: { readonly onClose: () => void }) {
  const dispatch = useAppDispatch();
  const { data: roles = [], error: rolesError } = useGetAccessRolesQuery();
  const [invite, { isLoading }] = useInviteStaffMutation();
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [expiresOn, setExpiresOn] = useState("");
  const [problems, setProblems] = useState<InviteProblems>({});
  const [failure, setFailure] = useState<string | null>(null);
  const superAdminRoleId = roles.find((role) => role.key === "SUPER_ADMIN")?.id;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const now = new Date();
    const found = inviteProblems({ email, roleIds, expiresOn, superAdminRoleId, now });
    setProblems(found);
    setFailure(null);
    if (Object.keys(found).length) return;
    const expires_at = expiryFromDate(expiresOn, now).value;
    const address = email.trim();
    try {
      const result = await invite({
        email: address,
        roles: roleIds.map((role_id) => ({ role_id, expires_at })),
      }).unwrap();
      dispatch(
        showAdminFeedback(
          result.invitation === "SENT"
            ? `Invitation sent to ${address}.`
            : `${address} already had a sign-in, so no email was sent. They can sign in now.`,
        ),
      );
      onClose();
    } catch (error) {
      setFailure(
        getApiErrorCode(error) === "identity_already_in_organisation"
          ? "That address belongs to an employer or college, so it cannot be made staff."
          : getApiErrorMessage(error, "The invitation could not be sent."),
      );
    }
  }

  return (
    <Modal
      open
      title="Invite staff"
      description="They get an email with a temporary password for the Admin sign-in."
      onClose={onClose}
      closeDisabled={isLoading}
    >
      <form noValidate onSubmit={submit} className="space-y-4">
        <FormField id="invite-email" label="Email address" error={problems.email}>
          <input
            type="email"
            autoComplete="off"
            className={inputClass(Boolean(problems.email), INPUT_HEIGHT)}
            placeholder="name@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            {...a11y("invite-email", problems.email)}
          />
        </FormField>

        <fieldset>
          <legend className="mb-1.5 text-[12px] font-semibold text-[#344054]">Roles</legend>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-[#dfe2e8] p-2">
            {roles.map((role) => (
              <label key={role.id} className="flex cursor-pointer gap-2.5 rounded-lg p-2 hover:bg-[#f8f9fb]">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[#5b4fcf]"
                  checked={roleIds.includes(role.id)}
                  onChange={(event) =>
                    setRoleIds((current) =>
                      event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id),
                    )
                  }
                />
                <span>
                  <span className="block text-[13px] font-semibold text-[#172033]">{role.name}</span>
                  {role.description ? <span className="block text-[11px] text-[#7b8494]">{role.description}</span> : null}
                </span>
              </label>
            ))}
          </div>
          <FieldError id="invite-roles-error" message={problems.roles} />
          {rolesError ? <FormError message={getApiErrorMessage(rolesError, "The roles could not be loaded.")} /> : null}
        </fieldset>

        <FormField
          id="invite-expiry"
          label="Access ends on (optional)"
          error={problems.expiresOn}
          hint="Leave empty for no end date."
        >
          <DatePicker
            id="invite-expiry"
            value={expiresOn}
            onChange={setExpiresOn}
            placeholder="No end date"
            invalid={Boolean(problems.expiresOn)}
            className={inputClass(Boolean(problems.expiresOn), INPUT_HEIGHT)}
          />
        </FormField>

        <FormError message={failure} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? "Sending…" : "Send invitation"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
