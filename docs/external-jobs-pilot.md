# External jobs

External Jobs imports India-relevant vacancies from approved company career sites. Students see them alongside BharatPath listings on the mobile Jobs screen, student web Jobs and public `/jobs`. The **Company site** badge identifies an imported listing. Imported roles send students to the company site. Links in the body of a description prompt the user before opening a website. The Apply button opens the application destination directly. BharatPath counts those outbound clicks by listing, reported portal surface and IST day.

## Pilot sources

- **Greenhouse** uses the public Job Board API. Enter the board token from the company's job board URL.
- **Workday** reads the public career site after checking its robots rules. Enter the exact public Workday host and career site name. If supplied, the India country facet ID is board-specific. Otherwise the importer looks for an India facet in the listing response and uses India in the job locations as a fallback. The dry run samples the first Workday result page and shows up to three matching jobs.

Start with boards where access and display permissions are confirmed. Select full description publication only when it is permitted. Future adapters can cover Lever, Ashby, SmartRecruiters and sites that expose permitted structured job data. Test source coverage and stability before adding site-specific HTML parsing.

The **Descriptions** setting in **Career sites** controls full text for an existing board. The listing detail always shows the available job facts and a link to the original listing. If full text is enabled, it appears after the job facts.

## Click analytics

Open **External jobs** in the admin portal to see click totals, the daily trend and the most-clicked listings for the last 7, 30 or 90 days. Filter by student web, student mobile or the public jobs website. Earlier and unlabelled events appear as **Unattributed**. Counts include repeat clicks and are based on the surface reported by the browser or app. They measure outbound Apply activity.

## Operations

In the admin portal, open **External jobs** and choose **Add career site**. **Preview import** checks the source without saving listings. Save creates a paused board. Enable approves it for scheduled and manual sync. Use **Sync now** to import the first snapshot, and check its status in **Run history**. Pausing hides a board's jobs immediately. A successful sync is required to republish them after re-enabling the board.

Beat queues enabled sources daily at 02:30 IST. The production Compose stack runs Beat and the dedicated ingestion worker. A complete successful scan updates and closes postings. A failed scan leaves the previous inventory visible.

For a local UAT database copy, start the ingestion worker and run Beat in external-jobs-only mode so copied application tasks stay idle. Use the same Redis broker for both processes and a persistent schedule file. Run one Beat process per broker. On Windows, add `--pool=solo` to the worker command.

```sh
celery -A app.worker worker -Q ingest --loglevel=info --hostname=ingest@%h
CELERY_BEAT_EXTERNAL_JOBS_ONLY=true celery -A app.worker beat --loglevel=info --schedule=external-jobs-beat
```

The importer only closes missing jobs when all pages of a board scan succeed and the snapshot validates. Timeouts, blocked sources, duplicate IDs and incomplete pagination leave the last verified inventory available. A fresh database has no imported listings until at least one career board is added, enabled and synced. The moderation queue holds listings flagged for a possible age or gender restriction. Reviewing the original source is part of deciding whether to publish it.

External listings have a separate identity, schema and API. They do not create BharatPath applications or enter eligibility scoring, recommendations, employer job management or college placement reports. The schema supports multiple locations, employment type, department, source dates, qualifications, skills, compensation and an optional experience range. Only supported provider fields are populated. Relative posting dates remain provider text and unknown compensation is displayed as undisclosed.

Set the frontend's `PUBLIC_JOBS_API_URL` to the intended backend's `/api/v1` base. The admin portal reads its usual `NEXT_PUBLIC_API_URL`, and the mobile public feed uses the app's `EXPO_PUBLIC_API_BASE_URL`. Point all three at the same environment when verifying a release.
