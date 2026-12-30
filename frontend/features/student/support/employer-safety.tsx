"use client";

import { givesWay } from "@/lib/api/error-message";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Ban, Flag } from "lucide-react";
import {
  useChangeEmployerBlockMutation,
  useLazyEmployerBlocksQuery,
} from "@/store/student/support.api";
import { showSuccessFeedback } from "@/lib/feedback/success-feedback";
import { ReportMessage } from "./report-message";

export function EmployerSafety({
  jobId,
  name,
  content,
  onChange,
  flagOnly = false,
}: {
  flagOnly?: boolean;
  jobId: string;
  name: string;
  content?: string;
  onChange?: (blocked: boolean) => void;
}) {
  const [open, show] = useState(false);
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
      // Over the next page too: what they were looking at may be hidden now.
      showSuccessFeedback(block ? "Employer blocked. Unblock it any time in Support." : "Employer unblocked.");
      onChange?.(block);
    } catch {
      setNotice("Could not update this employer. Please try again.");
    }
  }
  const controls = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 text-xs text-slate-600">
      {!flagOnly && (
        <ReportMessage source={{ type: "job", jobId, employer: name, body: content || name }} />
      )}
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
              ? "Messages, invitations, jobs and your applications with this company will be visible again."
              : "This hides messages, invitations, jobs and your applications from the entire company, until you unblock it in Support."}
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

  if (!flagOnly) return controls;

  const close = () => {
    setNotice("");
    ask(false);
    show(false);
  };
  return (
    <>
      <button
        type="button"
        aria-label="Report employer or job"
        title="Report employer or job"
        aria-haspopup="dialog"
        onClick={() => show(true)}
        className="grid size-12 shrink-0 place-items-center rounded-full bg-white text-[#0A1931] shadow-[0_4px_12px_rgba(95,77,178,0.12)] transition hover:scale-[1.03] active:scale-[.97] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]"
      >
        <Flag size={20} strokeWidth={2.2} aria-hidden />
      </button>
      <Modal
        open={open}
        onClose={close}
        title="Report employer or job"
        description={name}
        variant="student"
        panelClassName="max-w-[468px]"
      >
        <ReportMessage
          source={{ type: "job", jobId, employer: name, body: content || name }}
          onCancel={close}
        />
        <div className="mt-4 border-t border-slate-200 pt-2">{controls}</div>
      </Modal>
    </>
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
