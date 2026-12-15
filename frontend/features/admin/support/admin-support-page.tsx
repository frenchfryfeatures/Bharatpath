"use client";

/**
 * Help requests (rebuilt 2026-11-30): an inbox of a fixed height.
 *
 * The page fills the space under the header and never grows with what is in
 * it. The list, the conversation and the history each scroll inside their
 * own pane; the ticket's header and the reply box stay where they are, so a
 * long conversation or a long reply never pushes anything off the screen.
 *
 * On a narrow screen the list and the open conversation take turns.
 */

import { SupportStrip } from "@/features/admin/analytics/strips";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  History,
  Inbox,
  Lock,
  MessageSquareText,
  Send,
  ShieldAlert,
} from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { StatusBadge, type StatusBadgeTone } from "@/components/ui/status-badge";
import { AdminTabs, AdminToolbar, useAdminHeader } from "@/features/admin/shared/layout";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { canSeeQueueTab } from "@/lib/auth/staff-access";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { useAppSelector } from "@/store/hooks";
import {
  useAddStaffSupportNoteMutation,
  useGetStaffSupportCountsQuery,
  useGetStaffSupportThreadQuery,
  useGetStaffSupportThreadsQuery,
  useGetSupportAgentsQuery,
  useReplyStaffSupportMutation,
  useSetStaffSupportClosedMutation,
  useUpdateStaffSupportTicketMutation,
  type StaffSupportHistoryItem,
  type StaffSupportThread,
  type StaffSupportThreadRow,
  type SupportPriority,
} from "@/store/api/admin-support-api";
import type { SupportThreadState, SupportTopic } from "@/store/student/support.api";

const TOPIC_LABEL: Record<SupportTopic, string> = {
  PROFILE_REVIEW: "Profile under review",
  APPLICATION: "Applying",
  PAYMENT: "Payments",
  ACCOUNT: "Account",
  OTHER: "Other",
};

const STATE: Record<SupportThreadState, { label: string; tone: StatusBadgeTone }> = {
  OPEN: { label: "Needs reply", tone: "warning" },
  ANSWERED: { label: "Answered", tone: "success" },
  CLOSED: { label: "Closed", tone: "muted" },
};

const PRIORITIES: SupportPriority[] = ["URGENT", "HIGH", "NORMAL", "LOW"];
const PRIORITY: Record<SupportPriority, { label: string; tone: StatusBadgeTone }> = {
  URGENT: { label: "Urgent", tone: "danger" },
  HIGH: { label: "High", tone: "warning" },
  NORMAL: { label: "Normal", tone: "neutral" },
  LOW: { label: "Low", tone: "muted" },
};

type Tab = "ACTIVE" | SupportThreadState;
const TABS: readonly Tab[] = ["ACTIVE", "OPEN", "ANSWERED", "CLOSED"];
const TAB_LABEL: Record<Tab, string> = {
  ACTIVE: "In progress",
  OPEN: "Needs reply",
  ANSWERED: "Answered",
  CLOSED: "Closed",
};

type AssigneeFilter = "" | "me" | "none";

const PAGE_SIZE = 25;

const select =
  "h-10 rounded-xl border border-[#dfe2e8] bg-white px-3 text-[13px] text-[#172033] outline-none focus:border-[#5b4fcf] focus:ring-2 focus:ring-[#5b4fcf]/15 disabled:opacity-60";
const smallSelect =
  "h-8 rounded-lg border border-[#dfe2e8] bg-white px-2 text-[12px] text-[#172033] outline-none focus:border-[#5b4fcf] disabled:opacity-60";

function shortEmail(email: string | null | undefined) {
  return email ? email.split("@")[0] : "someone";
}

function when(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function initials(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase() : "?";
}

function StateBadge({ state }: { state: SupportThreadState }) {
  return <StatusBadge label={STATE[state].label} tone={STATE[state].tone} />;
}

function PriorityBadge({ priority }: { priority: SupportPriority }) {
  return <StatusBadge label={PRIORITY[priority].label} tone={PRIORITY[priority].tone} />;
}

/** A centred message filling a pane. */
function PaneMessage({ icon, title, detail }: { icon: ReactNode; title: string; detail?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-[#f1f3f7] text-[#8a93a3]">{icon}</span>
      <p className="text-sm font-semibold text-[#172033]">{title}</p>
      {detail ? <p className="max-w-xs text-[13px] text-[#687182]">{detail}</p> : null}
    </div>
  );
}

export function AdminSupportPage() {
  useAdminHeader("support", "Candidates' messages to BharatPath. A person answers every one.");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("thread");

  const [tab, setTab] = useState<Tab>("ACTIVE");
  const [search, setSearch] = useState("");
  const query = useDebouncedSearch(search);
  const [assignee, setAssignee] = useState<AssigneeFilter>("");
  const [priority, setPriority] = useState<SupportPriority | "">("");
  const [cursors, setCursors] = useState<string[]>([]);

  // Any change of what is listed starts again from the first page.
  const listKey = JSON.stringify([tab, query, assignee, priority]);
  const [seenKey, setSeenKey] = useState(listKey);
  if (seenKey !== listKey) {
    setSeenKey(listKey);
    setCursors([]);
  }
  const cursor = cursors[cursors.length - 1];

  const counts = useGetStaffSupportCountsQuery(undefined, { pollingInterval: 60_000 });
  const list = useGetStaffSupportThreadsQuery(
    {
      state: tab === "ACTIVE" ? undefined : tab,
      q: query || undefined,
      assignee: assignee || undefined,
      priority: priority || undefined,
      cursor,
      limit: PAGE_SIZE,
    },
    { pollingInterval: 60_000 },
  );

  const open = (id: string | null) => router.replace(id ? `${pathname}?thread=${id}` : pathname, { scroll: false });
  const items = list.data?.items ?? [];

  return (
    <div className="flex h-full min-h-[560px] min-w-0 flex-col gap-4">
      <AdminTabs
        label="Help requests"
        tabs={TABS.map((key) => ({
          key,
          label: TAB_LABEL[key],
          count: key === "OPEN" ? counts.data?.open : undefined,
        }))}
        active={tab}
        onChange={setTab}
        className="shrink-0"
      />

      <div className="shrink-0">
        <SupportStrip />
      </div>

      <div className="shrink-0">
        <AdminToolbar>
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
            placeholder="Ticket number, subject, name or whole email"
            aria-label="Search by ticket number, subject, name or whole email"
            containerClassName="w-full max-w-sm"
          />
          <label className="flex items-center gap-2 text-[13px] font-medium text-[#687182]">
            Owner
            <select
              value={assignee}
              onChange={(event) => setAssignee(event.target.value as AssigneeFilter)}
              className={select}
            >
              <option value="">Anyone</option>
              <option value="me">Mine{counts.data ? ` (${counts.data.mine})` : ""}</option>
              <option value="none">Unassigned{counts.data ? ` (${counts.data.unassigned})` : ""}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-medium text-[#687182]">
            Priority
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value as SupportPriority | "")}
              className={select}
            >
              <option value="">Any</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY[p].label}
                  {p === "URGENT" && counts.data ? ` (${counts.data.urgent})` : ""}
                </option>
              ))}
            </select>
          </label>
        </AdminToolbar>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-[#e5e8ee] bg-white">
        {/* The list: its own scroll, the pager pinned under it. */}
        <aside
          aria-label="Conversations"
          className={`min-h-0 w-full flex-col border-[#e5e8ee] lg:flex lg:w-[360px] lg:shrink-0 lg:border-r ${selected ? "hidden" : "flex"}`}
        >
          <div className="min-h-0 flex-1 overflow-y-auto bp-scrollbar">
            {list.isLoading ? (
              <div className="space-y-px">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="space-y-2 border-b border-[#eef0f4] px-4 py-3.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                ))}
              </div>
            ) : list.error ? (
              <div className="p-4">
                <ErrorState error={list.error} fallback="Could not load conversations." onRetry={() => void list.refetch()} />
              </div>
            ) : items.length === 0 ? (
              <PaneMessage
                icon={<Inbox size={20} aria-hidden="true" />}
                title={query ? "No conversations match" : "Nothing here"}
                detail={query ? "Try a ticket number like BP-000042, or a whole email address." : "New help requests appear here."}
              />
            ) : (
              <ul className="divide-y divide-[#eef0f4]">
                {items.map((row) => (
                  <ThreadRow key={row.id} row={row} active={row.id === selected} onOpen={() => open(row.id)} />
                ))}
              </ul>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-[#eef0f4] px-3 py-2">
            <span className="pl-1 text-[12px] text-[#8a93a3]">Page {cursors.length + 1}</span>
            <div className="flex gap-1">
              <button
                type="button"
                aria-label="Newer conversations"
                disabled={cursors.length === 0}
                onClick={() => setCursors((all) => all.slice(0, -1))}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#344054] hover:bg-[#f5f6f8] disabled:pointer-events-none disabled:opacity-35"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Older conversations"
                disabled={!list.data?.next_cursor}
                onClick={() => {
                  const next = list.data?.next_cursor;
                  if (next) setCursors((all) => [...all, next]);
                }}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#344054] hover:bg-[#f5f6f8] disabled:pointer-events-none disabled:opacity-35"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </aside>

        {/* The open conversation. */}
        <section className={`min-h-0 min-w-0 flex-1 flex-col lg:flex ${selected ? "flex" : "hidden"}`}>
          {selected ? (
            <ThreadPanel key={selected} id={selected} onClose={() => open(null)} />
          ) : (
            <PaneMessage
              icon={<MessageSquareText size={20} aria-hidden="true" />}
              title="No conversation open"
              detail="Choose one from the list to read it and reply."
            />
          )}
        </section>
      </div>
    </div>
  );
}

function ThreadRow({ row, active, onOpen }: { row: StaffSupportThreadRow; active: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        className={`relative flex w-full flex-col gap-1.5 px-4 py-3.5 text-left transition-colors ${
          active ? "bg-[#f3f5ff]" : "hover:bg-[#f8f9fb]"
        }`}
      >
        {active ? <span className="absolute inset-y-0 left-0 w-[3px] bg-[#5b4fcf]" aria-hidden="true" /> : null}
        <span className="flex items-center gap-2">
          {row.unread ? <span className="h-2 w-2 shrink-0 rounded-full bg-[#5b4fcf]" aria-label="Unread" /> : null}
          <span className={`min-w-0 flex-1 truncate text-[14px] text-[#172033] ${row.unread ? "font-bold" : "font-semibold"}`}>
            {row.subject}
          </span>
          <span className="shrink-0 text-[11px] text-[#8a93a3]">{when(row.last_message_at)}</span>
        </span>
        <span className="truncate text-[12px] text-[#687182]">
          {row.candidate_name ?? "No name given"} · {row.candidate_email ?? "no email"}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-mono text-[11px] font-semibold text-[#385da8]">{row.reference}</span>
          <StateBadge state={row.state} />
          {row.priority !== "NORMAL" ? <PriorityBadge priority={row.priority} /> : null}
          <span className="ml-auto truncate text-[11px] text-[#8a93a3]">
            {row.assigned_to ? `@${shortEmail(row.assigned_to_email)}` : "Unassigned"}
          </span>
        </span>
      </button>
    </li>
  );
}

function ThreadPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const staff = useAppSelector((state) => state.auth.user?.staff);
  const canReviewIntegrity = canSeeQueueTab(staff, "integrity");
  // BP-23: the open conversation refreshes too, so a student's reply shows
  // while staff are reading it, not only after the queue moved.
  const thread = useGetStaffSupportThreadQuery(id, {
    pollingInterval: 15_000,
    skipPollingIfUnfocused: true,
    refetchOnFocus: true,
  });
  const [reply, replying] = useReplyStaffSupportMutation();
  const [setClosed, closing] = useSetStaffSupportClosedMutation();
  const [update, updating] = useUpdateStaffSupportTicketMutation();
  const canReply = useMayAct("support.reply");
  const agents = useGetSupportAgentsQuery();
  const [pane, setPane] = useState<"conversation" | "history">("conversation");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const count = thread.data?.messages.length ?? 0;

  // Keep the newest message in view, inside the pane only.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, pane]);

  if (thread.isLoading) {
    return (
      <div className="space-y-4 p-5">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-20 w-2/3" />
        <Skeleton className="ml-auto h-16 w-1/2" />
      </div>
    );
  }
  if (thread.error || !thread.data) {
    return (
      <div className="p-5">
        <ErrorState error={thread.error} fallback="Could not open this conversation." />
      </div>
    );
  }

  const data = thread.data;
  const candidate = data.candidate_name ?? "Candidate";

  const send = async (close: boolean) => {
    setError("");
    if (!body.trim()) return setError("Write a reply first.");
    try {
      await reply({ id, body: body.trim(), close }).unwrap();
      setBody("");
      showSuccessFeedback(close ? "Reply sent and conversation closed." : "Reply sent.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not send the reply."));
    }
  };

  const triage = async (change: { priority?: SupportPriority; assigned_to?: string; unassign?: boolean }) => {
    setError("");
    try {
      await update({ id, ...change }).unwrap();
      showSuccessFeedback("Ticket updated.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not update the ticket."));
    }
  };

  // BP-33: close/reopen reports its outcome like a reply does, and a failure
  // stays on screen so staff can try again.
  const toggleClosed = async () => {
    setError("");
    const closed = data.state !== "CLOSED";
    try {
      await setClosed({ id, closed }).unwrap();
      showSuccessFeedback(closed ? "Conversation closed." : "Conversation reopened.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, closed ? "Could not close the conversation." : "Could not reopen the conversation."));
    }
  };

  const notes = data.history.filter((h) => h.kind === "NOTE").length;
  const high = data.live_integrity_signals.HIGH ?? 0;
  const otherSignals = Object.entries(data.live_integrity_signals).filter(([key]) => key !== "HIGH");

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Who and what: fixed. */}
      <header className="flex shrink-0 items-start gap-3 border-b border-[#eef0f4] px-5 py-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back to the list"
          className="-ml-1 mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#687182] hover:bg-[#f5f6f8] lg:hidden"
        >
          <ArrowLeft size={16} />
        </button>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#eaf0f9] text-[13px] font-bold text-[#315c9f]">
          {initials(data.candidate_name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-[15px] font-bold text-[#172033]">{data.subject}</h2>
            <StateBadge state={data.state} />
          </div>
          <p className="mt-0.5 truncate text-[12px] text-[#687182]">
            <Link
              href={`/admin/users/${data.user_id}`}
              className="font-semibold text-[#385da8] underline-offset-2 hover:underline"
            >
              {candidate}
            </Link>{" "}
            · {data.candidate_email ?? "no email"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[#8a93a3]">
            <span className="font-mono font-semibold text-[#385da8]">{data.reference}</span> · {TOPIC_LABEL[data.topic]} ·
            opened {when(data.created_at)}
          </p>
        </div>
        {canReply ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={closing.isLoading}
            onClick={() => void toggleClosed()}
          >
            {data.state === "CLOSED" ? "Reopen" : "Close ticket"}
          </Button>
        ) : null}
      </header>

      {/* Triage and the pane switch: fixed. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#eef0f4] bg-[#fafbfc] px-5 py-2">
        <label className="flex items-center gap-1.5 text-[12px] font-medium text-[#687182]">
          Priority
          <select
            value={data.priority}
            disabled={updating.isLoading || !canReply}
            onChange={(event) => void triage({ priority: event.target.value as SupportPriority })}
            className={smallSelect}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY[p].label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] font-medium text-[#687182]">
          Owner
          <select
            value={data.assigned_to ?? ""}
            disabled={updating.isLoading || !canReply}
            onChange={(event) =>
              void triage(event.target.value ? { assigned_to: event.target.value } : { unassign: true })
            }
            className={`${smallSelect} max-w-[220px]`}
          >
            <option value="">Unassigned</option>
            {data.assigned_to && !(agents.data ?? []).some((a) => a.user_id === data.assigned_to) ? (
              <option value={data.assigned_to}>{data.assigned_to_email ?? "Former staff"}</option>
            ) : null}
            {(agents.data ?? []).map((agent) => (
              <option key={agent.user_id} value={agent.user_id}>
                {agent.email ?? agent.user_id}
              </option>
            ))}
          </select>
        </label>
        <div role="tablist" aria-label="Ticket view" className="ml-auto flex rounded-lg bg-[#eef0f4] p-0.5">
          {(
            [
              ["conversation", `Conversation · ${data.messages.length}`],
              ["history", `History & notes${notes ? ` · ${notes}` : ""}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={pane === key}
              onClick={() => setPane(key)}
              className={`rounded-md px-3 py-1 text-[12px] font-semibold transition-colors ${
                pane === key ? "bg-white text-[#172033] shadow-xs" : "text-[#687182] hover:text-[#172033]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {high > 0 || otherSignals.length > 0 ? (
        <div className="flex shrink-0 items-start gap-2 border-b border-[#f2dadd] bg-[#fff9f9] px-5 py-2.5 text-[12px] leading-5 text-[#8a2f38]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {high > 0
              ? `${high} high integrity signal${high === 1 ? "" : "s"} awaiting review: this candidate is hidden from employers and cannot apply. `
              : ""}
            {otherSignals.length > 0
              ? `Other open signals: ${otherSignals.map(([severity, n]) => `${n} ${severity.toLowerCase()}`).join(", ")}. `
              : ""}
            {canReviewIntegrity ? (
              <>
                Review them in the{" "}
                <Link href="/admin/queue?tab=integrity" className="font-semibold underline underline-offset-2">
                  integrity queue
                </Link>
                .{" "}
              </>
            ) : (
              "An integrity reviewer or platform admin clears them; you can tell the candidate it is being looked at. "
            )}
            Never tell the candidate which rule or what was found.
          </span>
        </div>
      ) : null}

      {pane === "history" ? (
        <HistoryPane thread={data} />
      ) : (
        <>
          {/* Messages: the only part that grows, and it scrolls. */}
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-[#fbfbfd] px-5 py-4 bp-scrollbar">
            <ol className="flex flex-col gap-3">
              {data.messages.map((message) => {
                const staff = message.author === "STAFF";
                return (
                  <li key={message.id} className={`flex ${staff ? "justify-end" : "justify-start"}`}>
                    <div className="max-w-[75%]">
                      <p className={`mb-1 text-[11px] font-semibold text-[#8a93a3] ${staff ? "text-right" : ""}`}>
                        {staff ? "BharatPath support" : candidate} · {when(message.created_at)}
                      </p>
                      <div
                        className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[14px] leading-[21px] ${
                          staff
                            ? "rounded-tr-sm bg-[#5b4fcf] text-white"
                            : "rounded-tl-sm border border-[#e5e8ee] bg-white text-[#172033]"
                        }`}
                      >
                        {message.body}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* The reply box: a fixed size, pinned to the bottom. */}
          {canReply ? (
            <form
              className="shrink-0 border-t border-[#eef0f4] bg-white px-5 py-3"
              onSubmit={(event) => {
                event.preventDefault();
                void send(false);
              }}
            >
              <label htmlFor={`staff-reply-${id}`} className="sr-only">
                Reply as BharatPath support
              </label>
              <textarea
                id={`staff-reply-${id}`}
                value={body}
                maxLength={4000}
                rows={3}
                placeholder="Write a reply. The candidate sees it from BharatPath support, never your name."
                onChange={(event) => setBody(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void send(false);
                  }
                }}
                className="block h-[84px] w-full resize-none overflow-y-auto rounded-xl border border-[#dfe2e8] px-3.5 py-2.5 text-[14px] leading-5 text-[#172033] outline-none placeholder:text-[#8a93a3] focus:border-[#5b4fcf] focus:ring-2 focus:ring-[#5b4fcf]/15"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {error ? (
                  <p role="alert" className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#b42318]">
                    {error}
                  </p>
                ) : (
                  <p className="min-w-0 flex-1 truncate text-[11px] text-[#8a93a3]">
                    Ctrl + Enter to send · {body.length}/4000
                  </p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={replying.isLoading || !body.trim()}
                  onClick={() => void send(true)}
                >
                  Reply and close
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!body.trim()}
                  isLoading={replying.isLoading}
                  icon={<Send size={14} aria-hidden="true" />}
                >
                  Send reply
                </Button>
              </div>
            </form>
          ) : (
            <p className="shrink-0 border-t border-[#eef0f4] bg-white px-5 py-3 text-[12px] text-[#687182]">Your role can read tickets, not reply.</p>
          )}
        </>
      )}
    </div>
  );
}

function historyText(item: StaffSupportHistoryItem, candidate: string): string {
  const who = item.actor === "USER" ? candidate : shortEmail(item.actor_email);
  switch (item.kind) {
    case "CREATED":
      return `${who} opened the ticket`;
    case "USER_MESSAGE":
      return `${who} wrote`;
    case "STAFF_REPLY":
      return `${who} replied`;
    case "CLOSED":
      return item.actor === "USER" ? `${who} marked it solved` : `${who} closed it`;
    case "REOPENED":
      return `${who} reopened it`;
    case "PRIORITY_CHANGED":
      return `${who} changed priority from ${item.detail?.from ?? "?"} to ${item.detail?.to ?? "?"}`;
    case "ASSIGNED":
      return item.detail?.to
        ? item.detail.to === item.actor_id
          ? `${who} took the ticket`
          : `${who} assigned it`
        : `${who} unassigned it`;
    case "NOTE":
      return `${who} added an internal note`;
  }
}

function HistoryPane({ thread }: { thread: StaffSupportThread }) {
  const canReply = useMayAct("support.reply");
  const [addNote, adding] = useAddStaffSupportNoteMutation();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const candidate = thread.candidate_name ?? "Candidate";

  const save = async () => {
    setError("");
    if (!note.trim()) return setError("Write a note first.");
    try {
      await addNote({ id: thread.id, note: note.trim() }).unwrap();
      setNote("");
      showSuccessFeedback("Note added.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not add the note."));
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
      {/* Timeline: scrolls; the note box stays pinned under it. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 bp-scrollbar">
          <ol className="relative space-y-4 border-l border-[#e5e8ee] pl-5">
            {[...thread.history].reverse().map((item) => (
              <li key={item.id} className="relative">
                <span
                  className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                    item.kind === "NOTE" ? "bg-[#b8902a]" : item.actor === "USER" ? "bg-[#8a93a3]" : "bg-[#5b4fcf]"
                  }`}
                  aria-hidden="true"
                />
                <p className="text-[12px] text-[#172033]">
                  <span className="font-semibold">{historyText(item, candidate)}</span>
                  <span className="text-[#8a93a3]"> · {when(item.created_at)}</span>
                </p>
                {item.note ? (
                  <p className="mt-1.5 whitespace-pre-wrap break-words rounded-lg border border-[#f0e3c0] bg-[#fffbf0] px-3 py-2 text-[13px] text-[#3d3420]">
                    {item.note}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </div>

        {canReply ? (
          <form
            className="shrink-0 border-t border-[#f0e3c0] bg-[#fffbf0] px-5 py-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label
              htmlFor={`support-note-${thread.id}`}
              className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#7a5c0e]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Internal note: staff only, the candidate never sees it
            </label>
            <textarea
              id={`support-note-${thread.id}`}
              value={note}
              maxLength={2000}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
              className="block h-[64px] w-full resize-none overflow-y-auto rounded-lg border border-[#e8dcc0] bg-white px-3 py-2 text-[13px] outline-none focus:border-[#b8902a]"
            />
            <div className="mt-2 flex items-center gap-2">
              <p role={error ? "alert" : undefined} className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#b42318]">
                {error}
              </p>
              <Button type="submit" variant="dark" size="sm" disabled={!note.trim()} isLoading={adding.isLoading}>
                Add note
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      {/* Their other tickets: a side column with its own scroll. */}
      <aside className="max-h-48 shrink-0 overflow-y-auto border-t border-[#eef0f4] px-5 py-4 bp-scrollbar xl:max-h-none xl:w-[260px] xl:border-l xl:border-t-0">
        <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#687182]">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          {candidate}&apos;s other tickets
        </h3>
        {thread.other_tickets.length === 0 ? (
          <p className="text-[12px] text-[#8a93a3]">None. This is their first.</p>
        ) : (
          <ul className="space-y-1.5">
            {thread.other_tickets.map((ticket) => (
              <li key={ticket.id}>
                <Link
                  href={`/admin/support?thread=${ticket.id}`}
                  className="block rounded-lg border border-[#eef0f4] px-2.5 py-2 hover:bg-[#f8f9fb]"
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#385da8]">{ticket.reference}</span>
                    <StateBadge state={ticket.state} />
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] text-[#172033]">{ticket.subject}</span>
                  <span className="text-[11px] text-[#8a93a3]">{when(ticket.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
