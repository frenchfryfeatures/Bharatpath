import { JobEditPage } from "@/features/employer/jobs/edit";

export default async function EditJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const { id } = await params;
  const { step } = await searchParams;
  const opened = Number(step);

  return (
    <JobEditPage
      jobId={id}
      step={[1, 2, 3, 4].includes(opened) ? opened : undefined}
    />
  );
}
