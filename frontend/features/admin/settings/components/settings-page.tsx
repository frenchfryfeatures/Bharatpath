"use client";

import { AccountSecurityCard } from "@/components/auth/account-security-card";
import { ProfileImageEditor } from "@/components/profile-image/profile-image-editor";
import { ErrorState } from "@/components/ui";
import { InsightsConfigPanel } from "@/features/admin/insights/page";
import { AdminCard, AdminTabs, useAdminHeader, useTabParam } from "@/features/admin/shared/layout";
import { canSeeSettingsTab } from "@/lib/auth/staff-access";
import { identityDisplayLabel, useSessionIdentity } from "@/lib/auth/use-session-identity";

import { useSettings } from "../hooks/use-settings";
import type { SettingsTab } from "../types";
import { KybApprovalTab } from "./kyb-approval-tab";

const TABS: readonly { key: SettingsTab; label: string }[] = [
  { key: "approval", label: "Employer approval" },
  { key: "insights", label: "Candidate insights" },
  { key: "account", label: "My account" },
];

/** Settings: three tabs, the open one kept in `?tab=` (2026-11-30). */
export function SettingsPage() {
  const { user } = useSessionIdentity();
  // Everybody has "My account" -- the authenticator is set up there.
  const tabs = TABS.filter((item) => canSeeSettingsTab(user?.staff, item.key));
  const [tab, setTab] = useTabParam<SettingsTab>(tabs.map((item) => item.key), tabs[0]?.key ?? "account");
  useAdminHeader("settings", "How employers are approved, what candidates see in Insights, and your own account");

  const { state, isLoading, error, isSaving, saveError, canChangeKybMode, setKybMode } = useSettings();

  return (
    <div className="min-w-0">
      <AdminTabs label="Settings" tabs={tabs} active={tab} onChange={setTab} />

      {tab === "approval" && (
        <>
          {error ? <ErrorState error={error} fallback="Could not read how employers are approved." className="mt-4" /> : null}
          <KybApprovalTab
            kybMode={state.kybMode}
            isLoading={isLoading}
            hasError={Boolean(error)}
            isSaving={isSaving}
            canChange={canChangeKybMode}
            saveError={Boolean(saveError)}
            onModeChange={setKybMode}
          />
        </>
      )}

      {tab === "insights" && <InsightsConfigPanel />}

      {tab === "account" && (
        <div className="mt-4 flex max-w-[640px] flex-col gap-4">
          <AdminCard title="Your photo">
            <ProfileImageEditor
              target="photo"
              name={identityDisplayLabel(user, "Admin")}
              title="Profile photo"
              description="Upload a JPEG, PNG or WebP image up to 5 MB."
            />
          </AdminCard>
          <AccountSecurityCard />
        </div>
      )}
    </div>
  );
}

export const AdminSettingsPage = SettingsPage;
