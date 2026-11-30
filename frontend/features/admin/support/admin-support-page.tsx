"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  History,
  LifeBuoy,
  Lock,
  Search,
  Send,
  ShieldAlert,
} from "lucide-react";

import { usePageHeader } from "@/components/layout/header-context";
import { Skeleton } from "@/components/common/loading";
import { ErrorState } from "@/components/ui";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { canAccessAdminQueueTab } from "@/lib/auth/route-access";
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
import type {
  SupportThreadState,
  SupportTopic,
} from "@/store/student/support.api";

const TOPIC_LABEL: Record<SupportTopic, string> = {
  PROFILE_REVIEW: "Profile under review",
  APPLICATION: "Applying",
  PAYMENT: "Payments",
  ACCOUNT: "Account",
  OTHER: "Other",
};

const STATE_LABEL: Record<SupportThreadState, string> = {
  OPEN: "Needs reply",
  ANSWERED: "Answered",
  CLOSED: "Closed",
};

const STATE_CLASS: Record<SupportThreadState, string> = {
  OPEN: "bg-[#fff4e5] text-[#9a5b00]",
  ANSWERED: "bg-[#e9f6ee] text-[#1f6b45]",
  CLOSED: "bg-[#f1f2f5] text-[#687182]",
};

type Tab = "ACTIVE" | SupportThreadState;
const TABS: Array<[Tab, string]> = [
  ["ACTIVE", "In progress"],
  ["OPEN", "Needs reply"],
  ["ANSWERED", "Answered"],
  ["CLOSED", "Closed"],
];

const PAGE_SIZE = 25;

const PRIORITIES: SupportPriority[] = ["URGENT", "HIGH", "NORMAL", "LOW"];
const PRIORITY_LABEL: Record<SupportPriority, string> = {
  URGENT: "Urgent",
  HIGH: "High",
  NORMAL: "Normal",
  LOW: "Low",
};
const PRIORITY_CLASS: Record<SupportPriority, string> = {
  URGENT: "bg-[#fde8e8] text-[#b42318]",
  HIGH: "bg-[#fff4e5] text-[#9a5b00]",
  NORMAL: "bg-[#f1f2f5] text-[#687182]",
  LOW: "bg-[#f1f2f5] text-[#8a93a3]",
};

type AssigneeFilter = "" | "me" | "none";

function PriorityBadge({ priority }: { priority: SupportPriority }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_CLASS[priority]}`}
    >
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

function shortEmail(email: string | null | undefined) {
  if (!email) return "someone";
  return email.split("@")[0];
}

function when(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function StateBadge({ state }: { state: SupportThreadState }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${STATE_CLASS[state]}`}
    >
      {STATE_LABEL[state]}
    </span>
  );
}

export function AdminSupportPage() {
  usePageHeader(
    "Support",
    "Candidates' messages to BharatPath. A person answers every one.",
  );
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("thread");

  const [tab, setTab] = useState<Tab>("ACTIVE");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState<AssigneeFilter>("");
  const [priority, setPriority] = useState<SupportPriority | "">("");
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors[cursors.length - 1];

  const counts = useGetStaffSupportCountsQuery(undefined, {
    pollingInterval: 60_000,
  });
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

  const open = (id: string | null) =>
    router.replace(id ? `${pathname}?thread=${id}` : pathname);

  const changeTab = (next: Tab) => {
    setTab(next);
    setCursors([]);
  };

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 border-b border-[#e7e9ee]">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => changeTab(key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition ${tab === key ? "border-[#385da8] text-[#385da8]" : "border-transparent text-[#687182] hover:text-[#141b2e]"}`}
            >
              {label}
              {key === "OPEN" && counts.data ? (
                <span className="ml-1.5 rounded-full bg-[#eef0ff] px-1.5 text-[11px] text-[#385da8]">
                  {counts.data.open}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[12px] font-semibold text-[#687182]">
          Owner
          <select
            value={assignee}
            onChange={(event) => {
              setAssignee(event.target.value as AssigneeFilter);
              setCursors([]);
            }}
            className="rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-sm text-[#141b2e] outline-none focus:border-[#385da8]"
          >
            <option value="">Anyone</option>
            <option value="me">
              Mine{counts.data ? ` (${counts.data.mine})` : ""}
            </option>
            <option value="none">
              Unassigned{counts.data ? ` (${counts.data.unassigned})` : ""}
            </option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] font-semibold text-[#687182]">
          Priority
          <select
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value as SupportPriority | "");
              setCursors([]);
            }}
            className="rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-sm text-[#141b2e] outline-none focus:border-[#385da8]"
          >
            <option value="">Any</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
                {p === "URGENT" && counts.data
                  ? ` (${counts.data.urgent})`
                  : ""}
              </option>
            ))}
          </select>
        </label>
        <form
          className="ml-auto flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(search.trim());
            setCursors([]);
          }}
        >
          <label className="relative">
            <span className="sr-only">
              Search by ticket number, subject, name or whole email
            </span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a93a3]"
              aria-hidden="true"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="BP-000042, subject, name or email"
              className="w-64 rounded-lg border border-[#dfe3ea] bg-white py-2 pl-8 pr-3 text-sm outline-none focus:border-[#385da8]"
            />
          </label>
        </form>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(320px,420px)_1fr]">
        <section
          aria-label="Conversations"
          className="overflow-hidden rounded-xl border border-[#e5e8ee] bg-white"
        >
          {list.isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : list.error ? (
            <div className="p-4">
              <ErrorState
                error={list.error}
                fallback="Could not load conversations."
                onRetry={() => void list.refetch()}
              />
            </div>
          ) : list.data && list.data.items.length > 0 ? (
            <>
              <ul className="divide-y divide-[#eef0f4]">
                {list.data.items.map((row) => (
                  <ThreadRow
                    key={row.id}
                    row={row}
                    active={row.id === selected}
                    onOpen={() => open(row.id)}
                  />
                ))}
              </ul>
              <div className="flex justify-between border-t border-[#eef0f4] px-4 py-2 text-sm">
                <button
                  type="button"
                  disabled={cursors.length === 0}
                  onClick={() => setCursors((all) => all.slice(0, -1))}
                  className="font-semibold text-[#385da8] disabled:text-[#b4bac6]"
                >
                  Newer
                </button>
                <button
                  type="button"
                  disabled={!list.data.next_cursor}
                  onClick={() => {
                    const next = list.data?.next_cursor;
                    if (next) setCursors((all) => [...all, next]);
                  }}
                  className="font-semibold text-[#385da8] disabled:text-[#b4bac6]"
                >
                  Older
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-[#687182]">
              <LifeBuoy className="h-6 w-6 text-[#b4bac6]" aria-hidden="true" />
              Nothing here.
            </div>
          )}
        </section>

        <section>
          {selected ? (
            <ThreadPanel
              key={selected}
              id={selected}
              onClose={() => open(null)}
            />
          ) : (
            <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-dashed border-[#dfe3ea] bg-white text-sm text-[#687182]">
              Choose a conversation to read and answer it.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ThreadRow({
  row,
  active,
  onOpen,
}: {
  row: StaffSupportThreadRow;
  active: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition ${active ? "bg-[#eef0ff]" : "hover:bg-[#f7f8fa]"}`}
      >
        <span className="flex items-center gap-2">
          {row.unread ? (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#385da8]"
              aria-label="Unread"
            />
          ) : null}
          <span
            className={`flex-1 truncate text-sm ${row.unread ? "font-bold" : "font-semibold"} text-[#141b2e]`}
          >
            {row.subject}
          </span>
          <span className="shrink-0 text-[11px] text-[#8a93a3]">
            {when(row.last_message_at)}
          </span>
        </span>
        <span className="flex items-center gap-2 text-[12px] text-[#687182]">
          <span className="truncate">
            {row.candidate_name ?? "No name given"} ·{" "}
            {row.candidate_email ?? "no email"}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-[#385da8]">
            {row.reference}
          </span>
          <StateBadge state={row.state} />
          {row.priority !== "NORMAL" ? (
            <PriorityBadge priority={row.priority} />
          ) : null}
          <span className="text-[11px] text-[#687182]">
            {TOPIC_LABEL[row.topic]}
          </span>
          <span className="ml-auto text-[11px] text-[#8a93a3]">
            {row.assigned_to
              ? `@${shortEmail(row.assigned_to_email)}`
              : "Unassigned"}
          </span>
        </span>
      </button>
    </li>
  );
}

function ThreadPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const role = useAppSelector((state) => state.auth.user?.backendRole);
  const canReviewIntegrity = canAccessAdminQueueTab(role, "integrity");
  const thread = useGetStaffSupportThreadQuery(id);
  const [reply, replying] = useReplyStaffSupportMutation();
  const [setClosed, closing] = useSetStaffSupportClosedMutation();
  const [update, updating] = useUpdateStaffSupportTicketMutation();
  const agents = useGetSupportAgentsQuery();
  const [pane, setPane] = useState<"conversation" | "history">("conversation");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = thread.data?.messages.length ?? 0;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  const send = async (close: boolean) => {
    setError("");
    if (!body.trim()) return setError("Write a reply first.");
    try {
      await reply({ id, body: body.trim(), close }).unwrap();
      setBody("");
      showSuccessFeedback(
        close ? "Reply sent and conversation closed." : "Reply sent.",
      );
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not send the reply."));
    }
  };

  if (thread.isLoading) {
    return (
      <div className="space-y-3 rounded-xl border border-[#e5e8ee] bg-white p-5">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (thread.error || !thread.data) {
    return (
      <div className="rounded-xl border border-[#e5e8ee] bg-white p-5">
        <ErrorState
          error={thread.error}
          fallback="Could not open this conversation."
        />
      </div>
    );
  }

  const data = thread.data;
  const triage = async (change: {
    priority?: SupportPriority;
    assigned_to?: string;
    unassign?: boolean;
  }) => {
    setError("");
    try {
      await update({ id, ...change }).unwrap();
      showSuccessFeedback("Ticket updated.");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not update the ticket."));
    }
  };
  const notes = data.history.filter((h) => h.kind === "NOTE").length;
  const high = data.live_integrity_signals.HIGH ?? 0;
  const otherSignals = Object.entries(data.live_integrity_signals).filter(
    ([key]) => key !== "HIGH",
  );

  return (
    <div className="flex flex-col rounded-xl border border-[#e5e8ee] bg-white">
      <header className="flex flex-wrap items-start gap-3 border-b border-[#eef0f4] px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[12px] font-semibold text-[#385da8]">
            {data.reference} · opened {when(data.created_at)}
          </p>
          <h2 className="truncate text-base font-bold text-[#141b2e]">
            {data.subject}
          </h2>
          <p className="mt-0.5 text-[12px] text-[#687182]">
            {TOPIC_LABEL[data.topic]} ·{" "}
            <Link
              href={`/admin/users/${data.user_id}`}
              className="font-semibold text-[#385da8] underline-offset-2 hover:underline"
            >
              {data.candidate_name ?? "No name given"}
            </Link>{" "}
            · {data.candidate_email ?? "no email"}
          </p>
        </div>
        <StateBadge state={data.state} />
        <button
          type="button"
          disabled={closing.isLoading}
          onClick={() =>
            void setClosed({ id, closed: data.state !== "CLOSED" })
          }
          className="rounded-lg border border-[#dfe3ea] px-3 py-1.5 text-[12px] font-semibold text-[#141b2e] hover:bg-[#f7f8fa] disabled:opacity-60"
        >
          {data.state === "CLOSED" ? "Reopen" : "Close"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-[12px] font-semibold text-[#687182] hover:text-[#141b2e] xl:hidden"
        >
          Back
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-3 border-b border-[#eef0f4] bg-[#fafbfc] px-5 py-2.5 text-[12px]">
        <label className="flex items-center gap-1.5 font-semibold text-[#687182]">
          Priority
          <select
            value={data.priority}
            disabled={updating.isLoading}
            onChange={(event) =>
              void triage({ priority: event.target.value as SupportPriority })
            }
            className="rounded-md border border-[#dfe3ea] bg-white px-2 py-1 text-[12px] text-[#141b2e] disabled:opacity-60"
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 font-semibold text-[#687182]">
          Owner
          <select
            value={data.assigned_to ?? ""}
            disabled={updating.isLoading}
            onChange={(event) =>
              void triage(
                event.target.value
                  ? { assigned_to: event.target.value }
                  : { unassign: true },
              )
            }
            className="max-w-[220px] rounded-md border border-[#dfe3ea] bg-white px-2 py-1 text-[12px] text-[#141b2e] disabled:opacity-60"
          >
            <option value="">Unassigned</option>
            {data.assigned_to &&
            !(agents.data ?? []).some((a) => a.user_id === data.assigned_to) ? (
              <option value={data.assigned_to}>
                {data.assigned_to_email ?? "Former staff"}
              </option>
            ) : null}
            {(agents.data ?? []).map((agent) => (
              <option key={agent.user_id} value={agent.user_id}>
                {agent.email ?? agent.user_id}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex gap-1">
          {(
            [
              ["conversation", `Conversation (${data.messages.length})`],
              ["history", `History & notes${notes ? ` (${notes})` : ""}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPane(key)}
              className={`rounded-md px-2.5 py-1 font-semibold ${pane === key ? "bg-[#385da8] text-white" : "text-[#687182] hover:bg-[#eef0f4]"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {high > 0 || otherSignals.length > 0 ? (
        <div className="flex items-start gap-2 border-b border-[#f2dadd] bg-[#fff9f9] px-5 py-3 text-[12px] text-[#8a2f38]">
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
                <Link
                  href="/admin/queue?tab=integrity"
                  className="font-semibold underline underline-offset-2"
                >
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
          <ol className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto px-5 py-4">
            {data.messages.map((message) => {
              const staff = message.author === "STAFF";
              return (
                <li
                  key={message.id}
                  className={`flex ${staff ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-5 ${staff ? "rounded-br-sm bg-[#385da8] text-white" : "rounded-bl-sm bg-[#f1f3f7] text-[#141b2e]"}`}
                  >
                    <span
                      className={`mb-0.5 block text-[11px] font-bold ${staff ? "text-white/80" : "text-[#385da8]"}`}
                    >
                      {staff ? "Support" : (data.candidate_name ?? "Candidate")}
                    </span>
                    <p className="whitespace-pre-wrap break-words">
                      {message.body}
                    </p>
                    <span
                      className={`mt-1 block text-right text-[10px] ${staff ? "text-white/70" : "text-[#8a93a3]"}`}
                    >
                      {when(message.created_at)}
                    </span>
                  </div>
                </li>
              );
            })}
            <div ref={end} />
          </ol>

          <form
            className="flex flex-col gap-2 border-t border-[#eef0f4] px-5 py-4"
            onSubmit={(event) => {
              event.preventDefault();
              void send(false);
            }}
          >
            <label
              htmlFor={`staff-reply-${id}`}
              className="text-[12px] font-semibold text-[#687182]"
            >
              Reply as BharatPath support (the candidate never sees your name)
            </label>
            <textarea
              id={`staff-reply-${id}`}
              value={body}
              maxLength={4000}
              onChange={(event) => setBody(event.target.value)}
              className="min-h-[96px] resize-y rounded-lg border border-[#dfe3ea] px-3 py-2 text-sm outline-none focus:border-[#385da8]"
            />
            {error ? (
              <p
                role="alert"
                className="text-[12px] font-semibold text-[#b42318]"
              >
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={replying.isLoading || !body.trim()}
                onClick={() => void send(true)}
                className="rounded-lg border border-[#dfe3ea] px-4 py-2 text-sm font-semibold text-[#141b2e] hover:bg-[#f7f8fa] disabled:opacity-60"
              >
                Reply and close
              </button>
              <button
                type="submit"
                disabled={replying.isLoading || !body.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#385da8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2f4f90] disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {replying.isLoading ? "Sending…" : "Send reply"}
              </button>
            </div>
          </form>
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
      return item.actor === "USER"
        ? `${who} marked it solved`
        : `${who} closed it`;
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
    <div className="grid gap-5 px-5 py-4 lg:grid-cols-[1fr_260px]">
      <div className="min-w-0 space-y-4">
        <form
          className="space-y-2 rounded-lg border border-[#f0e3c0] bg-[#fffbf0] p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label
            htmlFor={`support-note-${thread.id}`}
            className="flex items-center gap-1.5 text-[12px] font-semibold text-[#7a5c0e]"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Internal note: staff only, the candidate never sees it
          </label>
          <textarea
            id={`support-note-${thread.id}`}
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-[72px] w-full resize-y rounded-md border border-[#e8dcc0] bg-white px-3 py-2 text-sm outline-none focus:border-[#b8902a]"
          />
          {error ? (
            <p
              role="alert"
              className="text-[12px] font-semibold text-[#b42318]"
            >
              {error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={adding.isLoading || !note.trim()}
              className="rounded-md bg-[#7a5c0e] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-60"
            >
              {adding.isLoading ? "Saving…" : "Add note"}
            </button>
          </div>
        </form>

        <ol className="relative max-h-[50vh] space-y-3 overflow-y-auto border-l border-[#e5e8ee] pl-4">
          {[...thread.history].reverse().map((item) => (
            <li key={item.id} className="relative">
              <span
                className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${item.kind === "NOTE" ? "bg-[#b8902a]" : item.actor === "USER" ? "bg-[#8a93a3]" : "bg-[#385da8]"}`}
                aria-hidden="true"
              />
              <p className="text-[12px] text-[#141b2e]">
                <span className="font-semibold">
                  {historyText(item, candidate)}
                </span>
                <span className="text-[#8a93a3]">
                  {" "}
                  · {when(item.created_at)}
                </span>
              </p>
              {item.note ? (
                <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-[#fffbf0] px-3 py-2 text-[13px] text-[#3d3420]">
                  {item.note}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <aside className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[#687182]">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          {candidate}&apos;s other tickets
        </h3>
        {thread.other_tickets.length === 0 ? (
          <p className="text-[12px] text-[#8a93a3]">
            None. This is their first.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {thread.other_tickets.map((ticket) => (
              <li key={ticket.id}>
                <Link
                  href={`/admin/support?thread=${ticket.id}`}
                  className="block rounded-md border border-[#eef0f4] px-2.5 py-1.5 hover:bg-[#f7f8fa]"
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#385da8]">
                      {ticket.reference}
                    </span>
                    <StateBadge state={ticket.state} />
                  </span>
                  <span className="block truncate text-[12px] text-[#141b2e]">
                    {ticket.subject}
                  </span>
                  <span className="text-[11px] text-[#8a93a3]">
                    {when(ticket.created_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
