"use client";

import { Pencil, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { usePageHeader } from "@/components/layout/header-context";
import {
  StatusBadge,
  type StatusBadgeTone,
} from "@/components/ui/status-badge";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import {
  formatJobDate,
  JobDescriptionView,
  QUESTION_TYPE_LABELS,
  VISIBILITY_LABELS,
  withJobDetailDefaults,
} from "@/features/jobs";
import { AiInterviewLabel } from "@/features/jobs/ai-interview-label";
import { givesWay } from "@/lib/api/error-message";
import { useGetEmployerJobQuery } from "@/store/employer/jobs";
import { useGetEmployerOrganisationQuery } from "@/store/employer/settings";

import { JobFormSkeleton } from "../components/job-form-skeleton";
import { jobViewFromApi } from "../job-view-data";
import { JobPipelineCard } from "./job-pipeline-card";
import { JobInterviewPanel } from "@/features/employer/ai-interviews/job-interview-panel";
import type { ApiJobStatus } from "../types";
import { BackLink } from "@/components/common/back-link";

const STATUS: Record<ApiJobStatus, { label: string; tone: StatusBadgeTone }> = {
  DRAFT: { label: "Draft", tone: "muted" },
  PUBLISHED: { label: "Live", tone: "success" },
  PAUSED: { label: "Paused", tone: "warning" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

export function JobViewPage({ jobId }: { jobId: string }) {
  const router = useRouter();
  const {
    data: job,
    currentData,
    isLoading,
    error,
  } = useGetEmployerJobQuery(jobId, {
    // Moving an applicant does not touch the job's cache entry, so the stage
    // counts are read again each time the job is opened.
    refetchOnMountOrArgChange: true,
  });
  const { data: organisation } = useGetEmployerOrganisationQuery();

  usePageHeader(
    "Job details",
    "Exactly what candidates read, with your team's notes beside it",
  );

  if (isLoading) {
    return <JobFormSkeleton />;
  }

  if (!job || givesWay({ currentData, error })) {
    return (
      <main className="grid min-h-full place-items-center bg-[#f7f8fa] p-6">
        <EmployerErrorState
          variant="block"
          error={error}
          fallback="Couldn't load this job."
        />
      </main>
    );
  }

  const details = withJobDetailDefaults(job.details);
  const status = STATUS[job.status];

  return (
    <main className="min-h-full bg-[#f7f8fa]">
      <div className="w-full max-w-[1180px]">
        <BackLink href="/employer/jobs" className="mb-5">
          Back to jobs
        </BackLink>

        {job.application_counts &&
        (job.status !== "DRAFT" || job.application_counts.total > 0) ? (
          <JobPipelineCard jobId={job.id} counts={job.application_counts} />
        ) : null}

        <JobInterviewPanel key={job.id} jobId={job.id} />

        <JobDescriptionView
          tone="employer"
          job={jobViewFromApi(job, organisation?.legalName ?? null)}
          badges={
            <>
              <StatusBadge label={status.label} tone={status.tone} />
              {job.ai_interview ? <AiInterviewLabel /> : null}
            </>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  router.push(`/employer/applications?jobId=${job.id}`)
                }
                className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-[#e1e5ea] bg-white px-4 py-2.5 text-sm font-semibold text-[#151b2b] transition hover:bg-[#f7f8fa]"
              >
                <Users size={15} aria-hidden="true" />
                Applicants
              </button>
              <button
                type="button"
                onClick={() => router.push(`/employer/jobs/${job.id}/edit`)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[#151b2b] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#222b3e]"
              >
                <Pencil size={15} aria-hidden="true" />
                {job.status === "DRAFT" || job.status === "PAUSED"
                  ? "Edit job"
                  : "Manage job"}
              </button>
            </>
          }
          aside={
            <>
              {job.incomplete && (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  Incomplete draft · Finish the required fields before
                  publishing.
                </p>
              )}
              {details.posting.candidate_fee && (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  Fee declaration sent for review. Publication is blocked.
                </p>
              )}
              {job.insights?.total != null && (
                <JobInsights
                  stats={job.insights}
                  openings={details.basics.openings}
                />
              )}
              <InternalCard title="Hiring team">
                <Row label="Hiring manager">
                  {details.hiring.hiring_manager || "Not set"}
                </Row>
                <Row label="Minimum Bharatpath Score">
                  {job.min_score ? `${job.min_score}` : "No threshold"}
                </Row>
                <Row label="Created">{formatJobDate(job.created_at)}</Row>
                {job.closed_at ? (
                  <Row label="Closed">{formatJobDate(job.closed_at)}</Row>
                ) : null}
              </InternalCard>

              <InternalCard title="Visibility">
                <Row label="Job visibility">
                  {VISIBILITY_LABELS[details.settings.visibility]}
                </Row>
                <Row label="Featured">
                  {details.settings.featured ? "Yes" : "No"}
                </Row>
              </InternalCard>

              {!!job.history?.length && (
                <InternalCard title="Change history">
                  <div className="max-h-64 space-y-3 overflow-auto">
                    {job.history.map((entry, i) => (
                      <div key={i} className="text-sm">
                        <p className="text-xs text-slate-500">
                          {new Date(entry.at).toLocaleString("en-IN")}
                        </p>
                        {entry.fields
                          .map((s) => s.replaceAll("_", " "))
                          .join(", ")}
                      </div>
                    ))}
                  </div>
                </InternalCard>
              )}
              <InternalCard title="Screening questions">
                {details.screening_questions.length === 0 ? (
                  <p className="text-[13px] text-[#687386]">None added.</p>
                ) : (
                  <ol className="flex list-decimal flex-col gap-3 pl-4">
                    {details.screening_questions.map((question, index) => (
                      <li
                        key={question.id ?? index}
                        className="text-[13px] leading-5 text-[#283247]"
                      >
                        <span className="font-semibold text-[#151b2b]">
                          {question.question}
                        </span>
                        <span className="mt-0.5 block text-[12px] text-[#687386]">
                          {[
                            QUESTION_TYPE_LABELS[question.type],
                            question.mandatory ? "Mandatory" : "Optional",
                            question.knockout
                              ? `Flags answers other than ${question.accepted_answers.join(", ")}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {question.options.length ? (
                          <span className="block text-[12px] text-[#687386]">
                            Options: {question.options.join(", ")}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </InternalCard>
            </>
          }
        />
      </div>
    </main>
  );
}

function InternalCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[14px] border border-[#e1e5ea] bg-white p-5 shadow-[0_4px_12px_rgba(19,26,38,0.025)]">
      <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#687386]">
        {title}
      </h2>
      <p className="mb-3 text-[11px] text-[#98a1b0]">
        Only your team sees this.
      </p>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[13px]">
      <span className="font-semibold text-[#687386]">{label}</span>
      <span className="text-right font-medium text-[#151b2b]">{children}</span>
    </div>
  );
}

function JobInsights({
  stats: s,
  openings,
}: {
  stats: Record<string, number | null>;
  openings: number | null;
}) {
  const total = s.total || 0;
  const pct = (v: number) => (total ? Math.round((100 * v) / total) : 0);
  const delta = (s.recent || 0) - (s.previous || 0);
  return (
    <InternalCard title="Hiring performance">
      <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
        <strong className="text-2xl">{s.recent}</strong> applications in 7 days
        <div className="mt-1 text-xs">
          {delta > 0 ? "+" : ""}
          {delta} compared with the previous 7 days
        </div>
      </div>
      {total === 0 ? (
        <p className="text-sm text-slate-600">
          Conversion and response times appear when people apply.
        </p>
      ) : (
        <>
          {Object.entries({
            total: "Applications",
            reviewed: "Employer action",
            shortlisted: "Reached shortlist",
            interviewed: "Reached interview",
            hired: "Hired",
          }).map(([key, label]) => {
            const n = s[key] || 0;
            return (
              <div key={key} className="text-xs">
                <div className="mb-1 flex justify-between">
                  <span>{label}</span>
                  <strong>
                    {n} · {pct(n)}%
                  </strong>
                </div>
                <div className="h-1.5 overflow-hidden rounded bg-slate-100">
                  <div
                    className="h-full rounded bg-blue-700"
                    style={{ width: pct(n) + "%" }}
                  />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">
            Shares of all applications. Candidates may skip stages.
          </p>
          <Row label="Waiting over 48 hours">{s.waiting}</Row>
          <Row label="Withdrawn">{s.withdrawn}</Row>
          {!!openings && (
            <Row label="Positions filled">
              {s.hired} / {openings}
            </Row>
          )}
          <Row label="Median first action">
            {s.response_hours == null
              ? "—"
              : s.response_hours.toFixed(1) + " h"}
          </Row>
          <Row label="Median time to hire">
            {s.hire_days == null ? "—" : s.hire_days.toFixed(1) + " days"}
          </Row>
        </>
      )}
    </InternalCard>
  );
}
