"use client";

/**
 * Lists & options (2026-11-30): every list candidates and employers choose
 * from, in one place. It replaces three sidebar tabs -- Attributes, Job
 * Taxonomy and Education Taxonomy -- whose old paths redirect here.
 *
 * Each tab is the page that was there before; what changed is where it lives
 * and what it is called. The two "Others Submissions" queues are one tab now,
 * Suggestions to review, so staff check one place for what candidates typed.
 */

import { EducationTaxonomyPanel } from "@/features/admin/education-taxonomy/page";
import { educationAdminApi } from "@/features/admin/education-taxonomy/api";
import { JobTaxonomyPanel } from "@/features/admin/job-taxonomy/page";
import { taxonomyAdminApi } from "@/features/admin/job-taxonomy/api";
import { SearchFiltersPanel } from "@/features/admin/search-filters";
import { ADMIN_STYLE, AdminTabs, useAdminHeader, useTabParam } from "@/features/admin/shared/layout";
import { canSeeListsTab, type ListsTab } from "@/lib/auth/staff-access";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";

const LISTS_TABS: readonly ListsTab[] = ["job-roles", "education", "skills", "cities", "suggestions"];

const TAB_LABELS: Record<ListsTab, string> = {
  "job-roles": "Job roles",
  education: "Education",
  skills: "Skills",
  cities: "Cities",
  suggestions: "Suggestions to review",
};

const TAB_HINTS: Record<ListsTab, string> = {
  "job-roles": "The industries, departments and roles candidates choose when they describe their work.",
  education: "The qualifications, courses and specialisations candidates choose when they describe their education.",
  skills: "The skills employers can pick from when they search for candidates.",
  cities: "The cities employers can pick from when they search for candidates.",
  suggestions:
    "When nothing in a list fits, candidates type their own answer under “Other”. Add it to the list, merge it into an existing choice, or reject it.",
};

function useWaitingSuggestions(admin: boolean): number {
  const jobs = taxonomyAdminApi.useTaxonomySubmissionsQuery("status=pending&limit=1&offset=0&q=", { skip: !admin });
  const education = educationAdminApi.useEducationSubmissionsQuery("status=pending&limit=1&offset=0&q=", { skip: !admin });
  return (jobs.currentData?.total ?? 0) + (education.currentData?.total ?? 0);
}

export function ListsPage() {
  const { user } = useSessionIdentity();
  const staff = user?.staff;
  const visible = LISTS_TABS.filter((tab) => canSeeListsTab(staff, tab));
  const [tab, setTab] = useTabParam<ListsTab>(visible, visible[0] ?? "skills");
  const waiting = useWaitingSuggestions(canSeeListsTab(staff, "suggestions"));

  useAdminHeader("lists", "The choices candidates and employers pick from across BharatPath");

  if (!visible.length) return null;

  return (
    <div className="min-w-0 space-y-5">
      <AdminTabs
        label="Lists"
        tabs={visible.map((key) => ({ key, label: TAB_LABELS[key], count: key === "suggestions" ? waiting : undefined }))}
        active={tab}
        onChange={setTab}
      />

      <p className={ADMIN_STYLE.muted}>{TAB_HINTS[tab]}</p>

      {tab === "job-roles" && <JobTaxonomyPanel key="job" />}
      {tab === "education" && <EducationTaxonomyPanel key="education" />}
      {tab === "skills" && <SearchFiltersPanel key="skills" kind="SKILL" />}
      {tab === "cities" && <SearchFiltersPanel key="cities" kind="CITY" />}
      {tab === "suggestions" && (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className={ADMIN_STYLE.heading}>For job roles</h2>
            <JobTaxonomyPanel key="job-suggestions" view="suggestions" />
          </section>
          <section className="space-y-3">
            <h2 className={ADMIN_STYLE.heading}>For education</h2>
            <EducationTaxonomyPanel key="education-suggestions" view="suggestions" />
          </section>
        </div>
      )}
    </div>
  );
}
