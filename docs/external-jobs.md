# External jobs — company career pages on the BharatPath board

See [External Jobs pilot operations](external-jobs-pilot.md) for the local pilot's adapters, sync and analytics.

**Status:** design, not built (2026-12-02). Nothing in this document exists
in code yet. §13 lists the decisions that are the client's before Phase 1
ships; §12 is the build order.

**One line:** every night a Celery task reads the public job listings of
100–500 named companies from their own career sites, cleans them, and keeps
them in a table of their own. Candidates see them in a separate, clearly
labelled section and apply **on the company's site**, through a link.

---

## 1. What this is, and what it is not

| It is | It is not |
|---|---|
| Jobs read from a company's **own** career site or the hiring system (ATS) that site runs on | Jobs copied from LinkedIn, Naukri, Indeed, Glassdoor or any other job board. Their terms forbid it, they block it, and it would make us a reseller of a competitor's data |
| A listing with an **"Apply on {company}'s site"** link | A BharatPath job. No apply button, no application row, no pipeline, no threshold, no eligibility, no employer dashboard |
| A table of its own, `external_jobs` | Rows in `jobs`. That table needs a tenant, approved KYB, a stated salary and applications filed with us (§1.1) |
| Polite: our own user agent, `robots.txt` respected, one request at a time per host, a same-day opt-out | Proxies, rotating fingerprints, headless browsers by default, or anything built to get past blocking |

### 1.1 Why not reuse `jobs`

`backend/app/modules/jobs/models.py` is a job **an employer on BharatPath
posted**, and the database holds it to that:

- `tenant_id` is NOT NULL and under RLS. A scraped job has no tenant. A fake
  "external" tenant would be a tenant id nobody holds a membership in, which
  every tenancy rule in CLAUDE.md is written against.
- The publish trigger refuses PUBLISHED without approved KYB (invariant 8). A
  scraped employer never went through KYB. Getting round the trigger is the
  thing the trigger exists to stop.
- `salary_min_minor` / `salary_max_minor` are NOT NULL (PRD 5.2). Most career
  pages state no salary. We would have to invent one.
- `applications (job_id, tenant_id)` points here, so every scraped row would
  be something the apply route, the stage machine, the expiry sweep, the
  dashboard and the shortlist all have to learn to refuse.

A separate table keeps every one of those rules exactly as it is.

---

## 2. Where the listings come from

Most large employers do not host their own job lists. Their careers page is a
front end to one of a dozen hiring systems, and those systems serve the
listings as JSON to the page itself. We read what the page reads. **One
adapter per system, not one per company.**

| Tier | System | What we call | Notes |
|---|---|---|---|
| A | Greenhouse | `GET boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true` | Documented public API, description included |
| A | Lever | `GET api.lever.co/v0/postings/{slug}?mode=json` | Documented public API |
| A | Ashby | `GET api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true` | Documented public API, salary often present |
| A | SmartRecruiters | `GET api.smartrecruiters.com/v1/companies/{id}/postings` + one detail call | Documented public API |
| A | Workable, Recruitee | Their public widget / careers JSON | Small companies mostly |
| B | **Workday** | `POST {host}/wday/cxs/{tenant}/{site}/jobs` (list, 20 a page, location facets) + `GET …{externalPath}` (detail) | **Probably the biggest single share of the target list**: Indian large caps and MNCs. Undocumented, but stable and the same for every tenant. Built first. Full detail in §2.1 |
| B | SAP SuccessFactors, Oracle Recruiting Cloud, iCIMS, Darwinbox, Zoho Recruit, Keka | The JSON the career page calls | Undocumented: each adapter pins the request it makes and a fixture of the answer (§10) |
| C | Any other site | `sitemap.xml` → job URLs → the page's `<script type="application/ld+json">` `JobPosting` | Companies publish this so Google for Jobs lists them, so it is usually complete: title, description, location, date, salary, `validThrough`, `employmentType` |
| D | A site that only draws its jobs in the browser | Headless Playwright | **Not in Phase 1.** Separate image, separate queue, added per company only when A–C all fail |

### 2.1 Workday — the adapter that matters most

For a list of India's top 100–500 employers, Workday is likely the largest
single share: banks, IT services, consulting, pharma, FMCG and most
multinationals with Indian offices. Greenhouse, Lever and Ashby are mostly
startups and product companies, so they matter less to this list. **Workday is
therefore the first adapter built and the first one tested** (§12), not one
added later.

**Finding a company's site.** Every Workday careers site has a URL of the
form `https://{tenant}.{wdN}.myworkdayjobs.com/{locale?}/{site}`, where
`wdN` is `wd1`, `wd3`, `wd5`, `wd12`, `wd103` and so on (the company's data
centre). The registry stores all three parts:

```json
{"host": "acme.wd3.myworkdayjobs.com", "tenant": "acme", "site": "AcmeCareers",
 "country_facet": "c4f78be1a8f14da0ab49ce1162348a5e"}
```

A company can run several sites (campus, experienced, a subsidiary); each
is its own source row.

**Listing.** `POST https://{host}/wday/cxs/{tenant}/{site}/jobs`, JSON body:

```json
{"appliedFacets": {"locationCountry": ["<India facet id>"]},
 "limit": 20, "offset": 0, "searchText": ""}
```

- `limit` is at most 20, so a company with 600 Indian openings is 30
  requests. The India filter goes **in the request**, never applied after
  reading a global list: an MNC's global list is often 5,000+ jobs.
- The facet id for India differs per tenant. The first call with an empty
  `appliedFacets` returns `facets`, and the adapter finds the one whose
  `descriptor` is "India" under `locationCountry` (or `Location_Country`,
  depending on the tenant's set-up). It is cached in `config` and refreshed
  if a call ever answers 400 for it.
- The answer has `total` and `jobPostings[]`, each with `title`,
  `externalPath`, `locationsText`, `postedOn` and `bulletFields` (the
  requisition id is usually the first entry).
- Paging ends when `offset ≥ total`, or at `max_postings`. Reaching
  `max_postings` makes the run `PARTIAL`, which closes nothing (§5.4).

**Detail.** `GET https://{host}/wday/cxs/{tenant}/{site}{externalPath}`
returns `jobPostingInfo`: `jobDescription` (HTML), `location`,
`additionalLocations`, `timeType` (full or part time), `startDate`,
`jobReqId`, `externalUrl` (the apply link, on the company's own Workday
host), and sometimes `remoteType`. Only new requisitions and those whose
list row changed are fetched (§5, step 4).

**What Workday does not give us, and how each is handled:**

| Gap | Handling |
|---|---|
| `postedOn` is relative text ("Posted Today", "Posted 30+ Days Ago") | Converted to a date at the time of the run. "30+" becomes "at least 30 days" and is stored as such; `first_seen_at` is the honest date for anything older |
| Salary is rarely shown | Null, displayed as "not disclosed" (§6.4) |
| Experience is in the prose only | Not guessed (§6.1). Left null until model-assisted extraction is decided (§11) |
| Some tenants put a Cloudflare challenge or a `robots.txt` disallow on `/wday/cxs/` | The source is `SKIPPED_ROBOTS` or fails and is switched off after three nights. **We do not work round either.** The company's JSON-LD pages (tier C) are the fallback where they exist |
| Many companies share one host (`wd3.myworkdayjobs.com`) | The per-host throttle (§5.3) is keyed on the **tenant's** host, and `fan_out` spreads Workday sources across the two-hour window so the shared data centre sees a trickle |

**Request budget.** About 150 Workday companies with roughly 200 Indian
openings each comes to about 1,500 list calls on the first night plus one
detail call per job. After that it is the same 1,500 list calls plus details
for roughly 3–5% new or changed jobs. At 1.5 s per host, spread over two
hours, that fits the window.

**Tests.** Saved list, facets and detail answers from at least three
tenants on different data centres, including one with
`Location_Country` facets, one with a `PARTIAL` run, and one returning 400
for a stale facet id.

The first 500 sources are found by a one-off script
(`scripts/discover_external_sources.py`): open each company's careers URL,
follow redirects, and name the system from the final host and the scripts the
page loads. Its output is a CSV a person reviews before it is loaded as rows.

---

## 3. Where it lives

A new module, `app/modules/external_jobs`, in the usual shape:

```
app/modules/external_jobs/
  __init__.py         get_extra_routers(): candidate, public, admin surfaces
  models.py           ExternalSource, ExternalJob, ExternalJobRun, ExternalJobClicks
  domain.py           pure: normalise, salary → paise, content hash, the
                      age/gender wording filter, the HTML allow-list,
                      close-on-missing rule. No I/O, no clock.
  adapters/
    base.py           Protocol: list_postings(source, http) -> Iterator[RawListing]
                                fetch_detail(source, listing, http) -> RawPosting
    greenhouse.py lever.py ashby.py smartrecruiters.py workable.py
    workday.py successfactors.py oracle.py darwinbox.py jsonld.py
    http.py           one httpx.Client: our user agent, timeouts, robots.txt
                      cache, per-host throttle (Redis), retry with backoff
  repository.py       upsert by (source_id, external_id), close missing, purge
  service.py          ingest_source(), list_for_candidate(), public_summaries(),
                      record_click(), admin source CRUD and run history
  router.py           /candidate/external-jobs, /public/external-jobs
  admin_router.py     /admin/external-sources (mounted by admin, like the others)
  schemas.py
app/tasks/external_jobs.py   fan_out, ingest_source, expire, purge
```

`httpx` is already a backend dependency. The only new one is **`nh3`** (HTML
sanitiser, Rust, no system packages). No pandas, no `curl_cffi`, no browser.

### 3.1 Import rules (`.importlinter`)

New contracts, so the design holds after the people who wrote it move on:

- `external_jobs` **never imports** `scoring`, `resume`, `candidate`,
  `applications`, `discovery`, `integrity`, `college` or `analytics`. It knows
  nothing about any person.
- `jobs` and `applications` **never import** `external_jobs`. A scraped
  listing must not be reachable from the apply path, even by accident.
- `assistant` does not import it in Phase 1 (§7.4).

---

## 4. Data model

Migration `0035_external_jobs` creates the four tables only when missing,
and the baseline's `_create_from_metadata` list names them
(`test_schema_guards.py` requires both — CLAUDE.md, _Conventions_).

### 4.1 `external_sources` — the registry (one row per company)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `company_name` | text NOT NULL | What candidates see |
| `slug` | text UNIQUE | Our handle, `tata-consultancy-services` |
| `ats_type` | text NOT NULL | CHECK in `domain.ATS_TYPES` (generated, like the payment CHECKs) |
| `config` | jsonb NOT NULL | Adapter-specific: Greenhouse `{"board": "…"}`, Workday `{"host", "tenant", "site", "country_facet"}`, JSON-LD `{"sitemap": "…", "url_pattern": "…"}`. Validated by the adapter's own Pydantic model on save |
| `careers_url` | text NOT NULL | Shown as "Source" on every listing |
| `logo_key` | text NULL | Our copy in the profile-images bucket (§7.5), never a hotlink |
| `industry`, `hq_city` | text NULL | For filters |
| `enabled` | bool NOT NULL default false | Staff switch it on after a first dry run |
| `opted_out_at` | timestamptz NULL | Set when the company asks us to stop. A latch: an opted-out source cannot be re-enabled without clearing it on purpose, audited |
| `linked_tenant_id` | uuid NULL FK `tenants` | The same company as a BharatPath employer (§7.6) |
| `max_postings` | int NOT NULL default 300 | Cap per run, so one 5,000-job company cannot eat the night |
| `consecutive_failures` | int NOT NULL default 0 | Three in a row → `enabled = false` and a console alert |
| `last_success_at`, `last_run_at` | timestamptz NULL | |
| `created_at`, `updated_at` | timestamptz | `Timestamps` mixin |

### 4.2 `external_jobs` — the listings

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | What our URLs use; the source's id is never in a URL |
| `source_id` | uuid FK NOT NULL | |
| `external_id` | text NOT NULL | The system's own requisition id |
| `title` | text NOT NULL | ≤ 255 |
| `description_html` | text NOT NULL | Sanitised to the allow-list (§6.2). The only HTML we ever serve |
| `description_text` | text NOT NULL | Plain text, for search and matching |
| `location`, `city`, `state` | text NULL | Normalised against the city list the filter catalogue already uses |
| `work_mode` | text NULL | `ONSITE` / `HYBRID` / `REMOTE`, same vocabulary as `jobs.work_mode` |
| `job_type` | text NULL | `jobs.details.JobType` values (`FULL_TIME`, `INTERNSHIP`, …) |
| `experience_min_months`, `experience_max_months` | int NULL | Only when the posting states it |
| `salary_min_minor`, `salary_max_minor` | bigint NULL | **Paise. Null unless the posting states it in INR.** Never estimated. CHECK max ≥ min |
| `salary_period` | text NULL | `jobs.details.SalaryPeriod` values |
| `skills` | jsonb NOT NULL default `[]` | Keys from the search-filter catalogue (§6.4) |
| `apply_url` | text NOT NULL | https only, on the source's own host or its ATS host (§6.5) |
| `posted_at` | date NULL | As the source says |
| `valid_through` | date NULL | From JSON-LD when present |
| `first_seen_at`, `last_seen_at` | timestamptz NOT NULL | Ours |
| `status` | text NOT NULL | `OPEN` / `CLOSED` / `HIDDEN` |
| `hidden_reason` | text NULL | `age_or_gender_wording`, `vocabulary`, `staff`, `opted_out`. CHECK: set iff HIDDEN |
| `content_hash` | text NOT NULL | sha256 of the normalised fields; unchanged hash = no write |
| `parser_version` | text NOT NULL | `{adapter}-{n}`. Changing an adapter's output bumps it |
| | | `UNIQUE (source_id, external_id)`; partial index `(status, posted_at DESC, id) WHERE status = 'OPEN'`; trigram index on `title`; GIN on `skills` |

### 4.3 `external_job_runs` — one row per source per night

`source_id`, `started_at`, `finished_at`, `outcome` (`OK` / `PARTIAL` /
`FAILED` / `SKIPPED_ROBOTS`), `listed`, `new`, `changed`, `closed`,
`hidden`, `requests`, `error` (text, no response bodies). This is what the
console's source health page reads. Kept 90 days.

### 4.4 `external_job_clicks` — outbound applies, counted

One network address counts once per job per day (2026-12-24), so read it as
"at least this many". `(external_job_id, day)` PK, `clicks` int. **No user id.** Enough to tell a
company "we sent you 340 applicants in November" and nothing that names a
candidate, so the table is not personal data and needs no erasure path.

### 4.5 Grants and RLS

None of the four tables holds a person, so none is under RLS — like
`search_filter_options`. The app role gets SELECT on all four, and
INSERT/UPDATE on everything except `external_sources`'s `opted_out_at`,
which only `external_jobs.service.opt_out` changes (audited). **No DELETE
grant**: the purge (§5.4) is a SECURITY DEFINER function, the same pattern as
`purge_streak_activity_days`.

### 4.6 The deletion policy

`privacy/domain.py` gains four `NOT_PERSONAL` entries, each with its reason.
`tests/invariants/test_erasure_plan.py` reads the live database and fails the
build until they are there — which is the point.

---

## 5. The nightly pipeline

```
                  Beat (exactly one)                       queue "ingest"
                  ──────────────────                       ───────────────
02:30 IST  external_jobs.fan_out  ──►  ingest_source(id) × N, staggered by countdown
                                          │
                                          │ 1. robots.txt allows the path?   no → SKIPPED_ROBOTS
                                          │ 2. list_postings()  (paged, India facet, ≤ max_postings)
                                          │ 3. diff against stored (external_id, content_hash)
                                          │ 4. fetch_detail()  only for new ids, and changed ones
                                          │    where the list cannot tell us the hash
                                          │ 5. domain.normalise → domain.screen (§6)
                                          │ 6. upsert in one transaction per source
                                          │ 7. if the list was read to the end: close what is missing
                                          │ 8. write the external_job_runs row
                                          ▼
06:00 IST  external_jobs.expire     close OPEN rows past valid_through, or unseen for
                                    `close_after_missed_runs` successful runs
Sun 04:00  external_jobs.purge      delete CLOSED rows closed > 30 days ago, runs > 90 days
```

### 5.1 Scheduling

Three entries in `app/tasks/schedule.py`, each taking no arguments (the rule
`test_beat_schedule.py` holds). `app.tasks.external_jobs` goes in
`routing.TASK_MODULES`, or the worker never registers the tasks and beat's
messages are discarded in silence (CLAUDE.md, _Periodic work_).

`fan_out` enqueues one `ingest_source(source_id)` per enabled,
non-opted-out source, ordered by `last_success_at` (oldest first), with a
`countdown` spreading them over two hours so Workday's shared hosts see a
trickle rather than a wave.

### 5.2 A queue of its own

`worker.py` routes `external_jobs.*` to the `ingest` queue, and
`deploy/docker-compose.prod.yml` gains one service:

```yaml
  worker-ingest:
    <<: *app
    command: ["celery", "-A", "app.worker", "worker", "-Q", "ingest",
              "--loglevel=info", "--concurrency=2", "--max-tasks-per-child=50"]
    mem_limit: 512m
```

The existing `worker` keeps the default queue. **A slow career site can then
never delay the outbox relay**, which is what settles payments and parses
CVs. `dev_all.sh` starts it locally with `-Q celery,ingest` on one process.

### 5.3 Being a good guest

- **User agent:** `BharatPathBot/1.0 (+https://bharatpath.in/bot)`. The page
  says who we are, what we read and how to opt out (§13).
- **`robots.txt`** fetched once per host per run (Redis, 24h). A disallowed
  path is skipped and recorded, never worked round.
- **Per-host throttle:** a Redis lock `SET external:host:{host} NX PX
  {interval}` before every request; default one request per 1.5 s per host,
  whatever the number of workers.
- **Timeouts** 10 s connect / 30 s read. Retries: 3, exponential with jitter,
  on 429/5xx/timeouts only. A 429 honours `Retry-After` and ends the
  source's run as `PARTIAL` rather than waiting minutes in a worker slot.
- **Conditional requests** (`If-None-Match` / `If-Modified-Since`) where the
  system supports them; an unchanged list costs one cheap request.
- **Three failed nights in a row switch the source off** and raise it on the
  console. Nothing hammers a site that has changed or does not want us.

### 5.4 Closing listings — the part most likely to be got wrong

A listing is closed when it is **missing from a list that was read to the
end**. A run that stopped early — a 429, a timeout on page 7, the
`max_postings` cap — is `PARTIAL` and **closes nothing**. Otherwise one bad
night empties a company's jobs from the board and the next night puts them
all back as "new".

`expire` additionally closes a listing that has missed
`close_after_missed_runs` successful runs (default 2) or is past
`valid_through`. A closed listing that reappears is reopened, same row, same
id, so a saved link keeps working.

### 5.5 Configuration is rows

One `config_values` key, `external_jobs.ingest`, read strictly (a bad row is
a 500, never a silent default), seeded as version 1 by
`scripts/seed_config.py` from the module's own default object:

```json
{
  "request_interval_ms": 1500,
  "max_requests_per_source": 400,
  "close_after_missed_runs": 2,
  "closed_retention_days": 30,
  "listing_max_age_days": 60,
  "fan_out_window_minutes": 120
}
```

`tests/unit/test_config_seed.py` runs the seeded document through the real
reader, as for the other eight keys.

---

## 6. Cleaning — in `domain.py`, pure and tested

Everything a candidate reads from a third party passes through these, in
this order, before it is stored.

### 6.1 Normalise

Title trimmed and de-shouted; city matched against the filter catalogue's
cities (unmatched stays as written); `work_mode` and `job_type` mapped from
each system's words to ours; dates parsed; experience read only from fields
that state it (Workday `timeType`, JSON-LD `experienceRequirements`), never
guessed from prose.

### 6.2 Sanitise

`nh3` with an allow-list: `p br ul ol li strong em b i h3 h4`. No links, no
images, no attributes, no styles. Links inside a description are kept as
their text. `description_text` is derived from the sanitised HTML. The web
and mobile apps render `description_html` and nothing else; it is the only
third-party HTML we serve.

### 6.3 Screen — what hides a listing

| Rule | Why | Outcome |
|---|---|---|
| The text sets an age limit or a gender preference for applicants ("age below 30", "male candidates only", "female only", an age band) | Invariant 5 and C3. Showing it is age-gating on our board whoever wrote it | `HIDDEN`, `age_or_gender_wording` |
| `check_vocabulary.py`'s terms appear (invariant 6) | A bank's careers page legitimately advertises roles in its lending business; the words still may not reach our screens | `HIDDEN`, `vocabulary` |
| Contact details in the text | Personal data of a recruiter we did not collect | **Removed**, listing kept |

The age/gender rule is **built to hide rather than miss**, the opposite of
the integrity detector: a wrongly hidden listing costs one job a candidate
could still find on the company's site; a wrongly shown one is the exact
thing invariant 5 forbids. Every hidden listing appears on the console with
its reason and the matched phrase, and staff may restore it (`hidden_reason
= staff` is the only one a person can clear). The patterns live in
`domain.AGE_GENDER_PATTERNS`, with a test of phrases that must and must not
match ("5+ years" is not an age).

### 6.4 Salary and skills

Salary is stored only when the posting states it, in INR, as paise (Ashby,
JSON-LD `baseSalary`, Workday's pay field where shown). Lakh notation ("12 –
18 LPA") is parsed by one function with its own tests. A non-INR figure is
not converted: the salary is left null and the posting says "not disclosed".

Skills are matched against the search-filter catalogue's labels and aliases
(`discovery` owns that table, so `external_jobs` reads it through a
`discovery.service` function, never the repository). Unmatched words are not
stored as skills. **No model call** in Phase 1; §11 prices one if matching
needs it later.

### 6.5 The apply link

`apply_url` must be https and on the source's careers host or its ATS host
(the adapter knows which). Anything else — a URL shortener, a third-party
form, a `mailto:` — is dropped and the listing falls back to the source's
`careers_url`. Candidates leave BharatPath only for the company they think
they are applying to.

---

## 7. Where candidates see them

### 7.1 Candidate API

| Route | Notes |
|---|---|
| `GET /candidate/external-jobs` | `q`, `city`, `work_mode`, `job_type`, `skill`, `company`, cursor paging on `(posted_at, id)`. `OPEN` only. Ranked by `jobs.domain.match` against the candidate's career-profile terms, reached through the `candidate` module the way the recommended-jobs sections are (`candidate → jobs.domain`), never `external_jobs → candidate` |
| `GET /candidate/external-jobs/{id}` | Full listing |
| `POST /candidate/external-jobs/{id}/apply-click` | Counts the click (§4.4) and returns `{apply_url}`. The client opens it; no server redirect, so the mobile app can use its in-app browser |

Schemas carry the listing and `company` (`name`, `logo_url`, `careers_url`,
`industry`). **No score, no eligibility, no threshold, no match number** —
the test that walks candidate schemas for score-like fields walks these too.

### 7.2 Separate from BharatPath jobs, by design

External listings are a **second section or tab** ("From company career
sites") on the board, the home screen and the website's `/jobs` — never
mixed into the BharatPath board's results. The reasons are rules, not taste:

- The board's ordering is eligibility first (client, 2026-11-30). An external
  listing has no eligibility; mixing it in means inventing a rank for it.
- A BharatPath job's card has an Apply button that files an application. An
  external card must look different enough that nobody expects that.

Each card: logo, company, title, city, posted date, "Source: {company}
careers", and **"Apply on {company}'s site ↗"** with "You will leave
BharatPath" beneath it.

### 7.3 Public website

`GET /public/external-jobs` beside `/public/jobs` (`docs/public-job-listings.md`):
anonymous, cursor-paged, listing fields only. The marketing `/jobs` page
shows it as its own section. Whether anonymous visitors get the apply link,
or must sign up first, is a client decision (§13, D3).

### 7.4 The assistant and recommendations — not in Phase 1

The assistant lists ELIGIBLE jobs only, above `min_relevance` (CLAUDE.md,
_The job-search assistant_). External listings have no eligibility, so they
are left out until the client decides how the assistant should present them.
The two recommended-jobs sections stay BharatPath-only for the same reason.

### 7.5 Logos

Staff upload each company's logo on the console; it is stored in the
profile-images bucket under `external/{source_id}` and served with a
presigned link, like `organisation_logos`. No hotlinking a third party's
image, and no logo is fetched automatically. A source with none shows a
monogram. Whether we may show a company's logo at all is §13, D5.

### 7.6 A company that is also a BharatPath employer

`external_sources.linked_tenant_id` names the tenant. While that tenant has
any PUBLISHED job, the source's external listings are hidden from the
candidate list (not deleted). A candidate then applies through BharatPath
where the employer is with us, and the employer's own listings are never
competing with copies of themselves.

---

## 8. The admin console

Permission `external_jobs.manage` (`app/core/staff_permissions.py`, since the
2026-12-15 merge with `uat`'s staff roles; before that, a `PLATFORM_ADMIN` check).
SUPER_ADMIN and OPERATIONS_ADMIN hold it by default; a custom or edited role gets
it from the role editor. The government directory is its own permission,
`government_sources.manage`. Each route goes in `ROUTE_PERMISSION` in
`tests/invariants/test_admin_console.py`.

| Route | What |
|---|---|
| `GET /admin/external-sources` | List with health: last success, last outcome, open/hidden counts, failures. Sort and `q` per `app/core/listing.py` |
| `POST /admin/external-sources` | Add one; `enabled = false` until a dry run passes |
| `POST /admin/external-sources/{id}/dry-run` | Runs the adapter, stores nothing, returns the first 10 normalised listings and what screening would hide |
| `PATCH /admin/external-sources/{id}` | Config, cap, enable/disable, link a tenant |
| `POST /admin/external-sources/{id}/opt-out` | The company asked us to stop: disables, hides every listing (`opted_out`), records when. Audited |
| `POST /admin/external-sources/{id}/run` | Enqueue one ingest now |
| `GET /admin/external-sources/{id}/runs` | Run history |
| `GET /admin/external-jobs/hidden` | Hidden listings with reason and matched phrase; `POST …/{id}/restore` for `staff`-hidden only |
| `POST /admin/external-sources/import` | CSV from the discovery script, preview then commit (the roster import's pattern) |

Every write is an `audit_events` row. The console dashboard gains a section
"Career-site sources failing" gated by the same capability through
`domain.dashboard_sections`.

---

## 9. Frontends

| Surface | Change |
|---|---|
| Web candidate portal | Board: a tab "Company career sites"; job page for an external listing (description, company block, apply-out button) |
| Mobile | Jobs screen: a segmented control "BharatPath / Company sites"; external job screen opening `apply_url` in the in-app browser after the click call |
| Marketing site | `/jobs`: a second section from `/public/external-jobs` |
| Admin console | Sources list, source detail with run history and dry run, hidden listings queue |

`python scripts/check_api_guide.py --write` after the routes land, and a new
guide `docs/backend-guide/20-external-jobs-apis.md`.

---

## 10. Tests

| Kind | What |
|---|---|
| Adapter fixtures | `tests/fixtures/external_jobs/{adapter}/*.json` — a real saved list and detail answer per system. Each adapter test asserts the normalised output. A system changing its format fails here, not by quietly emptying the board |
| Domain unit | Salary and LPA parsing; the age/gender patterns (must-match and must-not-match lists); the sanitiser's allow-list; the content hash; the apply-URL host rule; close-on-missing (`PARTIAL` closes nothing) |
| Integration | Upsert idempotency (a second run writes nothing); reopen keeps the id; opt-out hides everything; linked-tenant suppression; the candidate list never returns HIDDEN or CLOSED; click counting |
| Invariant | No score-like field in any `external_jobs` schema; the erasure plan names the four tables; import contracts (§3.1); beat schedule names resolve to registered tasks; config seed round-trips; console route capabilities |
| Live smoke, not CI | `scripts/smoke_external_source.py --source <slug>`: one real run with `--dry-run` default, for checking an adapter against the live site |

Tests never make network calls. The adapters take an `httpx.Client`, and
tests pass one built on `httpx.MockTransport` serving the fixtures.

---

## 11. Cost

| Item | Monthly |
|---|---|
| Compute | **₹0 extra.** The `worker-ingest` container on the existing EC2 host, 512 MB, busy ~1 hour a night |
| Requests | ~500 list calls + a few hundred detail calls a night after the first; the first night is the large one (≤ 500 × 300 details, spread over two hours) |
| Storage | ~30k open listings × ~6 KB ≈ 200 MB in RDS, held there by the 30-day purge |
| Proxies, browsers, scraping services | None |
| Optional later: model-assisted skill/experience extraction on **new** listings only (~1–3k a day, gpt-4o-mini class) | Roughly ₹300–800 |

---

## 12. Build order

| Phase | What | Done when |
|---|---|---|
| **0 — decisions** | §13 answered; the bot page and opt-out address live | Written in `answers-log.md` |
| **1 — core** (≈ 5 days) | Module skeleton, migration 0035 + baseline, privacy entries, import contracts, config seed; adapters **Workday first** (§2.1), then JSON-LD, Greenhouse, Lever; the four tasks, `ingest` queue, compose service; screening and sanitising | 50 real sources ingest nightly on UAT, at least 25 of them Workday; CI green |
| **2 — surfaces** (≈ 3 days) | Candidate and public routes; web, mobile and marketing sections; click counting | Candidates on UAT see and use the section |
| **3 — console** (≈ 2 days) | Sources, dry run, import, run history, hidden queue, opt-out, dashboard section | Staff add a company without a deploy |
| **4 — coverage** (≈ 3 days) | Ashby, SmartRecruiters, SuccessFactors, Oracle, Darwinbox adapters; discovery script; load the 500 | ≥ 85% of the list ingesting |
| 5 — only if needed | Playwright for the remainder, separate image and queue | Decided per company |

Then production: `terraform workspace show`, deploy to UAT first, read the
first night's `external_job_runs`, then `ship.sh` to the production host.

---

## 13. Decisions that are the client's

| # | Decision | Our recommendation |
|---|---|---|
| D1 | **Legal sign-off** on reading company career sites and showing full descriptions with attribution and an apply-out link | Get counsel's one-paragraph opinion before Phase 1 ships to production. This is the Google for Jobs model, but it is still a decision |
| D2 | **Paywall**: are external listings behind the subscription like the board, or free? | Free to browse. They cost us nothing to serve and bring people in; BharatPath jobs stay the paid value |
| D3 | Anonymous website visitors: apply link shown, or sign-up first? | Sign-up first (the click is how we prove value to companies) |
| D4 | The company list: which 100–500, and who maintains it | Client names the first 100; we discover the systems |
| D5 | **Company logos**: show them? | Only uploaded by staff, and only for companies that have not objected; monogram otherwise |
| D6 | Assistant and recommendations: include external listings? | Not in Phase 1 (§7.4) |
| D7 | The bot page and an opt-out address (`jobs-optout@…`) | Needed before the first production run |

---

## 14. What CLAUDE.md gains when this is built

A section _External jobs — company career sites_ holding: never in `jobs`;
the apply path never imports this module; nothing names a person (four
NOT_PERSONAL tables, clicks without a user); `PARTIAL` closes nothing; the
age/gender screen hides rather than misses and only `staff`-hidden rows are
restorable; `robots.txt` and the opt-out latch are not to be worked round;
the `ingest` queue keeps the relay free; adapters are tested against saved
fixtures and never the network.
