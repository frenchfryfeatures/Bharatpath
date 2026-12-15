import { ExternalJobDetail } from "@/features/jobs/external-jobs";

export default async function PublicExternalJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="shell py-10"><ExternalJobDetail id={id} surface="public_web" back="/jobs" /></div>;
}
