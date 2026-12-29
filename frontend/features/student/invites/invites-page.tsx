"use client";

import { EmployerSafety } from "@/features/student/support/employer-safety";
import { useRef, useState } from "react";
import { ArrowUpDown, Search, Mail, CheckCircle, CircleX } from "lucide-react";
import Link from "next/link";
import { SelectDropdown } from "@/components/ui/select-dropdown";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Skeleton } from "@/components/common/loading";
import { StudentPage } from "@/features/student/shell";
import { StudentErrorState } from "@/features/student/components/student-error-state";
import {
  MonogramTile,
  PillButton,
} from "@/features/student/components/primitives";
import { employerMonogram, formatDate } from "@/features/student/formatters";
import { givesWay } from "@/lib/api/error-message";

import {
  useStudentInviteInboxQuery,
  useAnswerStudentInvitationMutation,
  type Invitation,
  type InvitationStatus,
} from "@/store/shortlist/shortlist.api";

const filters = [
  { value: "all", label: "All" },
  { value: "INVITED", label: "Awaiting response" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "DECLINED", label: "Declined" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;
const statusLabels: Record<InvitationStatus, string> = {
  INVITED: "Awaiting response",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
};
const tones = {
  INVITED: "bg-orange-100 text-orange-900",
  ACCEPTED: "bg-emerald-100 text-emerald-900",
  DECLINED: "bg-rose-50 text-rose-900",
  CANCELLED: "bg-slate-100 text-slate-700",
};
const linkClass =
  "inline-flex items-center gap-1 rounded-full border border-[#C9BEEB] bg-[#F1EAF7] px-3.5 py-2 text-[12px] font-semibold text-[#4A3E8F] transition-all hover:bg-[#E8DFFE] hover:border-[#B0A4E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30";

export function InvitesPage() {
  const [filter, setFilter] = useState<"all" | InvitationStatus>("all");
  const [search, setSearch] = useState("");
  const [company, setCompany] = useState("");
  const [sort, setSort] = useState("newest");
  const [limit, setLimit] = useState(20);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    action: "accept" | "decline";
  } | null>(null);
  const [result, setResult] = useState<Invitation | null>(null);
  const responding = useRef(false);
  const inbox = useStudentInviteInboxQuery(undefined, {
    refetchOnFocus: true,
    refetchOnMountOrArgChange: true,
  });
  const [answer, actionState] = useAnswerStudentInvitationMutation();
  const failed = givesWay(inbox);
  const items = inbox.data ?? [];
  const companies = Array.from(
    new Set(
      items
        .map((i) => i.employer_name)
        .filter((name): name is string => !!name),
    ),
  ).sort((a, b) => a.localeCompare(b));
  const term = search.trim().toLowerCase();
  const matches = items.filter(
    (i) =>
      (!company || i.employer_name === company) &&
      [i.job_title, i.employer_name].some((value) =>
        (value ?? "").toLowerCase().includes(term),
      ),
  );
  const visible = matches
    .filter((i) => filter === "all" || i.status === filter)
    .sort((a, b) => {
      const date = Date.parse(b.created_at) - Date.parse(a.created_at);
      if (sort === "oldest") return -date;
      if (sort === "company")
        return (
          (a.employer_name ?? "").localeCompare(b.employer_name ?? "") || date
        );
      return date;
    });
  const selected = items.find((i) => i.id === pendingAction?.id);
  const accept = pendingAction?.action === "accept";
  function clear() {
    setSearch("");
    setCompany("");
    setFilter("all");
    setLimit(20);
  }
  function close() {
    setPendingAction(null);
    actionState.reset();
  }

  async function respond(id: string, action: "accept" | "decline") {
    if (responding.current) return;
    responding.current = true;
    setResult(null);
    try {
      const invitation = await answer({ id, action }).unwrap();
      setResult(invitation);
      setPendingAction(null);
    } catch {
      void inbox.refetch();
    } finally {
      responding.current = false;
    }
  }

  return (
    <StudentPage className="!pt-0">
      <div className="mx-auto max-w-[1440px] space-y-3">
        <div className="sticky top-0 z-10 bg-[#FFFCF7] pb-3 pt-2">
          <nav
            className="bp-scrollbar flex gap-5 overflow-x-auto border-b border-[#E9E1D5] sm:gap-7"
            aria-label="Invitation views"
          >
            {filters.map(({ value, label }) => {
              const active = filter === value;
              const count =
                value === "all"
                  ? matches.length
                  : matches.filter((i) => i.status === value).length;
              return (
                <button
                  type="button"
                  key={value}
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(value);
                    setLimit(20);
                  }}
                  className={
                    "flex shrink-0 items-center gap-2 border-b-2 px-0.5 py-3 text-sm font-semibold " +
                    (active
                      ? "border-[#604AB7] text-[#503A9B]"
                      : "border-transparent text-slate-600 hover:text-[#5944AC]")
                  }
                >
                  {label}
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs " +
                      (value === "INVITED" && count
                        ? "bg-orange-100 text-orange-900"
                        : active
                          ? "bg-[#EDE7FC]"
                          : "bg-[#F2EEE7]")
                    }
                  >
                    {inbox.data ? count : "–"}
                  </span>
                </button>
              );
            })}
          </nav>
          {items.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <label className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-[#E6DECF] bg-white px-3 text-sm focus-within:ring-2 focus-within:ring-[#9A8CD4] sm:max-w-lg sm:flex-1">
                <Search size={17} className="text-slate-500" />
                <input
                  type="search"
                  aria-label="Search invitations"
                  placeholder="Search by role or company"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setLimit(20);
                  }}
                  className="h-10 w-full min-w-0 outline-none"
                />
              </label>
              <SelectDropdown
                ariaLabel="Company"
                containerClassName="min-w-0 flex-1 sm:max-w-[230px]"
                className="!border-[#E6DECF] !text-sm"
                options={[
                  { label: "All companies", value: "" },
                  ...companies.map((value) => ({ label: value, value })),
                ]}
                value={company}
                onChange={(value) => {
                  setCompany(value);
                  setLimit(20);
                }}
              />
              <SelectDropdown
                ariaLabel="Sort invitations"
                containerClassName="min-w-0 flex-1 sm:ml-auto sm:max-w-[198px]"
                className="!border-[#E6DECF] !text-sm"
                leading={<ArrowUpDown size={15} className="shrink-0" />}
                options={[
                  { value: "newest", label: "Newest first" },
                  { value: "oldest", label: "Oldest first" },
                  { value: "company", label: "Company A–Z" },
                ]}
                value={sort}
                onChange={(value) => {
                  setSort(value);
                  setLimit(20);
                }}
              />
            </div>
          )}
        </div>
        {result ? (
          <div
            role="status"
            className="rounded-[16px] border border-[#E7E0D4] bg-[#F7F4EC] px-4 py-3 text-[13px] text-[#3A4761]"
          >
            {result.status === "ACCEPTED"
              ? "Invitation accepted. Your application is on your board."
              : "Invitation declined. The employer cannot invite you to this job again."}
            {result.application_id ? (
              <Link
                href={`/student/board/${result.application_id}`}
                className={`${linkClass} ml-2`}
              >
                View application
              </Link>
            ) : null}
          </div>
        ) : null}
        {inbox.error && (
          <StudentErrorState
            variant={failed ? "block" : "inline"}
            error={inbox.error}
            title="Unable to load invites"
            onRetry={inbox.refetch}
          />
        )}
        {inbox.isLoading ? (
          <InvitationGridSkeleton count={4} label="Loading invitations" />
        ) : (
          !failed && (
            <>
              {items.length > 0 && (
                <div className="flex items-center justify-between text-sm font-medium">
                  <span aria-live="polite">
                    {visible.length}{" "}
                    {visible.length === 1 ? "invitation" : "invitations"}
                  </span>
                  {(term || company || filter !== "all") && (
                    <button
                      onClick={clear}
                      className="font-semibold text-[#5944AC]"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )}
              {!visible.length ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#E6DECF] bg-white px-5 py-10 text-center">
                  <span className="mb-1 rounded-2xl bg-[#F1ECFC] p-3 text-[#5944AC]">
                    <Mail size={22} />
                  </span>
                  <h2 className="font-semibold">
                    {!items.length
                      ? "No invitations yet"
                      : term || company
                        ? "No matching invitations"
                        : filter === "INVITED"
                          ? "You’re all caught up"
                          : "No " +
                            statusLabels[
                              filter as InvitationStatus
                            ]?.toLowerCase() +
                            " invitations"}
                  </h2>
                  <p className="max-w-sm text-sm leading-5 text-slate-600">
                    {!items.length
                      ? "When an employer invites you to apply, you’ll see the role and can respond here."
                      : term || company
                        ? "Try a different role or company."
                        : "Try another invitation status."}
                  </p>
                  {!items.length && (
                    <Link href="/student/jobs" className={linkClass + " mt-2"}>
                      Explore jobs
                    </Link>
                  )}
                </div>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-[#E6DECF] bg-white">
                  <div className="hidden grid-cols-[minmax(0,1fr)_120px_168px_210px] gap-4 bg-[#F9F6F1] px-5 py-3 text-xs font-semibold text-slate-600 lg:grid">
                    <span>Role and company</span>
                    <span>Invited</span>
                    <span>Status</span>
                    <span className="text-right">Actions</span>
                  </div>
                  {visible.slice(0, limit).map((i) => (
                    <article
                      key={i.id}
                      className="grid items-center gap-3 border-t border-[#EEE7DE] p-4 first-of-type:border-t-0 hover:bg-[#FDFBFF] lg:grid-cols-[minmax(0,1fr)_120px_168px_210px] lg:gap-4 lg:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <MonogramTile size={40} logoUrl={i.employer_logo_url}>
                          {employerMonogram(i.employer_name)}
                        </MonogramTile>
                        <div className="min-w-0">
                          <h2 className="break-words text-[15px] font-semibold tracking-tight">
                            {i.job_title ? (
                              <Link
                                className="hover:text-[#5944AC] hover:underline"
                                href={"/student/jobs/" + i.job_id}
                              >
                                {i.job_title}
                              </Link>
                            ) : (
                              "Job no longer available"
                            )}
                          </h2>
                          <p className="mt-1 truncate text-[13px] text-slate-600">
                            {i.employer_name ?? "Employer"}
                          </p>
                          <EmployerSafety
                            jobId={i.job_id}
                            name={i.employer_name ?? "Employer"}
                            content={"Invitation " + i.id + " · " + (i.job_title ?? "Job invitation")}
                            onChange={() => void inbox.refetch()}
                          />
                        </div>
                      </div>
                      <p className="text-[13px] text-slate-600">
                        <span className="lg:hidden">Invited </span>
                        {formatDate(i.created_at)}
                      </p>
                      <div>
                        <span
                          className={
                            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold " +
                            tones[i.status]
                          }
                        >
                          <span className="size-1.5 rounded-full bg-current" />
                          {statusLabels[i.status]}
                        </span>
                        {i.answered_at && (
                          <p className="mt-1 text-xs text-slate-500">
                            {formatDate(i.answered_at)}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        {i.status === "INVITED" ? (
                          <>
                            <PillButton
                              disabled={!i.job_title || actionState.isLoading}
                              onClick={() =>
                                setPendingAction({ id: i.id, action: "accept" })
                              }
                              className="!px-4 !py-2 !text-[13px]"
                            >
                              Accept
                            </PillButton>
                            <PillButton
                              variant="secondary"
                              disabled={actionState.isLoading}
                              onClick={() =>
                                setPendingAction({
                                  id: i.id,
                                  action: "decline",
                                })
                              }
                              className="!px-4 !py-2 !text-[13px]"
                            >
                              Decline
                            </PillButton>
                          </>
                        ) : i.status === "ACCEPTED" && i.application_id ? (
                          <Link
                            className={linkClass}
                            href={"/student/board/" + i.application_id}
                          >
                            View application
                          </Link>
                        ) : null}
                        {i.job_title && (
                          <Link
                            className="text-xs font-semibold text-[#5944AC] hover:underline"
                            href={"/student/jobs/" + i.job_id}
                          >
                            View job details
                          </Link>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {visible.length > limit && (
                <button
                  className={linkClass}
                  onClick={() => setLimit(limit + 20)}
                >
                  Load more invites
                </button>
              )}
            </>
          )
        )}
        {pendingAction &&
          selected?.status === "INVITED" &&
          (!accept || selected.job_title) && (
            <ConfirmModal
              open
              variant="student"
              title={accept ? "Accept invitation?" : "Decline invitation?"}
              icon={accept ? <CheckCircle size={20} /> : <CircleX size={20} />}
              tone={accept ? "default" : "danger"}
              confirmLabel={accept ? "Accept" : "Decline"}
              confirmLoading={actionState.isLoading}
              description={
                (selected.job_title ?? "Unavailable role") +
                " · " +
                (selected.employer_name ?? "Employer") +
                ". " +
                (accept
                  ? "Your application will appear under Shortlisted on your board."
                  : "This is final. The employer cannot invite you to this job again.")
              }
              onClose={close}
              onConfirm={() =>
                void respond(pendingAction.id, pendingAction.action)
              }
            >
              {actionState.error && (
                <StudentErrorState
                  variant="inline"
                  error={actionState.error}
                  fallback="Could not respond. Please try again."
                />
              )}
            </ConfirmModal>
          )}
      </div>
    </StudentPage>
  );
}

function InvitationGridSkeleton({
  count,
  label,
}: {
  count: number;
  label: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex min-h-[196px] flex-col gap-4 rounded-[18px] border border-[#E9E4DA] bg-white p-4"
        >
          <div className="flex items-center gap-3">
            <Skeleton width={40} height={40} radius={12} />
            <div className="flex-1">
              <Skeleton width="68%" height={15} radius={6} />
              <Skeleton className="mt-2" width="42%" height={12} radius={6} />
            </div>
            <Skeleton width={90} height={25} radius={999} />
          </div>
          <Skeleton width="72%" height={12} radius={6} />
          <Skeleton width="100%" height={44} radius={12} />
          <Skeleton className="mt-auto" width={120} height={33} radius={999} />
        </div>
      ))}
    </div>
  );
}
