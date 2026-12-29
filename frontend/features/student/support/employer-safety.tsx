"use client";

import { givesWay } from "@/lib/api/error-message";
import { useState } from "react";
import { Ban } from "lucide-react";
import {
  useChangeEmployerBlockMutation,
  useLazyEmployerBlocksQuery,
} from "@/store/student/support.api";
import { ReportMessage } from "./report-message";

export function EmployerSafety({
  jobId,
  name,
  content,
  onChange,
}: {
  jobId: string;
  name: string;
  content?: string;
  onChange?: (blocked: boolean) => void;
}) {
  const [check, query] = useLazyEmployerBlocksQuery();
  const [change, saving] = useChangeEmployerBlockMutation();
  const [confirm, ask] = useState(false);
  const [notice, setNotice] = useState("");
  const current = query.currentData?.[0];
  const busy = query.isFetching || saving.isLoading;
  async function start() {
    setNotice("");
    try {
      await check(jobId).unwrap();
      ask(true);
    } catch {
      setNotice("Could not check this employer. Try again.");
    }
  }
  async function apply() {
    const block = !current;
    try {
      await change({ job: current?.job_id ?? jobId, block }).unwrap();
      ask(false);
      setNotice(
        block ? "Employer blocked. Manage blocked employers in Support." : "Employer unblocked.",
      );
      onChange?.(block);
    } catch {
      setNotice("Could not update this employer. Please try again.");
    }
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 text-xs text-slate-600">
      <ReportMessage source={{ type: "job", jobId, employer: name, body: content || name }} />
      {!confirm ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void start()}
          className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-red-800"
        >
          <Ban size={14} aria-hidden />
          {query.isFetching ? "Checking…" : current ? "Unblock employer" : "Block employer"}
        </button>
      ) : (
        <div className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm">
          <strong>
            {current ? "Unblock" : "Block"} {name}?
          </strong>
          <p className="mt-1">
            {current
              ? "Messages and invitations from this company will be visible again."
              : "This hides messages, invitations and job recommendations from the entire company. Your existing applications stay on your board."}
          </p>
          <div className="mt-2 flex gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void apply()}
              className="min-h-10 rounded-full bg-red-800 px-4 font-semibold text-white"
            >
              {saving.isLoading ? "Saving…" : current ? "Unblock" : "Block"}
            </button>
            <button type="button" disabled={busy} onClick={() => ask(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="w-full">
          {notice}
        </p>
      )}
    </div>
  );
}

export function BlockedEmployers() {
  const [load, list] = useLazyEmployerBlocksQuery();
  const [change, state] = useChangeEmployerBlockMutation();
  const [open, setOpen] = useState(false);
  return (
    <details
      className="rounded-2xl border border-slate-200 bg-white p-4 text-sm"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) void load();
      }}
    >
      <summary className="font-semibold">Blocked employers</summary>
      {open && (
        <div className="mt-2 space-y-2" role="status">
          {list.isFetching ? (
            "Loading…"
          ) : givesWay(list) ? (
            <button onClick={() => void load()}>Could not load. Try again</button>
          ) : !list.data?.length ? (
            "You haven’t blocked any employers."
          ) : (
            list.data.map((company) => (
              <div className="flex items-center justify-between gap-2" key={company.job_id}>
                <span className="break-words">{company.name}</span>
                <button
                  type="button"
                  disabled={state.isLoading}
                  className="min-h-10 font-semibold text-indigo-700"
                  onClick={() => void change({ job: company.job_id, block: false })}
                >
                  Unblock
                </button>
              </div>
            ))
          )}
          {state.isError && <p>Could not unblock this employer. Try again.</p>}
        </div>
      )}
    </details>
  );
}
