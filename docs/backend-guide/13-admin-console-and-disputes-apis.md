# 13 — The admin console and disputes: 30 endpoints, entirely missing from this series until now

Module `admin`, two surfaces: **`/admin/*`** (28 routes — our own staff
only) and **`/disputes`** (2 routes — where a candidate, employer or
college raises one). **This entire module was recorded in the API
checklist as having "no HTTP endpoints at all"** — true of `integrity`,
false of this one, and it's the single biggest gap this pass of the
backend-guide series found. Day 19 in the root `CLAUDE.md` describes why
this exists: KYB review, integrity review, tenant suspension, seat
allocation, cross-module drill-downs, disputes, audit search, staff-made
accounts, and discount codes, all in one console because they're all the
same shape of problem — *someone on our side needs to see across tenant
boundaries that RLS otherwise enforces absolutely.*

Read [01-architecture.md §5](01-architecture.md#5-tenant-isolation-keeping-companies-data-apart)
first — this entire doc is about the one deliberate, audited hole punched
through that isolation.

---

## 0. The big picture — one permission table, one bypass session, one audit row per look

**Staff are members of exactly one tenant: `PLATFORM`.** Since 2026-11-19
their membership role is a single `PLATFORM_STAFF`, and **what they may do
is the console roles they hold, each a set of permissions** -- see
[20-access-management-apis.md](20-access-management-apis.md), which
replaces the four hardcoded roles and the `CONSOLE_ROLES` capability table
this section used to show. A SUPER_ADMIN invites staff and assigns roles
at `/admin/access`; `scripts/create_platform_staff.py` makes the first one.

**The "Auth" lines below still name the old capabilities.** Each became
one or more permissions; a route needs all of the ones listed:

| Old capability | Permission(s) now |
|---|---|
| `dashboard` | `dashboard.view` |
| `kyb` | `kyb.view` (queue, submission, setting); `employers.approve_kyb` (decision) |
| `kyb_policy` | `kyb.configure` (SUPER_ADMIN only) |
| `integrity` | `integrity.view`; `integrity.resolve` (resolve) |
| `tenants` | `organisations.view` |
| `suspend` | `organisations.suspend` |
| `seats` | `institutes.manage_seats` |
| `candidate_drilldown` | `candidates.view` |
| `employer_drilldown` / `college_drilldown` | `employers.view` / `institutes.view` |
| `candidate_contact` / `candidate_resume` / `candidate_recordings` | `candidate_contact.view` / `resume.download` / `recordings.listen` |
| `sales_leads` | `candidates.leads` **and** `candidate_contact.view` |
| `disputes` | `disputes.view`; `disputes.resolve` (assign, resolve) |
| `suppress_notifications` | `notifications.suppress` |
| `audit_search` | `audit.view` (SUPER_ADMIN only) |
| `accounts` / `resend_invitation` | `accounts.create` / `accounts.resend_invitation` |
| `discounts` / `discounts_read` | `discounts.manage` / `discounts.view` |
| `search_filters` | `taxonomy.view`, `taxonomy.create`, `taxonomy.edit`, `taxonomy.import` |
| `courses` | `courses.view`, `courses.manage`, `courses.publish` |

**HIGH and CRITICAL permissions** (contacts, CVs, recordings, leads, seats,
discount codes, account creation, suspension, the audit log) **also need
`X-Access-Reason`, an enrolled authenticator and, for CRITICAL, a recent
sign-in** -- [20 §5](20-access-management-apis.md#5-the-step-up-on-high-and-critical-permissions).

**Every route names its permissions**, and an invariant test
(`tests/invariants/test_admin_console.py`) holds each one to an explicit
table and drives every route with every system role and every outsider.

**No payment gate anywhere in this doc.** Every other paid surface in this
product checks `require_active_subscription`; the console never does — it's
ours, and a dispute about a payment must not itself require one.

**Every cross-tenant read goes through the same two-step pattern:** an
audit row is written on the caller's own session first (so the *attempt* to
look is recorded even if the lookup that follows somehow fails), then the
actual read runs on a separate, read-only bypass database session
(`DATABASE_ADMIN_URL`, `SET TRANSACTION READ ONLY`) that RLS doesn't apply
to — because RLS on our staff's own connection would (correctly) show them
nothing, and there's no tenant to `SET LOCAL app.tenant_id` to when the
whole point is reading across all of them. **A drill-down or an opened
record never shows the stored raw score, a whole phone number/email, or a
CV** — only `display_value`/`band` (the same number the person themself
sees), `phone_masked`/`email_masked`, and resume *counts*, never content.

---

## 0.5 `GET /admin/dashboard` — the landing page, one request

**Auth required:** any staff role (`dashboard` capability). **Audited:** one
`admin_bypass_session_opened` row per load (`target_type: "admin_dashboard"`)
— fewer than building the page from the queue endpoints, which write one
each.

**A queue section is `null` for a role that can't open that queue.** The
page shows each person what their other capabilities already let them work:

| Section | Shown to |
|---|---|
| `kyb` | Admin, KYB Reviewer |
| `integrity` | Admin, Integrity Reviewer |
| `disputes` | Admin, Support Agent |
| `organisations` | Admin, KYB Reviewer, Support Agent (the `tenants` capability) |
| `platform_totals`, `oldest_waiting`, `throughput` | Everyone — but the last two are drawn only from the queues that caller sees |

**Response** — `200 OK`, `AdminDashboard`:
```json
{
  "generated_at": "2026-09-23T10:15:00Z",
  "kyb": { "review_required": false, "awaiting_review": 0, "awaiting_employer": 1,
           "oldest_waiting_since": null },
  "integrity": { "open": 7, "open_by_severity": { "HIGH": 2, "MEDIUM": 3, "LOW": 2 },
                 "candidates_held_back": 2, "oldest_waiting_since": "2026-09-19T06:10:00Z" },
  "disputes": { "open": 3, "in_review": 1, "unassigned": 2,
                "by_kind": { "HIRE": 1, "PAYMENT": 2, "ACCOUNT": 1, "OTHER": 0 },
                "oldest_waiting_since": "2026-09-20T11:00:00Z" },
  "organisations": { "employers": { "active": 42, "suspended": 1, "closed": 0 },
                     "colleges":  { "active": 6,  "suspended": 0, "closed": 0 } },
  "platform_totals": { "candidates": 1840, "employers": 42, "colleges": 6,
                       "jobs_published": 95, "applications": 3120, "hires": 58 },
  "oldest_waiting": [
    { "type": "INTEGRITY", "id": "...", "waiting_since": "2026-09-19T06:10:00Z",
      "detail": "INJECTED_INSTRUCTIONS", "candidate_id": "9f2e...", "candidate_name": "Asha Rao",
      "severity": "HIGH", "organisation": null, "tenant_id": null, "party": null },
    { "type": "DISPUTE", "id": "...", "waiting_since": "2026-09-20T11:00:00Z",
      "detail": "PAYMENT", "party": "EMPLOYER", "organisation": "Acme Pvt Ltd",
      "tenant_id": "...", "candidate_id": null, "candidate_name": null, "severity": null }
  ],
  "throughput": [ { "date": "2026-09-10", "intake": 2, "cleared": 1 }, "... 14 entries ..." ]
}
```

| Field | Meaning |
|---|---|
| `kyb.awaiting_review` | `SUBMITTED` or `UNDER_REVIEW` — waiting on a reviewer. Always 0 while `review_required` is false (R15: every submission is approved on arrival) |
| `kyb.awaiting_employer` | `MORE_INFO_REQUIRED` — waiting on the employer, not us |
| `integrity.candidates_held_back` | People with an **OPEN HIGH** signal. They are already out of employer search, before anyone has looked — the most urgent number on the page |
| `disputes.unassigned` | Open or in review, nobody assigned |
| `organisations` / `platform_totals.employers` | "Active employers" is `organisations.employers.active` (or `platform_totals.employers`, which every role sees) |
| `platform_totals.candidates` | Active candidate accounts. `hires` counts only hires confirmed by both sides |
| `oldest_waiting` | Up to 5, oldest first, from the KYB, integrity and dispute queues the caller sees. `detail` is the KYB state, the integrity rule, or the dispute kind. An integrity item carries `candidate_name`, the profile name as the integrity queue shows it (null until the person gives one); **never a contact**, and the other types name an organisation, never a person. Open the item for the rest |
| `throughput` | 14 **IST** days ending today (today is partial), zeros included. `intake` = items that entered those queues that day; `cleared` = items decided. Auto-approved KYB is neither |

Everything is read live on each request, never cached: a reviewer who has just
cleared an item should see it gone.

---

## 0.6 Searching and sorting every list (2026-10-21)

Every list in this doc takes **`sort`** (one of its own fields) and
**`order`** (`asc` | `desc`) beside its filters. Leave `order` out and each
sort runs its natural way: dates newest first, names A–Z, the two queues
(integrity, disputes) oldest first. An unknown `sort` is `422`.

**A cursor belongs to the filters, `sort` and `order` it was issued
under.** Change any of them and start again without one: a cursor from
another sort or order is `422 invalid_cursor`, never a page that skips or
repeats rows. **Empty values sort last whichever the order**: a nameless
account under `sort=full_name`, a never-submitted draft under
`submitted_at`, a code that never expires under `valid_until`.

**Every list has one search box, `q`** (2026-10-22; until then the
people lists took separate `name`, `email` and `phone`, which are gone). On
a list of people, `q` is tried against the name, the email **and** the
phone at once, and a row matching **any** of them is in. Other filters
narrow it (AND).

| `q` is tried as | Matches |
|---|---|
| a name | Part of the name, case-insensitive, for every role that can read the list |
| an email | Part of the address **for Admin and Support Agent** (the roles that read whole contacts, `candidate_contact`); **the whole address for anyone else**. Case and surrounding spaces ignored |
| a phone | **Only when `q` looks like a phone number** (digits, with spaces, `+`, `-`, `.` or brackets and nothing else). Its digits are matched: part of the number for Admin and Support Agent, the whole E.164 number for anyone else. A candidate's phone is the account's, else the one given at onboarding. `ravi 2024` is never read as a phone |

**Why the whole contact for other roles:** the Integrity Reviewer lists
candidates with contacts masked. If part of an address matched for them,
searching `a`, `ab`, `abc`… would spell the hidden address out one letter
at a time (`domain.partial_contact_search`). `%` and `_` are always
characters, never wildcards.

**Dates are IST days, both ends inclusive.** A range that ends before it
starts is `422 invalid_date_range`.

| List | Search | Filters (new in **bold**) | `sort` (default first) |
|---|---|---|---|
| List | `q` matches | Filters (new in **bold**) | `sort` (default first) |
|---|---|---|---|
| `GET /admin/candidates` | Name, email or phone | **`city`** (part), `status`, **`created_from`/`created_to`** | `created_at`, `full_name` |
| `GET /admin/leads` | Name, email or phone | `stage`, **`signed_up_from`/`signed_up_to`** | `created_at`, `full_name`, `last_downloaded_at` |
| `GET /admin/kyb/submissions` | Part of the organisation's name | `state`, **`created_from`/`created_to`** | `created_at`, `submitted_at`, `organisation` |
| `GET /admin/integrity/signals` | The candidate's name, email or phone | `state`, `severity`, **`rule_id`, `created_from`/`created_to`** | `created_at`, `severity` (HIGH first, each severity oldest first) |
| `GET /admin/tenants` | Part of the organisation's name, or an active member's email or phone | `type`, `status`, **`created_from`/`created_to`** | `name`, `created_at` |
| `GET /admin/disputes` | The raiser's name (candidates have one), email or phone | `state`, `kind`, `party`, **`assigned_to`, `created_from`/`created_to`** | `created_at`, `resolved_at` |
| `GET /admin/audit-events` | — (no `q`) | as before | `order` only (`desc` default) |
| `GET /admin/discount-codes` | Part of the code or label | `audience`, **`status`** (repeatable; as worked out now), **`created_from`/`created_to`** | `created_at`, `code`, `valid_until` |
| `GET /admin/discount-codes/{id}/redemptions` | The paying account's email or phone | **`subscriber_type`, `redeemed_from`/`redeemed_to`** | `redeemed_at`, `amount_minor` |
| `GET /admin/search-filters` | In the key or an alias | `kind`, `include_inactive`, **`featured`** | `key` (kind, then key), `label`, `created_at` |

**Audited lists say how they were searched, never what for.** The
candidate list, the leads and the integrity queue add `searched`,
`partial_contact`, `sort` and `order` to their audit row's metadata. What
was typed into `q` is never written.
`GET /admin/tenants` and the dispute queue stay unaudited: their rows name
organisations and ids, not people.

**Cursors issued before 2026-10-21 are refused** (`invalid_cursor`): they
carry no sort. A client that kept one starts the list again.

---

## 1. KYB review — `GET/POST /admin/kyb/*`

**Auth:** `kyb` capability (Admin or KYB Reviewer).

### `GET /admin/kyb/submissions` — every submission, newest first

**Request:** `?state=`, `cursor`, `limit` (max 100), all optional, plus
`q` (part of the organisation's name), dates and sort in [§0.6](#06-searching-and-sorting-every-list-2026-10-21).

**Response** — `200 OK` (`KybSubmissionsPage`):
```json
{
  "items": [
    { "id": "...", "tenant_id": "...", "organisation": "Acme Pvt Ltd", "state": "APPROVED", "form_version": "kyb-v3", "submitted_at": "...", "reviewed_at": "...", "auto_approved": true, "created_at": "...", "review_count": 0, "after_rejection": false }
  ],
  "next_cursor": null,
  "review_required": false
}
```
`review_count` (2026-10-10) is how many decisions have been made on the
submission: **above zero on a `SUBMITTED` row means it was sent back and
corrected**, so show it as "Resubmitted". `after_rejection: true` means the
organisation started this one after a rejection.

`review_required` mirrors the live `kyb.require_approval` config row
(see [07-kyb-apis.md](07-kyb-apis.md)). **While it's `false`, this whole list is a historical
record, not a queue** — every submission arriving was approved on the spot
(R15), and `auto_approved: true` says exactly that on each row.

### `GET /admin/settings/kyb-approval` — manual or automatic KYB

**Auth:** `kyb` capability (Admin or KYB Reviewer). Added 2026-10-09.

**Response** — `200 OK` (`KybApprovalMode`):
```json
{ "review_required": false }
```
`true` is **manual**: every new submission waits in the queue above for a
reviewer. `false` is **automatic**: a complete submission is approved as it
arrives. It is the same value as `review_required` on the list.

### `PUT /admin/settings/kyb-approval` — switch it (audited)

**Auth:** `kyb_policy` capability, **Admin only**. A KYB Reviewer can see
the switch but cannot turn their own queue off.

**Request body** (`KybApprovalMode`):
```json
{ "review_required": true }
```
**Response** — `200 OK`, the mode now in force, same shape.

- **It applies to the next submission.** Switching to automatic does
  *not* approve anything already waiting at `SUBMITTED` / `UNDER_REVIEW`.
  A reviewer still decides those. Switching to manual does not un-approve
  anyone.
- Each real change writes a new version of the `kyb.require_approval`
  config row and an audit row (`kyb_approval_mode_changed`). Sending the
  mode already in force writes nothing.
- If the stored row is malformed, `GET` answers `500 kyb_config_invalid`.
  A `PUT` replaces the bad row, so that's how it gets fixed.

### `GET /admin/kyb/submissions/{id}` — one, with its answers and documents (audited)

**Response** — `200 OK`, `KybSubmissionResponse` — the same shape
[07-kyb-apis.md](07-kyb-apis.md)'s own `GET /employer/kyb` uses for the
organisation itself (full form answers and document metadata). `404
kyb_submission_not_found` outside this id.

Since 2026-10-10 it also carries:
- **`documents[].url`**, a short-lived link to each uploaded file, for the
  eye icon (the open itself is audited);
- **`reviews`**, every earlier decision with its reason and flags;
- **`changed_since_last_review`**: `{"fields": [...], "documents": [...]}`
  changed since the last decision. **On a resubmission, this is what to
  re-check**, so highlight those rows. `null` before the first decision.

### `POST /admin/kyb/submissions/{id}/decision` — record a decision

**Request body** (`KybDecisionRequest`):
```json
{
  "decision": "MORE_INFO_REQUIRED",
  "reason": "The PAN does not match the card.",
  "flags": [
    { "field": "pan", "note": "Use the PAN printed on the card" },
    { "field": "doc_pan", "note": "The scan is unreadable" }
  ]
}
```
- **`MORE_INFO_REQUIRED` is the "Send back" button**: the organisation
  corrects the same submission and submits it again, and it returns to the
  queue showing what changed.
- **`REJECTED` is final** for this submission. The organisation's next one
  starts filled in from it, answers and documents included.
- **`flags`** (optional, up to 40) name the form fields or document types
  (`doc_pan`, `doc_gst`, …) to correct, each with an optional note, for those
  two decisions only. `422 kyb_flag_unknown_field`, `kyb_flag_duplicate`, or
  `kyb_flags_not_allowed` (on an approval); `params.fields` names them.
- Owners are notified in-app and by email, with your reason.
`decision` is one of `UNDER_REVIEW` / `APPROVED` / `REJECTED` /
`MORE_INFO_REQUIRED`. `reason` is what the organisation reads back on its
own `GET /employer/kyb` — required in practice for anything but a plain
approval, since "rejected, no reason given" tells an employer nothing to
act on.

**Response** — `200 OK`, the updated `KybSubmissionResponse`. Only a
submission actually awaiting review can be decided — this is the human
half of invariant 8, the machine half being the database trigger on
`employers.kyb_status` covered in [07-kyb-apis.md](07-kyb-apis.md).

---

## 2. Integrity review — `GET/POST /admin/integrity/*`

**Auth:** `integrity` capability (Admin or Integrity Reviewer).

### `GET /admin/integrity/signals` — the review queue, oldest first

**Request:** `?state=OPEN` (default; also `CLEARED`/`CONFIRMED`),
`?severity=HIGH` (optional filter), `cursor`, `limit`, plus the candidate
search `q`, `rule_id`, dates and sort in [§0.6](#06-searching-and-sorting-every-list-2026-10-21).
The Integrity Reviewer finds a candidate by their whole email or phone,
never part of one.

**Response** — `200 OK` (`IntegritySignalsPage`):
```json
{ "items": [{
    "id": "...", "candidate_id": "...", "resume_version_id": "...",
    "rule_id": "HIDDEN_TEXT", "rule_title": "Hidden text",
    "rule_description": "Part of the CV is invisible to a person reading it -- ...",
    "rule_version": "v1-2026-09-11", "thresholds_version": "default",
    "severity": "HIGH", "state": "OPEN", "hides_candidate": true,
    "created_at": "...", "resolved_at": null, "resolved_by": null,
    "resolved_by_email": null, "resolution_note": null,
    "candidate": { "id": "...", "status": "ACTIVE", "full_name": "Asha Rao", "photo_url": null,
                   "phone_masked": "+91******3210", "email_masked": "a***@example.com" },
    "other_open_signals": 1
  }], "next_cursor": null }
```
**Show `rule_title` and `rule_description`; never map `rule_id` to words
yourself.** The ids are upper case, and these are all eight:

| `rule_id` | Severity | Hides the candidate? |
|---|---|---|
| `INJECTED_INSTRUCTIONS` | HIGH | Yes, while OPEN or CONFIRMED |
| `HIDDEN_TEXT` | HIGH | Yes, while OPEN or CONFIRMED |
| `EMPLOYMENT_DATES_IN_FUTURE` | MEDIUM | No |
| `OVERLAPPING_FULL_TIME_ROLES` | MEDIUM | No |
| `CLAIMED_EXPERIENCE_EXCEEDS_TIMELINE` | MEDIUM | No |
| `FABRICATED_PLATFORM_SCORE` | MEDIUM | No |
| `SENIOR_TITLE_SHORT_TENURE` | LOW | No |
| `UNEVIDENCED_SKILL_LIST` | LOW | No |

Read `hides_candidate` for the badge rather than working it out from
severity and state.
**Oldest first, not newest** — the opposite ordering from every other
queue in this doc, because a HIGH signal removes a candidate from employer
search the instant it's raised (see the root `CLAUDE.md`'s note on
severity design); the queue is meant to be worked down front-to-back so the
oldest suppression is the first one resolved.

### `GET /admin/integrity/signals/{id}` — one signal with its evidence (audited)

**Response** — `200 OK` (`IntegritySignalDetail` — everything the row above
has, plus):

| Field | What it is |
|---|---|
| `finding` | **What the rule saw, as one sentence. Show this first.** e.g. *"Full-time roles held at the same time: Infosys and TCS for 1 year 5 months."* Built from `evidence`, so it can name employers from the CV. `null` when the stored evidence cannot be read; fall back to `evidence` then |
| `next_steps` | What the reviewer checks and decides, in order, as a list of sentences. Render it as a numbered list above the Clear / Confirm buttons. **The last step says what Clear and Confirm do for this rule**: for the six MEDIUM and LOW rules neither one changes what anyone sees, and the reviewer needs to know that |
| `evidence` | The raw data behind `finding`, keyed by the rule. For a "show raw data" toggle, not the main view |
| `resume_version` | The CV version flagged: `id`, `source`, `created_at`, `confirmed_at`, `is_latest` (false once the candidate re-uploaded). The CV itself is `GET /admin/candidates/{candidate_id}/resume` (§4) |
| `score` | `display_value`, `band`, `computed_at`. A signal never moves it |
| `visible_to_employers` | Whether employers can find this candidate now, all signals considered |
| `other_signals` | Every other signal on this candidate, newest first (`id`, `rule_id`, `rule_title`, `severity`, `state`, `hides_candidate`, `created_at`) |

`evidence`, `finding` and `next_steps` are **never in the queue above**: they
can quote the CV, which is exactly why opening one is audited.

### `POST /admin/integrity/signals/{id}/resolve` — clear or confirm

**Request body** (`ResolveSignalRequest`):
```json
{ "outcome": "CLEARED", "note": "Hidden text was leftover template formatting, not an injection attempt." }
```
**Response** — `200 OK`, the updated `IntegritySignalDetail` (with `finding`
and `next_steps`; without `candidate`, `resume_version`, `score` and
`other_signals` — re-open the signal for those).
`CLEARED` returns a HIGH-flagged candidate to employer search;
`CONFIRMED` keeps them suppressed. **Neither one ever moves a score** —
SRS 1.4.5, and this is the human decision the whole
`integrity`-never-imports-`scoring` boundary exists to make safe. A
decision here is final — there's no re-open.

---

## 3. Tenants, suspension, seats — `/admin/tenants/*`, `/admin/colleges/{id}/seats`

### `GET /admin/tenants` — employers and colleges by name

**Auth:** `tenants` capability. **Request:** `?type=EMPLOYER|COLLEGE`,
`?status=ACTIVE|SUSPENDED|CLOSED`, `?q=` (name search), `cursor`, `limit`,
dates and sort in [§0.6](#06-searching-and-sorting-every-list-2026-10-21). `q` also matches an
active member's email or phone; a KYB Reviewer matches a member's whole
address only.

**Response** — `200 OK` (`TenantsPage`):
```json
{ "items": [{ "id": "...", "type": "EMPLOYER", "name": "Acme Pvt Ltd", "status": "ACTIVE", "created_at": "..." }], "next_cursor": null }
```

**There is no `?type=CANDIDATE`, and it answers `422`.** A candidate is not
a tenant: they hold no membership and belong to no organisation, so there
is no `tenants` row to list (`identity.domain.TENANT_TYPES` is `EMPLOYER`,
`COLLEGE`, `PLATFORM`, and `PLATFORM` is never listed). Candidates are
listed by [`GET /admin/candidates`](#get-admincandidates--find-a-candidate-audited),
which is audited where this list is not, because every row names a person.

### `POST /admin/tenants/{id}/suspend` — stop an organisation operating, immediately

**Auth:** `suspend` (Admin only).

**Request body** (`SuspendTenantRequest`):
```json
{ "reason": "Repeated KYB documents flagged as forged." }
```
`reason` (3–500 chars) is kept on the suspension row for whoever lifts it
later — **never** copied into the audit trail or an event, because it's
free text naming a specific organisation and its problem.

**Response** — `201 Created` (`SuspensionResponse`):
```json
{ "id": "...", "tenant_id": "...", "reason": "...", "suspended_by": "...", "suspended_at": "...", "lifted_by": null, "lifted_at": null }
```
**`409 identity_tenant_already_suspended`** if it's already suspended —
this row and `tenants.status` are kept in lockstep by a database trigger
(`guard_tenant_suspension_write`) specifically so nobody can set `status`
by hand and drift the two apart; the trigger refuses a suspend-on-suspend
the same way it would refuse a hand-edited status.

**What actually happens:** every member of that organisation is refused on
their **very next request** — despite the 60-second membership cache from
[01-architecture.md §4](01-architecture.md#4-authentication-who-is-this-and-what-can-they-do),
because suspension flags the tenant (`membership.mark_tenant_changed`) so
cached rows are distrusted immediately rather than merely expiring. The
organisation's jobs come off the candidate board and its applications stop
accepting new candidates. **Nothing is deleted.** The one tenant this can
never target is `PLATFORM` itself — there's no path to suspending our own
staff's home tenant.

### `POST /admin/tenants/{id}/reinstate` — lift a suspension

**Auth:** `suspend`. **Request:** no body.

**Response** — `200 OK`, the `SuspensionResponse` now with `lifted_by`/
`lifted_at` filled in. **`409 identity_tenant_not_suspended`** if there was
nothing to lift.

### `GET /admin/tenants/{id}/suspensions` — history, newest first

**Auth:** `tenants`. **Response** — `200 OK`, array of `SuspensionResponse`
— every suspend/reinstate cycle this organisation has ever been through,
never just the current one.

### `PUT /admin/colleges/{id}/seats` — set a college's seat allowance

**Auth:** `seats` (Admin only).

**Request body** (`AllocateSeatsRequest`):
```json
{ "seats": 500 }
```
**Response** — `200 OK` (`SeatAllocationResponse`):
```json
{ "allocated": 500, "used": 312, "filled": 8 }
```
`filled` is how many *already-linked, waiting* students this specific
change seated (longest-linked first) — raising the allowance can
immediately activate students who'd linked to the college before a seat
existed for them. **Errors carry their own codes rather than a generic
422**: `college_seats_below_used` (can't set the allowance under what's
already occupied) and `college_seats_exceed_plan` (can't set it above what
the college's live subscription plan actually pays for,
`seat_allowance`) — this is the one place a tenant id in the path is
legitimate, because it names *which* college's own allowance is being read
back against its own plan, not a value trusted to grant access on its own.

---

## 3b. Search filter catalogue — `/admin/search-filters` (2026-09-24)

Capability `search_filters` (PLATFORM_ADMIN and SUPPORT_AGENT). The skills
and cities the employer search panel suggests
([05](05-jobs-and-discovery-apis.md) §8b). **The catalogue suggests; it
never restricts** what employers can search for. And **suggestions come
from here, never from candidates' own skills**: a rare skill in a dropdown
would say somebody has it.

An option (`SearchFilterOptionResponse`):
```json
{
  "id": "…", "kind": "CITY", "label": "Bengaluru", "key": "bengaluru",
  "aliases": ["Bangalore"], "state_code": "KA",
  "featured": true, "sort_order": 10, "active": true,
  "created_by": "…", "updated_by": "…", "created_at": "…", "updated_at": "…"
}
```
`kind` is `SKILL` or `CITY`; a city needs `state_code`, a skill has none.
`key` is derived from the label. Choosing an option searches its label, key
and every alias. `featured` options (at most 40 per kind) show on the panel
before anything is typed; lower `sort_order` first.

**One spelling, one option per kind**: a label or alias another option
already holds, switched off or not, is `409 search_filter_option_conflict`
naming the spelling. Options are **switched off, never deleted** (there is
no DELETE).

| Route | What it does |
|---|---|
| `GET /admin/search-filters` | List, by kind then key. Query `kind`, `q` (in the key or an alias), `include_inactive`, `cursor`, `limit`. Returns `{ items, next_cursor, catalogue_version }`. |
| `POST /admin/search-filters` | Add one: `{ kind, label, aliases?, state_code?, featured?, sort_order? }`. `201`. `422 search_filter_option_invalid` with a reason. |
| `POST /admin/search-filters/import` | Add up to 500 at once, `{ "items": [ … ] }`, **all or none**: one bad item refuses the lot, with `params.index` (422) or the clashing spellings (409). `201 { items }`. |
| `GET /admin/search-filters/{option_id}` | One option. |
| `PATCH /admin/search-filters/{option_id}` | Change any of `label`, `aliases` (replaces the whole list), `state_code`, `featured`, `sort_order`, `active`. |

Every change is audited. `catalogue_version` starts `placeholder-` while the
starter lists are ours, not the client's.

## 4. Drill-downs — `GET /admin/{candidates,employers,colleges}/{id}`

**The read-everything-about-one-entity screens.** Each is audited on
every open, re-opens included — invariant 7′ applied to staff exactly as
it's applied to an employer's candidate reveal.

Employers and colleges are found through `GET /admin/tenants` (§3).
Candidates are not tenants, so they have their own list, next.

### `GET /admin/candidates` — find a candidate (audited)

**Auth:** `candidate_drilldown` capability — whoever may open a candidate
may find one (Admin, Support Agent, Integrity Reviewer; a KYB Reviewer gets
`403`).

**Request** — all optional:

| Param | Meaning |
|---|---|
| `status` | `ACTIVE` \| `SUSPENDED` \| `DELETED` (an erased account: its row stays, emptied, so its name and contacts come back `null`) |
| `q` | One search box (§0.6): part of the full name, or the email, or the phone (when `q` looks like a phone number). Part of an email or phone for Admin and Support Agent; **the whole address or number** for the Integrity Reviewer, who sees contacts masked. Case-insensitive; `%` and `_` are matched literally, not as wildcards. The phone is the account's, else the one given at onboarding |
| `city` | Part of the city |
| `created_from`, `created_to` | Signed up between these IST days, both inclusive |
| `sort`, `order` | `created_at` (default, newest first) or `full_name` (A–Z; unnamed accounts last) — §0.6 |
| `cursor`, `limit` | Keyset paging, `limit` 1–100 (default as elsewhere) |

Newest account first by default. **Only candidate accounts**: a business
account (employer, college or staff) never appears, even searched for by
its exact email. `phone_masked` is the account's number, else the
onboarding one, masked the same way.

**Response** — `200 OK` (`CandidatesPage`):
```json
{
  "items": [{
    "id": "...", "status": "ACTIVE",
    "full_name": "Priya Sharma", "city": "Pune", "state_code": "MH",
    "phone_masked": "+91******3210", "email_masked": "p***@example.com",
    "created_at": "2026-09-20T10:15:00Z"
  }],
  "next_cursor": "eyJ0Ijoi..."
}
```
`full_name`, `city`, `state_code` are `null` until the candidate has given
them. **Deliberately not on the row:** the score or band, the CV,
subscription, applications — every one of those is behind the drill-down
below, which audits the one person opened. The list is for picking
someone, not for reading them.

**Audited on every page**: one `admin_bypass_session_opened` row, target
type `candidates`, metadata `{"view": "candidates", "status": ..., "by_name":
true|false, "partial_contact": true|false, "by_city": true|false, "sort": ...,
"order": ...}` (`by_name` is `searched` since 2026-10-22: whether `q` was
given). **What was typed is not recorded** — a name or an email address is
personal data, and the audit log holds ids. The row says *that* this person
searched, and how, not *for whom*.

`422 invalid_cursor` for a mangled cursor or one from another sort;
`422` (FastAPI's
shape) for a bad `status` or `sort`.

### The sales follow-up list — `/admin/leads` (2026-10-13)

Who signed up, or downloaded a built resume, and has not paid, with the
**unmasked** phone and email to call them on. Capability `sales_leads`
(admin and support, the same roles as `candidate_contact`). Audited on
every page. The stages, fields and filters are in
[18 §5](18-resume-builder-apis.md#5-console-the-sales-follow-up-list).

### `GET /admin/candidates/{user_id}` — `candidate_drilldown` capability

**Response** — `200 OK` (`CandidateDrilldown`):
```json
{
  "id": "...", "status": "ACTIVE", "locale": "hi", "created_at": "...",
  "full_name": "John Doe", "city": "Bangalore", "state_code": "KA",
  "phone_masked": "+91******3210", "email_masked": "j***@example.com",
  "score": { "display_value": 812, "band": "SOLID", "computed_at": "...", "scores_computed": 1 },
  "resume": { "files": 2, "versions": 3, "last_confirmed_at": "..." },
  "visible_to_employers": true,
  "integrity_signals": [{ "severity": "LOW", "state": "CLEARED", "count": 1 }],
  "applications_by_stage": { "SUBMITTED": 1, "HIRED": 1 },
  "hire_disputes": 0,
  "subscription": { "state": "ACTIVE", "plan_code": "CANDIDATE_MONTHLY", "current_period_end": "..." },
  "college_links": [{ "tenant_id": "...", "college": "IIT Example", "scope": "ROSTER", "granted_at": "..." }],
  "seat_held": true,
  "disputes_by_state": {}
}
```
`404 admin_candidate_not_found` for a bad id. **Notice what's absent even
here, at the deepest cross-tenant view in the whole system**: no field
named anything with "raw" in it — `score.display_value` is the exact same
number the candidate's own `GET /candidate/score/me` returns, never the
internal value — and `resume` counts files and versions but includes no
content. A CV is never read from this screen, only counted.

### The full candidate page — `GET /admin/candidates/{user_id}/…` (2026-09-29)

The client asked for one page per student with everything on it. It is
**seven endpoints, not one**, so that each larger reveal is its own
permission and its own audit row — a member of staff checking where an
application stands has not thereby read a CV or listened to anyone.

| Endpoint | Capability (roles) | What it returns |
|---|---|---|
| `GET /admin/candidates/{user_id}/onboarding` | `candidate_contact` (admin, support) | Everything given at sign-up and on the profile, **phone and email unmasked**, questionnaire answers in words, college links, and `photo_url` (their profile photo, a link that expires; 2026-10-09) **`private_answers`** (2026-12-29): the salary, notice period, industry and course type of every job and study. `records.jobs` has one for each job of `career.professional.experience` that is not an internship, `records.education` one for each study, in their order. `about_job` and `about_study` say which of them the single answers in `career.details` are about; `null` when nothing says which, and then show those answers on their own and beside none. Null until a resume is approved. |
| `GET /admin/candidates/{user_id}/resume` | `candidate_resume` (+ integrity reviewer) | The newest CV version and the newest confirmed one (what the score was built from): text or form fields, and the uploaded file by presigned GET. Its jobs and studies come in printed order, with `study_levels` as a heading for each study (2026-12-29) |
| `GET /admin/candidates/{user_id}/score-timeline` | `candidate_drilldown` | Every score, oldest first |
| `GET /admin/candidates/{user_id}/interviews` | `candidate_drilldown` | Every mock-interview session |
| `GET /admin/candidates/{user_id}/interviews/{session_id}/recordings` | `candidate_recordings` (admin, support) | One presigned GET per answer, with the question and transcript |
| `GET /admin/candidates/{user_id}/courses` | `candidate_drilldown` | Purchase, lessons watched, percent, completion |
| `GET /admin/candidates/{user_id}/applications` | `candidate_drilldown` | Every application with job, employer and stage, plus analytics |

The score timeline shows **what the candidate saw**, never the stored number:
```json
{ "points": [
  { "computed_at": "...", "display_value": 760, "band": "DEVELOPING", "change": null, "cause": "FIRST_SCORE" },
  { "computed_at": "...", "display_value": 780, "band": "DEVELOPING", "change": 20, "cause": "RESUME_CHANGED" },
  { "computed_at": "...", "display_value": 800, "band": "SOLID", "change": 20, "cause": "ADD_ON" }
] }
```
`cause` is `FIRST_SCORE`, `RESUME_CHANGED` (a new confirmed CV), `ADD_ON` (an
interview or the course) or `RECOMPUTED`. The candidate is not shown this
history (the client declined it); staff are, so "why did my score drop?" has
an answer.

The applications part carries the same analytics a college sees per student:
```json
{ "items": [ { "id": "...", "job_title": "Warehouse Supervisor", "employer_name": "Acme Pvt Ltd",
               "stage": "INTERVIEW", "applied_at": "...", "interview_at": "..." } ],
  "analytics": { "total": 3, "open": 1,
                 "by_stage": { "SUBMITTED": 0, "INTERVIEW": 1, "REJECTED": 2, "...": 0 },
                 "reached": { "SHORTLISTED": 3, "INTERVIEW": 2, "DECISION": 0, "HIRED": 0 } } }
```
`reached` counts applications that were ever at each milestone, wherever
they are now.

### Building the course — `/admin/courses`, `/admin/course-modules/*`, `/admin/course-lessons/*`

`POST /admin/courses` creates one (`courses.manage`, 2026-12-14).

Capability `courses`, PLATFORM_ADMIN only: a lesson counts toward a score
once watched, so what the course contains, and when it goes on sale, is the
admin's alone. The walk-through (modules → YouTube or uploaded lessons →
publish) is in [08](08-billing-subscriptions-courses-apis.md) §7. Every change
writes a `course_content_changed` audit row.

#### Assessments — `/admin/courses/{code}/assessments`, `/admin/course-assessments/*` (2026-12-21)

A learner watches the videos and then takes assessments: one after a **video**,
one after a **module**, one after the **whole course**. Passing every required
one, as well as watching every video, is what completes the course
([08](08-billing-subscriptions-courses-apis.md) §5c-§5f is the learner's side).
`courses.manage` builds and edits; `courses.publish` makes one live;
`courses.view` sees **summaries and never an answer**. Every write is a
`course_content_changed` audit row naming the course and the assessment and what
changed (`created`, `fields` with the field names, `published` true/false,
`attempts_reset` with the learner's id, `marks`) -- **never a question or an answer**.

- **`POST /admin/courses/{code}/assessments`** (201, `courses.manage`) --
  `{ "anchor_kind": "LESSON"|"MODULE"|"COURSE", "lesson_id"?, "module_id"?, "title",
  "required": true, "pass_percent": 70, "max_attempts": 3, "cooldown_hours": 24,
  "review_policy": "AFTER_PASS_OR_EXHAUSTED", "weight"?, "definition": {...} }` ->
  `AdminAssessmentView`. A **draft**, which may be unfinished. `LESSON` needs
  `lesson_id`, `MODULE` needs `module_id`, `COURSE` neither (`422
  assessment_anchor_invalid`); a video or module of another course is `404`.
- **The definition** is one document: `{ "marks_mode": "AUTOMATIC"|"MANUAL",
  "questions": [...] }`. Three question types, all objective:
  `SINGLE` `{ key, type, prompt, options: [{key, text}], correct: "<option key>", reason? }`,
  `MULTI` the same with `correct: ["<key>", ...]` (the learner must pick **exactly**
  that set), and `NUMBER` `{ key, type, prompt, value: "12.5", tolerance: "0",
  tolerance_kind: "ABSOLUTE"|"PERCENT", unit? }` (numbers travel as text). `reason`
  is shown with the answer when the review policy allows it. In `MANUAL`, each
  question carries `marks` (1-100); in `AUTOMATIC` every question is worth 1 and any
  typed `marks` is kept but ignored. Control characters are dropped, not refused.
- **`GET /admin/course-assessments/{id}`** (`courses.manage`) -> `AdminAssessmentView`
  with the whole `definition`, answers and reasons included. `GET /admin/courses`
  carries `AdminAssessmentSummary` entries (counts, never the definition) and the
  course's `marks_mode`; each lesson there has a `weight`.
- **`PATCH /admin/course-assessments/{id}`** (`courses.manage`) -- any of `title`,
  `required`, `pass_percent`, `max_attempts`, `cooldown_hours`, `review_policy`,
  `weight`, `active`, `sort_order`, `definition`; a field left out stays. **Where it
  sits and whether it is live are not edits** (`status`, `anchor_kind`, an anchor:
  `422`). A `definition` **adds the next version**: an attempt already open finishes
  on its own version, a learner who has not passed takes the newest. A published
  assessment must stay publishable (`409 assessment_not_publishable`).
- **`PUT /admin/course-assessments/{id}/published`** `{ "published": true }`
  (`courses.publish`). Publishing needs the platform switch `courses.assessments`
  on (`409 assessments_disabled`; it ships off until the apps that take assessments
  are out), a complete document, and a live video or module
  (`409 assessment_not_publishable`, `params.issues`: `no_questions`, `text_missing`,
  `question_needs_two_options`, `manual_marks_missing`, `anchor_inactive`, ...).
  Taking one down is always allowed, and **anyone who had done everything else is
  completed at that moment** (so is anyone when it is switched off or made
  optional with `PATCH`): neither of a learner's own triggers would fire again.
  **A video or module that a published assessment
  follows cannot be switched off** (`409 assessment_anchor_active`): take the
  assessment down first.
- **`POST /admin/course-assessments/{id}/reset`** `{ "user_id" }` (204,
  `courses.manage`): a fresh round for that learner only -- earlier failures stop
  counting and a cooldown ends. A pass is not undone. `404` for an unknown learner.
- **`POST /admin/course-assessments/{id}/preview`** `{ "answers": { "q1": "b" } }`
  (`courses.manage`) -> `{ percent, passed, review }`. Graded in memory, a draft
  included: **no attempt, no answer row, no audit entry**.
- **`PUT /admin/courses/{code}/marks`** `{ "mode": "AUTOMATIC"|"MANUAL", "weights"?:
  { "<lesson or assessment id>": 1-100 } }` (`courses.manage`) -> `AdminCourseView`.
  AUTOMATIC counts every video and required assessment the same; MANUAL uses the
  weights, the average of those set standing in for one that is not. **Weights shape
  the percentage only, never whether the course is complete.** Switching back to
  AUTOMATIC keeps what was typed. `422 course_marks_invalid` (`params.reason`:
  `mode_unknown`, `weight_out_of_range`, `unknown_item`) saves nothing.

#### One course's analytics — `/admin/courses/{code}/analytics`, `/learners` (2026-12-22)

The **Analytics** tab inside a course. All three need `courses.view`, and each
request is one `admin_bypass_session_opened` audit row (`view`: `course_analytics`,
`course_learners` or `course_learner`) naming the course, never a search.

A learner is a **person** and a course is its **code**: buying two versions is one
row, dated from the first. Suspended and erased accounts are in neither the counts
nor the list. Everyone is in exactly one status:

| `status` | Means |
|---|---|
| `COMPLETED` | The completion is on record. It stays, whatever is added to the course later |
| `NOT_STARTED` | Bought it and never opened it. Buying is not activity |
| `IN_PROGRESS` | Active in the last 7 days |
| `STALLED` | Nothing for 7 days or more: the reminders' own `inactive_after_days`, so the people called stalled are the ones being reminded |
| `INACTIVE` | Nothing for 30 days or more |

Activity is a new position in a video, or an assessment attempt started or
submitted. `days_inactive` counts whole 24-hour periods since the last one, or since
buying when there is none.

- **`GET /admin/courses/{code}/analytics`** -> the counts by status,
  `average_percent`, `average_days_to_complete`, `lessons` (how many opened and
  finished each) and `assessments` (learners who attempted and passed, attempts,
  the average best mark, and per question `position`, `attempts`, `correct_rate`).
  Averages and rates are `null` while there is nothing to average, never `0`.
  Question figures are for the **newest version** only.
- **`GET /admin/courses/{code}/learners`** -- `status` (repeatable), `q`, `sort`
  (`purchased_at` default, `last_activity_at`, `percent`, `full_name`), `order`,
  `cursor`, `limit`. `last_activity_at` runs from the person away longest, and puts
  those who never opened the course last either way.
- **`GET /admin/courses/{code}/learners/{user_id}`** -> the same row, every lesson
  with how far they got, and every assessment with its state (as the learner sees
  it, or `TAKEN_DOWN`) and each attempt's percent and verdict. To give someone fresh
  attempts, use `POST /admin/course-assessments/{id}/reset`.

Every learner row carries `last_nudge_at`, the latest reminder about this course,
or `null`.

**Phone and email are masked for every role**, `candidate_contact.view` included:
that permission asks for a reason and an authenticator, and these routes do not.
Open the candidate's page for the whole contact. **No question, option or answer is
here** either: `courses.view` does not read an assessment's content.

404 `course_not_found` for an unknown code, 404 `learner_not_found` for someone who
has not bought it.

#### Who looked and who bought — `/admin/courses/{code}/funnel` (2026-12-22)

`courses.view`, one audit row each (`view`: `course_funnel`, `course_funnel_people`),
and the same masking, search and cursor rules as the learners list. `start` and `end`
are Indian calendar days, the last 30 by default; 422 `analytics_window_invalid`.

- **`GET /admin/courses/{code}/funnel`** -> `viewed`, `checkout_started`,
  `checkout_abandoned`, `bought`, `window` and `note`. **Each number is the people who
  reached that step in these dates, not one group followed through**, so `bought` can
  be larger than `viewed`; show `note` beside them.
- **`GET /admin/courses/{code}/funnel/people`** -- `stage` (required: `VIEWED`,
  `CHECKOUT_STARTED`, `CHECKOUT_ABANDONED`), `start`, `end`, `q`, `sort` (`at` default,
  `full_name`), `order`, `cursor`, `limit`. As many people as the number says, with
  `at`, `bought` (they own it today) and `last_nudge_at`.

| Step | Means |
|---|---|
| `VIEWED` | Opened the course for the first time without owning it. Recorded from the day migration `0047` is applied; there is nothing before it |
| `CHECKOUT_STARTED` | A payment for the course was created |
| `CHECKOUT_ABANDONED` | That payment failed, or is still unpaid after 30 minutes (`PAYMENTS_CHECKOUT_REUSE_MINUTES`), and they have not bought the course |

A person is counted once in a step, whichever versions of the course they looked at.

### `GET /admin/employers/{tenant_id}` — `employer_drilldown` capability

**Response** — `200 OK` (`EmployerDrilldown`): organisation identity, KYB
status and its `latest_kyb` summary, `members_by_role`, `jobs_by_status`,
`applications_by_stage`, `subscription`, `suspension` (if any),
**`candidates_viewed_last_day` / `_last_30_days`** (distinct candidates
opened through the reveal — the same counting rule as the organisation's
own view caps in [05-jobs-and-discovery-apis.md](05-jobs-and-discovery-apis.md)),
`view_anomaly_flags_last_30_days`, `disputes_by_state`. `404
admin_organisation_not_found` for a bad or wrong-type id.

### `GET /admin/colleges/{tenant_id}` — `college_drilldown` capability

**Response** — `200 OK` (`CollegeDrilldown`): identity, onboarding/
verification state, `members_by_role`, `seats` (allocated/used/plan
allowance), `live_referral_codes`, **`connected_students`** (live ROSTER)
and **`individually_visible`** (live INDIVIDUAL) — the exact same two
counts the college's own [11-college-analytics-apis.md](11-college-analytics-apis.md)
overview shows it about itself, `roster_imports_by_state`,
`invitations_by_state`, `subscription`, `suspension`, `disputes_by_state`.

### `POST /admin/users/{user_id}/notification-suppressions` — stop messages on a channel

**Auth:** `suppress_notifications`.

**Request body** (`SuppressRequest`):
```json
{ "channel": "EMAIL", "reason": "BOUNCED" }
```
`channel`: `SMS` / `EMAIL` / `PUSH` / `ALL`. `reason`: `BOUNCED` /
`COMPLAINED` / `SUPPORT_REQUEST`.

**Response** — `200 OK` (`SuppressResponse`):
```json
{ "user_id": "...", "channel": "EMAIL", "created": true }
```
`created: false` if that channel was already suppressed. **This is our
own decision, kept apart from the person's own preferences** in
[14-notifications-inbox-apis.md](14-notifications-inbox-apis.md) — a
bounced address or a complaint is us stopping delivery, not them opting
out, and the two lists are never merged.

---

## 5. Disputes, the console's side — `/admin/disputes/*`

**Auth:** `disputes` capability (Admin or Support Agent).

### `GET /admin/disputes` — the queue, across all three parties

**Request:** `?state=` (`OPEN`/`IN_REVIEW`/`RESOLVED`/`REJECTED`),
`?kind=` (`HIRE`/`PAYMENT`/`ACCOUNT`/`OTHER`), `?party=`
(`CANDIDATE`/`EMPLOYER`/`COLLEGE`), `cursor`, `limit`. **Without `state`,
this shows only `OPEN` and `IN_REVIEW`** — what actually still needs
someone, not the whole closed history by default.

**Response** — `200 OK` (`DisputesPage`), array of `DisputeRow`:
```json
{ "items": [{ "id": "...", "kind": "HIRE", "party": "CANDIDATE", "source": "HIRE_DISPUTE", "raised_by": "...", "tenant_id": null, "application_id": "...", "state": "OPEN", "assigned_to": null, "created_at": "...", "resolved_at": null }], "next_cursor": null }
```
`source` is `RAISED` (came in through `POST /disputes`) or `HIRE_DISPUTE`
(a candidate's `POST /candidate/applications/{id}/hire/dispute` from
[06-applications-pipeline-apis.md](06-applications-pipeline-apis.md) —
**that action has always fed this same queue**, just unread by anyone
until this module existed).

### `GET /admin/disputes/{id}` — one, cross-linked (audited)

**Response** — `200 OK` (`DisputeDetail` — the row above, plus
`description`, `resolution`, `resolved_by`, and `links`: `candidate_id`,
`raiser_tenant_id`, the linked `application` if it's a HIRE dispute
(candidate, employer, job, stage, both confirmation timestamps), and
`live_integrity_signals` — any OPEN/CONFIRMED signal on this candidate, by
severity, so a reviewer sees at a glance whether the person behind a
dispute has an unresolved integrity flag). `404 dispute_not_found`.

### `POST /admin/disputes/{id}/assign` — take it

**Request:** no body. **Response** — `200 OK`, `DisputeDetail` with
`assigned_to` now the caller. **`409 dispute_transition_invalid`** if the
dispute isn't in a state that can be assigned from (already resolved,
already rejected).

### `POST /admin/disputes/{id}/resolve` — close it with an answer

**Request body** (`ResolveDisputeRequest`):
```json
{ "outcome": "RESOLVED", "resolution": "Confirmed with the employer directly — the offer stands and the candidate has been re-added to the pipeline." }
```
`resolution` (1–2000 chars) is **what the raiser reads** — write it for
them, not as an internal note. **Response** — `200 OK`, the closed
`DisputeDetail`. **`409 dispute_transition_invalid`** from any state that
isn't `OPEN` or `IN_REVIEW`.

**Resolving a dispute records words and moves nothing else** — closing a
HIRE dispute never itself reverses a hire, refunds a payment, or reopens
an application; whatever operational fix a resolution implies happens
through that module's own service, by a human acting on what they just
read here, not automatically as a side effect of this call.

---

## 6. `GET /admin/audit-events` — search the audit trail

**Auth:** `audit_search` (Admin only — the tightest capability in the
console, because this is where *everyone else's* actions are recorded).

**Request:** `?actor_id=`, `?action=`, `?target_type=`, `?target_id=`,
`?tenant_id=`, `?from=`/`?to=` (inclusive/exclusive respectively),
`cursor`, `limit`.

**Response** — `200 OK` (`AuditEventsPage`):
```json
{
  "items": [
    { "id": 48213, "actor_id": "...", "actor_role": "EMPLOYER_OWNER", "action": "CANDIDATE_REVEALED", "target_type": "candidate", "target_id": "9f2e...", "tenant_id": "...", "request_id": "...", "metadata": {}, "occurred_at": "..." }
  ],
  "next_cursor": null
}
```
Newest first. **`422 audit_action_unknown`** for an `action` value that
isn't a real audited action name (catches a typo rather than silently
returning zero rows and looking like "nothing happened"). **`422
audit_time_range_invalid`** if `from` is after `to`.

**This search is itself written to the trail, with its own filters** —
searching the audit log is an action worth auditing, so a search for
everything a specific staff member did is itself visible to a later
search.

---

## 7. Accounts made on someone's behalf — `/admin/accounts/*`, `/admin/tenants/{id}/members`

**Auth:** `accounts` (provisioning, Admin only) or `resend_invitation`
(Admin or Support Agent). Added 2026-09-18, closing blockers E7 alongside
opening self-registration to everyone (see
[03-login-signup-apis.md](03-login-signup-apis.md), which now needs a
rewrite of its own "business accounts are admin-create-only" framing — see
that doc's note). **The rule that ties every route below together: our row
is written first, Cognito is asked to create the login second — invite
last.** A refusal at our own validation step emails nobody; a Cognito
failure after our row exists rolls the whole thing back, so there's never
a Cognito account with no matching row or vice versa.

### `GET /admin/accounts/forms` — the forms staff may fill in

Capability `accounts` (PLATFORM_ADMIN). The field codes and options for
`kyb_answers` (employer) and `onboarding_answers` (college) on the two
create calls below, so the console can draw them.

**Response** — `200 OK` (`AccountFormsResponse`):
```json
{
  "employer": { "code": "…", "version": "…", "sections": [ { "…": "the KYB form's sections and fields" } ], "options": { "employee_count_band": [ { "code": "…", "label": "…" } ] } },
  "college":  { "code": "…", "version": "…", "sections": [ ], "options": { } }
}
```
**Undertakings (checkboxes) and documents are left out**: only the person
can accept or upload those, and `validate_staff_answers` refuses them if
sent (2026-10-03). Staff fill a draft; they never submit it.

### `POST /admin/accounts/candidates` — make a candidate account

**Request body** (`ProvisionCandidateRequest`):
```json
{ "email": "candidate@example.com" }
```
**Response** — `201 Created` (`ProvisionedAccountResponse`):
```json
{ "user_id": "...", "kind": "CANDIDATE", "tenant_id": null, "role": null, "invitation": "SENT" }
```
`invitation: "SENT"` means Cognito emailed a temporary password just now;
`"ALREADY_REGISTERED"` means this address already has a sign-in — nothing
was emailed, and they should just sign in as usual. **`409
identity_account_exists`** if the address has any account at all, in
either pool.

### `POST /admin/accounts/employers` — make an employer and its owner

**Request body** (`ProvisionEmployerRequest`):
```json
{ "owner_email": "owner@acme.com", "legal_name": "Acme Pvt Ltd", "employer_type": "PRIVATE_LIMITED", "industry": "IT_SERVICES" }
```
**Response** — `201 Created`, `ProvisionedAccountResponse` with
`kind: "EMPLOYER"`, `tenant_id` and `role: "EMPLOYER_OWNER"` filled in.
The owner still completes KYB and pays like any other employer — this
endpoint only saves them typing the organisation-creation form themselves.
**`409 identity_already_in_organisation`** if the address already runs
one.

An organisation's name, here and wherever one is written, may not hold a web
address, an `@` or a line break (`422`, 2026-12-24), because our emails open
with it. `Example.com Pvt Ltd` is a name and is accepted.

### `POST /admin/accounts/colleges` — make a college and its admin

**Request body** (`ProvisionCollegeRequest`):
```json
{ "admin_email": "admin@iit-example.edu", "name": "IIT Example", "institution_type": "ENGINEERING_COLLEGE" }
```
**Response** — same shape, `kind: "COLLEGE"`, `role: "COLLEGE_ADMIN"`.

### `POST /admin/tenants/{tenant_id}/members` — add someone to an existing org

**Request body** (`AddOrganisationMemberRequest`):
```json
{ "email": "recruiter@acme.com", "role": "EMPLOYER_RECRUITER" }
```
`role` must match the tenant's own kind (`EMPLOYER_*` for an employer,
`COLLEGE_*` for a college — `422 admin_account_invalid` otherwise).
**Response** — `201 Created`, `ProvisionedAccountResponse`,
`kind: "MEMBER"`.

### `POST /admin/accounts/{user_id}/resend-invitation` — email the temp password again

**Auth:** `resend_invitation` (Admin or Support Agent — the one
account-provisioning action Support can do alone, because it adds nobody,
it only re-sends what an Admin already decided).

**Request:** no body. **Response** — `200 OK` (`InvitationResentResponse`):
```json
{ "user_id": "...", "resent": true }
```
**`409 identity_account_already_active`** for an account that has already
signed in once — resending only makes sense for someone who's never used
the temporary password at all; the new one gets a fresh expiry.

---

## 8. Discount codes — `/admin/discount-codes*`

**Auth:** `discounts` (create/disable, Admin only) or `discounts_read`
(list/get/redemptions, Admin or Support Agent — support answers "why
didn't my code work" without being able to mint new ones). Added
2026-09-18 alongside the discount-preview endpoint documented in
[08-billing-subscriptions-courses-apis.md](08-billing-subscriptions-courses-apis.md).

### `POST /admin/discount-codes` — create one

**Request body** (`CreateDiscountCodeRequest`) — **exactly one** of
`percent_off` or `amount_off_minor`:
```json
{ "audience": "CANDIDATE", "percent_off": 50, "label": "Launch promo", "usage_limit": 500, "valid_until": "2026-12-31T23:59:59Z" }
```
Leave `code` out to have one generated; `percent_off` is 1–100,
`amount_off_minor` is paise, `valid_from` defaults to now. Neither
`amount_off_minor` nor `usage_limit` goes above 2,147,483,647 (`422`). **100%, or an
amount equal to the plan's price, makes the plan free** (client,
2026-10-09): the payer's checkout settles at once with no gateway (see
[08 §checkout](08-billing-subscriptions-courses-apis.md)), and the
redemption log shows `amount_minor: 0`. A free code is still one use per
person or organisation, and still counts against `usage_limit`.

**Response** — `201 Created` (`DiscountCodeResponse`):
```json
{
  "id": "...", "code": "LAUNCH50", "audience": "CANDIDATE",
  "percent_off": 50, "amount_off_minor": null,
  "valid_from": "...", "valid_until": "2026-12-31T23:59:59Z",
  "usage_limit": 500, "usage_count": 0, "status": "ACTIVE",
  "label": "Launch promo", "created_by": "...", "created_at": "...",
  "disabled_at": null, "disabled_by": null
}
```
`status` is **computed**, never stored directly — `ACTIVE` /
`SCHEDULED` (before `valid_from`) / `EXPIRED` (past `valid_until`) /
`EXHAUSTED` (hit `usage_limit`) / `DISABLED`. **`409
discount_code_taken`** for a chosen `code` that already exists. **A code's
terms never change once created** (`guard_discount_code_write`) —
`422 discount_code_terms_invalid` covers sending both discount fields, or
neither, or a code that's already something other than brand-new; to
change a percentage, switch the old code off and make a new one.

### `GET /admin/discount-codes` — list, newest first

**Request:** `?audience=`, `cursor`, `limit`. **Response** — `200 OK`
(`DiscountCodesPage`), an array of the shape above plus a top-level
`policy_version` (currently `placeholder-...` — the discount policy itself,
like several other client decisions noted in the root `CLAUDE.md`'s
placeholder table, is still ours, not the client's final word).

### `GET /admin/discount-codes/{id}` — one

**Response** — `200 OK`, a single `DiscountCodeResponse`. `404
discount_code_not_found`.

### `POST /admin/discount-codes/{id}/disable` — switch it off, for good

**Request:** no body. **Response** — `200 OK`, `status: "DISABLED"`,
`disabled_at`/`disabled_by` filled in. **Idempotent.** **Payments already
made with this code are completely untouched** — disabling only stops
*future* checkouts from applying it; nothing about a past discount is
reversed.

### `GET /admin/discount-codes/{id}/redemptions` — who used it

**Request:** `cursor`, `limit`. **Response** — `200 OK`
(`DiscountRedemptionsPage`):
```json
{ "items": [{ "id": "...", "payment_id": "...", "user_id": "...", "subscriber_type": "USER", "subscriber_id": "...", "organisation": null, "list_amount_minor": 29900, "discount_minor": 14950, "amount_minor": 14950, "redeemed_at": "..." }], "next_cursor": null }
```
**A use is recorded when its payment succeeds, not at checkout** — exactly
the same "nothing is granted until the signed callback settles" rule from
[08](08-billing-subscriptions-courses-apis.md) applies to counting a
redemption. For a business subscriber, `organisation` names the tenant; for
a candidate, only the `user_id` is shown — open their drill-down (§4),
itself audited, for more.

---

## 9. `/disputes` — where the three external parties raise and read their own

**Mounted from this same `admin` module but a completely different
surface**, because a dispute has to be raised by an external account and
worked by an internal one, and this is the one point where those two
worlds share a table. **No console capability applies here at all** — auth
is simply `require_role` over `CANDIDATE`, `EMPLOYER_OWNER`,
`EMPLOYER_RECRUITER`, `COLLEGE_ADMIN`, `COLLEGE_STAFF` (a Viewer reads,
raising a dispute *for* the organisation is a step up from reading, so
Viewers are left out).

### `POST /disputes` — raise one

**Request body** (`RaiseDisputeRequest`):
```json
{ "kind": "PAYMENT", "description": "Charged twice for the same subscription period on 22 Sept." }
```
or, for a `HIRE` dispute:
```json
{ "kind": "HIRE", "application_id": "...", "description": "Employer confirmed the hire verbally but never opened the confirm screen." }
```
`kind`: `HIRE` / `PAYMENT` / `ACCOUNT` / `OTHER`. **`application_id` is
required for `HIRE` and refused for every other kind** — `422
dispute_application_required` / `422 dispute_application_unexpected`
respectively. `description` is 10–2000 characters.

**Response** — `201 Created` (`MyDisputeResponse`):
```json
{ "id": "...", "kind": "PAYMENT", "source": "RAISED", "application_id": null, "description": "...", "state": "OPEN", "resolution": null, "created_at": "...", "resolved_at": null }
```
**Notice what's absent: no `assigned_to`, no `resolved_by`.** Which member
of staff is working a dispute is ours to know, not the raiser's — the
answer they eventually get is the same regardless of who wrote it.

**Errors:**
| Code | When |
|---|---|
| `422 dispute_kind_not_allowed` | A college trying to raise `HIRE` — colleges have no applications, so this is the one kind restricted by party (`KINDS_BY_PARTY`). |
| `422 dispute_application_required` / `dispute_application_unexpected` | `application_id` and `kind` disagree about whether one belongs. |
| `404 dispute_application_not_found` | The named application isn't one the caller (or their organisation) can actually see. |
| `429` | Five a day per person — a hard, documented cap. |

**A candidate's own hire dispute has a second door in, already covered in
[06-applications-pipeline-apis.md](06-applications-pipeline-apis.md):**
`POST /candidate/applications/{id}/hire/dispute` writes into this exact
same table, with `source: "HIRE_DISPUTE"` instead of `"RAISED"` — one
dispute system underneath two different ways of arriving at it.

### `GET /disputes` — mine, or my organisation's

**Request:** no body. **Response** — `200 OK`, array of
`MyDisputeResponse` — every dispute this account raised, or (for an
employer/college role) every dispute anyone at their organisation raised.
No cursor — this is a personal/organisational list, not expected to grow
into the thousands the way the console's own queue might.

**Students read this on Support**, on the website and in the app
(2026-12-24). `resolution` is shown to them as *Our reply*, so staff write
it for the person who raised the dispute, not as a note to each other.

---

## 10. Analytics — `/admin/analytics/*` (2026-12-01)

The business in figures: one page for the admin, and a strip of figures
above the list on eight other console pages. Code:
`admin/analytics_{repository,service,schemas}.py`; frontend
`features/admin/analytics/`.

**Counts, rates, durations and money in minor units, and nothing else.**
No name, contact, user id or score leaves these endpoints. Scores appear
only as band counts (Growth), and the frontend draws them as bars, never a
gauge (design-system §1). A city with fewer than ten candidates is folded
into `OTHER` (`ANALYTICS_MIN_CITY_COUNT`), so a small town plus a band
cannot point at one person. `tests/integration/test_admin_analytics.py`
walks every response for personal keys.

**Every load is one `ADMIN_BYPASS_SESSION_OPENED` audit row**
(`target_type: "admin_analytics"`, metadata `{view, start, end}`), then
reads on the read-only bypass session, like every other cross-tenant read
(`_reveal`). Not cached: a figure is as fresh as the request.

### The range

Pages and most strips take `start` and `end` (ISO dates, **IST days**,
both inclusive). Omitted: the last 30 IST days. An `end` after today is
held to today. `start > end` or a range over 366 days is `422
analytics_window_invalid`. Each response carries `window` with the range
used and the **previous range of equal length**, which every `change` is
measured against. A rate is `null` when there was nothing to divide by:
no data, never 0%. Daily series list every day in the range, zero days
included.

### The page — permission `analytics.view`

| Endpoint | What it answers |
|---|---|
| `GET /admin/analytics/overview` | Ten headline KPIs with the previous range (net revenue, new payers, paying employers, hires, sign-ups by side, active candidates, applications, sign-up-to-paid, jobs with an applicant in 7 days) and platform health (outbox backlog and age, confirmed CVs with no score, open and overdue data requests). |
| `GET /admin/analytics/growth` | Sign-ups per day by side, daily active candidates (streak check-ins), stickiness, activation funnels for candidates (signed up → scored → paid), employers (→ verified → job → paid) and colleges (→ student linked → paid), band counts, cities, app languages. |
| `GET /admin/analytics/revenue` | Settled money per day by audience (gross counts a payment settled in the range whether or not it was later refunded; refunds come off once, as `refunds_minor`, and net is gross less refunds; an AI Interview package is an employer's), by purpose (audio and video practice interviews apart), MRR and ARR from live plans at list price (`monthly_value`: price ÷ `PERIOD_MONTHS`), live subscribers, per-plan table, checkout success, subscription moves (started, renewed, into grace, saved from grace, lapsed, cancelled), UPI auto-debit success, discounts, 100% grants, refunds. |
| `GET /admin/analytics/marketplace` | Jobs posted, applications and hires per day; the funnel by furthest stage reached; non-hire outcomes; liquidity (jobs with an applicant in 7 days, a hire in 60); median hours to first applicant and to the employer's first move; shortlist invitations; reveals; hire disputes per 100 hires; live jobs per paying employer; locations and work modes. |
| `GET /admin/analytics/addons` | Per course: bought, finished, revenue. Practice interviews: bought → started → completed → feedback, failures and revenue, in all and, since 2026-12-25, for `AUDIO` and `VIDEO` apart (`interviews.by_kind`; a video one the student took as audio counts as audio once started). AI Interviews employers bought, by the kind of package (`employer_interviews`: packages, seats, invited, started, submitted, revenue; [21](21-ai-interviews-apis.md)). Questionnaires. Resume builder drafts, downloads, pushes, templates. The CV pipeline: uploads, unreadable, too long, versions, confirmed, scored. |
| `GET /admin/analytics/colleges` | Paying colleges, seats given and used, students linked (by code or invitation), invitation acceptance, linked students scored and hired, the largest colleges by linked students. |
| `GET /admin/analytics/people` | Candidates in depth. KPIs (sign-ups, opened the app, applied, hired, with the previous range; accounts, profile complete, scored, with access, ever applied, now). The journey of the range's sign-ups (`signed_up` → `resume_in`, a resume uploaded or started → `approved` → `paid`, or a seat → `profile_complete` → `scored` → `applied` → `hired`; this order since 2026-12-28) with median days to first score and first application. Every active account's work status, experience band, employment, education level, course type, how long ago the course ended, courses, specialisations, industry, department, role, skills, expected pay band and its median by experience, notice period, work modes, job types, roles and industries wanted, relocation, state, city, preferred locations, app language; bands overall and by experience and education. |
| `GET /admin/analytics/employers` | Employers in depth. KPIs (sign-ups, jobs published, employers who hired, who opened a profile; organisations, verified, paying, with a live job). The journey of the range's sign-ups (→ KYB sent → verified → first job → paid → first profile opened → first hire) with median days to verified and first job. Every organisation's type, industry, size, state and city (from its newest approved KYB), verification, status, team size and roles. The mix of jobs first published in the range: job and employment type, work mode, minimum education, experience asked, offered pay band, pay shown, openings, apply method, screening, priority, timeline, listing, minimum band, locations, industries. |
| `GET /admin/analytics/employers/table` | One row per employer organisation: name, type, industry, size, place, verification, status, live plan, live jobs, and for the range jobs published, applications, profiles opened, hires, disputes; last active. `sort` (`signed_up` default, `name`, `live_jobs`, `applications`, `reveals`, `hires`, `last_active`), `order`, `q` (part of the name), `limit` ≤ 200, `offset`; `has_more`. Pages by offset, not a cursor: these are aggregates, re-read each page. The audit row says whether it was searched, never what for. |

### The strips — each under its page's own capability

| Endpoint | Capability | Where it shows | Range |
|---|---|---|---|
| `GET /admin/analytics/strips/pulse` | `dashboard` | Home | none: 7 days against the 7 before, and today. **Money fields are `null` unless the caller holds `analytics`.** |
| `GET /admin/analytics/strips/kyb` | `kyb` | Approvals & flags, KYB tab | yes |
| `GET /admin/analytics/strips/integrity` | `integrity` | Approvals & flags, integrity tab | yes. Per-rule clear rate: a rule mostly cleared is a rule misfiring. |
| `GET /admin/analytics/strips/disputes` | `disputes` | Disputes | yes |
| `GET /admin/analytics/strips/support` | `support` | Help requests | yes |
| `GET /admin/analytics/strips/leads` | `sales_leads` | People, lead tabs | yes. Weekly sign-up cohorts on `_LEADS_CTE`'s stages. |
| `GET /admin/analytics/strips/organisations` | `tenants` | Companies & colleges | none (now) |
| `GET /admin/analytics/strips/candidates` | `candidate_drilldown` | People, All candidates | none (now) |
| `GET /admin/analytics/strips/courses` | `courses` | Courses | yes. Per-lesson started and finished: where learners stop. |
| `GET /admin/analytics/strips/discounts` | `discounts_read` | Discount codes | yes. Renewal rate of first purchases with a code against without. |

The frontend still hides a strip by role name, in lists kept by hand
(`features/admin/analytics/strips.tsx`); the API decides by permission
([20](20-access-management-apis.md)).

### People and Employers: bands and floors (2026-12-01)

`admin/analytics_depth_repository.py` groups each dimension by its stored
value; `analytics_depth_service.py` bands it with `admin.domain`
(`experience_band`, `pay_band`, `offered_pay_band`, `graduation_recency`,
`team_size`, `openings_band`) and floors it:

- **Free text** (skills, courses, specialisations, taxonomy names, cities,
  roles and industries wanted, job locations) is named only when 10 or more
  share it (`ANALYTICS_MIN_GROUP`); the rest is one `OTHER` row.
- **A closed vocabulary** (work status, notice period, a band, a job type) is
  a count over the whole population and is not folded, like Growth's bands.
- **A median** over fewer than 10 values is `null`; a band split for a
  segment under 10 is left out.
- **Never gender, never age, never a score.** `career.details.gender` is not
  read; the passing year only as how long ago a course ended; scores only as
  bands. A unit test walks the three response models for personal fields.
- Pay is INR a year in lakh bands. A job's range is its midpoint, annualised
  with `PERIODS_PER_YEAR` (held equal to `jobs.domain._PERIODS_PER_YEAR`: a
  blank period is per month). An expectation in US dollars is its own row.

### Phase 2 and 3, segments, and the strips' drill-down pages (2026-12-02)

**Segments.** `/admin/analytics/people` takes `work_status`, `state` (a
state code), `band` and `college_linked`; `/employers` and
`/employers/table` take `employer_type`, `industry`, `size`, `state` and
`kyb_status`. Each value is matched exactly and bound, never spliced
(`PeopleFilter` / `EmployerFilter` in the repository); an unknown value is
an empty segment, not an error. A segment narrows every figure on the tab,
the journey and the movement figures included. The audit row records
`segmented: true|false`, never the values.

**New sections on People.** *What employers do with profiles*, from the
candidates' own `profile_insight_days` counters: per metric the times, the
people reached and the median per person (null under 10); the employer's
search keyword is deliberately not read, and a test holds it out.
*CVs, flags and requests*: CV sources, how reading uploads went and why it
failed (`parse_error_code`), integrity flags by severity and how many are
hidden now, privacy and help requests per 1,000. *Return after signing up*:
twelve weekly sign-up groups, the share who opened the app in weeks 1, 2,
4 and 8 after their own sign-up day; a cell is null until that week has
finished for 10 or more of the group. *Supply and demand*: candidates by
city and by skill against live jobs, matched case-blind on free text both
sides (approximate by nature); the candidate count is null under 10 and a
place or skill nobody hires for and under 10 have is not named.

**New sections on Employers**, all for jobs or events in the range: what
happened to the jobs (no applicant in the first week, of those a week old;
median time to first applicant and applicants per job; led to a hire;
closed without one) and applicants by band; how quickly employers act
(first action, the median hours each stage move took from the one before,
how applications ended and the expired share, messages by kind); search
and the shortlist (people opened per organisation, per paying employer,
unusual-viewing alerts, saved, invited, acceptance); subscriptions (paying
by plan, renewing on their own, started, renewed, lapsed, cancelled, paying
and did nothing); trust (hire disputes per 100 hires, suspended, KYB
send-back and rejection rates, median time to a decision).

**Strips now carry `daily`**: every ranged strip (`kyb`, `integrity`,
`disputes`, `support`, `leads`, `courses`, `discounts`) returns one
`DayValues` per day of its window, the series in
`analytics_repository.STRIP_DAILY`. The console uses them on each strip's
drill-down page: `/admin/queue/analytics?tab=kyb|integrity`,
`/admin/disputes/analytics`, `/admin/support/analytics`,
`/admin/users/analytics?view=candidates|leads`,
`/admin/organisations/analytics?segment=employers|institutions`,
`/admin/courses/analytics`, `/admin/discount-codes/analytics`. Each page
sits under its section, so whoever may open the section may open its
figures; no new route.

**Not built: what employers search for.** Logging search terms would be new
data about employers' behaviour with no retention rule; it waits for a
client decision.

---

## Quick reference

| Question | Answer |
|---|---|
| Can a Support Agent suspend a tenant or allocate seats? | No — both are `PLATFORM_ADMIN`-only capabilities. |
| Does resolving a dispute automatically undo the thing it's about? | Never — it records an answer for the raiser; any actual fix happens through that module's own service, separately. |
| Can staff read a candidate's raw stored score? | Never — `display_value`/`band` only, the timeline included. |
| Can staff read a CV or hear an interview? | Yes since 2026-09-29, through their own endpoints and capabilities (`candidate_resume`, `candidate_recordings`), each audited. The drill-down itself still only counts. |
| Why does `GET /admin/tenants?type=CANDIDATE` fail? | A candidate isn't a tenant. Use `GET /admin/candidates` (search by `q` name or exact `email`), then open one with `GET /admin/candidates/{user_id}`. |
| Is any of this paywalled? | No — the console is internal, and disputing a payment must never itself require one. |
| Where did HIRE disputes go before this doc existed? | Into the exact same table this doc covers — `POST .../hire/dispute` has always fed this queue; it was simply unread until Day 19. |
