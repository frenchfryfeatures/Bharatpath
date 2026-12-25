import { backendBaseUrl } from "@/lib/auth/backend-auth";

/**
 * Where the public job pages read their listings: the site's own API, unless
 * the server's PUBLIC_JOBS_API_URL names another. It used to fall back to the
 * test server, so a deployment that forgot the setting showed test jobs.
 */
export function publicJobsApi(): string {
  return (process.env.PUBLIC_JOBS_API_URL || backendBaseUrl()).replace(/\/$/, "");
}
