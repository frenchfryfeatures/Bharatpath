/**
 * Every place a job is in, once each (2026-12-01).
 *
 * The employer's main location and the extra ones repeat a city in more
 * than one spelling: "Bengaluru, India" and "Bengaluru", or "bengaluru " in
 * another case. Two places are the same when their first part (before any
 * comma) matches, ignoring case and spacing; the first spelling wins and
 * the order is kept. The web portal has the same rule
 * (`frontend/features/student/jobs/job-locations.ts`).
 */
export function uniqueLocations(job: {
  location: string | null;
  details?: { location?: { additional_locations?: string[] } } | null;
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [job.location, ...(job.details?.location?.additional_locations ?? [])]) {
    const place = (raw ?? '').trim().replace(/\s+/g, ' ');
    const key = place.split(',')[0].trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
}
