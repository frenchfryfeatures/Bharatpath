# 05 — Jobs, Discovery & Reveal: input/output reference

Two things employers do that are easy to confuse but are completely separate
features in this codebase: **posting a job** (`jobs`) and **searching the
candidate database directly** (`discovery` + the reveal). A candidate can be
found either way — by applying to a job, or by an employer searching and
opening their profile — and this doc covers both paths, plus the candidate's
own job board.

Read [04-resume-and-scoring-apis.md](04-resume-and-scoring-apis.md) first —
the score computed there is exactly what determines a candidate's `band`
everywhere in this doc.

---

## 0. The big picture

```
EMPLOYER SIDE                                    CANDIDATE SIDE
──────────────                                    ──────────────
POST /employer/jobs          (create a draft)
PATCH .../{id}                (edit while draft)
POST .../{id}/publish   ──┐
                          │ (needs approved KYB)
                          ▼
                    job now PUBLISHED    ────────▶  GET /candidate/jobs
                                                     (search board, sees "eligibility")
                                                     GET /candidate/jobs/{id}
                                                             │
                                                     (candidate applies — Day 12 doc)

  ─── OR, entirely separately: ───

GET /employer/discovery/candidates          (masked search — band only, no name)
        │
        ▼
GET /employer/discovery/candidates/{id}     (the reveal — costs a "view", audited)
        → NOW name, phone, email, exact score become visible
```

**Two independent ways an employer finds someone.** Posting a job and
waiting for applicants is one path. Directly searching the whole candidate
pool by score band/skills/location and "revealing" a specific person is the
other. Both ultimately show the same underlying data, but discovery is
*blanket* access (pay once, search everyone) while a job's applicants are
scoped to whoever applied — which is exactly why discovery needs so much
more protection (rate limits, caps, audit trail) than reading one job's
applicant list does.

---

## 1. `POST /employer/jobs` — create a draft

Requires: `EMPLOYER_OWNER` or `EMPLOYER_RECRUITER`, **and an active
subscription** (checked *after* the role check — a Viewer gets a plain 403
rather than being told to go pay for something they could never use anyway).

**Request body** (`CreateJobRequest`):
```json
{
  "title": "Backend Engineer",
  "description": "We're looking for someone who...",
  "skills": ["Python", "PostgreSQL"],
  "location": "Bangalore",
  "work_mode": "HYBRID",
  "experience_min_months": 24,
  "salary_min_minor": 8000000,
  "salary_max_minor": 15000000,
  "min_score": 750
}
```
| Field | Rule |
|---|---|
| `title` | 3–255 chars, counted without the spaces around it |
| `description` | 20–20,000 chars, counted the same way |
| `salary_min_minor` / `salary_max_minor` | **Mandatory**, integer paise (₹80,000/mo = `8000000`). Max can't be below min. A job with no salary range is refused — both here and by a `NOT NULL` in the database itself. `0` to `0` is accepted for an internship or an `INCENTIVE_ONLY` role, and refused for any other. |
| `experience_min_months` | Months of experience, **never an age or a birth year** — invariant 5 forbids age as a proxy for anything. |
| `min_score` | Optional, 700–990. The minimum score to be "eligible." `700` is the floor everyone already has, so setting it there filters nobody. |
| `work_mode` | `ONSITE` \| `HYBRID` \| `REMOTE` |

**`422 job_details_invalid`** (create and edit, 2026-12-24) says what to
change in `params.reason`, in words an employer can be shown:

- a screening question, or one of its answer options, that asks about age,
  gender, marriage, pregnancy or family;
- an external application link that is not a full `https://` address, or that
  hides its site behind a user name;
- pay of 0 to 0 where it is not allowed.

A job stored before a rule still opens, and an edit is judged only on what it
sends, so its title can be corrected without rewriting an old question.

**Response** — `201 Created` (`JobResponse`):
```json
{
  "id": "7a1c...",
  "title": "Backend Engineer",
  "description": "We're looking for someone who...",
  "skills": ["Python", "PostgreSQL"],
  "location": "Bangalore",
  "work_mode": "HYBRID",
  "experience_min_months": 24,
  "salary_min_minor": 8000000,
  "salary_max_minor": 15000000,
  "min_score": 750,
  "status": "DRAFT",
  "published_at": null,
  "closed_at": null,
  "created_at": "2026-09-17T10:00:00Z"
}
```

**Notice there's no `status` field in the *request* at all** — `extra="forbid"`
on the schema makes sending `"status": "PUBLISHED"` here a flat `422`. A job
can only change status through the dedicated publish/pause/close actions
below — never smuggled into a create or edit body.

---

## 2. `GET /employer/jobs` — list the organisation's jobs

**Auth required:** any employer role (Owner/Recruiter/Viewer) + active subscription.

**Request:** optional query params:

- `status`: one of `DRAFT`, `PUBLISHED`, `PAUSED`, `CLOSED`; repeat for several
- `q`: case-insensitive text matched against title and location
- `location`: a whole location, as `GET /employer/jobs/locations` lists them
  (case and surrounding spaces ignored)
- `has_applicants`: `true` for jobs with at least one application, `false`
  for jobs with none
- `work_mode`, `skill`, `created_from`, `created_to`: narrow further
- `sort`: `created` (default), `title`, `applicants` or `pay`
- `order`: `asc` or `desc`. Left out, each sort runs its usual way: newest
  first, A to Z, most applicants first, highest pay first
- `limit`: 1–100
- `cursor`: the opaque `next_cursor` returned by the preceding page. It belongs
  to the filters, `sort` and `order` it was issued under; a cursor from another
  sort is `422 invalid_cursor`

Filters combine (AND), and they and the sort apply to **all** the
organisation's jobs, not to one page. `pay` compares the top of the range by
the year, whatever period the job is posted in; a job with no figure
(incentive only, or pay not filled in yet) sorts last either way, as does an
untitled draft under `title`. Jobs tied on applicant count are newest first.

No body. Omit `cursor` for the first page. Sending the returned cursor is what
fetches the next page; the server does not preload or expose later rows.

**Response** — `200 OK`, a cursor `Page[JobListItem]`, newest first unless
`sort` says otherwise:

```json
{
  "items": [
    {
      "id": "...", "title": "Backend Engineer", "status": "PUBLISHED",
      "application_counts": {
        "total": 13,
        "by_stage": {
          "SUBMITTED": 4, "VIEWED": 3, "SHORTLISTED": 2, "INTERVIEW": 1,
          "DECISION": 1, "HIRED": 1, "REJECTED": 1, "WITHDRAWN": 0, "EXPIRED": 0
        }
      }
    }
  ],
  "next_cursor": "opaque-or-null",
  "total": null
}
```

Each item has every field of `JobResponse` from §1, **plus the job's pipeline
counts**. `next_cursor: null` means this is the last page. `total` is null
because the cursor controls need only the current page and whether another
page exists.

Only ever the caller's own organisation's jobs — there's no parameter that
could reach another tenant's.

**`by_stage` is where applications are now, not where they have been.**
Each application sits at exactly one stage, so the nine numbers sum to
`total`: someone shortlisted after being viewed is counted under
`SHORTLISTED` alone, not under both. If you want a funnel in the "reached
this stage at some point" sense, that is a different question and the data
for it is `application_events`, not this.

**Every stage is always present, zeros included** — you never have to tell
an absent key from an empty stage. `total` counts every application ever
filed on the job, withdrawn and expired ones as well.

**This is why the list gives you the counts rather than making you ask per
job.** The counts are one aggregate across the current page, so a jobs table
with a column per stage costs one request per page however many rows it shows.
Don't loop `GET /employer/applications?job_id=…` over the rows to build the
same numbers.

### `GET /employer/jobs/locations` — the places the jobs name

**Auth required:** any employer role + active subscription.

For the list's location filter. **Response** — `200 OK`:

```json
{ "items": ["Bengaluru", "Noida", "Pune"] }
```

Each place once, whatever its case, A to Z, from the caller's own jobs only.

## 3. `GET /employer/jobs/{job_id}` — one job

**Auth required:** any employer role + active subscription.

**Request:** no body, `job_id` in the path.

**Response** — `200 OK`, a `JobResponse` (same shape as §1) **plus
`application_counts`**, the same object a list row carries (§2), and
`insights`. `404` (never `403`) for a job belonging to another organisation.

## 4. `PATCH /employer/jobs/{job_id}` — edit

**Auth required:** Owner/Recruiter + active subscription. **Only works
while the job is `DRAFT` or `PAUSED`** — `409` on a published or closed job.
The reasoning: a live job that candidates are actively applying to must be
taken off the board (paused) *before* its terms change, so nobody applies
to a role whose salary range just moved under them.

**Request body** (`UpdateJobRequest`) — partial, at least one field, same
field names/rules as `CreateJobRequest` in §1, all optional:
```json
{ "salary_max_minor": 18000000, "min_score": 780 }
```
Fields that are *always required once present* (`title`, `description`,
`skills`, `salary_min_minor`, `salary_max_minor`) can be **omitted** to
leave unchanged, but if you name one, you may not send it as `null` — e.g.
`{"title": null}` is a `422`, because a job can never be titleless.

**Response** — `200 OK`, the updated `JobResponse`.

## 5. `GET /employer/jobs/threshold-preview` — "how many candidates clear this bar?"

**Auth required:** Owner/Recruiter + active subscription.

**Route order matters here**, worth calling out as a general FastAPI gotcha:
this is declared *before* `/{job_id}` in the code, because otherwise FastAPI
would try to parse the literal word `threshold-preview` as a `job_id` UUID
and fail with a `422` instead of ever reaching this handler.

**Request:** no body — `?min_score=750` as a query param (must be a multiple of 10).

**Response** (`ThresholdPreviewResponse`):
```json
{ "min_score": 750, "approximate_count": 40, "fewer_than_ten": false }
```

**Deliberately imprecise**, and this is a real anti-abuse measure, not
laziness: counts are rounded **down to the nearest ten**, and anything under
ten is only ever reported as `fewer_than_ten: true` with `approximate_count:
0`. An *exact* count (e.g. "1 candidate scores exactly 813") combined with
adjustable thresholds would let an employer binary-search their way to a
specific person's exact score without ever "revealing" them — a leak the
reveal's audit trail would never even see happen. This endpoint is also
rate-limited per organisation for the same reason.

---

## 6. Publish / pause / close — the job's lifecycle

```
DRAFT ──publish──▶ PUBLISHED ──pause──▶ PAUSED ──publish──▶ PUBLISHED
  │                    │                                        │
  └────close───────────┴───────────────close───────────────────┘
                                                                  ▼
                                                               CLOSED (final)
```

All three below share the same shape: **auth required** is Owner/Recruiter
+ active subscription, **request** is no body (just `job_id` in the path),
**response** is `200 OK` with the updated `JobResponse` (same shape as §1,
with `status` — and, for publish, `published_at` — now changed).

### `POST /employer/jobs/{job_id}/publish`

**This is invariant 8, enforced twice — once in the service, once by a
database trigger.** If the organisation's `kyb_status` isn't `APPROVED`,
this returns `403 kyb_required`, no matter what the application code does —
even a bug that skipped the service-level check would still be caught at
the database level, because the trigger doesn't trust the application to
have checked. Only once published does a job appear on the candidate board.

Response now has `"status": "PUBLISHED"` and `"published_at"` filled in.

### `POST /employer/jobs/{job_id}/pause`

Response now has `"status": "PAUSED"`. Reversible — `publish` again later
puts it straight back to `PUBLISHED`, no KYB re-check needed (already
verified once).

### `POST /employer/jobs/{job_id}/close`

Response now has `"status": "CLOSED"` and `"closed_at"` filled in. **Not
reversible** — `CLOSED` is a dead end in the state diagram above; there is
no "reopen" action.

---

## 7. The candidate's job board

### `GET /candidate/jobs` — search published jobs

**Auth required:** `CANDIDATE` role + active subscription (role checked
first, so an employer hitting this by mistake gets a plain `403`, not a
"please subscribe" message meant for candidates).

**Query params:** `q` (search: every word must appear in the title,
description, location, a skill or the employer's name -- widened
2026-11-23 from title/description only), `location`, `work_mode`,
`skill`, `min_salary_minor`, `eligible_only`, plus `cursor`/`limit` for
pagination (see [01-architecture.md](01-architecture.md) — cursor-based, not
offset, because offset pagination on a growing table skips/repeats rows).

**Order (2026-11-30):** jobs the candidate can apply to first, then
score-pending, then not eligible; within each group, best fit to their
profile, Job Preferences and recent applications, newest first on a tie.
Treat `next_cursor` as opaque: it is a ranking offset now, not a date.

**Response** — a `Page` of `BoardJobSummary`:
```json
{
  "items": [
    {
      "id": "...", "title": "Backend Engineer", "employer_name": "Acme Pvt Ltd",
      "employer_logo_url": "https://…presigned…",
      "skills": ["Python"], "location": "Bangalore", "work_mode": "HYBRID",
      "salary_min_minor": 8000000, "salary_max_minor": 15000000,
      "published_at": "...", "eligibility": "ELIGIBLE"
    }
  ],
  "next_cursor": null
}
```

`employer_logo_url` (2026-10-09) is the employer's logo, or `null` if it has
none. It is a presigned link that **expires in 15 minutes**: draw it from the
page you just fetched, and don't cache it. The same field is on the job
detail and on both recommended-jobs lists. See
[16](16-profile-images-apis.md).

**Notice what's missing: `min_score`.** The candidate never sees a job's
threshold — only `eligibility`, one of `ELIGIBLE` / `BELOW_THRESHOLD` /
`SCORE_PENDING`. Why the threshold itself is withheld: showing a candidate
"you need 750, you have 690" next to their own score hands them the exact
gap — which is the same "score is never explained" rule from the scoring
doc, just applying to a job's requirement instead of the score's own
breakdown. `eligibility` is computed against the candidate's **stored**
score — there's no way to pass a hypothetical score in and probe thresholds.

### `GET /candidate/jobs/skills` — the skill filter's options (2026-11-23)

**Auth required:** as the board. **Query params:** `q` (part of a skill,
optional), `limit` (1-100, default 50).

Skills that listed, published jobs ask for, most asked-for first, one
spelling each: `{"items": ["Python", "SQL", ...]}`. Every option leads to
at least one job, so a pick never empties the board for no reason. **Labels
only, no counts.** Declared before `/{job_id}`.

### `GET /candidate/jobs/{job_id}` — one job's full detail

The list and detail responses also include `application_id` and
`application_stage` for the authenticated candidate's latest application to
each job, or `null` when none exists. These fields include closed application
history and never reveal another candidate's application. Clients should show
this stage before eligibility, which only describes score eligibility. After
withdrawal or reapplication, refetch the job and application list. This is an
additive response change; no database migration is needed.

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body, `job_id` in the path.

**Response** — `200 OK` (`BoardJobDetail` — everything `BoardJobSummary`
has, plus `description`):
```json
{
  "id": "7a1c...", "title": "Backend Engineer", "employer_name": "Acme Pvt Ltd",
  "description": "We're looking for someone who...",
  "skills": ["Python"], "location": "Bangalore", "work_mode": "HYBRID",
  "experience_min_months": 24,
  "salary_min_minor": 8000000, "salary_max_minor": 15000000,
  "published_at": "2026-09-17T10:00:00Z", "eligibility": "ELIGIBLE"
}
```
`404` for anything not currently on the board — a draft, a paused job, a
closed job, and "doesn't exist at all" are all indistinguishable from
outside, on purpose.

Every board, detail and recommended-job response also carries
**`saved`** (bool, 2026-12-01): whether this candidate bookmarked the job.

### Saved jobs — the bookmark (2026-12-01)

The candidate's own wishlist, table `saved_jobs` (`jobs.models.SavedJob`,
migration `0033_saved_jobs`). **Theirs alone**: no tenant can read the
table, no employer is told, and nothing ranks, recommends or scores on it.
RLS shows a row to its candidate only (bind with `jobs.service.bind_candidate`)
and admits an insert only for a job that accepts applications. Erased with
the person and included in the export (`saved_jobs` section).

#### `PUT /candidate/jobs/{job_id}/saved` — save a job

**Auth required:** `CANDIDATE` role + active subscription (saving is a
board action, paid for like the board). No body. Idempotent: saving twice is
one bookmark with the first `saved_at`.

**Response** — `200 OK` (`SavedJobState`):
```json
{ "job_id": "7a1c...", "saved": true, "saved_at": "2026-12-01T10:00:00Z" }
```
`404 job_not_found` for a job not on the board (draft, paused, closed, an
organisation that was suspended, no such job) — the same answer as its
detail screen.

#### `DELETE /candidate/jobs/{job_id}/saved` — remove a bookmark

**Auth required:** `CANDIDATE` role only — **not paywalled**: a lapsed
subscriber loses access, not their data. Idempotent, and works for a job
that has since closed.

**Response** — `200 OK`: `{ "job_id": "7a1c...", "saved": false, "saved_at": null }`.

#### `GET /candidate/saved-jobs` — the saved list

**Auth required:** `CANDIDATE` role only (not paywalled). Query: `cursor`,
`limit` (1–100). Most recently saved first, cursor-paged, **no total**.

**Response** — `200 OK` (`Page[SavedJob]`): every `BoardJobSummary` field
(`saved` always `true`, `eligibility`, `application_stage`, never
`min_score`), plus:

| Field | Meaning |
|---|---|
| `saved_at` | When the candidate saved it. |
| `is_open` | `true` while the job takes applications. A saved job that is paused, closed, or whose organisation was suspended **stays on the list** with `is_open: false` — show it as no longer open, don't link to its detail screen (that answers 404) and don't offer to apply. |

A saved job that leaves the board stays readable to that candidate because
the board policy `jobs_candidate_board` admits jobs they saved, as it
already admits jobs they applied to. Board queries filter on `PUBLISHED`
themselves, so it never reappears on the board.

### Home screen: recommended jobs (two sections)

Like Naukri's home page: **"Jobs similar to the ones you applied for"** and
**"Jobs that fit your profile"**. Both are board jobs (published, listed
PUBLIC only), so both need what the board needs.

| Section | Endpoint | Matched on |
|---|---|---|
| Similar to applied | `GET /candidate/recommended-jobs/similar-to-applied` | Skills, title words and places of the candidate's last 20 applications (withdrawn ones ignored) |
| Fits your profile | `GET /candidate/recommended-jobs/matching-profile` | The career profile from `PUT /candidate/profile/details`: `key_skills` (and the roles they imply), `job_role`, `job_title`, `role_category`, `preferred_locations`, `current_city`, experience, `preferred_salary` (INR only), `industry`, `highest_qualification`, fresher or not |

**Auth required:** `CANDIDATE` role + active subscription (402
`subscription_required` otherwise; an employer gets 403).

**Query params:** `limit` (1-50, default 10), `eligible_only` (as on the
board), and on `matching-profile` `offset` (0-500): the response's
`next_offset` pages further into the same ranking (null at the end).

**Response** (`RecommendedJobs`). Jobs the candidate can apply to first
(`ELIGIBLE`, then `SCORE_PENDING`, then `BELOW_THRESHOLD`; 2026-11-30), best
match first within each group. Each item is a
`BoardJobSummary` plus `matched_skills`, the job's skills the candidate
shares (in the job's spelling), for a "Matches: Python, SQL" line:
```json
{
  "items": [
    {
      "id": "...", "title": "Data Engineer", "employer_name": "Acme Pvt Ltd",
      "skills": ["Python", "SQL", "Spark"], "location": "Pune", "work_mode": "HYBRID",
      "experience_min_months": 12,
      "salary_min_minor": 8000000, "salary_max_minor": 15000000, "salary_disclosed": true,
      "published_at": "...", "eligibility": "ELIGIBLE",
      "matched_skills": ["Python", "SQL"],
      "match_reasons": ["STRONG_SKILLS_MATCH", "ROLE_MATCH", "PREFERRED_LOCATION"]
    }
  ],
  "has_basis": true,
  "next_offset": 10
}
```

- **`has_basis: false`** means there is nothing to match on yet: no
  applications, or a profile with no skill and no role. An empty `items`
  with `has_basis: true` means nothing on the board matches right now.
- **Draw similar jobs only when there are some** (2026-12-23), on Home and
  on a job's page (`GET /candidate/jobs/{id}/similar`). The section, heading
  included, is not on the page while it loads, when `items` is empty or when
  the call fails. For *Fits your profile*, draw a prompt ("Add your skills",
  or "Check back as new jobs are posted") instead of an empty list.
- **Jobs already applied to never appear**, in either section.
- **Jobs asking for more experience than the profile states never appear**
  either (2026-12-16): apply would answer `403 experience_requirement`. A
  profile that states no experience rules nothing out. On the board's
  `relevant` order they stay listed, in the last group.
- **No relevance number** is returned. The order is the ranking, and a
  number beside a job would read as a second score.
- **`match_reasons`** say why, as codes the client words: `STRONG_SKILLS_MATCH`,
  `SOME_SKILLS_MATCH`, `ROLE_MATCH`, `EXPERIENCE_FITS`, `PREFERRED_LOCATION`,
  `REMOTE`, `SALARY_FITS`, `EDUCATION_FITS`, `INDUSTRY_MATCH`, `ENTRY_LEVEL`.
- **What it never uses:** gender, age, current pay, or anything else about
  who someone is, and never the job's threshold. Eligibility is shown
  exactly as on the board and groups the order (above), never the number.
- **The job engine (2026-11-23)**, `jobs/domain.py` `score_job`: each of
  nine dimensions -- skills (required, and "nice to have" at half), role
  (title words; words the skills imply count half), experience range,
  responsibilities (the candidate's skills and roles named in the
  description and responsibilities), location or remote, salary against
  the *preferred* salary, minimum education, industry, job type -- scores
  0-1, and relevance is the weighted mean over the dimensions **both sides
  fill**, times a small coverage factor. An empty optional field is left
  out rather than scored zero. Synonyms (`JS` = `JavaScript`,
  `Postgres` = `PostgreSQL`, ...) are one skill. A job must still share a
  skill or a title word (chosen or implied) to appear.
- **Weights are config**, `config_values` key `jobs.match_weights` (seeded
  by `seed_config.py`; strict -- a bad row is `500 match_weights_invalid`):
  skills 25, role 15, experience 15, responsibilities 10, location 10,
  salary 10, education 5, industry 5, job type 5. Tune by inserting a new
  version.

---

## 8. `GET /employer/discovery/candidates` — masked search

**Auth required:** **Owner or Recruiter only** (not Viewer — SRS 1.14.1
names exactly these two; a Viewer can read jobs/pipeline but candidate
search is the surface a bulk-extraction attempt would actually use, so it's
deliberately not widened past spec), plus an active subscription.

**Request:** no body — every filter is a query param, all optional: `band`
(up to 4 values), `skill` (up to a max count, every one given must match),
`badge`, `min_experience_years`, `state` (2-letter code), `city`, `q`
(matches against skills), `cursor`/`limit` for pagination.

**Response** — a `Page` of `MaskedCandidate`:
```json
{
  "items": [
    {
      "candidate_id": "9f2e...",
      "band": "SOLID",
      "experience_years": 3,
      "skills": ["Python", "PostgreSQL"],
      "badges": ["COURSE_COMPLETED"],
      "city": "Bangalore",
      "state_code": "KA"
    }
  ]
}
```

**This is the single most locked-down schema in the codebase.** `MaskedCandidate` has **no field** for a name, phone, email, or the exact score — not "left blank," structurally absent, `extra="forbid"` refuses one arriving, and a dedicated invariant test (`test_masked_candidate.py`) pins the exact field list so nobody can widen this card without a very visible test failure. Employers get the **band** (`ENTRY`/`DEVELOPING`/`SOLID`/`STRONG`), never the number.

Two more things worth noticing in the validators: `city` is re-checked here
(`looks_like_contact`) even though the candidate module already refused a
city containing digits or `@` on the way in — a second lock in case a row
reached the table some other way. And `skills` runs through
`displayable_skills`, which drops anything that looks like a phone number —
because skills are pulled from CVs, and a CV can absolutely contain a stray
phone number as "text near the top of the page."

**No `total` field anywhere in this response** — deliberate, since a total
candidate-pool count is itself a small information leak.

---

## 7b. `GET /reference/cities` — Indian cities for any city field (2026-11-23)

**Public** (sign-up asks for a city before an account exists); the global
per-IP rate limit applies. **Query params:** `q`, `state` (two-letter code),
`limit`. The same staff-curated catalogue as the employer filter panel
(`/admin/search-filters`), matched on name and old names ("Bombay" finds
Mumbai): `{"items": [{"key": "mumbai", "label": "Mumbai", "state_code":
"MH"}]}`. An empty `q` returns nothing. Suggestions only: clients still
accept any town typed.

## 8b. The filter panel — `/employer/discovery/filters*` (2026-09-24)

What the search screen's filter panel draws, and the typeahead behind its
skill and city boxes. Same people as search (owner or recruiter, with a live
subscription), but **no KYB check**: the catalogue is the same for every
employer and names nobody. Rate-limited per person, 120 a minute
(`discovery.filters`), on a bucket of its own, so typing never spends the
organisation's search pages.

**The catalogue suggests; it never restricts.** Search still takes any text.
Choosing a catalogued option also searches its other spellings ("Bangalore"
finds Bengaluru).

**No count anywhere.** "Pune (3)" beside a narrow filter would tell an
employer whether one particular person is in the pool, which is the same
reason search returns no total. A test walks every field.

### `GET /employer/discovery/filters` — everything before anything is typed

**Response** — `200 OK` (`FilterPanel`):
```json
{
  "bands": [ { "value": "STRONG", "label": "Strong" } ],
  "badges": [ { "value": "COURSE_COMPLETED", "label": "..." } ],
  "experience": [ { "min_years": 2, "label": "2+ years" } ],
  "skills": [ { "key": "python", "label": "Python" } ],
  "cities": [ { "key": "pune", "label": "Pune", "state_code": "MH" } ],
  "states": [ { "code": "MH", "name": "Maharashtra" } ],
  "limits": { "max_skills": 5, "max_cities": 5, "max_skill_length": 80, "max_city_length": 100, "max_experience_years": 60 },
  "catalogue_version": "placeholder-..."
}
```
`skills` and `cities` are the **featured** options only (at most 40); the rest
are found by typing. Send an option's `label` or `key` as `skill` / `city`, a
state's `code` as `state`, a step's `min_years` as `min_experience_years`.
`limits` lets the panel stop the user before search answers 422.
`catalogue_version` starts `placeholder-` while the starter lists are ours,
not the client's.

### `GET /employer/discovery/filters/skills` and `GET /employer/discovery/filters/locations` — typeahead

`?q=py&limit=10` for skills; `?q=pu&state=MH&limit=10` for cities. `q` up to
80 characters (skills) or 100 (cities); `limit` 1–20, default 10; `state`
(cities only) narrows to one state.

**Response** — `200 OK`:
```json
{ "items": [ { "key": "python", "label": "Python" } ] }
```
(cities add `state_code`). Exact match first, then starts-with (label, then
aliases), then contains. An empty `q` returns nothing. Offer "add as typed"
for anything not in the list: it is still a valid filter.

Staff curate the catalogue at `/admin/search-filters`
([13](13-admin-console-and-disputes-apis.md) §3b).

---

## 9. `GET /employer/discovery/candidates/{candidate_id}` — the reveal

**Mounted from the `candidate` module, not `discovery`** — worth explaining
why, because it's a good example of the import-boundary rules from
[01-architecture.md](01-architecture.md) actually shaping where code lives:
this response needs the candidate's *display score*, and `discovery` is
forbidden from importing `scoring` at all (the same "add-ons can never
import scoring" boundary, applied here to keep discovery from ever computing
or touching a score). So the route lives where it's allowed to reach both
`scoring` and the discovery checks.

**Auth required:** Owner/Recruiter + `require_active_access_window` — for an
employer, **the subscription itself IS the access window** (R14); this reads
the same row as the subscription check but fails with a different code
(`access_window_expired` instead of `subscription_required`), because the
user story is different: this employer *was* using the product a minute
ago and their period just lapsed, vs. never having paid at all.

**No request body** — just `candidate_id` in the path.

**What happens, in this exact order** (from `discovery.service.open_candidate`):
1. Organisation's KYB is approved? Else `403 kyb_required`.
2. **One person's burst limit** — a per-user Redis rate limit (`429 rate_limited`).
3. **The organisation's caps** — a rolling-hour and rolling-day limit on
   *distinct* candidates viewed, checked under a per-tenant advisory lock —
   **before** the candidate is even looked up. This order is deliberate: a
   capped organisation learns nothing, not even whether the id they tried
   corresponds to a real candidate.
4. Is this candidate visible to employers at all? (Suppressed by an
   unresolved integrity signal, no score yet, etc. → `404
   candidate_not_found` — never a 403, so a suppressed candidate looks
   identical to one that doesn't exist.)
5. **Only now**, in the same database transaction: a `candidate_view_events`
   row and an `audit_events` row are written, and any anomaly-threshold
   crossing is flagged. If any of these writes fail, the whole reveal rolls
   back — nothing is considered "shown" that wasn't also recorded.

**Response** — `200 OK` (`RevealedCandidate`):
```json
{
  "candidate_id": "9f2e...",
  "full_name": "John Doe",
  "phone": "+919876543210",
  "email": "john@example.com",
  "score": 812,
  "band": "SOLID",
  "experience_years": 3,
  "skills": ["Python", "PostgreSQL"],
  "badges": ["COURSE_COMPLETED"],
  "city": "Bangalore",
  "state_code": "KA"
}
```

**This is a genuinely different schema from `MaskedCandidate`, not the same
one with more fields filled in** — it's the *only* employer-facing response
in the whole codebase that's allowed to carry contact details at all. `score`
here is the **display** score (floored, same `display_value()` boundary as
the candidate's own `/candidate/score/me`) — there is no field anywhere for
the raw internal value.

**Re-opening the same candidate again is free** — it doesn't count against
the caps a second time, only the *first* view of a given candidate in the
window does. But it **still writes a fresh audit row every single time**,
re-opens included — invariant 7′: every look, not just the first one, is on
the record.

**Errors:**
| Code | When |
|---|---|
| `402 access_window_expired` | Subscription lapsed |
| `403 kyb_required` | Organisation not verified |
| `429 rate_limited` | Personal burst limit |
| `429 view_cap_reached` (`params.window`: `"hour"` or `"day"`) | Org-wide cap |
| `404 candidate_not_found` | Not visible, or genuinely doesn't exist — indistinguishable |

There's **no batch/list form of this endpoint, and there's not meant to
be one** — one candidate per call, always. Bulk export was explicitly
decided against as a feature, not merely unbuilt.

---

## 10. The candidate's own profile — what a masked card and the reveal are built from

`GET /candidate/profile`, `PUT /candidate/profile/location`, `PUT
/candidate/profile/name` — mounted from the `candidate` module (the same
module the reveal in §9 lives in), prefix `/candidate`. Three fields, and
they're exactly the ones you've already seen on `MaskedCandidate` (§8:
`city`, `state_code`) and `RevealedCandidate` (§9: those two plus
`full_name`) — this is where a candidate actually sets them. Nothing here
is paywalled: a lapsed subscriber loses access to *using* the product, not
the ability to keep their own details correct, same reasoning as reading or
withdrawing an application.

### `GET /candidate/profile` — read it back

**Auth required:** `CANDIDATE` role. **Request:** no body.

**Response** — `200 OK` (`CandidateProfileResponse`):
```json
{ "full_name": "John Doe", "city": "Bengaluru", "state_code": "KA", "updated_at": "2026-09-17T10:00:00Z" }
```
**Before anything has ever been saved, this returns `200` with every field
`null`** — not `404`. An empty profile is a normal state for a brand-new
candidate, not a missing resource.

### `PUT /candidate/profile/location` — set city / state

**Request body** (`LocationRequest`) — both fields optional and
independent, send `null` to clear either one on its own:
```json
{ "city": "Bengaluru", "state_code": "KA" }
```
`state_code` must be a real Indian state/UT code (`STATE_CODES`, from
`app.core.reference.INDIAN_STATES`) — anything else is `422`. `city` is
normalised (whitespace collapsed) and restricted to **letters (any script),
spaces, and `. ' -` only** — no digit, no `@`, `422 validation_error`
otherwise. That's not a typo-catcher, it's the same rule the masked-search
card enforces a second time on the way out (§8): a city is shown to *every*
employer who searches, so it must never be able to carry a phone number or
an email address. It's a city, not an address — no street, no locality, no
PIN code (a PIN code next to a band and a skill list narrows a masked card
to a handful of real people).

**Response** — `200 OK`, the updated `CandidateProfileResponse`. Reaches
masked search on the *next* query — search reads the profile live, nothing
is copied or cached anywhere in between.

### `PUT /candidate/profile/name` — set the display name

**Request body** (`NameRequest`):
```json
{ "full_name": "John Doe" }
```
Same alphabet rule as the city (letters/marks/spaces/`. ' -`, so "D'Souza"
and "राहुल शर्मा" are both valid, a phone number is not), 1–200 characters
after whitespace collapsing. `422` otherwise.

**Response** — `200 OK`, the updated `CandidateProfileResponse`.

**Why this exists at all, and why it's asked rather than parsed off a CV:**
nothing else in the system stores a candidate's name — a resume is kept as
extracted *content*, not identity, and a name is never guessed from it
(invariant-adjacent: the resume module has no name field that scoring or
anyone else can read as "the" name). This is asked directly at sign-up for
exactly that reason. It's also never shown on a masked search card, only
once revealed (§9) — `full_name` in `RevealedCandidate` falls back to
whatever was typed on the structured resume form for anyone who signed up
before this endpoint existed, but this is what every new candidate sets.

### `GET /candidate/profile/views` — who viewed my profile

**Query:** `cursor` (from the previous page), `limit` (1–100, default 50).

**Response** — `200 OK`, `Page[ProfileView]`:
```json
{
  "items": [
    { "employer_name": "Acme Logistics Pvt Ltd", "last_viewed_at": "2026-10-02T09:14:03.512Z" }
  ],
  "next_cursor": null,
  "total": null
}
```
One entry per organisation that opened the profile (§9) in the last 90 days,
latest open first; an organisation opening again moves back to the top.
Built from the same `candidate_view_events` row every reveal writes.

- **The organisation, never the recruiter.** Which person looked is the
  organisation's business, and a name would give a candidate someone to chase
  off-platform. No count of opens either: re-opens are the audit trail, not a
  measure of interest.
- **No total**, and an empty list means nobody looked, not an error.
- **Not paywalled**, like the rest of the profile. Employers get `403`.
- A cursor that is not one of ours is `422 invalid_cursor`.

It reads through `candidate_profile_views()` (migration 0009, SECURITY
DEFINER), which answers only for the candidate bound to the transaction and
takes no candidate id. The 90 days is frozen in that migration and held equal
to `discovery.domain.PROFILE_VIEWS_LOOKBACK_DAYS` by a test.

---

## 10b. The career profile — `/candidate/profile/details` and friends

The four-step sign-up profile (basic details, employment, education,
preferences), shared by web and mobile. The flow, required fields and
rollout are in [`docs/student-career-onboarding.md`](../student-career-onboarding.md);
this section is the contract. All four routes need the `CANDIDATE` role and
**none is paywalled**: the profile is filled in before paying.

**Saving the profile never scores anything.** Completing it creates an
*unconfirmed* resume version; scoring starts only when that version is
confirmed after payment ([04](04-resume-and-scoring-apis.md) §9).

### `GET /candidate/onboarding` — where to continue

Any signed-in candidate can ask. `next_step` is `HOME` for a current or past
personal member, someone who confirmed a resume, or a college member who
completed their details. Otherwise a new upload opens `REVIEW`, followed in
priority by a paused quick build (`RESUME` with `quick_step` from 1 to 5),
a draft ready to check (`REVIEW`), or `RESUME` for someone starting out.
Approval leads to `PAYMENT` or, with access, `HOME`.

`has_access` and `through_college` follow the subscription endpoint. Home
uses `resume_state` (`NONE`, `WAITING`, `SAVED`) to offer the right action.
`review_version_id` is the resume to open on "Check your details": a newer
upload the draft has yet to use, or one saved before approving existed. Open
it with `POST /candidate/resume-builder/draft/from-resume`. When it is null,
show the draft.
`score_due` requires access, approval and no earlier confirmation.
`profile_percent` and `missing_fields` (key, label and editor `held_by`,
either `RESUME` or `DETAILS`) include the pending review without saving it.
For somebody already in, with a saved resume, they count the saved profile, as
the profile and insights pages do. "Check your details" sends `?check=true` to
have them count what is on the page instead.

`applications_yesterday` is how many applications everybody sent yesterday, in
Indian time, for the strip on "Your resume". It is counted once a day and is
null under 100: draw no strip then, and never a number of your own.

### `POST /candidate/onboarding/approve` — "Continue" on Check your details

Open before payment, and safe to send twice.

```json
{ "expected_updated_at": "<the draft's updated_at>",
  "details": { "gender": "FEMALE", "course_type": "FULL_TIME" } }
```

An upload nobody changed keeps its own file. Anything else, pasted text
included, becomes a new PDF of the draft. `resume_version_id` is only for
"Use my file as it is", when we could not read it.

`details` takes `phone`, `gender`, `work_status`, `course`, `course_type`,
`annual_salary`, `annual_salary_currency` and `notice_period`. Send them here
and not to `/profile/details`: that would change the open draft. Any other key
is ignored, and `phone` is used only when the profile has none.

**Answers it cannot use never refuse the student.** A reversed date, a course
of nine years or a skill of 90 letters is left out of the profile and shown in
`missing_fields` where it is required. A `FRESHER` answer is believed over
dated work, and someone in a job is asked for their notice period. The errors
are:

| Status | `code` | When |
|---|---|---|
| 409 | `draft_changed` | The draft was edited elsewhere since |
| 422 | `resume_details_missing` | No name, or no experience, internship, project, education or skill |
| 422 | `resume_builder_personal_detail` | The draft states a date of birth, marital status or the like |
| 503 | `resume_renderer_unavailable` | A new PDF is needed and cannot be drawn. Nothing is saved |

**Response** — the same body as `GET /candidate/onboarding`. With access
already, the resume also goes for its first score.

### `POST /candidate/onboarding/finish` — after payment

Call it when payment or a college seat opens access. It confirms the approved
resume if none was ever confirmed (`score_due`), and otherwise does nothing.
A file read again after it was approved is still the one that is scored.
402 `subscription_required` without access.

### `GET /candidate/profile/form` — the field definitions

Both apps draw the form from this rather than keeping their own copies.

**Response** — `200 OK`, a list:
```json
[
  { "key": "phone", "label": "Mobile number", "type": "tel", "required": true, "section": "basic", "options": [] },
  { "key": "work_status", "label": "Work status", "type": "select", "required": true, "section": "employment",
    "options": [ { "value": "FRESHER", "label": "Fresher" }, { "value": "EXPERIENCED", "label": "Experienced" } ] }
]
```
`type` is one of `tel`, `text`, `number`, `select`, `month`, `list`.
`section` is `basic`, `employment`, `education` or `preferences`.
`required` is the base rule; some employment fields become required only for
an experienced, currently employed candidate (see `PUT` below).

Each field also carries `rules`, and `rules.visible_when` says when to draw it.
**`PROFILE`** (2026-12-26, `team_size_managed`) means: in the profile, for
everybody, and never at sign-up. A client that does not know a value leaves the
field out.

### `GET` and `PUT /candidate/profile/career` — every job, internship, project and study

`GET` gives `experience`, `projects` and `education` in the order they are printed, the builder's
"More" (`certifications`, `languages`, `achievements`, `interests`, `other_sections`), `records` (what each
job and study holds beside the resume: salary, notice period, industry, course), `study_levels` (one for
each study), `team_size_managed`, a `revision`, and `resume`:

| `resume` | What a changed list does |
|---|---|
| `NONE` | Nothing is published yet. The lists are saved in the builder draft. |
| `BUILT` | Our own resume is drawn again, as a new unconfirmed version. |
| `FILE`, `TEXT` | They gave us a file or a text. `409 resume_choice_needed` (`params.resume`) until the save says `resume_choice`: `NEW` makes a resume of ours, `KEEP` saves the profile and leaves theirs. |

`PUT` takes the lists, `records`, `team_size_managed` and `expected_revision` (`409 profile_changed` when it is
an older one), and optionally the five lists of "More", `no_job_yet` and `resume_choice`. A list that is not
sent, as from an older app, stays as it is. A date of birth or another personal detail written in `interests` or
`other_sections` is `422 resume_builder_personal_detail`. It answers as `GET` does, with `profile` beside it.
A salary alone, or another order alone, makes no resume. Only an entry that was changed is checked:
`422 career_entry_invalid` with `params.section`, `entry`, `field` and `reason` (`END_BEFORE_START`,
`TOO_FAR_AHEAD`, `TOO_LONG`, `TOO_HIGH`, `NOT_A_LINK`, `NOT_A_DATE`). A missing answer never refuses a save.
Marks and a link the resume was read with are not checked again, and marks without `%` or `CGPA` ("450/500") are
their own words. Adding a job makes them experienced and removing the last one a fresher; nothing else changes that.
While `records.experience_years` is null, a total they typed stays until the dates of the jobs change.

### `GET /candidate/profile/details` — read it back

**Response** — `200 OK` (`CareerResponse`), empty rather than 404 before
anything is saved:
```json
{
  "details": { "phone": "+919876543210", "work_status": "FRESHER", "current_city": "Pune", "key_skills": ["Excel"], "...": "..." },
  "resume_version_id": "3a1c...",
  "resume_file_id": "9f2e...",
  "resume_filename": "priya-cv.pdf",
  "completed": false,
  "updated_at": "2026-10-13T09:00:00+00:00"
}
```

### `PUT /candidate/profile/details` — save a draft, or complete it

**Request** (`CareerSaveRequest`):
```json
{
  "details": { "...": "every CareerDetails field you have" },
  "resume_version_id": "3a1c...",
  "resume_filename": "priya-cv.pdf",
  "complete": false
}
```
`details` is `CareerDetails`: `phone` (international format, `+91...`),
`work_status` (`FRESHER`/`EXPERIENCED`), `currently_employed` (`YES`/`NO`),
`experience_years` (0–60), `experience_months` (0–11), `company_name`,
`job_title`, `current_city`, `employment_start` / `employment_end` (`YYYY-MM`),
`annual_salary` and `preferred_salary` (whole rupees a year), `notice_period`,
`key_skills` (≤100), `industry`, `department`, `role_category`, `job_role`,
`team_size_managed` (0 to 100,000, or `null`; **left out, the saved number stays**),
`highest_qualification`, `course`, `course_type`, `specialization`,
`specialization_name`, `institution`, `starting_year`, `passing_year`,
`headline`, `preferred_locations` (≤5), `gender` (optional, candidate-owned:
never scored, never an employer filter, never a matching term).

- **`complete: false`** saves a draft; nothing is required.
- **`complete: true`** checks the required fields and refuses with
  `422 career_profile_incomplete`, `params.fields` naming the missing ones
  (`full_name` among them if `PUT /candidate/profile/name` was never called).
  It then writes a reviewed, **unconfirmed** resume version: from the linked
  CV with the reviewed facts appended, or, with no CV, from the form itself.
  **Only when that text would change**: a change the CV text does not carry
  (the city, preferences, salary, gender) writes no new version.
- A fresher declaring experience, an end before a start, or a malformed
  date or phone is `422` from validation. `currently_employed: "NO"` clears
  the current-job fields.
- `422 profile_date_in_future` names in `params.fields` a work date after this
  month, or a study year further ahead than a course can run (2026-12-24).
  `422 education_years_invalid` is a course longer than seven years (ten for a
  PhD), and `422 employment_dates_invalid` a job that ends before it began. A date
  this save does not change is never refused.
  **Filling the profile from a CV never answers these**: a date the CV has
  wrong is left empty and everything else is kept.
- `resume_version_id` may be **any version of the caller's CV**: the save
  follows it to the newest version in its chain and links that (since
  2026-10-13; before, an older one was refused `409 resume_version_superseded`
  on every save). Read the linked id back from the response. Another
  candidate's version is `404 resume_version_not_found`.

**Response** — `200 OK`, the saved `CareerResponse`.

**Languages are not a profile answer.** They are kept once, on the resume
(`professional.languages`), and changed in the resume builder. The separate
`/candidate/profile/work-details` was removed on 2026-12-26.

### `GET /candidate/profile/preferences` and `PUT /candidate/profile/preferences` — job preferences (2026-11-23)

The **Job preferences** screen, opened from the profile (web
`/student/profile/preferences`, mobile `/job-preferences`). What the candidate wants from their next job;
the job engine (§7) ranks "jobs that fit your profile" by it. `CANDIDATE`,
not paywalled.

```json
{
  "preferred_roles": ["Data Analyst"],
  "preferred_industries": ["Banking"],
  "work_modes": ["REMOTE", "HYBRID"],
  "job_types": ["FULL_TIME", "INTERNSHIP"],
  "open_to_relocation": true,
  "preferred_locations": ["Pune", "Nagpur"],
  "preferred_salary": 600000,
  "preferred_salary_currency": "INR"
}
```

- Every field optional; an empty one means "no preference" and the engine
  leaves that dimension out. Lists hold up to 5, trimmed and de-duplicated.
  `work_modes`: `ONSITE` `HYBRID` `REMOTE`. `job_types`: `FULL_TIME`
  `PART_TIME` `CONTRACT` `INTERNSHIP` `FREELANCE`.
- **Open to every student, however little of the profile is filled in**
  (2026-12-29). `409 profile_incomplete` is gone. `profile_completed` is always
  `true` and says nothing about the profile: older apps keep the form shut
  while it is `false`.
- **Stored as its own block** (`career.preferences`), so saving the onboarding
  form never erases it. `preferred_locations` and `preferred_salary*` are the
  profile details' own fields, written in place -- one copy, not two.
- **Never asked**: anything about who someone is, or current pay. Company
  type is not asked because jobs do not record one.

### `GET /candidate/profile/preferences/options` — every dropdown's options

`work_modes`, `job_types`, `salary_currencies` (fixed lists with labels) and
`industries` / `roles` (every visible name in the job taxonomy, flat and
sorted), each as `[{"value", "label"}]`, so both apps can show the full list.

### `POST /candidate/profile/prefill/{resume_version_id}` — fill it from a CV

Reads the version's text into the profile. **Values the candidate already
entered win**: a replacement CV never silently overwrites them. **The CV
never supplies the account's name or contact phone** (2026-11-23): this
path has no review step and the file may be someone else's. Calling it again for the
version already linked, or for an older version of that CV, changes nothing.

**Response** — `200 OK`, the saved `CareerResponse` (still a draft).
Errors: `404 resume_version_not_found`.
If the model cannot be reached the request currently fails with a `500`
(the signup preview answers `503 resume_prefill_unavailable` instead): treat
both as "enter the details by hand".

The profile also feeds the home screen's "jobs that fit your profile"
(§7) and the chat assistant ([17](17-assistant-apis.md)): skills, roles,
places and experience only.

---

## Quick reference: who can see what

| | Masked search card | The reveal | A job's applicant |
|---|---|---|---|
| Name/phone/email | ❌ never | ✅ | (Day 12 pipeline — separate doc) |
| Exact score | ❌ never | ✅ (display value) | — |
| Band | ✅ | ✅ | — |
| Costs a "view" / counted against caps | No | Yes (first open only) | — |
| Audited | No | Yes, every open | — |

## External career-site listings

See [External jobs](../external-jobs.md) for source setup and the sync lifecycle.

| Method | Path | Behavior |
|---|---|---|
| GET | /candidate/job-feed | Read the subscribed student feed with marketplace and company listings, in the order asked for (`sort`) |
| GET | /candidate/job-feed/count | How many jobs the feed lists for the same filters, for the filter sheet's button |
| GET | /public/external-jobs | Public summaries with optional title/company, location and cursor filters |
| GET | /public/external-jobs/{job_id} | Public listing details and original application destination |
| POST | /public/external-jobs/{job_id}/apply-click | Count an outbound click, once a day per job and network address, without a candidate identifier. The visitor's own browser calls it: through a website's server, every visitor is one address. 204 whether it was counted or not |
| GET | /admin/external-jobs/analytics | Read daily totals, portal-surface counts, and the most-clicked listings |
| GET | /admin/external-jobs/sources | List career sites |
| POST | /admin/external-jobs/sources | Save a career site in paused status |
| POST | /admin/external-jobs/sources/import | Import up to 5,000 career sites from `Company \| URL` rows; boards of a company already on BharatPath are saved held back |
| PATCH | /admin/external-jobs/sources/{source_id} | Update status, full-description publication, or `employer_match` (`auto`, `same`, `different`) |
| POST | /admin/external-jobs/sources/sync | Queue a read of every enabled site that is not held back |
| GET | /admin/external-jobs/sources/{source_id}/jobs | Every listing of one site with status, search, counts and cursor paging |
| POST | /admin/external-jobs/sources/{source_id}/jobs | Add a listing by hand; never changed by a read |
| GET | /admin/external-jobs/sources/{source_id}/jobs/{job_id} | One listing in full |
| PATCH | /admin/external-jobs/sources/{source_id}/jobs/{job_id} | Edit a listing; a read can then close it but not overwrite it |
| DELETE | /admin/external-jobs/sources/{source_id}/jobs/{job_id} | Delete a listing; a read does not bring it back |
| POST | /admin/external-jobs/sources/{source_id}/jobs/{job_id}/restore | Undo a delete |
| GET | /admin/external-jobs/places | Cities the imports recognise, with search and cursor paging |
| POST | /admin/external-jobs/places | Add an Indian city the imports have not met |
| DELETE | /admin/external-jobs/places/{name_key} | Remove a city |
| POST | /admin/external-jobs/sources/{source_id}/sync | Queue ingestion for an enabled site |
| GET | /admin/external-jobs/sources/{source_id}/runs | Read recent sync outcomes |
| POST | /admin/external-jobs/preview | Read a sample without importing it |
| GET | /admin/external-jobs/moderation | List postings awaiting review |
| PATCH | /admin/external-jobs/moderation/{job_id} | Approve or hide a flagged posting |

## Government Jobs Bulletin sources

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /public/government-job-sources | List published websites and the labels used to display their notices |
| GET | /admin/government-job-sources | List published and archived websites |
| POST | /admin/government-job-sources | Add a published website link |
| PUT | /admin/government-job-sources/{source_id} | Update the name, URL, state or category |
| DELETE | /admin/government-job-sources/{source_id} | Archive a source and hide its notices from the public bulletin |
| POST | /admin/government-job-sources/{source_id}/restore | Publish an archived source again |

Admin endpoints require the platform administrator role and record changes in the audit log. The public route only exposes display data from published sources. See [the source directory and operation notes](../india-government-job-sources.md).

Admin routes require the platform admin role. A detail route returns 404 for an unavailable posting, including a paused, closed or held listing. An outbound click is a count of site exits, not a submitted application.

`GET /candidate/job-feed` serves the unified student jobs list for subscribed candidates. The response mixes marketplace job summaries with external summaries identified by `provider`. Use the returned cursor to continue both sources. The eligibility-only filter applies to jobs whose eligibility BharatPath can evaluate. External listings have a separate detail route and apply on the company site.

**Order.** `sort` is `relevant` (the default), `newest` or `deadline`. `relevant` is the job engine's ranking of BharatPath's own jobs, eligible ones first, with company listings, which the engine does not rank, slotted in newest first (about one in four). `newest` is by posted date, latest first. `deadline` is closing soonest first (by the Indian calendar day), then jobs with no deadline, then jobs whose day has passed, newest first within each. `newest` and `deadline` are one order across BharatPath's jobs and company listings together, with no eligibility grouping; each card still says whether the candidate can apply. A cursor belongs to the order it came from: one used with another `sort` is `422 invalid_cursor`, and an unknown `sort` is a 422. A BharatPath job's deadline is `deadline` on its summary (`details.application.deadline`, `null` when none); a company listing's is `valid_through`. A BharatPath job's deadline is shown and sorted on but not enforced: past its day the job is still listed and can still be applied to. A company listing past its `valid_through` is already not shown. The count takes no `sort`; the number of jobs does not depend on their order.

`GET /candidate/job-feed/count` returns `{"count": n}` for the same filters the feed takes (`q`, `location`, `work_mode`, `skill`, `min_salary_minor`, `eligible_only`, `exclude_applied`) and no `cursor` or `limit`; a test holds the two parameter lists equal. It is the number on the filter sheet's header and button, so it is the number of jobs scrolling the feed reaches: BharatPath's own jobs are counted from the same 300-job pool the first page ranks, so the count stops at 300 of them, and company listings are counted in full. `eligible_only=true` leaves company listings out, as the feed does. It is never the score, a threshold or the gap. `location` and `skill` take several values separated by commas, for company listings as for BharatPath's own jobs.

**Company listings older than three months are not shown** (`domain.MAX_LISTING_AGE_MONTHS`, 2026-12-15). Age is the company's own posted date, else the day BharatPath first read the listing. The public list, detail, apply-click, the candidate feed and the count all follow it, and a recent twin is never hidden by an old one. Staff still see an old listing under the status `aged` ("Posted more than 3 months ago") and can filter by it. BharatPath employers' own jobs have no such rule.
