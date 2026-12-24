import type { Metadata } from "next";

import { ExternalJobDetail } from "@/features/jobs/external-jobs";
import { publicJobsApi } from "@/lib/api/public-jobs-api";

/** The browser tab, and what WhatsApp shows when the job is shared. A preview waits for this, so not for long. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const plain = { title: "Company job listing" };
  if (!/^[a-f0-9-]{36}$/i.test(id)) return plain;
  try {
    const response = await fetch(`${publicJobsApi()}/public/external-jobs/${id}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000),
      headers: { Accept: "application/json" },
    });
    const job = response.ok ? await response.json() : null;
    if (!job?.title || !job.company) return plain;
    const where = job.locations?.length ? `${job.locations.join(" · ")}. ` : "";
    return { title: `${job.title} at ${job.company}`, description: `${where}Apply on the company's own site.` };
  } catch {
    return plain;
  }
}

export default async function PublicExternalJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="shell py-10"><ExternalJobDetail id={id} surface="public_web" back="/jobs" /></div>;
}
