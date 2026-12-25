"use client";

import { JobCreatePage } from "@/features/employer/jobs/create";
import { mapApiJobToFormValues } from "@/features/employer/jobs/create/job-form-values";
import { givesWay } from "@/lib/api/error-message";
import { useGetEmployerJobQuery } from "@/store/employer/jobs";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import { JobFormSkeleton } from "../../components/job-form-skeleton";

export interface JobEditPageProps {
  jobId: string;
  /** Which of the form's four steps to open on. */
  step?: number;
}

export function JobEditPage({ jobId, step }: JobEditPageProps) {
  const {
    data: job,
    currentData,
    isLoading,
    error,
  } = useGetEmployerJobQuery(jobId);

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

  return (
    <JobCreatePage
      key={jobId}
      heading="Edit job"
      jobId={jobId}
      jobStatus={job.status}
      initialStep={step}
      initialValues={mapApiJobToFormValues(job)}
    />
  );
}
