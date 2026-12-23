"use client";

import { CandidatesStrip, LeadsStrip, OrganisationsStrip } from "@/features/admin/analytics/strips";
import { Button } from "@/components/ui/button";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";

import { AdminTabs, useAdminHeader } from "@/features/admin/shared/layout";
import { useMayAct, useStaff } from "@/features/admin/shared/use-staff";
import { canSeeLeads, holds } from "@/lib/auth/staff-access";
import { useAppDispatch } from "@/store/hooks";
import { setUserSegment } from "@/store/admin/users/slice";

import { useUsers } from "../hooks/use-users";

import { ErrorState } from "@/components/ui";

import { LeadsTab, LEAD_TABS, type LeadTab } from "./leads-tab";
import { useLeads } from "../hooks/use-leads";
import { CandidatesTab } from "./candidates-tab";
import { EmployersTab } from "./employers-tab";
import { InstitutionsTab } from "./institutions-tab";
import { UserDrawer } from "./user-drawer";
import { CreateUserDrawer } from "./create-user-drawer";

import type { UserSegment } from "../types";

export function UsersPage({ section = "candidates" }: { section?: "candidates" | "organisations" }) {
  const isOrganisations = section === "organisations";
  const [drawerMode, setDrawerMode] = useState<"create" | "invite" | null>(null);
  const searchParams = useSearchParams();
  const requestedSegment = searchParams.get("segment");
  const staff = useStaff();
  const canCreate = useMayAct("accounts.create");
  const showLeads = canSeeLeads(staff);
  const showAll = holds(staff, "candidates.view");
  const isAllCandidates = !isOrganisations && showAll && (searchParams.get("tab") === "all" || !showLeads);
  const leadTab: LeadTab = searchParams.get("tab") === "signed_up" ? "signed_up" : "others";
  const selectedSegment: UserSegment = isOrganisations
    ? requestedSegment === "institutions" ? "institutions" : "employers"
    : "candidates";
  useAdminHeader(
    isOrganisations ? "organisations" : "users",
    isOrganisations
      ? "Employers and institutions on the platform"
      : "Candidates on the platform",
  );

  const {
    segment,
    renderFilterControls,
    searching,
    filteredUsers,
    isLoading,
    error,
    openUser,
    selectedId,
    closeUser,
    setSegment,
    pageSize,
    currentPage,
    hasNextPage,
    setPageSize,
    goToNextPage,
    goToPreviousPage,
  } = useUsers(selectedSegment, isOrganisations || isAllCandidates);

  const leads = useLeads(leadTab, !isOrganisations && !isAllCandidates && showLeads);

  // Organisation links can select a tab; old Users links still reach it.
  const dispatch = useAppDispatch();
  const router = useRouter();
  useEffect(() => {
    if (!isOrganisations && (requestedSegment === "employers" || requestedSegment === "institutions")) {
      router.replace(`/admin/organisations?segment=${requestedSegment}`);
      return;
    }
    dispatch(setUserSegment(selectedSegment));
  }, [dispatch, isOrganisations, requestedSegment, router, selectedSegment]);

  const pagination = {
    pageSize,
    currentPage,
    hasNextPage,
    onNextPage: goToNextPage,
    onPreviousPage: goToPreviousPage,
    onPageSizeChange: setPageSize,
  };

  const leadsPagination = leads.pagination;
  const usesLeads = !isOrganisations && !isAllCandidates;
  const failure = usesLeads ? leads.error : error;
  // A list that was refused or failed is not an empty one.
  const showList = !failure || (usesLeads ? leads.rows : filteredUsers).length > 0;

  return (
    <div className="min-w-0 space-y-0">
      {/* ================================================================ */}
      {/* ORGANISATION TABS                                                */}
      {/* ================================================================ */}

      {isOrganisations ? <div className="overflow-x-auto border-b border-[#e5e8ee]">
        <div className="flex min-w-max items-center gap-1">
          {([
            ["employers", "Employers"],
            ["institutions", "Institutions"],
          ] as const).map(([key, label]) => {
            const active =
              segment === key;

            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSegment(key);
                  router.replace(`/admin/organisations?segment=${key}`, { scroll: false });
                }}
                className={[
                  "relative shrink-0 cursor-pointer px-4 py-3",
                  "text-[13px] font-semibold transition-colors",
                  active
                    ? "text-[#172033]"
                    : "text-[#687182] hover:text-[#172033]",
                ].join(" ")}
              >
                {label}

                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#315c9f]" />
                )}
              </button>
            );
          })}
        </div>
      </div> : null}

      {/* ================================================================ */}
      {/* CANDIDATE TABS: signed up and not paid, and everyone else         */}
      {/* ================================================================ */}

      {!isOrganisations ? (
        <AdminTabs
          label="Candidates"
          tabs={[
            ...(showAll ? [{ key: "all" as const, label: "All candidates" }] : []),
            ...(showLeads ? LEAD_TABS : []).map(({ key, label }) => ({ key, label, count: leads.counts[key], countTone: "total" as const })),
          ]}
          active={isAllCandidates ? "all" : leadTab}
          onChange={(key) => router.replace(`/admin/users?tab=${key}`, { scroll: false })}
        />
      ) : null}

      {/* ================================================================ */}
      {/* ACCOUNT ACTIONS                                                   */}
      {/* ================================================================ */}

      {(isOrganisations || isAllCandidates ? renderFilterControls : leads.renderFilterControls)(
        canCreate ? (
          <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setDrawerMode("invite")}
              className="inline-flex h-[36px] shrink-0 whitespace-nowrap cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#dfe2e8] bg-white px-3.5 text-[13px] font-semibold text-[#303747] transition-colors hover:bg-[#f8f9fb]"
            >
              Invite {segment === "candidates" ? "candidate" : segment === "employers" ? "employer" : "institution"}
            </button>
            <Button type="button" icon={<Plus size={15} aria-hidden="true" />} onClick={() => setDrawerMode("create")}>
              Create {segment === "candidates" ? "candidate" : segment === "employers" ? "employer" : "institution"}
            </Button>
          </div>
        ) : null
      )}

      {/* ================================================================ */}
      {/* FIGURES ABOUT THIS LIST                                           */}
      {/* ================================================================ */}

      <div className="mb-4">
        {isOrganisations ? (
          <OrganisationsStrip segment={segment === "institutions" ? "institutions" : "employers"} />
        ) : isAllCandidates ? (
          <CandidatesStrip />
        ) : (
          <LeadsStrip />
        )}
      </div>

      {/* ================================================================ */}
      {/* TAB CONTENT                                                       */}
      {/* ================================================================ */}


      {failure ? <ErrorState error={failure} fallback={isOrganisations ? "Could not load organisations." : "Could not load candidates."} className="mb-3" /> : null}

      {showList && segment === "candidates" && isAllCandidates && <CandidatesTab users={filteredUsers} isLoading={isLoading} searching={searching} pagination={pagination} />}

      {showList && segment === "candidates" && !isAllCandidates && (
        <LeadsTab
          tab={leadTab}
          leads={leads.rows}
          isLoading={leads.isLoading}
          searching={leads.searching}
          pagination={leadsPagination}
        />
      )}

      {showList && segment === "employers" && (
        <EmployersTab
          users={filteredUsers}
          isLoading={isLoading}
          searching={searching}
          onOpen={openUser}
          pagination={pagination}
        />
      )}

      {showList && segment === "institutions" && (
        <InstitutionsTab
          users={filteredUsers}
          isLoading={isLoading}
          searching={searching}
          onOpen={openUser}
          pagination={pagination}
        />
      )}
      <UserDrawer segment={segment} selectedId={selectedId} closeUser={closeUser} />
      {drawerMode ? (
        <CreateUserDrawer
          segment={segment}
          mode={drawerMode}
          onClose={() => setDrawerMode(null)}
        />
      ) : null}
    </div>
  );
}

export const AdminUsersPage =
  UsersPage;
