"use client";

import { Loader2 } from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import type { EmployerInvitation } from "@/store/shortlist/shortlist.api";

import { getScoreBand } from "../band";
import { APPLICATION_COLUMNS, matchesColumn } from "../data";
import type { EmployerApplication } from "../types";
import {
  CandidateGrid,
  CandidateList,
  type CandidateEntry,
} from "./candidate-collection";
import { useInvitations } from "./invitation-column";

/** Applications counted by where they stand, across every page of them. */
export interface StageCounts {
  total: number;
  by_stage: Partial<Record<string, number>>;
}

interface ApplicationsBrowseProps {
  view: "grid" | "list";
  applications: EmployerApplication[];
  stage: string;
  onStageChange: (stage: string) => void;
  counts?: StageCounts;
  jobId?: string;
  isLoading: boolean;
  hasNextPage: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  onApplicationClick: (id: string) => void;
}

const STATUS_COLOURS: Record<string, { background: string; color: string }> = {
  submitted: { background: "#edf3fc", color: "#3566b8" },
  viewed: { background: "#f1f3f6", color: "#596579" },
  shortlisted: { background: "#f0efff", color: "#51449a" },
  interview: { background: "#fdf2e0", color: "#a15c00" },
  decision: { background: "#e8f4f8", color: "#1d6a86" },
  hired: { background: "#eaf6f0", color: "#1f7a4d" },
  rejected: { background: "#fdecee", color: "#a12835" },
  withdrawn: { background: "#f4f5f7", color: "#5d6673" },
  expired: { background: "#f4f5f7", color: "#5d6673" },
  invited: { background: "#edf3fc", color: "#28578f" },
  declined: { background: "#f4f2fd", color: "#6d5abd" },
};

function applicationEntry(
  application: EmployerApplication,
  onOpen: () => void,
): CandidateEntry {
  const { candidate } = application;
  const column = APPLICATION_COLUMNS.find((item) =>
    matchesColumn(application, item),
  );
  const hasBand = Boolean(candidate.band) || candidate.exactScore !== null;
  return {
    id: application.id,
    name: candidate.name,
    initials: candidate.initials,
    band: hasBand ? getScoreBand(candidate.band, candidate.exactScore) : null,
    jobTitle: candidate.jobTitle,
    location:
      application.jobLocation?.trim() ||
      candidate.location.trim() ||
      "Location not provided",
    experienceYears: candidate.experienceYears ?? null,
    skills: candidate.skills ?? [],
    status: {
      label: column?.label ?? "Submitted",
      ...STATUS_COLOURS[column?.id ?? "submitted"],
    },
    date: `Applied ${application.appliedDate}`,
    action: application.outcome === null ? "View & update" : "View",
    onOpen,
  };
}

function invitationEntry(
  invitation: EmployerInvitation,
  list: "invited" | "declined",
  onOpen: () => void,
): CandidateEntry {
  const profile = invitation.candidate;
  // Named as an applicant without a name is; "unavailable" only when the
  // API sends nothing about them at all.
  const name = profile
    ? (profile.full_name ??
      `Candidate ${invitation.candidate_id.slice(0, 8)}`)
    : "Candidate unavailable";
  return {
    id: invitation.id,
    name,
    initials: profile?.full_name
      ? profile.full_name
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((part) => part[0])
          .join("")
          .toUpperCase()
      : "MC",
    band: profile?.band ? getScoreBand(profile.band) : null,
    jobTitle: invitation.job_title ?? "Job unavailable",
    location:
      [profile?.city, profile?.state_code].filter(Boolean).join(" · ") ||
      "Location not shared",
    experienceYears: profile?.experience_years ?? null,
    skills: profile?.skills ?? [],
    status: {
      label: list === "invited" ? "Invited" : "Invite declined",
      ...STATUS_COLOURS[list],
    },
    date: `Invited ${new Date(invitation.created_at).toLocaleDateString(
      "en-IN",
      { day: "numeric", month: "short", year: "numeric" },
    )}`,
    action: "View",
    onOpen,
  };
}

function BrowseSkeleton({ view }: Readonly<{ view: "grid" | "list" }>) {
  return (
    <div
      role="status"
      aria-label="Loading applications"
      className={
        view === "grid"
          ? "grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))]"
          : "flex flex-col gap-2"
      }
    >
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton
          key={index}
          width="100%"
          height={view === "grid" ? 188 : 60}
          radius={12}
        />
      ))}
    </div>
  );
}

export function ApplicationsBrowse({
  view,
  applications,
  stage,
  onStageChange,
  counts,
  jobId,
  isLoading,
  hasNextPage,
  isLoadingMore,
  onLoadMore,
  onApplicationClick,
}: Readonly<ApplicationsBrowseProps>) {
  const invited = useInvitations("INVITED", jobId);
  const declined = useInvitations("DECLINED", jobId);
  const invitations =
    stage === "invited" ? invited : stage === "declined" ? declined : null;
  const column = APPLICATION_COLUMNS.find((item) => item.id === stage);

  const entries = invitations
    ? invitations.pages.items.map((invitation) =>
        invitationEntry(invitation, stage as "invited" | "declined", () =>
          invitations.open(invitation),
        ),
      )
    : applications
        .filter((item) => !column || matchesColumn(item, column))
        .map((item) =>
          applicationEntry(item, () => onApplicationClick(item.id)),
        );

  const loadedCount = ({ pages }: ReturnType<typeof useInvitations>) =>
    pages.isLoading
      ? undefined
      : `${pages.items.length}${pages.hasMore ? "+" : ""}`;

  const tabs = [
    { id: "all", label: "All", count: counts?.total },
    ...APPLICATION_COLUMNS.map((item) => ({
      id: item.id,
      label: item.label,
      count: counts?.by_stage[item.id.toUpperCase()],
    })),
    { id: "invited", label: "Invited", count: loadedCount(invited) },
    { id: "declined", label: "Invite declined", count: loadedCount(declined) },
  ];

  const loading = invitations ? invitations.pages.isLoading : isLoading;
  const hasMore = invitations ? invitations.pages.hasMore : hasNextPage;
  const loadingMore = invitations
    ? invitations.pages.isLoadingMore
    : isLoadingMore;
  const emptyMessage = invitations
    ? stage === "invited"
      ? "No pending invitations"
      : "No declined invitations"
    : (column?.emptyMessage ?? "No applications yet");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* One swipeable row on a phone, so the list keeps the screen. */}
      <div
        role="group"
        aria-label="Stage"
        className="flex shrink-0 gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={stage === tab.id}
            onClick={() => onStageChange(tab.id)}
            className="group inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[#e1e5eb] bg-white px-3 text-[12px] font-semibold text-[#596579] transition-colors hover:border-[#a9bfdb] aria-pressed:border-[#28578f] aria-pressed:bg-[#28578f] aria-pressed:text-white"
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="min-w-[18px] rounded-full bg-[#f1f3f6] px-1 text-center text-[10px] text-[#596579] group-aria-pressed:bg-white/20 group-aria-pressed:text-white">
                {tab.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="bp-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
        {invitations?.pages.error ? (
          <EmployerErrorState
            error={invitations.pages.error}
            onRetry={invitations.pages.retry}
          />
        ) : null}
        {loading ? (
          <BrowseSkeleton view={view} />
        ) : entries.length ? (
          view === "grid" ? <CandidateGrid entries={entries} /> : <CandidateList entries={entries} />
        ) : invitations?.pages.error ? null : (
          <p className="rounded-[12px] border border-dashed border-[#d9dee7] bg-white px-4 py-12 text-center text-[13px] text-[#777f90]">
            {emptyMessage}
          </p>
        )}

        {!loading && hasMore ? (
          <div className="flex justify-center pt-3">
            <button
              type="button"
              onClick={invitations ? invitations.pages.loadMore : onLoadMore}
              disabled={loadingMore}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-[#d6dce5] bg-white px-4 text-[12px] font-semibold text-[#315f9b] hover:bg-[#f1f5fb] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loadingMore ? (
                <Loader2
                  aria-hidden="true"
                  size={14}
                  className="animate-spin"
                />
              ) : null}
              {loadingMore ? "Loading" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>

      {invited.overlay}
      {declined.overlay}
    </div>
  );
}
