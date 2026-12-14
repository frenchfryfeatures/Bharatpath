"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LifeBuoy, MessageSquarePlus, Send } from "lucide-react";

import {
  EmptyState,
  PillButton,
  StatusChip,
  StudentCard,
  StudentErrorState,
  type ChipTone,
} from "@/features/student/components";
import { formatDateTime } from "@/features/student/formatters";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import { Skeleton } from "@/components/common/loading";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { getApiErrorMessage } from "@/lib/api/error-message";
import {
  useGetSupportThreadQuery,
  useGetSupportThreadsQuery,
  usePostSupportMessageMutation,
  useStartSupportThreadMutation,
  type SupportThreadState,
  type SupportTopic,
} from "@/store/student/support.api";

export const TOPIC_LABEL: Record<SupportTopic, string> = {
  PROFILE_REVIEW: "My profile is under review",
  APPLICATION: "Applying to a job",
  PAYMENT: "Payments and subscription",
  ACCOUNT: "My account",
  OTHER: "Something else",
};

/** A subject to start from, so a person who only wants help need not invent one. */
const TOPIC_SUBJECT: Record<SupportTopic, string> = {
  PROFILE_REVIEW: "I can't apply to jobs",
  APPLICATION: "Help with an application",
  PAYMENT: "Help with a payment",
  ACCOUNT: "Help with my account",
  OTHER: "",
};

const STATE_LABEL: Record<SupportThreadState, string> = {
  OPEN: "Waiting for support",
  ANSWERED: "Support replied",
  CLOSED: "Closed",
};

const STATE_TONE: Record<SupportThreadState, ChipTone> = {
  OPEN: "waiting",
  ANSWERED: "match",
  CLOSED: "neutral",
};

const MAX_SUBJECT = 120;
const MAX_BODY = 4000;

const fieldClass =
  "w-full rounded-[12px] border border-[#D9D2E6] bg-white px-3 py-2.5 text-[14px] leading-5 text-[#0A1931] outline-none transition focus:border-[#5F4DB2] focus:shadow-[0_0_0_3px_rgba(95,77,178,.15)]";

function isTopic(value: string | null): value is SupportTopic {
  return value !== null && value in TOPIC_LABEL;
}

export function StudentSupportPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("thread");
  const newTopic = params.get("new");
  const composing = newTopic !== null;

  const threads = useGetSupportThreadsQuery();

  const go = (query: string) => router.replace(query ? `${pathname}?${query}` : pathname);

  // Wide screens show the list beside the conversation; narrow ones show
  // one at a time.
  const showingDetail = Boolean(selected) || composing;

  return (
    <StudentPage>
      <StudentTopBar
        title="Support"
        right={
          <PillButton
            icon={<MessageSquarePlus size={16} />}
            onClick={() => go("new=OTHER")}
          >
            New message
          </PillButton>
        }
      />
      <p className="mb-4 max-w-2xl text-[13px] leading-5 text-[#5F6B80]">
        Write to the BharatPath team. A person reads every message and replies here, and
        we&apos;ll email you when we do.
      </p>

      <div className="grid gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <section
          aria-label="Your conversations"
          className={showingDetail ? "hidden lg:block" : "block"}
        >
          <StudentCard padded={false} className="overflow-hidden">
            {threads.isLoading ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : threads.error ? (
              <div className="p-4">
                <StudentErrorState
                  variant="inline"
                  error={threads.error}
                  fallback="Could not load your conversations."
                  onRetry={() => void threads.refetch()}
                />
              </div>
            ) : threads.data && threads.data.items.length > 0 ? (
              <ul className="divide-y divide-[#EEE9F5]">
                {threads.data.items.map((thread) => {
                  const active = thread.id === selected;
                  return (
                    <li key={thread.id}>
                      <button
                        type="button"
                        onClick={() => go(`thread=${thread.id}`)}
                        aria-current={active ? "true" : undefined}
                        className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition ${active ? "bg-[#F3F0FA]" : "hover:bg-[#FAF8FD]"}`}
                      >
                        <span className="flex items-center gap-2">
                          {thread.unread ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-[#5F4DB2]"
                              aria-label="New reply"
                            />
                          ) : null}
                          <span
                            className={`flex-1 truncate text-[14px] ${thread.unread ? "font-bold" : "font-semibold"} text-[#0A1931]`}
                          >
                            {thread.subject}
                          </span>
                        </span>
                        <span className="flex items-center justify-between gap-2">
                          <StatusChip tone={STATE_TONE[thread.state]}>
                            {STATE_LABEL[thread.state]}
                          </StatusChip>
                          <span className="text-[11px] text-[#5F6B80]">
                            {formatDateTime(thread.last_message_at)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<LifeBuoy size={22} />}
                  title="No messages yet"
                  message="Questions about your profile, a job or a payment? Write to us."
                />
              </div>
            )}
          </StudentCard>
        </section>

        <section className={showingDetail ? "block" : "hidden lg:block"}>
          {composing ? (
            <NewConversation
              // A link can change the topic while the form is open: start afresh.
              key={newTopic}
              initialTopic={isTopic(newTopic) ? newTopic : "OTHER"}
              onCancel={() => go("")}
              onStarted={(id) => go(`thread=${id}`)}
            />
          ) : selected ? (
            <Conversation key={selected} id={selected} onBack={() => go("")} />
          ) : (
            <StudentCard className="hidden min-h-[240px] items-center justify-center text-center lg:flex">
              <p className="text-[13px] text-[#5F6B80]">
                Choose a conversation, or start a new one.
              </p>
            </StudentCard>
          )}
        </section>
      </div>
    </StudentPage>
  );
}

function NewConversation({
  initialTopic,
  onCancel,
  onStarted,
}: {
  initialTopic: SupportTopic;
  onCancel: () => void;
  onStarted: (id: string) => void;
}) {
  const [topic, setTopic] = useState<SupportTopic>(initialTopic);
  const [subject, setSubject] = useState(TOPIC_SUBJECT[initialTopic]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [start, state] = useStartSupportThreadMutation();

  const changeTopic = (next: SupportTopic) => {
    // Keep a subject the person typed; replace only one we suggested.
    if (subject.trim() === "" || subject === TOPIC_SUBJECT[topic]) setSubject(TOPIC_SUBJECT[next]);
    setTopic(next);
  };

  const submit = async () => {
    setError("");
    if (!subject.trim()) return setError("Add a subject.");
    if (!body.trim()) return setError("Write your message.");
    try {
      const thread = await start({ topic, subject: subject.trim(), body: body.trim() }).unwrap();
      showSuccessFeedback("Message sent. We'll reply here.");
      onStarted(thread.id);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not send your message. Please try again."));
    }
  };

  return (
    <StudentCard>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 className="text-[16px] font-bold text-[#0A1931]">New message to support</h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-[#0A1931]">What is it about?</span>
          <select
            className={fieldClass}
            value={topic}
            onChange={(event) => changeTopic(event.target.value as SupportTopic)}
          >
            {(Object.keys(TOPIC_LABEL) as SupportTopic[]).map((key) => (
              <option key={key} value={key}>
                {TOPIC_LABEL[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-[#0A1931]">Subject</span>
          <input
            className={fieldClass}
            value={subject}
            maxLength={MAX_SUBJECT}
            onChange={(event) => setSubject(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-[#0A1931]">Message</span>
          <textarea
            className={`${fieldClass} min-h-[140px] resize-y`}
            value={body}
            maxLength={MAX_BODY}
            autoFocus
            placeholder="Tell us what happened and we'll help."
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        {error ? (
          <p role="alert" className="text-[13px] font-semibold text-[#B42318]">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <PillButton variant="secondary" onClick={onCancel}>
            Cancel
          </PillButton>
          <PillButton type="submit" icon={<Send size={15} />} disabled={state.isLoading}>
            {state.isLoading ? "Sending…" : "Send"}
          </PillButton>
        </div>
      </form>
    </StudentCard>
  );
}

function Conversation({ id, onBack }: { id: string; onBack: () => void }) {
  // BP-23: an open conversation picks up support's reply on its own.
  const thread = useGetSupportThreadQuery(id, {
    pollingInterval: 15_000,
    skipPollingIfUnfocused: true,
    refetchOnFocus: true,
  });
  const [post, posting] = usePostSupportMessageMutation();
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = thread.data?.messages.length ?? 0;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  const send = async () => {
    setError("");
    if (!reply.trim()) return;
    try {
      await post({ id, body: reply.trim() }).unwrap();
      setReply("");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not send your message. Please try again."));
    }
  };

  const messages = useMemo(() => thread.data?.messages ?? [], [thread.data]);

  if (thread.isLoading) {
    return (
      <StudentCard className="space-y-3">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-20 w-full" />
      </StudentCard>
    );
  }
  if (thread.error || !thread.data) {
    return (
      <StudentCard>
        <StudentErrorState
          variant="inline"
          error={thread.error}
          fallback="Could not open this conversation."
        />
      </StudentCard>
    );
  }

  const data = thread.data;
  return (
    <StudentCard padded={false} className="flex flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#EEE9F5] px-5 py-4">
        <button
          type="button"
          onClick={onBack}
          className="mr-1 text-[13px] font-semibold text-[#5F4DB2] lg:hidden"
        >
          ← All messages
        </button>
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-[16px] font-bold text-[#0A1931]">{data.subject}</h2>
          <span className="text-[12px] text-[#5F6B80]">{TOPIC_LABEL[data.topic]}</span>
        </span>
        <StatusChip tone={STATE_TONE[data.state]}>{STATE_LABEL[data.state]}</StatusChip>
      </header>

      <ol className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto px-5 py-4" aria-live="polite">
        {messages.map((message) => {
          const mine = message.author === "USER";
          return (
            <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-[16px] px-4 py-2.5 text-[14px] leading-5 ${mine ? "rounded-br-[4px] bg-[#5F4DB2] text-white" : "rounded-bl-[4px] bg-[#F3F0FA] text-[#0A1931]"}`}
              >
                {!mine ? (
                  <span className="mb-0.5 block text-[11px] font-bold text-[#5F4DB2]">
                    BharatPath support
                  </span>
                ) : null}
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <span
                  className={`mt-1 block text-right text-[10px] ${mine ? "text-white/75" : "text-[#5F6B80]"}`}
                >
                  {formatDateTime(message.created_at)}
                </span>
              </div>
            </li>
          );
        })}
        <div ref={end} />
      </ol>

      <form
        className="flex flex-col gap-2 border-t border-[#EEE9F5] px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {data.state === "CLOSED" ? (
          <p className="text-[12px] text-[#5F6B80]">
            This conversation is closed. Writing again reopens it.
          </p>
        ) : null}
        <label className="sr-only" htmlFor={`reply-${id}`}>
          Your reply
        </label>
        <textarea
          id={`reply-${id}`}
          className={`${fieldClass} min-h-[80px] resize-y`}
          value={reply}
          maxLength={MAX_BODY}
          placeholder="Write a reply…"
          onChange={(event) => setReply(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {error ? (
          <p role="alert" className="text-[13px] font-semibold text-[#B42318]">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end">
          <PillButton
            type="submit"
            icon={<Send size={15} />}
            disabled={posting.isLoading || !reply.trim()}
          >
            {posting.isLoading ? "Sending…" : "Send"}
          </PillButton>
        </div>
      </form>
    </StudentCard>
  );
}
