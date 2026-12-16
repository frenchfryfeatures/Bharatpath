"use client";

import { useState } from "react";
import { KeyRound, ShieldAlert } from "lucide-react";

import { ADMIN_STYLE } from "@/features/admin/shared/layout";
import { groupsHeld, riskLabel } from "@/lib/auth/access-admin";
import type { PermissionGroup, PermissionRisk } from "@/store/api/admin-access-api";

/** What using a permission will ask of the person, in a column of its own. */
function Marker({ risk, asksReason }: { readonly risk: PermissionRisk; readonly asksReason: boolean }) {
  const label = riskLabel(risk, asksReason);
  if (!label) return null;
  const critical = risk === "CRITICAL";
  const Icon = critical ? KeyRound : ShieldAlert;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${critical ? "bg-[#fdeeee] text-[#b42318]" : "bg-[#fdf3e1] text-[#8a5a00]"}`}
    >
      <Icon size={12} aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * "What they can do": everything a person's roles add up to, by area, with a
 * way to see only the sensitive part.
 */
export function PermissionSummary({
  catalogue,
  held,
  asksReasonFor,
  suspended,
}: {
  readonly catalogue: readonly PermissionGroup[];
  readonly held: readonly string[];
  readonly asksReasonFor: readonly string[];
  readonly suspended: boolean;
}) {
  const [sensitiveOnly, setSensitiveOnly] = useState(false);

  const groups = groupsHeld(catalogue, held);
  const permissions = groups.flatMap((group) => group.permissions);
  const sensitive = permissions.filter((permission) => permission.risk !== "LOW").length;
  const shown = sensitiveOnly
    ? groups
        .map((group) => ({ ...group, permissions: group.permissions.filter((permission) => permission.risk !== "LOW") }))
        .filter((group) => group.permissions.length > 0)
    : groups;
  const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className={ADMIN_STYLE.heading}>What they can do</h3>
          <p className="text-[12px] text-[#7b8494]">
            {suspended
              ? "Nothing while suspended."
              : permissions.length
                ? `${count(permissions.length, "permission")} in ${count(groups.length, "area")}`
                : "Nothing yet."}
          </p>
        </div>
        {sensitive > 0 && sensitive < permissions.length ? (
          <div role="group" aria-label="Show permissions" className="inline-flex rounded-lg border border-[#e5e8ee] p-0.5">
            {[
              { only: false, label: "All", total: permissions.length },
              { only: true, label: "Sensitive", total: sensitive },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={sensitiveOnly === option.only}
                onClick={() => setSensitiveOnly(option.only)}
                className={`h-7 cursor-pointer rounded-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#315c9f] ${sensitiveOnly === option.only ? "bg-[#eef1f6] text-[#172033]" : "text-[#687182] hover:text-[#172033]"}`}
              >
                {option.label} <span className="tabular-nums">{option.total}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {sensitive > 0 ? (
        <p className="text-[12px] leading-[18px] text-[#5F6B80]">
          Marked actions need an authenticator app and are recorded each time. Those that ask a
          password also need a recent sign-in.
        </p>
      ) : null}

      {shown.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-[#e5e8ee]">
          {shown.map((group) => (
            <div key={group.module} className="border-t border-[#e5e8ee] first:border-t-0">
              <div className="flex items-center justify-between gap-3 bg-[#f6f7f9] px-3.5 py-2">
                <h4 className="text-[12px] font-semibold text-[#172033]">{group.module}</h4>
                <span className="text-[11px] tabular-nums text-[#7b8494]">{group.permissions.length}</span>
              </div>
              <ul className="divide-y divide-[#f0f2f5]">
                {group.permissions.map((permission) => (
                  <li key={permission.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5">
                    <span className="min-w-0 flex-1 basis-[220px] text-[13px] leading-[19px] text-[#344054]">
                      {permission.label}
                    </span>
                    <Marker risk={permission.risk} asksReason={asksReasonFor.includes(permission.key)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
