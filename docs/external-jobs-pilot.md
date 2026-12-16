# External jobs

External Jobs imports India-relevant vacancies from approved company career sites. Students see them alongside BharatPath listings on the mobile Jobs screen, student web Jobs and public `/jobs`. The **Company site** badge identifies an imported listing. Imported roles send students to the company site. Links in the body of a description prompt the user before opening a website. The Apply button opens the application destination directly. BharatPath counts those outbound clicks by listing, reported portal surface and IST day.

## Boards installed on deploy

Running `alembic upgrade head` applies `0042_external_job_sources` and adds missing
boards. A fresh database has **60 enabled Greenhouse boards, 40 paused Workday
boards and zero listings**. Existing boards keep their settings, including staff
edits and employer match decisions. Matching against approved employers runs
separately in each environment.

For the first listings, wait for the nightly Celery Beat run or choose **Sync all
enabled** on the admin **External jobs** page. Both require a worker listening on
the `ingest` queue. Check **Run history** for results. Before enabling Workday,
verify one real board from the server. The Windows development client received
HTTP 429.

To ship additional boards to UAT and PROD, create a **new numbered migration**
and a **new matching JSON file** under `backend/data/`. Keep previously applied
migrations and their files unchanged. Admin additions apply only to that database.

## Sources

Six providers are read. Five of them publish a public JSON feed and need nothing but the name in the company's career-page URL:

| Provider | Career page | Board name to enter |
|---|---|---|
| Lever | `jobs.lever.co/<name>` (or `jobs.eu.lever.co/<name>`) | `<name>` |
| Ashby | `jobs.ashbyhq.com/<name>` | `<name>` |
| SmartRecruiters | `jobs.smartrecruiters.com/<identifier>` | `<identifier>` |
| Recruitee | `<name>.recruitee.com` | `<name>` |
| Greenhouse | `job-boards.greenhouse.io/<token>` | `<token>` |

**Workday** reads the public career site after checking its robots rules. Enter the exact public Workday host and career site name. If supplied, the India country facet ID is board-specific. Otherwise the importer looks for an India facet in the listing response and falls back to the job's own country and locations. The dry run samples the first result page and shows up to three matching jobs.

**Import career sites** accepts pasted `Company | URL` lines (up to 5,000 per request) and works out the provider from the address. It does not queue reads: new boards are read by the nightly run, by **Sync now**, or by **Sync all enabled**.

**Descriptions.** A job's full text is read with the job (plain text, paragraphs kept, contact details removed) and **shown by default** (2026-12-15; before that every board was off and the page said to read it on the company's site). The **Descriptions** button on a board switches one company off, and a job whose board is off shows the "available on the career site" line instead. A new board is on unless its form's box is unticked. This rests on the open legal decision D1 in `docs/external-jobs.md`: if counsel says a company's text may not be shown, switch that board off. Test source coverage and stability before adding site-specific HTML parsing.

## Every city in India, and nothing outside it

There is no list of allowed cities. A posting is kept when:

1. the provider says its country is India, or
2. its location text says India, names an Indian state or union territory, ends in `, IN`, or carries a six-digit PIN code, or
3. it is a bare city name (`Lucknow`) that some posting has already named together with India. The system learns these as it reads.

A named country other than India always wins: `Lahore, Punjab, Pakistan` is not India. A label that lists several countries (`United States, Portugal, India`) is open in India and is shown as India, and teaches the system no city. Work-mode words and office codes (`Remote - Bangalore`, `Bangalore - DD`, `Pune or Bangalore`) are not part of the city.

The product's own city filter list gives the system a head start on bare names. It is a starting point and never a gate. **Cities** (in Career sites) lists every city the imports recognise, lets staff add one they have not met, and removes one that was learned by mistake. **Run history** shows how many postings each read left out as outside India.

## Companies already on BharatPath, and duplicates

- **A company that is an approved employer here is never read or shown.** A career site matches when its name or its website matches an approved employer's legal name, trade name or website. This is checked when a site is added, every two minutes, and before each nightly run. When a site becomes blocked its imported listings close. When it is released it stays empty until the next read. Where the match is wrong, **Company match** on the row forces `Same company` (hide) or `Different company` (show), and `Automatic` goes back to comparing.
- **One job is shown once.** Two listings from different sources with the same company, title and city, or the same application page and company, are one job. The one added by staff wins, otherwise the one seen first. The other is hidden, and returns if the winner stops showing.

## Managing the listings of one career site

**Listings** on a career-site row opens every listing the board holds, whatever became of it, with a status filter (live, held, hidden, closed, expired, duplicate, deleted, source paused, company on BharatPath), search by title or city, and paging.

- **Add** a listing by hand: a job in India, an https link to the company's own page, and the rest optional. A listing added this way is never touched by a read.
- **Edit** a listing read from the site. It then stays as staff wrote it: the site can still close it, but the nightly read cannot overwrite it.
- **Delete** hides the listing and the nightly read will not bring it back. **Restore** undoes it.
- Every listing is still screened for an age or gender requirement and goes to the review queue when it has one.

The **Descriptions** setting in **Career sites** controls full text for an existing board. The listing detail always shows the available job facts and a link to the original listing. If full text is enabled, it appears after the job facts.

## Only recent listings are shown

A listing older than **three months** is not shown to anyone (2026-12-15): not on
the public board, in the candidate feed, in its count, or by link (404). Its age is
the company's own posting date, or, when a source gives none, the day BharatPath
first read it. Staff still see such a listing in the career site's listings with
the status **Over 3 months old**, and it is not deleted: if the company re-posts
it with a new date it comes back on the next read. BharatPath employers' own jobs
are not subject to this. The limit is `MAX_LISTING_AGE_MONTHS` in
`external_jobs/domain.py`.

## Click analytics

Open **External jobs** in the admin portal to see click totals, the daily trend and the most-clicked listings for the last 7, 30 or 90 days. Filter by student web, student mobile or the public jobs website. Earlier and unlabelled events appear as **Unattributed**. Counts include repeat clicks and are based on the surface reported by the browser or app. They measure outbound Apply activity.

## Operations

In the admin portal, open **External jobs** and choose **Add career site**. **Preview import** checks the source without saving listings. Save creates a paused board. Enable approves it for scheduled and manual sync. Use **Sync now** (or **Sync all enabled**) to import the first snapshot, and check its status in **Run history**. Pausing hides a board's jobs immediately. A successful sync is required to republish them after re-enabling the board.

Beat queues enabled sources daily at 02:30 IST. The production Compose stack runs Beat and the dedicated ingestion worker. A complete successful scan updates and closes postings. A failed scan leaves the previous inventory visible.

For a local UAT database copy, start the ingestion worker and run Beat in external-jobs-only mode so copied application tasks stay idle. Use the same Redis broker for both processes and a persistent schedule file. Run one Beat process per broker. On Windows, add `--pool=solo` to the worker command.

```sh
celery -A app.worker worker -Q ingest --loglevel=info --hostname=ingest@%h
CELERY_BEAT_EXTERNAL_JOBS_ONLY=true celery -A app.worker beat --loglevel=info --schedule=external-jobs-beat
```

The importer only closes missing jobs when all pages of a board scan succeed and the snapshot validates. Timeouts, blocked sources, duplicate IDs and incomplete pagination leave the last verified inventory available. The moderation queue holds listings flagged for a possible age or gender restriction. Reviewing the original source is part of deciding whether to publish it.

External listings have a separate identity, schema and API. They do not create BharatPath applications or enter eligibility scoring, recommendations, employer job management or college placement reports. The schema supports multiple locations, employment type, department, source dates, qualifications, skills, compensation and an optional experience range. Only supported provider fields are populated. Relative posting dates remain provider text and unknown compensation is displayed as undisclosed.

Set the frontend's `PUBLIC_JOBS_API_URL` to the intended backend's `/api/v1` base. The admin portal reads its usual `NEXT_PUBLIC_API_URL`, and the mobile public feed uses the app's `EXPO_PUBLIC_API_BASE_URL`. Point all three at the same environment when verifying a release.
