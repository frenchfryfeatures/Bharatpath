export function jobDetailHref(job: { id: string; exposure_id?: string; provider?: string }) {
  const path = job.provider ? "/student/jobs/external" : "/student/jobs";
  const query = job.exposure_id ? `?exposure=${encodeURIComponent(job.exposure_id)}` : "";
  return `${path}/${job.id}${query}`;
}
