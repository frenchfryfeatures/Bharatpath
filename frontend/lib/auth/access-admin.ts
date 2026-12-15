/*
 * The rules of the Staff & roles screen. The server enforces every one of
 * them again; these only keep a form from sending what it would refuse.
 * No imports: `npm test` loads this file straight into Node.
 */

type Requirement = { key: string; requires: string[] };

/** Tick or untick one permission, keeping every `requires` satisfied. */
export function togglePermission(
  selected: readonly string[],
  key: string,
  on: boolean,
  catalogue: readonly Requirement[],
): string[] {
  const next = new Set(selected);
  if (on) {
    const wanted = [key];
    while (wanted.length) {
      const current = wanted.pop()!;
      if (next.has(current)) continue;
      next.add(current);
      wanted.push(...(catalogue.find((entry) => entry.key === current)?.requires ?? []));
    }
  } else {
    const dropped = [key];
    while (dropped.length) {
      const current = dropped.pop()!;
      next.delete(current);
      dropped.push(
        ...catalogue.filter((entry) => next.has(entry.key) && entry.requires.includes(current)).map((entry) => entry.key),
      );
    }
  }
  return [...next].sort();
}

/*
 * The reason boxes: which of a role's sensitive permissions ask why each time.
 */

/** Keep the boxes in step with the ticks: a newly ticked sensitive permission
 * asks, an unticked one takes its box with it. */
export function reasonsAfterToggle(
  asks: readonly string[],
  before: readonly string[],
  after: readonly string[],
  catalogue: readonly { key: string; risk: string }[],
): string[] {
  const added = after.filter(
    (key) => !before.includes(key) && catalogue.some((entry) => entry.key === key && entry.risk !== "LOW"),
  );
  return [...new Set([...asks.filter((key) => after.includes(key)), ...added])].sort();
}

export function toggleReason(asks: readonly string[], key: string, on: boolean): string[] {
  const next = new Set(asks);
  if (on) next.add(key);
  else next.delete(key);
  return [...next].sort();
}

/** What a save starts and stops asking about. A permission being removed is
 * not "no longer asked about": the summary already lists it as removed. */
export function reasonChanges(
  before: readonly string[],
  after: readonly string[],
  held: readonly string[],
): { starts: string[]; stops: string[] } {
  return {
    starts: after.filter((key) => !before.includes(key)),
    stops: before.filter((key) => !after.includes(key) && held.includes(key)),
  };
}

/** The tag beside a permission: what using it will ask of the person. */
export function riskLabel(risk: string, asksReason: boolean): string | null {
  if (risk === "LOW") return null;
  if (risk === "HIGH") return asksReason ? "Asks a reason" : "Sensitive";
  return asksReason ? "Asks reason + password" : "Asks password";
}

/** The permission groups cut down to what is held, empty modules dropped. */
export function groupsHeld<P extends { key: string }, G extends { permissions: P[] }>(
  groups: readonly G[],
  held: readonly string[],
): G[] {
  return groups
    .map((group) => ({ ...group, permissions: group.permissions.filter((permission) => held.includes(permission.key)) }))
    .filter((group) => group.permissions.length > 0);
}

/** A date field's `YYYY-MM-DD` as the end of that day where the reader is. */
export function expiryFromDate(date: string, now: Date): { value: string | null; problem?: string } {
  if (!date) return { value: null };
  const [year, month, day] = date.split("-").map(Number);
  const end = new Date(year, month - 1, day, 23, 59, 59);
  if (end.getFullYear() !== year || end.getMonth() !== month - 1 || end.getDate() !== day) {
    return { value: null, problem: "Enter a real date." };
  }
  if (end.getTime() <= now.getTime()) return { value: null, problem: "Choose today or a later date." };
  return { value: end.toISOString() };
}

export type InviteProblems = { email?: string; roles?: string; expiresOn?: string };

export function inviteProblems({
  email,
  roleIds,
  expiresOn,
  superAdminRoleId,
  now,
}: {
  email: string;
  roleIds: readonly string[];
  expiresOn: string;
  superAdminRoleId: string | undefined;
  now: Date;
}): InviteProblems {
  const problems: InviteProblems = {};
  const address = email.trim();
  if (!address) problems.email = "Enter the email address.";
  else if (address.length > 320 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
    problems.email = "Enter a valid email address, like name@example.com.";
  }
  if (roleIds.length === 0) problems.roles = "Choose at least one role.";
  else if (roleIds.length > 10) problems.roles = "Choose ten roles or fewer.";
  const expiry = expiryFromDate(expiresOn, now);
  if (expiry.problem) problems.expiresOn = expiry.problem;
  else if (expiry.value && superAdminRoleId && roleIds.includes(superAdminRoleId)) {
    problems.expiresOn = "Super Admin can't have an end date.";
  }
  return problems;
}

const EVENT_LABELS: Record<string, string> = {
  staff_invited: "Invited",
  staff_role_assigned: "Role added",
  staff_role_revoked: "Role removed",
  staff_suspended: "Suspended",
  staff_reinstated: "Reinstated",
  staff_role_created: "Role created",
  staff_role_updated: "Role changed",
  staff_role_archived: "Role archived",
  staff_sensitive_access: "Sensitive action",
};

export function accessEventLabel(action: string): string {
  const words = action.split("_").join(" ");
  return EVENT_LABELS[action] ?? words.charAt(0).toUpperCase() + words.slice(1);
}
