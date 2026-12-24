"use client";
import { useEffect, useState, useRef } from "react";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useGetEmployerJobsQuery } from "@/store/employer/jobs";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { JobDescriptionView } from "@/features/jobs";
import { formatJobDate } from "@/features/jobs/job-details";
import { countOf } from "@/lib/format/labels";
import { jobViewFromForm } from "../../job-view-data";
import type { CreateJobFormValues } from "../types";
import { validateJob, errorStep } from "../schemas/job.schema";

const steps = [
  "Job details",
  "Requirements",
  "Hiring process",
  "Review & publish",
];
export function useRecovery(
  values: CreateJobFormValues,
  jobId: string | undefined,
  enabled: boolean,
) {
  const { user } = useSessionIdentity();
  const key =
    user?.id && user.tenantId && enabled
      ? "bp:job:v1:" + user.tenantId + ":" + user.id + ":" + (jobId || "new")
      : null;
  const original = useRef(JSON.stringify(values));
  const [saved, setSaved] = useState("");
  const [pending, setPending] = useState<CreateJobFormValues | null>(null);
  const [loaded, load] = useState<string | null>(null);
  const skip = useRef(false);
  useEffect(() => {
    if (!key) return;
    const timer = window.setTimeout(() => {
      setPending(null);
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const cache = JSON.parse(raw);
          if (
            Date.now() - cache.time < 7 * 86400000 &&
            cache.values?.details?.posting &&
            JSON.stringify(cache.values) !== original.current
          ) {
            validateJob(cache.values);
            setPending(cache.values);
          } else localStorage.removeItem(key);
        }
      } catch {
        setSaved("Browser recovery unavailable");
      }
      load(key);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [key]);
  useEffect(() => {
    if (!key || loaded !== key || pending || skip.current) return;
    const flush = () => {
      if (skip.current) return;
      try {
        if (JSON.stringify(values) === original.current) {
          localStorage.removeItem(key);
          setSaved("");
          return;
        }
        localStorage.setItem(key, JSON.stringify({ time: Date.now(), values }));
        setSaved("Autosaved on this browser");
      } catch {
        setSaved("Use Save draft to keep changes");
      }
    };
    const timeout = setTimeout(flush, 600);
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("pagehide", flush);
    };
  }, [values, key, loaded, pending]);
  function clear(done = true) {
    skip.current = done;
    setPending(null);
    setSaved("");
    try {
      if (key) localStorage.removeItem(key);
    } catch {}
  }
  return { saved, pending, clear };
}
export function Stepper({
  values,
  step,
  go,
  saved,
}: {
  values: CreateJobFormValues;
  step: number;
  go: (n: number) => void;
  saved: string;
}) {
  const errors = Object.keys(validateJob(values));
  const complete = steps
    .slice(0, 3)
    .map((_, i) => !errors.some((k) => errorStep(k) === i + 1));
  const count = complete.filter(Boolean).length;
  return (
    <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex flex-wrap justify-between gap-2 text-xs text-slate-600">
        <span>{count} of 3 sections complete</span>
        <span role="status">{saved}</span>
      </div>
      <nav
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        aria-label="Posting steps"
      >
        {steps.map((s, i) => (
          <button
            type="button"
            key={s}
            onClick={() => go(i + 1)}
            aria-current={step === i + 1 ? "step" : undefined}
            className={
              "flex items-center gap-2 rounded-xl px-2 py-3 text-left text-xs font-semibold sm:text-sm " +
              (step === i + 1
                ? "bg-[#eaf2ff] text-[#234e92]"
                : "text-slate-600 hover:bg-slate-50")
            }
          >
            <span
              className={
                "flex size-6 shrink-0 items-center justify-center rounded-full " +
                (complete[i]
                  ? "bg-emerald-700 text-white"
                  : step === i + 1
                    ? "bg-blue-800 text-white"
                    : "bg-slate-100")
              }
            >
              {complete[i] ? "✓" : i + 1}
            </span>
            {s}
          </button>
        ))}
      </nav>
    </div>
  );
}
export function DuplicateCheck({
  title,
  jobId,
}: {
  title: string;
  jobId?: string;
}) {
  const q = useDebouncedValue(title.trim(), 600);
  const { currentData } = useGetEmployerJobsQuery(
    { q: q.slice(0, 100), limit: 50 },
    { skip: q.length < 3 },
  );
  const job = currentData?.items.find(
    (j) =>
      j.id !== jobId &&
      j.status !== "closed" &&
      j.title.trim().toLowerCase() === q.toLowerCase(),
  );
  return job && q === title.trim() ? (
    <p className="col-span-full rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      Another {job.status} posting uses this title in {job.location}.{" "}
      <a
        href={"/employer/jobs/" + job.id}
        target="_blank"
        rel="noreferrer"
        className="underline"
      >
        Review existing job
      </a>
    </p>
  ) : null;
}
export function Review({
  values,
  employer,
  go,
}: {
  values: CreateJobFormValues;
  employer: string | null;
  go: (n: number) => void;
}) {
  const { details: d } = values;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Review before publishing</h2>
        {steps.slice(0, 3).map((s, i) => (
          <div
            key={s}
            className="flex items-center justify-between gap-4 border-b border-slate-100 py-3 text-sm"
          >
            <div>
              <p className="font-semibold">{s}</p>
              <p className="mt-1 text-slate-600">
                {
                  [
                    [
                      values.title,
                      values.location,
                      d.basics.openings && countOf(d.basics.openings, "opening"),
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    values.skills.join(", "),
                    [
                      d.hiring.interview_rounds.join(", "),
                      d.application.method === "EXTERNAL"
                        ? "External application"
                        : "Apply on BharatPath",
                      d.application.deadline
                        ? "Closes " + formatJobDate(d.application.deadline)
                        : "No deadline",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ][i]
                }
              </p>
            </div>
            <button
              type="button"
              className="font-semibold text-blue-800"
              onClick={() => go(i + 1)}
            >
              Edit
            </button>
          </div>
        ))}
        {d.screening_questions.length > 0 && (
          <div className="pt-4 text-sm">
            <strong>Screening questions</strong>
            {d.screening_questions.map((q, i) => (
              <p key={i} className="pt-2">
                {i + 1}. {q.question} {q.mandatory ? "(required)" : ""}
              </p>
            ))}
          </div>
        )}
      </div>
      <h2 className="text-sm font-semibold text-slate-600">
        Candidate preview
      </h2>
      <JobDescriptionView
        tone="employer"
        job={jobViewFromForm(values, employer)}
      />
    </div>
  );
}
