# Public website job listings

The homepage and `/jobs` now load published job summaries rather than `EXAMPLE_JOBS`.

- UAT endpoint: `GET https://bharatpath-uat.duckdns.org/api/v1/public/jobs`.
- Pagination: `limit` (1–100) and opaque `cursor`; responses contain `items` and `next_cursor`.
- The website reads through `/api/public/jobs`, a same-origin Next.js route. It forwards no cookies or bearer credentials. `PUBLIC_JOBS_API_URL` selects the upstream API and defaults to UAT, as requested. Set it explicitly for other deployments.
- Published jobs must have public visibility, an active employer tenant, and approved KYB. Private, invite-only, draft, paused, closed, and suspended-employer listings are excluded.
- Migration `0028_public_job_summaries` adds a narrow security-definer projection, executable only by the application database role. Existing table RLS and authenticated candidate/application routes are unchanged.
- Summaries contain listing fields only. Undisclosed salaries are null. No tenant IDs, scoring thresholds, screening answers, hiring-manager contacts, application links, or candidate-specific state are returned.
- Applications open the existing candidate job route and retain its sign-in and subscription gates. The candidate portal backend configuration must target the same environment as the listings for those job IDs to resolve.
- Loading, empty, network-error, and retry states never fall back to fabricated vacancies.

## Validation and UAT rollout

`tests/integration/test_public_jobs.py` covers anonymous reads, visibility and status exclusions, suspended employers, withheld salaries, cursor paging, and invalid cursors.

Deployed to UAT on 2026-11-24. Migration advanced from `0027_insights_privacy` to `0028_public_job_summaries`. The previous image is retained as `bharatpath-backend:before-public-jobs-20261124`; prior job-module sources are backed up at `/opt/bharatpath/public-jobs-backup-20261124.tar.gz`. Production was not changed.
