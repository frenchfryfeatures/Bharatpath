"use client";

import { Flag } from "lucide-react";
import { useState } from "react";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useReportMessageMutation } from "@/store/student/support.api";
import { messageReport, reportReasons, type ReportSource } from "./message-report";

export function ReportMessage({
  source,
  onCancel,
}: {
  source: ReportSource;
  onCancel?: () => void;
}) {
  const [submit, { isLoading }] = useReportMessageMutation();
  const ai = source.type === "ai";
  const job = source.type === "job";
  const label = ai ? "Report AI reply" : job ? "Report employer or job" : "Report message";
  const [open, setOpen] = useState(false);
  const [reason, choose] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const notice = job
    ? "Admins will receive the employer name, job ID, job or invitation details and your feedback."
    : ai
      ? "This report shares the selected AI reply and your feedback with admins. Long replies are shortened."
      : "Admins will receive the message text, employer name, application and message IDs, and your feedback. Long messages are shortened.";
  const confirmation = "Report sent. Check Support → Your disputes for the reply.";
  const ready = !!reason && (reason !== "Other" || !!note.trim());
  function cancel() {
    onCancel?.();
    setOpen(false);
    choose("");
    setNote("");
    setError("");
  }
  async function send() {
    if (!ready || isLoading) return;
    setError("");
    try {
      const description = messageReport(source, reason, note);
      await submit(description).unwrap();
      setSent(true);
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Could not send the report. Please try again."));
    }
  }

  if (sent)
    return (
      <p role="status" className="mt-2 text-xs font-medium text-emerald-800">
        {confirmation}
      </p>
    );
  return (
    <div className="mt-1 text-xs">
      {!onCancel && (
        <button
          type="button"
          aria-expanded={open}
          disabled={isLoading}
          onClick={() => (open ? cancel() : setOpen(true))}
          className="inline-flex min-h-8 items-center gap-1.5 font-medium text-slate-600 hover:text-indigo-800"
        >
          <Flag size={13} aria-hidden />
          {label}
        </button>
      )}
      {(onCancel || open) && (
        <fieldset
          disabled={isLoading}
          className={
            onCancel
              ? "min-w-0 space-y-4 text-sm text-[#18181b]"
              : "min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-3 text-slate-800"
          }
        >
          <label className="block font-semibold">
            What’s wrong?
            <select
              className="mt-1.5 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal"
              value={reason}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">Choose a reason</option>
              {reportReasons.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="block font-semibold">
            Details {reason === "Other" ? "(required)" : "(optional)"}
            <textarea
              className="mt-1.5 block w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
              rows={2}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <p className="leading-5 text-slate-600">{notice}</p>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!ready}
              onClick={send}
              className="min-h-10 rounded-full bg-[#5F4DB2] px-4 font-semibold text-white disabled:opacity-50"
            >
              {isLoading ? "Sending…" : "Send report"}
            </button>
            <button type="button" className="min-h-10 px-2 font-semibold" onClick={cancel}>
              Cancel
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
