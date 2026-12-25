"use client";

import Link from "next/link";
import { ChevronRight, Eye, Pencil, Users } from "lucide-react";

import {
  DataTable,
  type ColumnDef,
} from "@/components/ui/table";
import { AiInterviewLabel } from "@/features/jobs/ai-interview-label";
import { SALARY_PERIOD_SUFFIX } from "@/features/jobs/job-details";

import type { EmployerJob, JobStatus } from "../types";

interface JobsTableProps {
  jobs: EmployerJob[];
  currentPage: number;
  pageSize: number;
  hasNextPage: boolean;
  isLoading?: boolean;
  onNextPage: () => void;
  onPreviousPage: () => void;
  onPageSizeChange: (pageSize: number) => void;
  onViewApplicants: (job: EmployerJob) => void;
  onViewJob: (job: EmployerJob) => void;
  onEditJob: (job: EmployerJob) => void;
}

/*
 * The table sits in a size container (`TableContainer`), so the columns answer
 * to the width the table really has, sidebar and all. Narrower than 800px,
 * status, location and pay move under the title and nothing scrolls sideways.
 */
const WIDE_ONLY = "hidden @min-[800px]:table-cell";
const TIGHT =
  "@max-[800px]:px-2 @max-[800px]:tracking-normal @max-[800px]:first:pl-4 @max-[800px]:last:pr-3";

function formatSalary(job: EmployerJob) {
  if (job.compensation?.salary_type === "INCENTIVE_ONLY") return "Incentive only";
  if (job.payMissing) return "Pay pending";
  const period = job.compensation?.period || "MONTHLY";
  const min = job.salaryMin.toLocaleString("en-IN");
  const max = job.salaryMax.toLocaleString("en-IN");
  return `₹${min}${min === max ? "" : "–₹" + max}${SALARY_PERIOD_SUFFIX[period]}`;
}

function StatusBadge({
  status,
}: Readonly<{ status: JobStatus }>) {
  const config = {
    live: {
      label: "Live",
      className:
        "bg-[#eaf6f0] text-[#1f7a4d]",
    },
    draft: {
      label: "Draft",
      className:
        "bg-[#edf3fc] text-[#3566b8]",
    },
    paused: {
      label: "Paused",
      className:
        "bg-[#fdf2e0] text-[#a15c00]",
    },
    closed: {
      label: "Closed",
      className:
        "bg-[#f4f5f7] text-[#5d6673]",
    },
  };

  const item = config[status];

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${item.className}`}
    >
      {item.label}
    </span>
  );
}

function ApplicantsButton({
  job,
  onClick,
}: Readonly<{ job: EmployerJob; onClick: () => void }>) {
  const count = job.applicantsCount;
  const disabled = count === 0;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={
        disabled
          ? `No applicants for ${job.title}`
          : `View ${count} ${count === 1 ? "applicant" : "applicants"} for ${job.title}`
      }
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={[
        "inline-flex min-w-10 items-center justify-center",
        "gap-1 rounded-full px-2.5 py-1",
        "text-[12px] font-medium",
        "transition-colors",
        disabled
          ? "cursor-default bg-[#fafbfc] text-[#c5c9d0]"
          : "cursor-pointer bg-[#f6f7f9] text-[#151b2b] hover:bg-[#eef1f5]",
      ].join(" ")}
    >
      <span>{count}</span>

      {!disabled && (
        <ChevronRight
          size={12}
          strokeWidth={2}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

const ACTION =
  "h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-[#e2e5eb] bg-white text-[#151b2b] transition-colors hover:bg-[#f7f8fa]";

function RowActions({
  job,
  onViewApplicants,
  onViewJob,
  onEditJob,
}: Readonly<{
  job: EmployerJob;
  onViewApplicants: (job: EmployerJob) => void;
  onViewJob: (job: EmployerJob) => void;
  onEditJob: (job: EmployerJob) => void;
}>) {
  // On a narrow table only Edit is kept: tapping the row already opens the
  // job, and the applicants count already opens the applicants.
  const actions = [
    {
      label: `View applicants for ${job.title}`,
      tip: "View applicants",
      icon: Users,
      run: onViewApplicants,
      show: "hidden @min-[800px]:grid",
    },
    {
      label: `View ${job.title}`,
      tip: "View job",
      icon: Eye,
      run: onViewJob,
      show: "hidden @min-[800px]:grid",
    },
    {
      label: `Edit ${job.title}`,
      tip: "Edit job",
      icon: Pencil,
      run: onEditJob,
      show: "grid",
    },
  ];

  return (
    <div className="flex items-center gap-2">
      {actions.map(({ label, tip, icon: Icon, run, show }) => (
        <button
          key={tip}
          type="button"
          aria-label={label}
          title={tip}
          onClick={(event) => {
            // The row opens the job; a button does only its own thing.
            event.stopPropagation();
            run(job);
          }}
          className={`${show} ${ACTION}`}
        >
          <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

function createJobColumns({
  onViewApplicants,
  onViewJob,
  onEditJob,
}: Pick<
  JobsTableProps,
  "onViewApplicants" | "onViewJob" | "onEditJob"
>): ColumnDef<EmployerJob>[] {
  return [
    {
      id: "job",
      header: "Job",
      headerClassName: TIGHT,
      cellClassName: `${TIGHT} [overflow-wrap:anywhere]`,
      cell: (job: EmployerJob) => (
        <>
          <Link
            href={`/employer/jobs/${job.id}`}
            // The row opens the job too; one navigation, not two.
            onClick={(event) => event.stopPropagation()}
            className="font-semibold text-[#151b2b] underline-offset-2 hover:underline"
          >
            {job.title}
          </Link>
          {job.aiInterview ? (
            <span className="mt-1 block">
              <AiInterviewLabel />
            </span>
          ) : null}
          <span className="mt-1 block @min-[800px]:hidden">
            <StatusBadge status={job.status} />
          </span>
          <span className="mt-1 block text-[12px] text-[#777f90] @min-[800px]:hidden">
            {job.location.trim() || "Location not specified"}
          </span>
          <span className="block text-[12px] text-[#777f90] @min-[800px]:hidden">
            {formatSalary(job)}
          </span>
        </>
      ),
    },

    {
      id: "status",
      header: "Status",
      headerClassName: WIDE_ONLY,
      cellClassName: WIDE_ONLY,
      cell: (job: EmployerJob) => (
        <StatusBadge status={job.status} />
      ),
    },

    {
      id: "location",
      header: "Location",
      headerClassName: WIDE_ONLY,
      cellClassName: WIDE_ONLY,
      cell: (job: EmployerJob) => (
        <span className="text-[#777f90]">
          {job.location.trim() || "Location not specified"}
        </span>
      ),
    },

    {
      id: "pay",
      header: "Pay",
      headerClassName: WIDE_ONLY,
      cellClassName: WIDE_ONLY,
      cell: (job: EmployerJob) => (
        <span className="whitespace-nowrap font-medium text-[#151b2b]">
          {formatSalary(job)}
        </span>
      ),
    },

    {
      id: "applicants",
      header: "Applicants",
      headerClassName: TIGHT,
      cellClassName: TIGHT,
      cell: (job: EmployerJob) => (
        <ApplicantsButton
          job={job}
          onClick={() => onViewApplicants(job)}
        />
      ),
    },

    {
      id: "actions",
      // Named for screen readers on a phone, where the word would take more
      // room than the one button under it.
      header: <span className="@max-[800px]:sr-only">Actions</span>,
      headerClassName: TIGHT,
      cellClassName: TIGHT,
      cell: (job: EmployerJob) => (
        <RowActions
          job={job}
          onViewApplicants={onViewApplicants}
          onViewJob={onViewJob}
          onEditJob={onEditJob}
        />
      ),
    },
  ];
}

export function JobsTable({
  jobs,
  currentPage,
  pageSize,
  hasNextPage,
  isLoading = false,
  onNextPage,
  onPreviousPage,
  onPageSizeChange,
  onViewApplicants,
  onViewJob,
  onEditJob,
}: Readonly<JobsTableProps>) {
  const columns = createJobColumns({
    onViewApplicants,
    onViewJob,
    onEditJob,
  });

  return (
    <DataTable
      columns={columns}
      data={jobs}
      keyExtractor={(job) => job.id}
      paginationMode="cursor"
      pageSize={pageSize}
      currentPage={currentPage}
      hasNextPage={hasNextPage}
      onNextPage={onNextPage}
      onPreviousPage={onPreviousPage}
      onPageSizeChange={onPageSizeChange}
      itemLabel="jobs"
      isLoading={isLoading}
      emptyTitle="No more jobs"
      emptySubtitle="Go back a page to see the rest."
      rowProps={(job) => ({
        onClick: () => onViewJob(job),
        className: "cursor-pointer",
      })}
      className="!rounded-none !border-0"
    />
  );
}
