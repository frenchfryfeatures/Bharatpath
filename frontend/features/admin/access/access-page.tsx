"use client";

import { AdminTabs, useAdminHeader, useTabParam } from "@/features/admin/shared/layout";
import { useStaff } from "@/features/admin/shared/use-staff";
import { holds } from "@/lib/auth/staff-access";

import { HistoryTab } from "./history-tab";
import { RolesTab } from "./roles-tab";
import { StaffTab } from "./staff-tab";

const TABS = ["staff", "roles", "history"] as const;

export function AccessPage() {
  useAdminHeader("access", "Who on your team can sign in to this console, and what they can do");
  const staff = useStaff();
  const showHistory = holds(staff, "audit.view");
  const [tab, setTab] = useTabParam(TABS, "staff");
  const open = tab === "history" && !showHistory ? "staff" : tab;

  return (
    <div className="min-w-0 space-y-4">
      <AdminTabs
        label="Staff and roles"
        tabs={[
          { key: "staff", label: "Staff" },
          { key: "roles", label: "Roles & permissions" },
          ...(showHistory ? [{ key: "history" as const, label: "History" }] : []),
        ]}
        active={open}
        onChange={setTab}
      />
      {open === "staff" ? <StaffTab /> : open === "roles" ? <RolesTab /> : <HistoryTab />}
    </div>
  );
}
