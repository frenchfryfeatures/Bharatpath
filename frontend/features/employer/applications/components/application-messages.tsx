"use client";

import { useState, type FormEvent } from "react";
import { MessageSquareText } from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { AppSelect } from "@/components/ui/app-select";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { LINK_PROBLEM, isShareableLink } from "@/lib/https-link";
import {
  useGetEmployerMessagesQuery,
  useSendEmployerMessageMutation,
} from "@/store/employer/applications/applications.api";

type MessageKind = "INTERVIEW" | "ASSESSMENT" | "GENERAL";

const messageKinds = [
  { value: "INTERVIEW", label: "Interview invitation" },
  { value: "ASSESSMENT", label: "Online assessment" },
  { value: "GENERAL", label: "General message" },
];

/** The server's limits (`MAX_MEETING_URL_LENGTH`, `MAX_SCHEDULE_AHEAD`). */
const MAX_LINK = 1024;
const MAX_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

const fieldClass =
  "mt-1.5 h-10 w-full rounded-lg border border-[#dfe3e9] bg-white px-3 text-[12px] font-normal normal-case tracking-normal text-[#151b2b] outline-none placeholder:text-[#a1a8b3] focus:border-[#315f9b] focus:ring-2 focus:ring-[#315f9b]/10";
const labelClass =
  "block text-[11px] font-bold uppercase tracking-[0.06em] text-[#687384]";

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ApplicationMessages({ applicationId }: { applicationId: string }) {
  const messages = useGetEmployerMessagesQuery(applicationId);
  const [send, sending] = useSendEmployerMessageMutation();
  const [kind, setKind] = useState<MessageKind>("INTERVIEW");
  const [body, setBody] = useState("");
  const [when, setWhen] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const time = kind !== "GENERAL" && when ? new Date(when) : undefined;
    const url = kind !== "GENERAL" && link.trim() ? link.trim() : undefined;

    if (kind === "INTERVIEW" && !time) {
      setError("Choose the interview date and time.");
      return;
    }
    if (time && time.getTime() <= Date.now()) {
      setError("That time has already passed. Choose a later one.");
      return;
    }
    if (time && time.getTime() > Date.now() + MAX_AHEAD_MS) {
      setError("Choose a time within the next year.");
      return;
    }
    if (url && !isShareableLink(url, MAX_LINK)) {
      setError(LINK_PROBLEM);
      return;
    }

    try {
      await send({
        applicationId,
        kind,
        body: body.trim(),
        scheduled_at: time?.toISOString(),
        link: url,
      }).unwrap();
      setBody("");
      setWhen("");
      setLink("");
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Your message could not be sent. Please try again."));
    }
  }

  return (
    <section className="border-t border-[#e7e9ee] pt-5 text-[#151b2b]">
      <div className="flex items-center gap-2">
        <MessageSquareText size={17} className="text-[#315f9b]" />
        <h3 className="text-[13px] font-semibold text-[#151b2b]">Messages to candidate</h3>
      </div>
      <p className="mt-1.5 text-[12px] leading-5 text-[#687384]">
        Candidates can read this in their application. They also get an alert if their phone allows it.
      </p>

      <div className="mt-4 max-h-48 space-y-2 overflow-y-auto" aria-label="Messages sent to this candidate">
        {messages.isLoading ? (
          <><Skeleton width="100%" height={64} /><Skeleton width="100%" height={64} /></>
        ) : givesWay(messages) ? (
          <p className="rounded-lg border border-[#e7e9ee] bg-[#f8f9fb] p-3 text-[12px] text-[#687384]">
            Message history could not be loaded.
          </p>
        ) : messages.data?.length ? (
          messages.data.map((message) => (
            <div key={message.id} className="rounded-lg border border-[#e7e9ee] bg-[#f8f9fb] p-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-[#315f9b]">
                  {message.kind === "INTERVIEW" ? "Interview" : message.kind === "ASSESSMENT" ? "Assessment" : "General"}
                </span>
                <span className="text-[11px] text-[#7b8494]">{formatDateTime(message.created_at)}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[12px] leading-5 text-[#344054]">{message.body}</p>
              {message.scheduled_at && <p className="mt-1 text-[11px] text-[#687384]">Scheduled: {formatDateTime(message.scheduled_at)}</p>}
              {message.link && <a href={message.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11px] font-semibold text-[#315f9b] hover:underline">Open link</a>}
            </div>
          ))
        ) : (
          <p className="rounded-lg border border-dashed border-[#dfe3e9] bg-[#fbfcfe] px-3 py-4 text-[12px] text-[#7b8494]">
            No messages sent yet.
          </p>
        )}
      </div>

      <form onSubmit={submit} className="mt-5 space-y-4">
        <div>
          <span className={labelClass}>Message type</span>
          <AppSelect
            variant="employer"
            value={kind}
            onChange={(value) => setKind(value as MessageKind)}
            options={messageKinds}
            ariaLabel="Message type"
            className="mt-1.5"
          />
        </div>

        <label className={labelClass}>
          Message
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            minLength={1}
            maxLength={2000}
            required
            rows={4}
            placeholder="Write a message for the candidate"
            className={`${fieldClass} h-auto min-h-24 resize-y py-2.5 font-normal normal-case tracking-normal`}
          />
        </label>

        {kind !== "GENERAL" && (
          <>
            <div>
              <label htmlFor="application-message-time" className={labelClass}>
                {kind === "INTERVIEW" ? "Interview time" : "Assessment deadline (optional)"}
              </label>
              <DateTimePicker
                id="application-message-time"
                value={when}
                onChange={setWhen}
                required={kind === "INTERVIEW"}
                className={`${fieldClass} mt-1.5`}
              />
            </div>
            <label className={labelClass}>
              {kind === "INTERVIEW" ? "Meeting link (optional)" : "Assessment link"}
              <input
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                required={kind === "ASSESSMENT"}
                pattern="https://.*"
                maxLength={MAX_LINK}
                placeholder="https://..."
                className={fieldClass}
              />
            </label>
          </>
        )}

        {error && <p role="alert" className="text-[12px] text-[#c92f3f]">{error}</p>}
        <Button type="submit" variant="primary" size="md" isLoading={sending.isLoading} disabled={!body.trim()}>
          Send message
        </Button>
      </form>
    </section>
  );
}
