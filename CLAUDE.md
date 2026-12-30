# BharatPath — working context

A three-sided hiring marketplace for India (candidates, employers, colleges) built
around a proprietary resume-derived score. Python 3.12 / FastAPI / Postgres /
Redis / Celery, as a **modular monolith**.

**Read `docs/plan.md` first.** It is the build plan and the source of truth for
scope, the twenty-day schedule, and the progress tracker (§14). This file holds
only what that document does not: how to run things, and the operational state a
new session cannot infer from the code.

`docs/progress.md` is the running log of what has actually been done, and why.
**Update it at the end of any session that changes state.**

## The invariants are not style preferences

`docs/plan.md` §1 lists nine. Two are enforced by CI on every push and are legal
requirements, not preferences:

- **Invariant 5 — no age-gating.** `scripts/check_no_age_fields.py`
- **Invariant 6 — no financial framing.** `scripts/check_vocabulary.py`
  (no "credit score", "creditworthiness", "CIBIL", "loan", "underwriting")

The others are enforced by tests in `backend/tests/invariants/`. Do not weaken a
test to make a change pass — the tests encode client and regulatory commitments.

## Running it

```bash
cd backend
docker compose up -d postgres redis     # Docker Desktop must be running
PYTHON=.venv/Scripts/python.exe bash scripts/reset_local_db.sh
source .test-env.sh                     # NOT optional - see below
bash scripts/dev_api.sh                 # API on :8099
bash scripts/dev_all.sh                # API + Celery worker, together

# Periodic work (added 2026-09-22). Nothing settles a payment, sends a
# notification or carries out a deletion until the relay runs.
celery -A app.worker worker --loglevel=info
celery -A app.worker beat   --loglevel=info    # EXACTLY ONE of these
```

**The API alone is not enough for resume parsing.** The parse flow is
asynchronous: the upload endpoint writes a `resume_files` row and an outbox
event, and a **Celery worker** (`resume.parse`) must pick it up. If only the
API is running, uploads succeed but `parse_status` stays PENDING forever and
the mobile app times out after 60s with _"parsing has not started. The resume
parser worker may not be running."_ `scripts/dev_all.sh` starts both the API
(:8099) and the worker + outbox relay together, with shared Ctrl-C cleanup.
Logs: `/tmp/bp_api.log`, `/tmp/bp_workers.log`. Use it instead of
`dev_api.sh` for any flow that touches resumes or scoring.

**Deploying it: [`docs/aws-deployment.md`](docs/aws-deployment.md)** — §0 is
what runs now (2026-10-01): one EC2 host (API, worker, beat, Redis, Caddy) and
Postgres on RDS, at `https://bharatpath-api.duckdns.org/api/v1`. A deploy is
`BP_SSH_KEY=~/.ssh/bharatpath_ed25519 bash deploy/ship.sh 43.204.56.60`.
**That host is production** (2026-11-19), though its resources are named
`-dev` and always will be; **UAT** is a full mirror at `13.235.1.169` in the
Terraform workspace `uat` (`-var-file=uat.tfvars`) -- §0.5. Run `terraform
workspace show` before every plan. **Celery's broker on the host is Redis, not SQS** — the SQS path never worked
(`blockers.md` E44). §7 is the rest of the migration to ECS Fargate.

**Run tests as CI does — bare `pytest`, not `python -m pytest`.** The latter puts
the working directory on `sys.path`, which hides import errors that CI will catch.
That exact divergence produced a green local suite and a red CI for the same commit.

**`source .test-env.sh` first, or four RLS tests fail for a reason that looks
exactly like a regression.** Without it the app connects as a role that is not
subject to RLS, so `test_scores_are_insert_only` reports `DID NOT RAISE` instead
of a permissions error. The tests are right; the connection is wrong.

### Local CI equivalent

```bash
python scripts/check_no_age_fields.py && python scripts/check_vocabulary.py
ruff check app tests scripts && ruff format --check app tests scripts
mypy app && lint-imports && python scripts/gen_modules.py --check
pytest --cov=app
```

**After adding or removing a route**, run `python scripts/check_api_guide.py
--write`: it regenerates `docs/backend-guide/02-api-checklist.md` from the
route table and fails on any route no guide document describes. Not in CI.

## Periodic work runs on Celery Beat, and there is exactly one

`app/tasks/schedule.py`, added 2026-09-22 closing half of `blockers.md` E4.

- **Beat, not EventBridge.** `worker.py` used to say Beat could not work on an
  SQS broker because SQS has no ETA/countdown. That is true of
  `apply_async(countdown=...)` and irrelevant to Beat, which never asks the
  broker to delay anything. The trigger endpoint that docstring described was
  never built, so **from Day 12 until 2026-09-22 nothing ran any sweep** -- no
  payment settled, no notification was dispatched, no accepted deletion was
  carried out.
- **One beat process.** It is a clock; two run every sweep twice. Scale
  `worker`, never `beat`. Its state file must persist across restarts
  (`CELERY_BEAT_SCHEDULE_PATH`).
- The relay runs **every 30 seconds** -- that interval is the delay a candidate
  feels between paying and being subscribed.
- A misspelt task name here fails nowhere: beat publishes it, no worker
  registers it, the message is discarded in silence.
  `tests/unit/test_beat_schedule.py` is the only thing that catches it.

## Configuration is rows, and `seed_config.py` writes them

Thirteen `config_values` keys (`seed_config.py` lists them; it said eight until
2026-12-21, which was already out of date) steer things a customer feels, and
until 2026-09-22 **none of them had a row anywhere** -- every reader fell back to a default in
code, so production ran on invisible numbers, all of them ours.

- `scripts/seed_config.py` builds each document **from the module's own default
  object** and parses it back through that module's own strict reader before
  writing. The values are never retyped, so they cannot drift from the code.
- **Version 1 only, never an update.** A key that already has a row is left
  alone; changing a number is inserting version 2.
- Readers are strict on purpose: a bad row is a 500, not a silent fallback. So
  a misspelt key in the seed is a customer-facing outage, which is why
  `tests/unit/test_config_seed.py` runs every document through the real reader.

## Nine locales, six of them the client's

`app/core/i18n/`, `PRIORITY_LOCALES` = en, hi, bn, kn, mr, **pa**.

- **Punjabi had no bundle at all** before 2026-09-22 and was not in
  `SUPPORTED_LOCALES`, so it returned `{}` and fell back to English silently --
  a supported-looking language that translated nothing.
- **127 of 159 keys were in no bundle**, in any language: every form label,
  interview question, questionnaire prompt and notification body. They rendered
  as the key itself.
- The six priority locales are held to **full key parity**; gu/ta/te keep the
  32 core strings and fall back per key.
- **Every non-English bundle is flagged `needs_native_speaker_pass: true`** in
  its `_meta`, and a test fails if that flag is dropped. We wrote them. Flipping
  the flag is a claim that a qualified person read the file (C5, E39).
- `notifications/schemas.py` carries a hardcoded `LocaleCode` literal with an
  assertion against `LOCALE_CODES` -- add a language in both places.

## Payments: the stub IS the bypass

No gateway is chosen (D3). `PAYMENTS_PROVIDER=stub` with `ENVIRONMENT=dev`, and
`POST /billing/dev/payments/{id}/simulate` completes a checkout end to end --
synchronously, so it works without the relay.

**It bypasses the bank, not the rules**: the stub signs its callbacks with a
real HMAC and they go through the ordinary verification path, so every guard,
transition and CHECK is genuinely exercised. `Settings` refuses the stub in
staging and prod, and the route is not registered without it.
[`docs/payments-bypass.md`](docs/payments-bypass.md) has the swap: one adapter
class, one `Literal`, no route or schema change.

## Architecture rules the linter enforces

`.importlinter`, run as `lint-imports`:

- Add-on modules (`questionnaire`, `interview`, `courses`) **never** import
  `scoring` — this is invariant 4′, stopping an add-on awarding itself points.
- Routers never _directly_ import repositories; `router → service → repository`
  is the intended path.
- `app.core` never imports `app.modules` (one documented exception:
  `app/core/metadata.py`, which exists only to populate `Base.metadata`).
- `domain.py` is pure — no I/O, no DB, no clock.
- Other modules **never** import `resume.repository` or `resume.models`. The
  confirm gate (SRS 1.4.4) lives in `resume.service.get_scorable_version`, and
  a rule in a service is only a rule while the service is the only way in —
  `repository.list_versions` returns unconfirmed versions quite correctly, for
  the review screen.

## Authentication — the part most likely to be got wrong

- **Cognito answers "who is this" and nothing else.** Role and tenant come from
  our `memberships` table on every request, cached 60s in Redis
  (`app/core/auth/membership.py`). Token claims and Cognito groups are _not_ the
  authority: a revoked membership that stayed valid until token expiry is the
  tenant-isolation failure SRS §2.24.7 forbids.
- `cognito_sub` is stored on `users` but **must never appear in an API response.**
- **Email is case-insensitive; the pools are not** (2026-12-14). Every address
  stored is lower case (`identity.service.normalise_email`, and the same in
  `core/auth/users.py` for what Cognito reports), and every app lower-cases it
  before a Cognito call. The web also tries the typed spelling, for accounts
  registered with capitals before (`frontend/lib/auth/email.ts`).
- **Never compare `users.email` as stored.** Older rows can hold capitals:
  a whole address is `lower(email) = :lowered` (`ix_users_email_lower`), part
  of one is `ILIKE` (the trigram index). `tests/integration/test_email_case.py`
  seeds such rows. Two rows may differ only in case, so a lookup picks one:
  the signed-in one first (`identity.repository.user_by_email`).
- Two pools: candidates (email + password) and business (email + password,
  plus software-token MFA **only if the user turns it on** -- optional and off
  by default since 2026-10-07, closing E37; the API never checks it). **No phone OTP and no SMS** (client,
  2026-09-18) — see _Sign-up, accounts and discount codes_ below. A token from
  the wrong pool is rejected, not half-trusted.
- **Only a contact Cognito marks verified opens or joins an account**
  (`core/auth/cognito.py`, 2026-12-24). A `users` row is found by its email or
  phone, so an unverified one would hand somebody else's row to whoever typed it.
- `AUTH_ALLOW_LOCAL_TOKENS=true` enables a dev-only provider that mints real
  RS256 tokens locally. `Settings` refuses to start with it, or with
  `STAFF_MFA_REQUIRED=false`, unless `ENVIRONMENT=local`: **both servers say
  `dev`**, so `dev` is a server. **CI needs it set** — with no Cognito pool configured, `Settings` otherwise
  refuses to construct and even Alembic fails.

## The confirm gate — and the Day 8 trap under it

SRS 1.4.4: an unconfirmed resume version can never reach scoring. Parsing is
not accurate, so the candidate has to see what was extracted before a number is
attached to it.

- **`resume.service.get_scorable_version` is the only door.** The filter is a
  SQL predicate (`confirmed_at IS NOT NULL`), so an unconfirmed row is never
  loaded rather than loaded and then checked.
- **Scoring must trigger on `resume.version_confirmed`, never on
  `resume.version_created`.** The creation event is the obvious choice and it
  is wrong: it fires on every unconfirmed parse and every unconfirmed
  correction, so consuming it bypasses the gate _while the whole suite still
  passes_ — the gate function stays intact and is simply never called.
  `tests/invariants/test_confirm_gate.py` fails the build on it.
- **Versions are append-only.** An edit creates a row chained by
  `supersedes_id`; the chain cannot fork (unique index) and `confirmed_at` is a
  latch (conditional UPDATE, `WHERE confirmed_at IS NULL`). An edit never
  inherits confirmation — that would be the gate reached through a side door.

- **A subscriber has 10 score updates per subscription month** (migration
  0038, `resume_score_usage`, `service.allowance_month`; a failed one is not
  counted). It replaces the interval below wherever there is a subscription
  period, which is every HTTP confirmation. The design,
  `docs/superpowers/specs/2026-12-14-one-resume-and-score-allowance-design.md`,
  is still marked *awaiting approval*, and it drops the history screens that
  were built anyway.
- **One confirmation per `resume.scoring_interval`** (default 15 days,
  2026-10-26). Uploads, pastes, edits and builder pushes are unlimited;
  the confirm, being the only door to scoring, is where the limit lives
  (409 `resume_scoring_cooldown`, `GET /candidate/resume/scoring-window`).
  Measured from the last `confirmed_at`, under a per-candidate advisory
  lock, checked after the idempotent-retry branch. Add-on re-scores are
  not confirmations. **A test that confirms twice for one candidate calls
  `age_resume_confirmations`** (`tests/conftest.py`) in between.
- **Review-screen sections are a view of `raw_text`, never stored**
  (`resume/sections.py`, 2026-09-23). A `sections` edit is assembled back into
  text. Do not "upgrade" it to the structured form: that drops the prose Layer 1
  reads, so fixing a typo would lower a score.
- **`parsed.structured_resume` is a model's display view, never scored**
  (`resume/structuring.py`, 2026-10-06). Written at version creation beside
  `raw_text`, best effort (no key = `UNAVAILABLE`). Never make it a scoring
  input. It holds every contact and link on the CV, so it goes **only where
  the whole CV already goes**: the owner's screens, `SharedResumeView`
  (reveal, opened application), admin `/candidates/{id}/resume` and college
  `/students/{id}/resume` -- never a list, card or masked view. Not
  back-filled: older versions read `UNAVAILABLE`.

Anything that feeds a deliberately unreadable document into the parse chain
will call **Textract for real** unless it is pinned to `LocalResumeParser` —
see the `local_parser_only` fixture.

## Scoring — the model reads, code scores

Three layers (`docs/scoring-approach.md` §4). Layer 1 reads a CV into facts
and bounded 0–4 ratings; Layers 2 and 3 are ordinary, versioned, tested code.
**The model never sees the weights and never returns a total**, so it cannot
aim at a target score and neither can anyone writing instructions into a CV.

- **The model's output is an _input_ to scoring, captured once and stored.**
  `replay(score_id)` re-runs Layers 2 and 3 over the stored response and
  **never calls the model**, so a 2029 dispute about a 2026 score gets an
  exact answer. A mismatch raises rather than returning a different number.
- **The extraction cache is keyed on the CV text**, not the resume or the
  user: `sha256(normalised_text + model_id + prompt_version + schema_version)`.
  One model call per distinct CV ever. Two candidates with identical text
  share one row. **Tests that count model calls must use unique CV text** —
  cache rows outlive the test that wrote them.
- **There is no fallback extractor, deliberately.** With no model wired,
  `UnconfiguredResumeExtractor` raises and the score stays PENDING. A
  heuristic stand-in would produce a plausible wrong number, which is
  unfixable once a candidate has seen it (§11).
- **`scoring.repository.insert_score` is the only write path.** No update, no
  delete, and the app role holds neither grant.
- The display floor lives in `display_value`, applied at the serialization
  boundary and nowhere else — what is stored is what was computed.

## Resume parsing — local first, Textract as fallback

`pypdf` and `python-docx` read a normal CV for nothing. **Textract is called
only when they fail or return almost no text**, which is what a scanned CV — a
phone photo saved as a PDF — looks like: pypdf reports _success_ and returns an
empty string, so without OCR that candidate is scored as having no experience
and nothing errors. The trigger is therefore a length floor
(`MIN_USEFUL_CHARS`), not an exception.

Textract bills per page with no free tier, so _not_ calling it on the common
path is a requirement, not an optimisation. `resume_textract_fallback_enabled`
turns it off; scanned CVs then fail loudly rather than scoring as empty.
Textract runs in `ap-south-1`, so text stays in India while **N2** is open.

**A document longer than a CV is refused, not truncated** (2026-10-02):
over `MAX_PAGES` (10) pages or `MAX_TEXT_CHARS` (30,000) characters it fails
`resume_too_long`, before any model call and never through Textract, whose
page cap is held equal. It used to be cut to 40 pages and scored, so a book
reached employers as a 700.

Every extraction records `parser` and `parser_version`. This is not
bookkeeping: invariant 1 requires a score to be replayable from the stored
extraction chain, and a different parser produces different text and therefore
a different score. Changing parser is a **re-score**, not an upgrade. See
`docs/progress.md` → _Deferred by decision_.

## Placeholder content — ours, not the client's

Produced 2026-09-12 under Round 7.10. **Every one of these carries a flag that a
test asserts**, so a placeholder cannot quietly become the product:

| Where | Flag |
|---|---|
| `subscriptions/catalogue.py` | `PLACEHOLDER_PRICING` |
| `courses/catalogue.py` | `HAS_MEDIA`, every `asset_key is None` |
| `notifications/templates.py` | every `dlt_template_id is None` — **an SMS cannot be sent without one**, and an unregistered body is dropped silently by the operator. `delivery_decision` enforces it |
| `questionnaire/bank.py`, `interview/bank.py` | `BANK_VERSION` |
| `kyb/forms.py`, `college/forms.py` | `FORM_VERSION` |
| `app/core/i18n/locales/*.json` | non-English bundles still need a native-speaker pass |
| `college/domain.py` | `CONSENT_VERSION` starts `placeholder-` — the words a student agrees to when linking to a college are ours, not counsel's |
| `college/domain.py` | `INDIVIDUAL_CONSENT_VERSION` starts `placeholder-` — the words for letting a college see a student by name, and the field list they name (blockers E27). Version 2 (2026-09-29) names contact, CV, interviews, courses and application stages |
| `analytics/domain.py` | `DEFAULT_FLOORS` cohort 10 and median to 10 are ours. **Cell 1 (exact numbers) is the client's**, 2026-09-30. A config row may raise them, never lower them below 5 / 1 |
| `billing/domain.py` | `DISCOUNT_POLICY_VERSION` starts `placeholder-` — first checkout only, one use per payer (blockers E36). 100% codes are the client's (2026-10-09) |
| `resume/vocabulary.py` | `VOCABULARY_VERSION` starts `placeholder-` — the spellings the review screen flags near misses of |
| `discovery/catalogue.py` | `FILTER_CATALOGUE_VERSION` starts `placeholder-` — the starter skills and cities in the employer filter panel |
| `notifications/domain.py` | `COURSE_NUDGES_PLACEHOLDER` — when a course reminder goes out (7 days quiet, 1 day after a checkout, 2 after a look, weekly, four in a spell). The client asked for weekly; the rest is ours |
| `interview/visual_copy.py` | `VIDEO_CONSENT_VERSION` starts `placeholder-` — what a student agrees to before the camera is used, the 18-or-older line included (blockers E46). The ₹499 is under `PLACEHOLDER_PRICING` |
| `resume_builder/domain.py` | `TEMPLATES_VERSION` starts `placeholder-` — the thirteen resume layouts (names ours, drawn by Reactive Resume's renderer), fonts and colours, chosen without a designer |

Flipping one of these is a client decision, not a tidy-up.

**The score is never drawn as a red-to-green gauge, dial or speedometer.**
`docs/design-system.md` §1, and machine-readable in `docs/design-tokens.json`.
That picture is the visual language of an Indian bureau score — invariant 6
forbids the words for the same reason, and a dial says it louder than any word.

## Integrity signals never move the score

SRS 1.4.5, enforced by the `integrity-never-imports-scoring` contract.
`integrity/domain.py` raises signals; a human resolves them.

**Hidden text is read as of 2026-09-22** (`resume/hidden_text.py`, closing
E5), and **since 2026-11-27 a PDF is judged by rendering it**
(`resume/hidden_text_render.py`, detector revision 3): pdfium draws each
page, every text object is set invisible in memory, the page is drawn
again, and a character whose glyph box changes by no more than
`MIN_VISIBLE_DIFFERENCE` cannot be seen. Any colour on the same colour,
transparency and text painted over are caught with no rule for each; white
on a navy sidebar is visible (the UAT false positive, revisions 1-2). Sub-point
type and off-page stay structural. The operator pass is the **fallback**
(`method: "operators"`) when pdfium cannot open a file. .docx compares a
run's colour with what is behind it (highlight, shading, page), never
judging shading it cannot resolve; `DOCX_MIN_VISIBLE_DIFFERENCE` is held
equal to the PDF line by a test.

- **pdfium is not thread-safe**: every use takes `resume/pdfium_lock.py`'s
  `PDFIUM_LOCK` (the builder's previews are drawn in the API's thread pool).
- A page larger than A3 is drawn smaller (`MAX_PAGE_PIXELS`), never left to
  the operator pass: on a dark panel that is wrong both ways.
- **A changed detector is not a re-check.** Versions analysed by an earlier
  revision keep their stored analysis and signals; re-running over live
  candidates is a decision, not a migration.

- **`raw_text` is unchanged and must stay so.** pypdf returns hidden and
  visible text in one string; the detector is a **separate second pass** that
  identifies rather than subtracts. No score moves, nothing re-scores. That
  the model still reads hidden keywords is the design: the remedy is a HIGH
  signal, not a quietly different number.
- **Built to miss rather than guess**, because HIGH hides someone before a
  human looks. An OCR text layer over a scan is every-character-invisible and
  is *not* reported (invisible mode counts only as a minority of the
  document); light-grey text is not white.
- **`analysed=False` is not "nothing found".** `hidden_text_of` hands the
  rules `""` for never-analysed, failed and clean alike; `was_analysed` keeps
  the record. A rule firing on our own missing data would suppress candidates
  for a reason that is nothing to do with them.
- **Versions parsed before 2026-09-22 carry no analysis** and are not
  re-checked. Re-running over live candidates is a decision, not a migration.

**Severity is the design, not the rules.** HIGH removes a candidate from
employer search _before_ anyone has looked, so only two rules may reach it —
injected instructions and hidden text, the two things nobody does by accident.
Everything that could equally be a typo, an unusual career, or our own extractor
misreading is MEDIUM or LOW. `test_only_the_two_deliberate_rules_can_ever_reach_high`
is where a third one would have to be argued for.

## Employer tenancy and discovery — Day 9

- **`get_db` does not bind `app.tenant_id`.** A service reading an RLS table
  must call `set_transaction_tenant(session, ctx.tenant_id)` first, from the
  resolved membership and never from a path or body. Without it the policy
  matches nothing and reads come back empty, which looks like a missing row
  rather than a bug.
- **`current_business_identity` admits a business account with no
  membership.** It exists so an account can create its organisation, and it
  returns `BusinessIdentity`, not a `TenantContext`. Every route added to it is
  a way in that skips the membership check; keep it to the three it has
  (employer reference, employer organisation, college organisation — Day 17).
- **Who an employer can see is `VISIBLE_CANDIDATES_CTE`, and nothing else.**
  Every discovery query is built on it, and a test enforces that. It fails
  closed: a candidate needs a score, an `integrity_checks` row for that version,
  and no HIGH signal that is OPEN or CONFIRMED. Only CLEARED restores.
- **The integrity task reads a score and never writes one** (SRS 1.4.5). It
  lives in `app/tasks/` because `integrity` may not import `scoring`, and a test
  fails the build if it names a scoring write path.
- **Manual-form resumes score like uploads**: a structured version is
  rendered to text (without the name or graduation year) and goes through
  Layer 1 (E6, fixed).

## KYB and jobs — Day 10

- **R15 is one config row:** `kyb.require_approval`, `{"enabled": true|false}`,
  off when absent. A malformed row refuses (`kyb_config_invalid`) rather than
  defaulting, because defaulting to "off" approves employers nobody meant to.
- **Staff flip it from the console** (`PUT /admin/settings/kyb-approval`,
  capability `kyb_policy`, PLATFORM_ADMIN only; 2026-10-09).
  `kyb.service.set_require_approval` appends a version under an advisory
  lock and audits it. **It decides the next submission only**: switching to
  automatic never approves one already waiting. A reviewer can read the
  switch and cannot flip it. Tests that flip it delete the versions they
  wrote (`_drop_switch_versions_above` in `test_admin_console.py`).
- **Send back, correct, resubmit** (2026-10-10, employers only -- colleges
  have no review, by design). `MORE_INFO_REQUIRED` is the console's *Send
  back*: the same submission reopens. `REJECTED` is final; the next save
  starts a new submission filled in from it (`previous_submission_id`),
  documents copied as rows over the same objects. Both may carry
  `review_flags` (form field codes, documents included), refused on an
  approval. **Every decision is a `kyb_reviews` row** (tenant RLS,
  append-only) holding the answers and latest document ids it was made on,
  which is how `changed_since_last_review` is computed -- never by diffing
  against the submission's own mutable row.
- **Who hears**: `kyb.submitted` (manual mode only) → `KYB_REVIEWERS`
  (PLATFORM_ADMIN + KYB_REVIEWER, in-app only; from the permission
  `employers.approve_kyb`). `kyb.reviewed` → the owners, email and
  in-app, with `{reason}` read at dispatch by
  `kyb.service.decision_reason_for_delivery`, which binds the event's tenant
  and **unbinds it** (`clear_transaction_tenant`) before returning.
- **`employers.kyb_status` is what the publish trigger reads.** Only
  `kyb.service` changes it, through `employer.service.set_kyb_status`. The
  profile PATCH must never be a way to set it.
- **The organisation's public profile is four `employers` columns**
  (`trade_name`, `employee_count_band`, `website`, `about`; 0013,
  2026-10-06), edited by `PATCH /employer/organisation` without reopening
  verification. **Statutory details (PAN, GSTIN, CIN, TAN, address,
  signatory) stay in the KYB submission** and change only through KYB: a
  reviewer approved those values. The settings page reads them, never writes
  them, and **keeps nothing in localStorage**. `EMPLOYEE_COUNT_BANDS` now
  lives in `app.core.reference`, shared by `kyb` and `employer`.
- **Forms are validated on the server** by `app.core.forms.validate_answers`;
  the patterns in a form definition are hints to the client. Option lists shared
  between modules live in `app/core/reference.py`.
- **The threshold preview is a leak vector.** Steps of ten, counts floored to
  ten, anything under ten reported only as "fewer than ten", rate-limited per
  organisation. Don't make it more precise.
- **Config rows are global in tests.** Insert with a past `effective_from`,
  **take `coalesce(max(version), 0) + 1` rather than `1`**, and delete the row
  in a `finally`. Version 1 now belongs to `seed_config.py` in any environment
  where it has run, which is every deployment and `reset_local_db.sh`.
- **Never assert a literal rules version** (`code-v1`, `config-v1`). That is
  really an assertion about whether a config row exists, and it silently
  encodes "this platform runs on defaults that live only in source". Read the
  live row and compare (`_live_expiry_version` in `test_pipeline.py`). Three
  tests failed this way the day the defaults became rows.
- **Review actions (KYB and integrity) are routed by the admin console**
  (Day 19), which calls these services.

## Candidate marketplace — Day 11

- **A candidate has no tenant, so `app.tenant_id` cannot serve them.** Candidate
  services call `jobs.service.bind_candidate`, which binds `app.user_id`
  (`set_transaction_user`). Five candidate policies in the baseline read it
  through `current_candidate_id()`, which yields NULL unless no tenant is bound
  and the id is an ACTIVE CANDIDATE account. Forget the binding and the board
  reads empty, the same look-alike failure as a forgotten tenant.
- **The board policy also shows jobs the candidate applied to**, whatever their
  status, so the Application Board can still name a closed job. Board queries
  filter `status = 'PUBLISHED'` themselves; do not drop that filter.
- **An application's tenant is its job's tenant**, held by the composite key
  `fk_applications_job_tenant`, not by a policy.
- **`require_active_subscription` is real now** and reads live. Put a role guard
  before it. Tests seed `plans` + `subscriptions` as the migrator
  (`_subscribe` in `test_candidate_marketplace.py`). Its seat limb is
  `has_active_college_seat` -- see _Colleges, seats_ below.
- **A query-parameter model must ignore unknown parameters** (2026-12-16).
  React Native's `fetch` adds `_=<time>` to every GET sent with
  `cache: 'no-store'`, and `ApiSchema` forbids extras, so `BoardFilters`
  answered 422 on every phone while browsers worked. It sets
  `extra="ignore"`; endpoints declaring parameters one by one already do.
- **Never return `min_score` to a candidate.** Beside their own score it is the
  gap, which is the explanation R11 forbids. `eligibility` is the answer.
- **Applying follows the discovery rule** (`is_candidate_visible`), or a CV held
  back by a HIGH signal reaches employers through the apply button.
- **Reading and withdrawing your own applications are not paywalled**, by
  decision: a lapsed subscriber loses access, not their data.
- A module serving a second surface mounts it with `get_extra_routers()` in its
  `__init__.py` (`jobs` → `/candidate/jobs`).

## The hiring pipeline — Day 12

- **The stage machine lives twice, from one source.** `applications.domain`
  decides who may move what; `guard_application_write` (baseline migration)
  refuses anything else for every writer, the migrator included, and builds
  its transition list from `domain.allowed_transitions()`. **Seed a test
  application at SUBMITTED and walk it one UPDATE per stage** — an insert at
  another stage, or a jump, is refused, and that is the guard working.
- **Employers move one stage forward, or reject.** Acting on a SUBMITTED
  application records VIEWED first, and opening one records VIEWED (any role,
  once). HIRED is never the employer's to write: they propose
  (`employer_confirmed_at`), and the candidate's confirmation is the
  transition. A CHECK refuses HIRED without both; the confirmations and
  `hire_disputed_at` are latches.
- **The guard tells the parties apart by what is bound.** A tenant transaction
  cannot withdraw, confirm or dispute; a candidate transaction (`app.user_id`,
  no tenant) can do only those. Forget the binding and a candidate's confirm
  looks like a migrator write, which the guard still accepts — the RLS
  policies, not the guard, stop that session reading the row.
- **`application_events` is not under RLS.** Read it only by application id,
  after the row was loaded under the caller's policy. Notes and `actor_id` are
  employer-only; a test fails if a candidate schema grows either.
  `occurred_at` is `clock_timestamp()`, so two events in one transaction sort
  as written.
- **Expiry is measured, not stamped.** `employer_active_at` moves on every
  employer action; the sweep compares it (and any booked interview) with the
  period in `config_values` `applications.expiry` — a bad row raises rather
  than defaulting. A proposed hire never expires. The sweep binds each tenant
  from the `tenants` table (`identity.service.employer_tenant_ids`), **the one
  place a tenant id does not come from a membership**, and is system-only.
  Beat runs it hourly.
- **The application names nobody; its `candidate` block does** (narrowed
  2026-10-05). See _Applicants and the shortlist_ below.

## Job postings carry a `details` document — 2026-10-06

`jobs.details` (`jobs/details.py`). Columns stay for what is searched or
constrained; the rest of the posting is one validated JSONB document.
**It has no age and no gender field, and must never get one** (invariant 5,
C3). A candidate reads `CandidateJobDetails`, built from narrower models, so a
new employer field stays employer-only until added there on purpose. Only
PUBLIC jobs are listed on the board (`repository._listed`).

- **The external link and the application email are a way round `apply`**,
  so `get_board_job` sends them only to a candidate who is ELIGIBLE and
  `is_candidate_visible` -- the two rules `apply` checks -- and says so in
  `can_apply_externally`. Never send them to everyone again: an EXTERNAL job
  with a threshold would take anyone, and a HIGH signal would stop nothing.
- **A screening question is refused by its words** if it asks about age or
  gender (`_asks_about_age_or_gender`). Invariant 5 is otherwise checked by
  field name, and a knockout on "are you under 30?" is age-gating whatever
  the key is.
- `PRIVATE`/`INVITE_ONLY` are both *unlisted* -- anyone with the link can
  apply -- and are labelled so. `applicant_access`, `allow_referrals` and
  `publish_on` are stored and change nothing, so the composer hides them.

## Recommended jobs — 2026-10-09

The candidate home screen's two sections, `/candidate/recommended-jobs/
similar-to-applied` and `/matching-profile` (`backend-guide/05` §7).

- **Similar jobs are drawn only when there are some** (the user, 2026-12-23),
  heading included, on Home and on a job's page, in both clients: not while
  they load, when there are none or when the call fails. The profile section
  still says what is missing. The website's job page drops its side column
  with them, but keeps it while they load, or the page would narrow when they
  arrive.
- **Home never leaves "Recommended Jobs" empty**, app and website (2026-12-29). With nothing
  matched it shows the Jobs tab's own first 10 (`/candidate/job-feed`), company listings
  included, under "Top jobs to get you started". The two recommendation routes answer
  as before.
- **One rule, two sources of terms.** `jobs.domain.match` ranks; the
  `candidate` module serves the routes because only it reads the career
  profile, and `jobs` may not import `candidate` (`candidate.service ->
  applications.service -> jobs.service` is already a chain).
- **`MatchTerms` is skills, title words, places, experience, and nothing
  else.** No gender, no salary. A unit test holds the field list. Never let
  `min_score` itself order or appear in a list.
- **Jobs the candidate can apply to come first** (client-approved
  2026-11-30, reversing "eligibility never orders"): every candidate job
  list -- board, both sections, the chat -- is grouped by
  `jobs.domain.eligibility_rank` (ELIGIBLE, SCORE_PENDING, BELOW_THRESHOLD),
  relevance within each group. The board's first page is therefore always
  ranked over the 300-job pool, profile or not.
- The database only narrows: published, `_listed()`, shares a skill or a
  title word, **experience ask met**, not applied to, newest 300. The ranking
  is Python. No relevance number leaves the server.
- **Experience gates, it does not only weigh** (2026-12-16). A job apply
  would refuse for experience is never recommended or listed by the chat, and
  the board keeps it in its last group (`jobs.domain.apply_rank`).
  `repository._within_experience` is `meets_experience` in SQL; a test holds
  them together. Unknown experience is None, never 0
  (`candidate_experience_months`) -- a saved profile writes zeros.

## Interview questions read aloud — 2026-10-16

`GET /candidate/interview/sessions/{id}/questions/{index}/audio`
(`backend-guide/09` §10b, `interview/speech.py`). Sarvam `bulbul` speaks a
written question in the account's locale; the app plays a presigned link.

- **Spoken on first request and kept** at `domain.question_audio_key`, in
  the interview-audio bucket. Never speak a question where it is written:
  that transaction can roll back, and the kept clip would later be served
  for another question at the same index.
- **No row holds the key**; it follows from the insert-only question row.
  `privacy.repository.erasable_object_keys` rebuilds it in SQL, and a test
  holds the two equal -- change one, change both.
- **The text is still the question.** No voice (`none`, the default) or a
  failure is 503 `interview_question_audio_unavailable`, nothing stored.
  Only the words and the language reach Sarvam. Production needs
  `INTERVIEW_QUESTION_SPEECH_PROVIDER=sarvam` in the host's `.env`.
- **The interviewer is Ishita and nobody else** (client, 2026-12-24):
  `bulbul:v4-flash`, `ishita_enhi_companion`, pace 1, constants in
  `interview/sarvam.py` and not settings. The website has no browser voice to
  fall back on. A kept clip names its voice in the object's metadata, and one
  made by another is spoken again under the same key.
- **Send the question's own language, never `hi-IN` for all**: it decides how
  numbers are said, and an English question sent as Hindi says 2024 in Hindi.
  That is the session's `language`, not the account's (see _Interview language_).

## Interview language — 2026-12-25

`domain.INTERVIEW_LANGUAGES` = `en`, `hi`, `hi-Latn` (Hinglish in English letters),
migration `0055`, `backend-guide/09` §5 and §8. A student chooses before each mock
interview, audio or video. Employers' interviews have no choice.

- **`interview_sessions.language` decides the questions and the voice, and never
  changes** (the session guard). NULL is a session from before it: the account's.
  Answers may be in any language, and the feedback is mostly in English.
- **A client sends `language` only when the offer carries one**: an older server
  refuses a field it does not know. `languages.ts` and `interviewLanguages.ts` are
  one file, and a test holds the codes equal to the server's.
- **A Hindi question is in Hindi letters**, names aside. `domain.in_the_wrong_letters`
  names the words that are not and the model tries again. **Measure before touching
  `openai_questioner.LANGUAGES`**: the same rule in another order put "night shift"
  in English letters in 9 questions of 10.
- **Repeats between languages are judged on the English meaning**
  (`prompt_in_english`): in Hinglish, words like "aapne" made new questions look old.

## The job-search assistant — 2026-10-13

`app/modules/assistant`, `POST /candidate/assistant/messages`
(`backend-guide/17`). A chat that finds jobs, opens one, offers to apply
and reports applications.

- **The model reads; code acts.** The model returns one action from
  `domain.ACTIONS` plus words; `parse_plan` refuses anything that changes
  what happens (unknown action, a job not on screen), retried once with the
  reason, then 503. Every action runs through another module's service --
  `jobs.search_ranked` / `board_jobs`, the recommendation sections,
  `applications.list_mine` -- so the chat shows nothing the screens would not.
- **It never applies.** `APPLY` returns a proposal; the client's Confirm
  calls `POST /candidate/applications`. Never add an apply path here: a job
  description is employer text the model reads.
- **The model is shown `PlanContext` and nothing else** -- the conversation,
  the locale, the jobs on screen with `open_to_you` (yes/no/not_yet) for
  eligibility. Never the score, a threshold, the name, contact, CV or
  profile. Field lists held in `test_assistant_domain.py`; the import
  contract `assistant-never-imports-scoring` (direct imports) backs it.
- **Nothing is stored.** The client sends recent `history` and an opaque
  `state` (jobs in view, last list, offset). A forged state runs under the
  candidate's own binding, so it can show them only what they could search
  for. Persisting chats would be new personal data with no retention rule:
  a client decision, and a table for `privacy/domain.py` and `erase_candidate`.
- **There is no stub, in any environment** (the user, 2026-12-23).
  `ASSISTANT_PROVIDER` is `openai` (default) or `none` (tests, CI, work without
  a key), and with `none` every message is 503 `assistant_unavailable`.
  `Settings` refuses `stub` everywhere: the old rule covered staging and prod
  only, and both live hosts run `ENVIRONMENT=dev`. The tests' own planner is
  `tests/fake_planner.py`; a second planner in `app/`, whatever its name, fails
  `tests/invariants/test_no_stand_ins.py`, which also covers the mock interview.
- Messages are never logged. Rate limit `assistant.message`, 120/hour per
  user, fails closed.
- Searches leave out jobs already applied to and treat place, work mode,
  salary and stated experience as hard filters, ranking by `jobs.domain.match`.
- **Every list is ELIGIBLE jobs only, rated at least `min_relevance`**
  (config `assistant.match_threshold`, default 20; 2026-11-30), forced in
  `service._listing` whatever the model sets. Nothing left = the planner's polite "check back soon" line
  (`NO_JOBS_REPLY` if it wrote none), never a reason.

## The resume builder and the sales follow-up list — 2026-10-13

`app/modules/resume_builder` (`backend-guide/18`). Before payment, a
candidate uploads a CV or builds one: thirteen templates with a font, a
colour and an optional photo, a draft filled
in from their read CV and the onboarding answers, a live preview, a counted
PDF download, and "push" to make it their resume. **No model is called.**

- **The draft is `StructuredResume`**, the review screen's document. It has
  no age, gender, photo or score field, and must never get one. The look
  lives beside it in `resume_builder_drafts.style` (`font`, `accent`,
  `show_photo`), never in the content. `prefill`
  never copies gender, salary, notice period or preferred locations.
  `other_sections`/`interests` stating a date of birth, marital status and
  the like are refused (422), not silently dropped.
- **A candidate with a CV starts from it** (2026-10-15): the newest
  text-read version's `structured_resume` (owner's screen, so allowed),
  answers in its gaps, never an older different CV. What we read is
  cleaned, not refused: personal lines dropped, unprintable dates emptied.
  It reaches scoring only as any draft does -- pushed and confirmed.
- **The renderer is `resume-renderer/` (2026-12-03), not Typst.** A Node
  service built from Reactive Resume's PDF packages (MIT), **vendored** at
  one commit by `scripts/vendor.mjs`; our changes go in `patches/`, never in
  `vendor/` by hand. Internal only (no port published), **offline** (fonts
  mirrored in `fonts/`, every other fetch refused, so a CV never leaves the
  host) and stateless; the API calls it through `rendering._post` and
  rasterises previews with pdfium (PNG only). Down = 503
  `resume_renderer_unavailable`. A candidate's text reaches it as strings
  from `domain.template_view` and is HTML-escaped in `src/adapter.ts`, so
  nothing they type becomes markup. Same draft, same bytes. Template names
  are ours (`domain.TEMPLATES`); the upstream layout behind each is
  `engine_template` and never leaves the server. **Changing the vendored
  commit, `adapter.ts`, a template's engine/font/accent or the font mirror
  changes what employers receive: bump `TEMPLATES_VERSION`.**
- **Tests use `tests/fake_renderer.py`** (autouse). Tests marked
  `renderer` (`test_resume_renderer.py`) need the real service: skipped
  locally without it, a failure in CI, which starts it. Install once with
  `cd resume-renderer && npm ci`; `dev_all.sh` runs it on :8300.
- **The profile photo is printed only when the candidate switches it on**
  (`style.show_photo`, off by default; 2026-12-03, at the user's request --
  the client should confirm). It goes into the builder's PDF and nowhere
  else, read through `own_photo_bytes` (no id). Never add it to a schema,
  card or list: `test_profile_photo_reach.py` still forbids that, and its
  docstring records this exception.
- **A push is an unconfirmed `BUILDER` version** with the PDF as its
  `resume_files` row (`CLEAN`, `DONE`, no parse event). Scoring still waits
  for the paid confirm. `parsed` holds the manual-form-shaped fields Layer 1
  reads (`domain.scoring_fields`: no name in the text, no contact, link,
  location or completion year) and the draft as `structured_resume`
  (display only). `render_structured_resume` gained summary, projects,
  certifications, languages and achievements, each printed only when
  present, so manual-form text is unchanged; a test pins it.
- **A built version is edited in the builder only**: the review screen's
  edit answers `409 resume_version_built`, because an edit carries the file
  forward and the PDF would no longer match. `save_details` skips the
  reviewed-facts revision for `BUILDER`, and `career_service.attach_resume`
  links the profile without touching the answers.
- **Saving the profile never creates or rewrites a CV** (since 2026-11-18,
  14bb50b). Completing it with no resume leaves `resume_version_id` null;
  linking an owned resume links it as it is. CVs come from upload, paste
  or the builder's push only.
- **The draft is never synced into, and never syncs out except by push**
  (2026-10-22). `synced_at` records when it last caught up (first save,
  refill, push, `POST /draft/keep`, never autosave); a CV *read from text*
  created after it makes `GET /draft` say `out_of_date`. Don't make an
  upload rewrite the draft (it holds the candidate's edits), and don't make
  builder edits write into an upload's chain (rendered fields replace the
  prose Layer 1 reads). The review screen's "current" resume is
  `current` on `/candidate/resume/versions`, never inferred.
- **The follow-up list** (`GET /admin/leads`, `/admin/leads/summary`,
  capability `sales_leads`) carries **unmasked** phone and email. It is held
  equal to `candidate_contact` by a test, audited per page, and lists ACTIVE
  candidates only. The stage is computed in SQL (`repository._LEADS_CTE`),
  mirrored by `admin.domain.lead_stage`, and an integration test holds the
  two equal. Downloads are counted on `resume_builder_drafts`.
- `resume_builder_drafts` is not under RLS (like `user_photos`), is ERASE,
  and is in the export. `erase_candidate` was replaced again in `0019`.

## Profile photos and logos — 2026-10-09

`app/modules/profile_images` (`backend-guide/16`). Everyone's own photo
(`user_photos`, `/profile/photo`); employer and college logos
(`organisation_logos`, `/{employer,college}/organisation/logo`, owner /
college admin to change).

- **A student's photo reaches the student and staff, nobody else** (the
  backend lead's decision, 2026-10-09: a face says gender and age, and
  masked search exists so employers judge on band and skills).
  `tests/invariants/test_profile_photo_reach.py` fails on a photo-like field
  in any employer- or college-facing schema, and on a caller of
  `profile_images.service.photo_url` / `photo_urls` other than the admin
  console. Widening it is a client decision -- re-confirmed 2026-10-10 by
  the backend lead when the client asked for images "wherever we send"
  someone. The reach test also walks `RevealedCandidate` and every nested
  model, whichever module defines it.
  **One exception, 2026-12-03 (user's request, client to confirm):** a
  student may print their own photo in a resume they build (see _The
  resume builder_); it reaches others only inside that PDF.
- **Every response naming an employer or college carries its logo**
  (2026-10-10; `backend-guide/16` §4 lists them): `employer_logo_url`,
  `college_logo_url`, `organisation_logo_url`, or `logo_url` on the
  organisation itself. Batch with `logo_urls`, never one per row. A
  person's own screens use `own_photo_url(ctx)`, which takes no id.
  `college_student_hires` / `_applications` return `employer_tenant_id`
  (0017) for the logo only; it is never sent to the college.
- **The server keeps only what it encoded.** Confirm sniffs the bytes,
  decodes, applies EXIF rotation, scales to 512px and re-encodes (JPEG, or
  PNG with transparency), which drops every byte of metadata -- a phone
  photo's GPS position included. The raw upload is deleted, accepted or not.
- **A replaced or removed image's object is deleted**, because the key on
  the row is the only record of it and erasure reads keys off rows.
  `user_photos` is ERASE (object first, via `erasable_object_keys`);
  `organisation_logos` is NOT_PERSONAL and RLS-exempt -- candidates read
  logos across tenants on the board, as `employer_logo_url`.
- Bucket `S3_BUCKET_PROFILE_IMAGES` (Terraform `profile_images`, LocalStack
  `bharatpath-profile-images`). Tests use the `images` fixture in
  `test_profile_images.py` (`FakeS3` plus `put_object` and `presign_get`).
- `erase_candidate` was replaced again in `0015_profile_images`, patched
  onto 0010's at the applications delete, as 0010 did onto 0007's.

## Masked search — Day 13

- **`MaskedCandidate` has no field for contact or the score**, and
  `tests/invariants/test_masked_candidate.py` holds its exact field list.
  Widening the card is a product decision, not a refactor. Employers get the
  **band**, never the number.
- **The card names the candidate since 2026-10-06** (product decision):
  `full_name` from `candidate_profiles` only, never the CV's, so it is null
  until the person gives one. It is the one identifying field allowed
  (`ALLOWED_IDENTIFYING` in that test). Contact, the CV and the score still
  cost a reveal, its caps and its audit row.
- **`candidate_search_documents` is written by a trigger on `scores` and
  nothing else** (`project_candidate_search_document`); the app role has no
  INSERT/UPDATE/DELETE on it. Bands, badges and the contact filter in that
  trigger are **generated** from `scoring.domain.BANDS`,
  `discovery.domain.BADGE_FOR_ADDON_KIND` and `CONTACT_LIKE_PATTERN` — change
  those and rebuild the database. Experience is summed in SQL and a test holds
  it equal to `features_from_extraction`.
- **The document never decides visibility.** Search joins it through
  `VISIBLE_CANDIDATES_CTE` on `(user_id, resume_version_id)`, so a suppressed
  candidate keeps a document and still never appears.
- **An employer never learns a candidate's exact expected pay.** The AI
  search's pay limits move out to the end of a wide step (`domain.pay_step`,
  2026-12-25). Never add a filter, sort or label on the exact amount.
- **Location is candidate-declared** (`candidate_profiles`, `PUT
/candidate/profile/location`) — nothing else in the schema has one. A city
  refuses digits and `@` because every employer sees it; no address or PIN.
- **Skills come from a CV, so they can carry a phone number.** Contact-like
  skills are dropped from the document (unsearchable) and again at the card.
- Search needs owner/recruiter **and** approved KYB, is rate-limited per
  organisation, orders by band only, and returns **no total**. No audit row:
  a card is not a reveal. The reveal, access window and view caps are Day 14.
- Tests share one pool: give each test's candidates a unique skill and filter
  on it. **Make that skill letters only** — a hex token sometimes holds eight
  digits in a row, the contact filter drops it as a phone number, and the test
  fails about one run in ten.

## Applicants and the shortlist — 2026-10-05

- **Who applied rides in one `candidate` block, filled only by discovery.**
  List rows: `ApplicantCard` (name, band, experience, skills, city -- no
  contact, no score). The opened application: `ApplicantProfile` (plus
  phone, email, display score, CV). `discovery.applicant_cards` /
  `open_applicant` join the tenant's own application **and**
  `VISIBLE_CANDIDATES_CTE`, so a candidate a HIGH signal hides comes back
  `candidate: null`. Every list page is an `applicants_listed` audit row and
  every response carrying the profile an `applicant_profile_viewed` row --
  the moves too. No caps and no view event: they applied.
  `test_the_application_itself_names_nobody` holds the application's own fields.
- **A CV leaves only through `resume.service.shared_resume`**: confirmed
  versions only, sections computed, a presigned link that expires. The
  reveal and the opened application use it; nothing else should.
- **The shortlist is a question, not an application** (`employer_shortlists`,
  migration 0010). SAVED is private to the organisation; INVITED is the
  candidate's to answer. Accepting goes through
  `accept_shortlist_invitation` (SECURITY DEFINER), which files or finds the
  application and walks it to SHORTLISTED with VIEWED/SHORTLISTED recorded as
  the inviting employer's -- the application guard otherwise lets a
  candidate's transaction move no stage. **Never let a candidate UPDATE a row
  to ACCEPTED**; the guard refuses it. A DECLINED row is final for that job.
- **Shortlisting needs a prior reveal by the same organisation**
  (`discovery.require_shortlistable`). It was written so the shortlist
  could not leak names off masked cards; cards carry the name since
  2026-10-06, and what it still stops is inviting someone the organisation
  never spent a reveal on.
- **A candidate's `FOR UPDATE` on `employer_shortlists` sees only INVITED
  rows** (the UPDATE policy). Read unlocked first, lock only to answer, or an
  idempotent repeat reads as a 404.
- `guard_shortlist_write`'s moves and statuses are frozen in 0010 and held
  equal to `applications.domain.SHORTLIST_MOVES` by a test.

## The employer dashboard — 2026-09-23

`GET /employer/dashboard` and `/employer/dashboard/activity`, in the
`applications` module (`backend-guide/06` §8).

- **Counts and application ids only.** No name, contact, score or candidate
  id in any dashboard schema; who someone is stays behind the reveal.
- **The activity feed reaches `application_events` only through a join to
  `applications`**, which is what applies the tenant policy. Never query the
  events table by tenant any other way. It has no RLS of its own.
- `expiring_within_7_days` is `domain.expiry_horizon`, which is the sweep's rule
  moved forward. Change one and you change both.
- Tests move `now` forward (`service.dashboard(..., now=)`) rather than
  ageing `created_at`, which the application guard refuses to change.

## Search filter options — 2026-09-24

`search_filter_options` (owned by `discovery`), served at
`/employer/discovery/filters[/skills|/locations]` and curated at
`/admin/search-filters` (capability `search_filters`: PLATFORM_ADMIN and
SUPPORT_AGENT).

- **The catalogue suggests; it never restricts.** Search still takes any
  text. A value naming an option (label, key or alias) searches every
  spelling of it (`domain.filter_groups`); anything else searches itself,
  in the search document's own key form, exactly as before.
- **No count on any filter schema.** A test walks the panel's keys.
- **Suggestions come from the catalogue, never from candidates' skills.** A
  rare skill in a dropdown says somebody has it.
- **One spelling, one option per kind, switched off or not** — unique
  `(kind, key)`, and the aliases under a per-kind advisory lock. Options are
  switched off, never deleted (no DELETE grant).
- Its repository functions are in `READS_NO_CANDIDATE`; a new one must be too.
- Tests create options with letters-only tokens and delete them as the
  migrator (the `made` fixture in `test_search_filters.py`) — featured
  options left behind would crowd the panel's 40.

## Access windows, the reveal and abuse controls — Day 14

- **For an employer the subscription IS the access window** (R14).
  `require_active_access_window` and `require_active_subscription` read the
  same row, live, and refuse with different codes (`access_window_expired` on
  the reveal, `subscription_required` everywhere else). Never cache either.
- **Payment gates every employer action (R15)**: jobs, the pipeline, search
  and the reveal. Organisation, team and KYB stay open so an unpaid employer
  can onboard. **Tests seed one with `subscribe_tenant`** (`tests/conftest.py`);
  the shared `_employer` / `_organisation` helpers already do. An employer test
  answering 402 has forgotten it.
- **The reveal is `GET /employer/discovery/candidates/{id}`, mounted by the
  `candidate` module**, because the response needs `display_value` and
  `discovery` may not import `scoring`. `discovery.service.open_candidate`
  owns every decision: KYB, the per-person burst limit, the organisation's
  caps, visibility, the view event and the audit row. Nothing reads the
  candidate before it returns.
- **Every open writes an `audit_events` row and a `candidate_view_events` row
  in the same transaction**, re-opens included (invariant 7′). Metadata holds
  ids only. The view-event insert selects from the visibility CTE, so it cannot
  name someone the reveal would not show.
- **Caps count distinct candidates per organisation over a rolling hour and
  day**, under a per-tenant advisory lock, checked _before_ the lookup so a
  capped employer cannot probe ids. Re-opening costs nothing. Every number is
  `config_values` key `discovery.limits` (strict; a bad row is a 500, never
  the defaults), and the defaults are ours, not the client's.
- **Alerts are crossings, not levels**: one `candidate_view_anomaly_flagged`
  audit row plus an outbox event per threshold crossed. They block nothing;
  staff see them on the admin console's employer drill-down.
- **`candidate_view_events` is partitioned by month.** Its key is
  `(id, viewed_at)`. Partitions are revoked from the app role, because RLS on
  the parent does not cover a query naming a partition. The baseline creates
  fifteen months plus DEFAULT; `ensure_candidate_view_partitions` (SECURITY
  DEFINER) adds more, via `app/tasks/view_event_partitions.py`, daily on
  beat. Rows in DEFAULT block creating their month — move them first.
- **`RevealedCandidate` has `score` (display) and no raw field**, and
  `full_name` from `candidate_profiles` (asked at sign-up, `PUT
/candidate/profile/name`), else the structured form's; never guessed from a
  CV. The masked card carries the profile name only (2026-10-06). Its field list, "no employer schema has a raw field" and "export
  is not a feature" are invariant tests. No list endpoint may return it.
- Discovery repository functions that do not use the CTE must be named in
  `READS_NO_CANDIDATE` (`test_discovery_suppression.py`) and may not mention a
  candidate table.
- **The candidate reads the view log back only through
  `candidate_profile_views()`** (`GET /candidate/profile/views`, migration
  0009, 2026-10-02): organisation name and latest open, 90 days. **Never
  `actor_id` and never a count of opens.** It answers for
  `current_candidate_id()` alone, so the service must bind `app.user_id` or
  the list reads empty. Do not replace it with a candidate RLS policy on
  `candidate_view_events`: that would expose `actor_id` and still not reach
  the names of employers with no job on the board.

## Company career-site listings — 2026-12-15

`app/modules/external_jobs` (`docs/external-jobs-pilot.md`, `backend-guide/05`).
Public jobs read from companies' own career pages. They are **not** BharatPath
jobs: no application, no eligibility, no score. Six providers (Lever, Ashby,
SmartRecruiters, Recruitee, Greenhouse, Workday), read nightly by Celery Beat on
the `ingest` queue.

- **The companies are seed data in migration `0042_external_job_sources`.**
  A normal `alembic upgrade head` loads `backend/data/0042_external_job_sources.json`
  in UAT and PROD. **Add boards in a NEW numbered migration with a NEW data file.
  Never edit an applied migration or its data file.** Preserve existing keys and
  staff edits, leave employer matching automatic and freeze the key rules in the
  migration. The first 60 Greenhouse boards are enabled. Keep the 40 Workday boards
  paused until a real board has been verified from the server. Listings arrive
  through nightly Celery Beat on `ingest` or **External jobs → Sync all enabled**.
- **India is the only limit, and there is no city list.** `domain.is_india_location`:
  the provider's country field is decisive; otherwise the text must say India, name
  a state or union territory, end `, IN` or carry a PIN; a bare city counts once a
  posting has named it with India (`external_places`, learned). **Another country
  named is always no**, and a country is never a place: learning `United States` from
  the label `United States, Portugal, India` once let 44 US postings through. The
  city filter catalogue in `discovery/catalogue.py` only seeds bare-name recognition.
- **An approved employer's career site is never read or shown.** `kyb_status =
  'APPROVED'` on an ACTIVE employer tenant, matched by company key or by website
  domain, through the SECURITY DEFINER `onboarded_employer_names()` (`employers` is
  FORCE RLS; the app role cannot read it). Stored as `blocked` on the source,
  refreshed every 120 s and before the nightly run, enforced again in
  `sync_source` and in the public read. A release leaves the source empty until the
  next read. Staff override a wrong match with `employer_match`.
- **One job is shown once, decided at read time** (`repository.publishable`,
  `_better_twins`): same fingerprint (company + title + cities), or same apply page
  and company, across *different* sources. Staff-added beats imported, then the
  earlier `first_seen_at`. Never dedupe on the apply page alone: two companies can
  share one.
- **The admin routes need `external_jobs.manage`** (the government directory,
  `government_sources.manage`), added to `staff_permissions.py` and the CHECK on
  `staff_role_permissions` by `0040_job_listing_permissions`. A built-in role someone
  has edited keeps the set it was given, so the two are ticked in the role editor.
- **Staff own a source's listings.** `origin` import|manual, `admin_edited` locks a
  row from the read, `deleted_at` is a soft delete the read never undoes. The read
  reconciles `origin = 'import'` rows only. Manual rows must be India, https and
  not on `BLOCKED_LINK_HOSTS`, and still pass the age/gender screen (invariant 5).
- **A route must not `commit()`**: `get_db` saves once, when the route returns.
  Import therefore queues no reads; `POST /sources/sync` does. The one exception is
  `db.connection_given_back` (_One request, one connection_ below).
- Workday could not be read from the Windows dev machine on 2026-12-15 (HTTP 429
  to the Python client, 200 to curl). It is tested against recorded responses
  only: check one real board from the server before relying on it.
- The ingest user agent has no contact address: set `EXTERNAL_JOBS_USER_AGENT`.
- **The full description is shown by default** (2026-12-15, `0039_publish_external_text`).
  The text was always stored; `publish_description` defaulted to false, so every
  board served `""` and the page said to read it on the career site. It is now
  true for new sources and the migration set existing ones true **except a
  source with a `hide_descriptions` audit row**. Staff switch one company off
  with the board's **Descriptions** button. Legal sign-off (D1,
  `docs/external-jobs.md`) is still open; the switch is the remedy.
  `adapters.description_text` strips tags, decodes entities once more (before
  contact removal) and keeps one block per line.
- **A company listing older than three months is not shown** (2026-12-15,
  client: "external job posts older than 3 months should not be visible").
  `domain.MAX_LISTING_AGE_MONTHS`; age is the company's own `posted_at`, else
  `first_seen_at` (`repository.posted_on`). It sits inside `repository.publishable`,
  the one "what is shown" predicate, so the public list, detail, apply-click, the
  candidate feed, the count and the duplicate check all follow it -- and an aged
  twin never hides a current one. Staff see it as status `aged`. **BharatPath
  employers' own jobs have no age rule, by decision "as of now"**: do not add one
  to `jobs`. Nothing is deleted; a listing the company re-posts with a new date
  simply reappears.
- **`GET /candidate/job-feed/count`** (2026-12-15) is the number on the filters
  sheet (web drawer, app sheet) and the web list's heading. **It reverses the
  earlier "the board has no count" decision on the client's request**; what stays
  forbidden is a number about the score (no `min_score`, no gap, R11). It takes
  the feed's filters and no paging (`test_the_count_takes_the_filters_the_feed_takes`
  holds the lists equal) and is built on the same chains: `jobs.repository._board_filters`
  for BharatPath's jobs, `external_jobs.repository._filters` for company listings.
  BharatPath's jobs are counted from the same 300-job pool the first page ranks, so
  the count stops at 300 of them. `eligible_only` leaves company listings out of
  both the feed and the count. A change to a feed filter is a change to the count.
- **The feed has three orders, `sort=relevant|newest|deadline`** (2026-12-15,
  client: "provide sorting ... posted, deadline"). `relevant`, the default, is the
  job engine and ranks **BharatPath's own jobs only**; company listings, which it
  cannot rank, are slotted in newest first (`posted_on desc, id desc`; they were
  in random uuid order until then -- `public_rows` still is, for the public
  board). `newest` and `deadline` are **one order across both sources, with no
  eligibility grouping**: each page asks both sources for `limit` rows after their
  own position, merges on `jobs.domain.feed_sort_key`, keeps `limit`, and moves each
  source on by what was kept (`feed._sorted`). Both sources must produce the same
  key: Python in `feed_sort_key`, SQL in `external_jobs.repository.ordered_rows` --
  change one, change the other (integer microseconds for posted, days since
  2000-01-01 for a deadline, never floats). `deadline` sorts by Indian calendar
  day: still to come soonest first, then no deadline, then passed. **A cursor
  belongs to its order** (`invalid_cursor` across orders); `/count` takes no
  `sort`. A BharatPath job's deadline is `details.application.deadline`
  (`BoardJobSummary.deadline`), a company listing's is `valid_through`. **A BharatPath
  job's deadline is shown and sorted on, not enforced**: past its day it is still
  listed and still takes applications (nothing in `jobs` or `applications` reads
  it) -- a product decision, not a gap to close quietly. A company listing past
  its `valid_through` is already not shown (`publishable`). The sorted orders read BharatPath's jobs from the same 300-job
  pool as the ranked first page. The engine's recency bonus reads `created_at`,
  not `published_at`.
- **`location` and `skill` take comma-separated values** for company listings too
  (the app sends several cities and skills that way). Before 2026-12-15 only
  BharatPath's own jobs split them, so a multi-city search silently dropped every
  company listing.
- **Salaries are paise per month**, on the web and in the app alike: ₹10,000 a
  month is `1_000_000`. The app's filter sheet had them as 10000..25000, a
  hundred times too small, until 2026-12-15.
- **Sub-headings in a description are found from the shape of the lines**
  (2026-12-15), not from markup: the stored text is plain, one block per line.
  `describeLines` exists twice, `frontend/features/jobs/description-lines.ts` and
  `mobile-app/utils/descriptionLines.ts`, with no imports, and
  `mobile-app/tests/description-headings.cjs` fails if they differ. The rule is
  cautious on purpose (a bold list item is worse than a plain heading); it was
  measured on the stored descriptions, so change it against that corpus, not one
  posting. Only `JobDescriptionLinks` draws it, on both clients.

## Payments, subscriptions and courses — Day 15

- **An entitlement is granted only by `billing.service.process_callback`,
  after the callback's HMAC verified.** The database backs it:
  `guard_payment_write` (inserted PENDING, transitions from
  `billing.domain.PAYMENT_TRANSITIONS`, verification is a latch),
  `ck_payments_settled_only_when_verified`, `guard_course_purchase`, and a
  completion's foreign key to its purchase. **A test that needs a paid state
  either settles through a signed stub callback** (helpers in
  `tests/integration/test_payments.py`) **or seeds `subscriptions` as the
  migrator** (`subscribe_tenant`, `_subscribe`) — never an UPDATE of a payment.
- **`PAYMENTS_PROVIDER=stub` in tests** (conftest, `.test-env.sh`, CI). The
  default `none` answers checkout with 503; `Settings` refuses the stub in
  staging and prod.
- **Callbacks are verified and stored by the route, and settled by a task** via
  the outbox, so nothing is granted until the relay runs (worker + beat, or
  `dev_all.sh` locally). `POST /billing/dev/payments/{id}/simulate` settles
  synchronously and needs neither.
- **Access is the clock, the state machine is the record.** GRACE exists only
  for auto-renew and moves `current_period_end` to the end of grace
  (`grace_from` keeps the paid end). LAPSED and CANCELLED rows are never revived
  by a purchase — a new tenure row is. The renewal sweep
  (`app/tasks/subscription_renewals.py`) runs hourly on beat.
- **Nothing debits a payer who was not told**: a debit needs a NOTIFIED
  `mandate_debit_notices` row whose `debit_not_before` passed, for the notified
  amount. Config `subscriptions.renewal` refuses a notice period under 24h.
- **A course completion has no route** and is written only by
  `courses.service.record_completion` as SYSTEM or PLATFORM_ADMIN. It routes to
  `scoring.rescore_for_addons`, **not `score_resume`**, which is idempotent by
  resume version and would silently skip it.
- **Plans and courses are versioned, never edited** — `scripts/seed_catalogue.py`
  (run by `reset_local_db.sh`). Other tests seed `TEST_…` plans, so assert on a
  plan's audience, not on the catalogue being the only rows.

## Course assessments — 2026-12-21

`app/modules/courses/assessment_*.py`, migration `0046`, `docs/backend-guide/08`
§5c-§5f (learner) and `13` (staff), design in
`docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md`.
This **reverses the 2026-09-29 client rule "there is no assessment"**. Built: the
backend, the console's builder and analytics (_The course workspace_ below), and
the learner screens on the web and in the app (2026-12-22). The reminders are
_Course reminders and the funnel_ below.

- **A course is complete when every published lesson is watched AND every
  required published assessment is passed** (`domain.evaluate_completion`, rule
  version `lessons-and-assessments-1-2026-12-21`). A course with no lesson never
  completes, and a completion on record is a latch: an assessment added later
  changes nothing. `courses.service.complete_if_done` is the one function both
  triggers call (a lesson watched, an assessment passed), under an advisory
  lock, so the last video and the last pass arriving together still complete it.
  **A pending assessment never blocks a later video.**
- **The percentage is said twice and held equal**: `courses.service.course_progress`
  (Python) and the SQL function `course_progress_for(user, code)` (0046). Nothing
  else computes one: not the router, not a screen. It is held at **99 until the
  course is complete** (`displayed_percent`), so 100 means done and nothing else.
  `tests/integration/test_college_course_progress.py` walks both through every
  branch; a `numeric` cast to `integer` rounds half up and read 67 for 66.7,
  which is why the SQL divides in bigint. A change to one is a change to the other.
- **Marks** are per course: AUTOMATIC (every video and required assessment counts
  the same) or MANUAL (weights 1-100; a weight nobody set is the average of those
  that were). **Weights shape the percentage only, never completion.** Say
  "marks", never points or credit (invariant 6), and **an assessment is worth no
  score**: only the course completion is, by the route that already existed.
- **Content is versioned, never edited**: `course_assessment_versions` is
  append-only JSONB (`AssessmentDefinition`: SINGLE, MULTI by exact set, NUMBER
  with a tolerance, parsed as `Decimal`), graded by code on the server. **An open
  attempt is graded on the version and pass line it opened with**; someone who
  has not passed takes the newest version; a pass survives a new one.
  `AssessmentDefinition` also strips control characters itself, from before
  `ApiSchema` reached into a nested plain model (2026-12-24).
- **No answer or reason reaches a learner early.** `learner_questions` carries
  neither; the review comes only as `review_policy` allows
  (`tests/invariants/test_assessment_never_leaks_answers.py` walks every learner
  schema). Staff read answers through the console's assessment view (`GET
  /admin/course-assessments/{id}`, `courses.manage`; the create, edit and publish
  responses return the same view, so a publish-only custom role sees them too); the
  course list carries summaries only. Audit rows say what
  changed, never a question or an answer. **A college sees no assessment detail**:
  only the course and one percentage (`college_student_courses.progress_percent`).
- **Pass 70, three attempts, then a 24-hour cooldown, never a permanent lock.**
  An attempt counts only when submitted; a pass is a latch;
  `guard_course_assessment_attempt` holds the machine for every writer, the
  migrator included (opened only for a published, active assessment whose
  videos are watched; a submitted attempt never changes). Staff can give one
  learner a fresh round (`/reset`) and try answers without recording anything
  (`/preview`).
- **Stopping a requirement completes whoever had finished the rest.** Both
  triggers are a learner's own act, so an assessment taken down, switched off or
  made optional calls `courses.service.complete_waiting_learners` in the same
  transaction; without it those learners read 100 with no completion and no
  points for good. **Switching off a lesson or module does not** (the same gap,
  older than assessments, and not closed here).
- **A video or module that a published assessment follows cannot be switched
  off** (409 `assessment_anchor_active`); take the assessment down first. An
  assessment is also hidden from anyone who has not bought the course.
- **The kill-switch is config `courses.assessments`, `{"enabled": bool}`**, seeded
  OFF and **read only when publishing** (409 `assessments_disabled`); taking an
  assessment down is always allowed. **Do not switch it on for a live course
  until the mobile build with the learner screens is in the stores**: a phone
  without them would show a course it can never finish.
- **The learner screens' rules exist twice**: `assessment-answers.ts` (web,
  `frontend/features/student/courses/`) and `mobile-app/utils/assessmentAnswers.ts`,
  byte for byte the same; `mobile-app/tests/assessment-answers.cjs` fails if they
  differ. **A client never reads or corrects a number**: it sends what was typed and
  the server refuses it with `params.question_key`, which is the question to mark.
  Number boxes avoid decimal keypads, because an iPhone's has no minus. A course from
  a server without the assessment fields reads as having none.
- **Erasure and export**: `erase_with_course_assessments()` in 0046 is built on
  0045's `erase_with_job_exposures()`, never on an older revision's function
  (that would quietly stop erasing what the newer ones added); the three attempt
  tables are ERASE in `privacy/domain.py` and in the export. Tests that need a
  config row insert it at `coalesce(max(version), 0) + 1` and delete it in a
  `finally` (`_enable_assessments` in `test_course_assessments_authoring.py`).

## The course workspace — 2026-12-22

`/admin/courses` is a grid of every course; `/admin/courses/<code>` is where one
is built (tab `content`) and followed (tab `analytics`, in `?tab=`). Web in
`frontend/features/admin/courses`, reads in
`backend/app/modules/admin/course_analytics_*.py`, guide `13` _One course's
analytics_, plan `docs/superpowers/plans/2026-12-22-course-workspace.md`.

- **Status is one rule, `courses.domain.learner_status`**: completed, not started
  (never opened), inactive (30 days quiet), stalled (7), else in progress. Quiet
  runs from the last video or attempt, or from the purchase when there was none.
  The screens only name it (`course-learners.ts`).
- **The percentage is `course_progress_for`** (0046), as for a college. The console
  reads it in the read-only bypass session, hence the grant to `bharatpath_admin`.
- **Contacts are masked for everyone here**, holders of `candidate_contact.view`
  included: that permission is HIGH and these routes (`courses.view`) cannot ask
  for a reason. The whole contact is on the candidate's page. There is no
  learner export for the same reason (`analytics/csv.ts`: aggregates only).
- A learner's page carries results, **never a question, an answer or a reason**;
  a question is known by its position.
- **`assessment-form.ts` names the server's own publish codes**
  (`assessment_domain.publish_issues`). A code added there needs its words in
  `ISSUE_TEXT`. The editor sends `definition` only when it changed, because each
  send is a new version.
- A drawer with a question open over it decides Escape by whether it could close
  **when the key went down** (`CourseDrawer`): the answer re-enables it before the
  same key press reaches the window.

## Course reminders and the funnel — 2026-12-22

`notifications.service.course_nudge_page`, `courses.repository._WAITING`,
`app/tasks/course_nudges.py` (hourly at :15), migration `0047`, guide `14` (_Course
reminders_) and `13` (_Who looked and who bought_), plan
`docs/superpowers/plans/2026-12-21-course-nudges.md`.

- **Three kinds, one a day per person** (`COURSE_NUDGE_PRIORITY`: finish checkout,
  continue, viewed), weekly, four per *episode*. An episode is `anchor_at`: the last
  activity, checkout or look. Doing anything moves the anchor, which restarts the
  count, **but the week runs from the last reminder of that kind for that course in
  any episode**: tapping one is itself a new look. **The ones not chosen are not claimed**, so waiting a day uses none up.
- **`course_nudges` is the claim** (`uq_course_nudges_claim`), written before the
  message; two sweeps send one. Nothing is claimed when they are switched off,
  outside sending hours, opted out (`nudges_enabled`) or the account is not active.
- **Only people who still have access**: a subscription in period or a live college
  seat, in SQL inside `_WAITING`. A test holds it equal to `core.entitlements`; change
  one, change both.
- **It opens the version their own list shows** (newest on sale, else the one they
  bought), stored as `notifications.target_id`, because no event is behind it.
  Destination kind `COURSE`. A phone build that does not know the kind opens the
  course list.
- **A push never names the course** (a locked phone shows it), and no reminder says
  anything about the score or what finishing is worth.
- **On a phone it is a promotion** (2026-12-23, topic `courses`): only with the
  promotions consent, silent, and sharing their daily room and spacing
  (`notifications.policy.PROMOTIONS`). One course is pushed at most once in seven
  days, the message library included. The inbox copy needs only `nudges_enabled`,
  which the one switch sets both ways.
- **`course_views` is one row per person and course code**, written by the course
  page only while they do not own it, at most hourly. Never a count of opens.
- **Live as soon as `0047` and the Beat entry are deployed**, whatever
  `courses.assessments` says, and the first sweep also reaches people who went quiet
  long ago. Stop them with version 2 of `notifications.course_nudges`,
  `{"enabled": false}`.
- **The console's `stalled_after_days` is `inactive_after_days`** of the same row, so
  STALLED and "being reminded" are the same people.
- **The funnel counts people per step in the window, not a cohort**
  (`course_funnel_repository._STEPS_CTE`; the counts and the lists read the same CTE).

## One switch for notifications — 2026-12-23

`notifications/policy.py`, guide `14` (_The one switch_),
`docs/notifications-rollout.md`. The settings card is gone from all four portals.

- **`policy.permitted` is the only rule and `policy.ASKED_FIRST` the only list.** Job
  suggestions, career tips, course and interview practice reminders, staff offers, and
  the profile and streak reminders reach a phone only with the one yes. Everything
  else always goes: do not add a switch for it.
- **The switch is in the Privacy Policy, directly above Your data** (the app's You tab,
  the website's Profile), and works in one tap. **Never move it deeper or make it
  slower**: Apple 4.5.4 wants a way to stop inside the app, and from 13 May 2027 the
  data protection law wants taking a yes back to be as easy as giving it.
- **The yes is an empty box beside _Allow notifications_**, saved only with that button.
  A push token, a sign-in or an older reminders flag is never a yes.
- **The words are the consent** (`jobs-v2`: `mobile-app/utils/offers.ts` and the
  website's `policy-content.ts`, held equal by a test). A message they do not cover
  needs new words and a new version. `jobs-v3` is accepted and no screen sends it.
- **The switch sets the older flags too.** On: `nudges_enabled` and `push_enabled`,
  because an older app turned the whole account off on _Not now_. Off:
  `nudges_enabled`, so the reminders in the Notifications list stop as well.
  `push_enabled` stays, so interviews still ring.
- **`tzdata` is a dependency because of this.** Chrome in India says `Asia/Calcutta`;
  Debian 13, under the image, knows only `Asia/Kolkata`. Without it every yes from
  Chrome is a 422 on the live server and works on Windows.
- An employer's **owner** keeps `options.digest`, the daily applicant email. The other
  old options are a 422.
- **A test that registers a phone puts it away again** (`_phones_put_away`):
  `push.queue` takes what waits for any phone in the shared database, so the next
  file's count is wrong.

## The student website and the app say the same — 2026-12-24

- **The sentence for a server code lives twice**: `frontend/lib/api/error-message.ts` and
  `mobile-app/services/api/errorMessages.ts`. One a student can meet goes in both, in the same
  words (`same-error-words.cjs`); employer, college and staff ones are on the website only.
  **A new code fails `frontend/tests/error-words.test.mjs` until it has words**, or a reason there
  for having none. Say what happened and what to do next. App screens show `problem.title`, which
  is already that sentence, and keep no list of codes of their own.
- **One search box on the student lists** (2026-12-30), Jobs, Courses, Board, Invites: `searchBoxClass`
  and `searchInputClass` on the website, the same numbers in the app. `search-boxes` tests hold both.
- **The number a failure asks people to tell Support** is the first 8 characters of the request
  number in our logs (for the app's, the 8 after `req_`).
- **A website page gives way to an error only through `givesWay(query)`**: nothing to
  show, or the server said no. `isError` alone blanks a page that already has its data
  whenever a refresh fails.
- **The score is out of 1000** (`UI_SCORE_MAX`, once on each side). The server's scale stops
  at 990: never print its `highest`.
- **A 402 leads to the plans, never to *Try again*** (`StudentErrorState`; the app's
  `isSubscriptionRequiredError`). A lost connection is never called signed out.
- **Closing a payment window asks the server what is owned** before offering it again.
- **The words staff write when they close a dispute are read by the person who raised it**
  (`GET /disputes`, Support on both).
- What localhost shows can be another checkout: look at the path of the program on the
  port before judging a change by eye.

## Questionnaire and mock interview — Day 16

- **The questionnaire is worth zero points.** Its event routes to nothing,
  scoring never reads it, and `test_questionnaire_never_scores.py` fails on a
  score-like field in either add-on's schemas (`will_increase_score` and its acknowledgement are
  the allowed names). It has no badge on purpose (blockers E21).
- **Interview sessions are bought like the course**, not through `entitlements`:
  `interview_purchases` (guarded like `course_purchases`) and a session per
  purchase (`purchase_id` NOT NULL). Payment purpose `INTERVIEW_SESSION`; the
  payment CHECKs are generated from `billing.domain.PURPOSES` / `ONE_OFF_PURPOSES`.
- **Checkout is refused before any payment exists** without a device check
  passed in the last hour, or, once three sessions are held, without
  `acknowledge_no_score_increase`. What the candidate was told is an
  insert-only `interview_checkout_notices` row. Do not relax either.
- **Sessions are not included in the subscription.** The mobile branch made
  them so (`0002_interviews_in_subscription`, 2026-09-22) without a client
  decision: any subscriber got unlimited sessions and the whole +60 unpaid.
  `0006_interviews_are_bought` put the rule back, and **refuses to migrate a
  database holding a session with no purchase** -- what such a row is (test
  data, or a candidate owed something) is a decision, not a backfill.
- **Each completed session records +20, a fourth included; the +60 cap is
  scoring's alone** (`addons_for` lists every session, `total_score` clamps).
  Completion goes through `interview.session_completed` → `rescore_for_addons`.
- **The database holds the session machine**: `guard_interview_session_write`
  (transitions generated from `interview.domain.SESSION_TRANSITIONS`, completion
  latch, COMPLETED needs `QUESTIONS_PER_SESSION` STORED answers) and
  `guard_interview_answer_write` (a STORED answer never changes; nothing is
  written to a closed session). Tests that need a completed session record
  real answers through the routes with the `fake_s3` fixture in
  `tests/integration/test_interview.py`.
- **POST /candidate/interview/sessions returns the open session** if there is
  one. That is the recovery path, not a bug; there is no abandon (E20).

## Video interviews — 2026-12-23

A second kind of mock interview: the audio one plus photos from the front camera.
`interview/visual_*.py`, `vision.py`, `openai_vision.py`, migration `0052`,
`app/tasks/review_interview_photos.py`, `backend-guide/09` §15, design in
`docs/superpowers/specs/2026-12-23-video-interview-design.md`. This **reverses
"Audio only. No video."** (client, 2026-08-24). In the phone app and on the student
website, which reads the same routes.

- **Off twice over**: config `interview.video` `{"enabled": bool}` (seeded off) and
  `INTERVIEW_VISION_PROVIDER` (`none`). Do not switch it on before `blockers.md` E46.
- **Adults only, by a tick, and it is the one exception to invariant 5.** "I am 18 or
  older" is a line of the versioned consent (`visual_copy.VIDEO_CONSENT_VERSION`,
  ours, not counsel's). Nothing asks for, checks or stores an age, the model is never
  asked to guess one, and audio is open to everyone. Never add an age field for it.
- **The camera can cost an interview nothing.** The answer's audio is stored first
  and is all completing needs; photos follow behind the next question; a failed
  review costs the camera section only. Never make a photo a condition of anything.
- **A student is told they are recorded, never that photos are taken** (the client,
  2026-12-24): the consent, both clients' screens and the report say "recording", and
  no screen marks each photo. Tests on all three hold it. The consent must still say
  what is true and matters: the camera records them, it goes to OpenAI, how long
  OpenAI may keep it, and when we delete it.
- **The camera has no off switch, and set-up does not offer audio** (the same day).
  Only a camera that **fails** during an interview offers *Continue with audio*, which
  calls `DELETE .../camera`; keep it, or a broken webcam strands someone who has paid.
  Every area is always judged: the choice to leave out posture or eye contact is gone.
- **A box is ticked once** (the client, 2026-12-24): `interview_agreements` keeps the first
  time each was agreed to, by kind and wording (`AGREEMENT_VERSIONS`), and the offer's
  `agreements` says which not to show again. New wording needs a new version there and in
  both clients' `AGREEMENT_WORDS`. It replaces no check at checkout or start, and a client
  never says a student was told something they were not.
- **A photo every 5 seconds while recording** (`PHOTO_INTERVAL_SECONDS`, the client's).
  The app reads it from `session.camera`. A discarded take's photos never leave the
  phone.
- **Photos live minutes.** Deleted once described, always within 24 hours by the
  hourly `interview.clear_photos`, and at once when an interview drops to audio, which
  also wins against a review already running. Keys follow from the row
  (`visual_domain.photo_key`) and `erasable_object_keys` rebuilds them in SQL: change
  one, change both. No route returns a photo.
- **The model describes, our code judges, our words advise.** It picks from
  `PHOTO_FIELDS`, which hold no emotion, honesty, looks or religion; an issue is a
  pattern across photos and answers, never one photo; the advice is
  `visual_copy.py`. `safe_detail` drops any detail about a person.
- **Nothing about the camera reaches the score, `integrity`, an employer, a college or
  staff.** "Another person" and "lying down" are notes to the student.
- **Its own product** `VIDEO_INTERVIEW_SESSION`. A video purchase can be used for audio
  (`use_video_purchase`), so switching video off strands nobody; never the reverse.
- **Draw the camera screen from `session.camera`, not `mode`**: it is null once an
  interview has dropped to audio, and an app that has never heard of video just sees audio.
- **The live checks run all the time the camera is on**, between answers too
  (2026-12-24): they used to run only while recording, so a student who left kept
  four ticks. No check may read `ok` on a picture with no face in it. Pictures are
  kept only while an answer is recorded, by a loop of their own: **restarting that
  loop throws away the pictures of an answer not yet saved.**
- **Where the eyes look is judged** (2026-12-24): live on the website, and by the
  review for both (`eyes` in `PHOTO_FIELDS`, issue `EYES_AWAY`). The words say an
  interviewer **may think** you are cheating, never that you are. The phone's face
  finder cannot see an iris, so there is no live eye check there. Eyes lowered with a
  level head are left to the review everywhere: live, they look like a blink.
- **On the phone**: `useInterviewSession` holds record, send and finish for both
  screens. The live checks and tips (`utils/cameraChecks.ts`) run on the device
  and are never sent. The new native packages need a new
  app build, and ML Kit needs iOS 15.5 (`expo-build-properties` in `app.json`). Android
  cannot blur the camera, so `GlassPanel` is smoked there.
- **On the website** (`frontend/features/student/interview/`, 2026-12-24):
  `useInterviewRecording` holds record, send and finish for both screens. The live
  checks and the photo timer are the app's own files (`camera-checks.ts`,
  `photo-loop.ts`), and `mobile-app/tests/video-interview-web-copies.cjs` fails if a
  copy differs. Laptops have no tilt sensor, so lying down is left to the review.
- **The website's interview is full screen** (`use-full-screen.ts`), asked for by the
  press of *Start interview* because a browser allows it only on a press. Leaving it
  shows a warning over the interview while an answer goes on recording. A browser
  cannot be stopped from leaving, and one that has no full screen (an iPhone) simply
  carries on: never make it a condition.
- **Leaving a mock interview on the website is asked about in one dialog**
  (`use-leave-guard.ts`, `leave-interview-dialog.tsx`, 2026-12-25), audio and video, for
  links and the Back button. Never `window.confirm`: a test fails on it. Closing the tab
  can only show the browser's own warning.
- **The website's face finder is `@mediapipe/face_mesh`, pinned and served from
  our own site** (about 10 MB, kept by the browser). Do not move to
  `@mediapipe/tasks-vision` 1.x: it reports usage to Google. `scripts/copy-face-detection.mjs` puts the files in `public/face-detection/`
  (not committed) before `npm run dev` and `npm run build`, so a host that calls
  `next build` directly ships without live checks.
- **A tip every minute or two** (the client, 2026-12-25; `nextTip`): one at a time,
  never two in a minute, except that somebody walking in may be said 15 seconds
  after another. In order: what is wrong now, what the **review of an earlier
  answer** saw (`GET .../camera/tips`, `visual_domain.live_tips`, which leaves out
  what the device checks itself), then `COACHING` after 90 quiet seconds.
- **A check changes on two looks in a row, both ways**, and "Someone else?" clears
  only after four without them (`GONE_FOR`): the finder lets go of a person behind
  the student for several looks at a time. Clearing on one look made the tip about
  them vanish in two seconds.
- **The website runs two face finders**, one for the student and one for the room
  (a third of it at a look). Never share one: it follows a face from picture to
  picture, and shown both it lost the student in a quarter of its looks.
- **Covered eyes** (`eyesCovered`: an eye has a dark middle, a hand has not) are
  judged from pixels, null when the eye is too small. **Only tried with a patch
  over a picture, never with a real hand on a phone.**
- **Answers last 2 minutes, audio and video** (`interview.bank.ANSWER_SECONDS`, back
  from 3 on 2026-12-25); clients read the limit from the server. The database CHECKs
  stay at the 3-minute ceiling on purpose.
- **Analytics show audio and video apart** (`admin.analytics_repository._PRACTICE`,
  `interviews.by_kind`). A one-off payment has no subscriber, so `_AUDIENCE` calls it
  a candidate's: a new thing only an employer can buy must be named there.

## AI Interviews for employers — 2026-12-24

`app/modules/ai_interviews`, migrations `0054`, `0067`, `app/tasks/ai_interviews.py`,
`docs/backend-guide/21`, design
`docs/superpowers/specs/2026-12-24-employer-ai-interview-design.md`. An employer pays
for seats on one job, invites applicants they passed, and watches six answers.

- **Off until config `ai_interviews.sale` is `{"enabled": true}`**, which gates buying
  only. `ai_interviews.sweep` runs hourly whatever it says, because it deletes
  recordings on the day students were promised. Do not switch it on before
  `blockers.md` E47.
- **A job can hold audio and video seats** (the user, 2026-12-26; `0059`), counted
  apart by `offered_kind`: a video seat answered in audio is still a video seat. An
  invitation names its kind, never guessed. `ai_interview_setups.kind` decides nothing.
- **The employer watches and decides, and reads AI feedback in words** (the user,
  2026-12-30, reversing "nothing is judged"; `reviews.py`, `feedback.py`, `0067`): what was
  said, strong and missing, and what to ask next. **Never a score, a mark, a ranking or a
  verdict**, nothing about how somebody spoke or their private life (`feedback.objection`
  refuses it), and nothing reaches `scoring` or `integrity`. `ratings` never leave the service.
- **Only a student who was told gets it written** (`copy.FEEDBACK_CONSENTS`; the guard in 0067
  refuses the first wording). New consent words that still say so go in that list.
- **Feedback and what was heard live and die with the recordings**, and each reading is an
  audit row. The student is told and not shown it; staff and colleges have no way to it.
- **`ai_interviews.write_feedback` runs on the `ingest` queue**: it takes minutes and must not sit
  beside payments. Check `still_wanted` before anything of the student's is sent anywhere.
- **It is not the mock interview**, though it asks the same questioner and speaks with
  the same voice: a separate consent (this one *is* a video recording), its own bucket
  (`S3_BUCKET_EMPLOYER_INTERVIEWS`), one recording per question, no retakes.
- **Seats are counted, never stored** (`domain.count_seats`), and
  `guard_ai_interview_write` counts the same way under a lock. An unopened invitation
  gives its seat back; a started one never does.
- **Priority questions need a paid package**, are always asked and count towards the
  six. Age, gender and marriage are refused by their words
  (`jobs/personal_questions.py`, shared with screening questions).
- **Who can play a recording**: the job's owner and recruiters, and staff holding
  `ai_interviews.watch` (Super Admin only as shipped). Each opening is an audit row, so
  a screen opens one on a press, never on load.
- **Deleted** 30 days after the decision or the job closing, 180 at most, and at once
  when the student withdraws or is erased. The CHECKs in 0054 hold both numbers.
- **Answers last 2 minutes** (`ai_interviews.domain.ANSWER_SECONDS`, 3 until
  2026-12-25). It is its own number, not the mock interview's, because an employer is
  told it before paying. The words also say it, typed by hand: `EMPLOYER_INSTRUCTIONS`
  (a test holds it), the job label on the web and the phone, and the job form.
- **`ffmpeg` is in the server image** for the sound of a video answer; without it
  locally those tests are skipped.

## Interview evaluation — Day 17

- **Evaluation is feedback and never moves a score.** It runs after
  completion (`interview.evaluate_session`, beside the re-score); the +20 was
  frozen before it, and the guard refuses EVALUATED/FAILED without an
  `interview_evaluations` row. **The report carries no number about the
  candidate** — ratings are stored, levels (STRONG / DEVELOPING / FOCUS_AREA)
  are shown. `test_questionnaire_never_scores.py` walks the interview schemas.
- **No provider by default, no fallback and no stub.**
  `INTERVIEW_EVALUATION_PROVIDER` is `none` (session stays COMPLETED, report
  PENDING) or `openai`. **Questions, transcription, feedback and voice are the
  real provider or `none`** (the user, 2026-12-23): `stub` stops the API from
  starting in every environment. The tests' own are in
  `tests/fake_interview.py`, passed to `transcribe_session` /
  `evaluate_session` explicitly; its transcriber hears audio of ≤2 KB as
  silence — that is how tests reach `no_speech`.
- Evaluator output that does not fit the rubric exactly is FAILED
  `evaluation_invalid`, never repaired. The evaluator is given the question,
  `looking_for` and the transcript — nothing about the person.

## Colleges, seats, referral codes, rosters — Day 17

- **A student never binds a college's tenant.** A code or invitation names a
  tenant; binding it would be a tenant id from a request body. Student routes
  bind `app.user_id` and reach college tables through nine narrow SECURITY
  DEFINER functions (`referral_code_tenant`, `consume_referral_code`,
  `claim_college_seat`, `invitations_for_candidate`, `answer_invitation`, ...)
  and four candidate policies. **The consent INSERT policy re-checks** that the
  code or accepted invitation is live and this college's — keep it that way.
- **A code or an invitation confers ROSTER scope and nothing else** (R16).
  `INDIVIDUAL` is Day 18's separate grant. Every bad code is one
  `referral_code_invalid`; the code itself never enters the audit log.
- **`seats_used` is the seat guard's, not the app's.** The app role has no
  UPDATE on it; `guard_college_seat_assignment` counts on insert and release.
  **One live seat per student, platform-wide.** Revoking ROSTER consent
  releases the seat by trigger. The seat limb of `require_active_subscription`
  is `candidate_has_college_seat` — seat, consent, ACTIVE college, college
  subscription in period — read live.
- **`allocate_seats` is routed only by the admin console** and refuses above
  the live plan's `seat_allowance`. Tests call it as PLATFORM_ADMIN on the app role;
  seed a COLLEGE subscription with `_subscribe_college` (`test_college.py`).
- **A college never learns who has an account.** No roster column says a
  contact matched; a student finds invitations from their own verified phone
  or email. Don't add a "matched" field to anything college-facing.
- **Committed roster rows are held by `guard_roster_entry_write`**: contact
  immutable, transitions generated from `college.domain.INVITE_TRANSITIONS`,
  only uncommitted rows deletable, `sent_at` fixed. A test that ages an
  invitation disables that trigger as the migrator for the one UPDATE.
- Revoking a code and discarding a preview are **not paywalled**; issuing,
  importing, committing and sending are. A student's `/candidate/colleges`
  routes are never paywalled — linking is how a seated student gets access.

## Consent and college analytics — Day 18

- **Two scopes, two acts.** ROSTER (counted) comes only from a code or an
  accepted invitation; INDIVIDUAL (seen by name) only from the student's own
  `individual-visibility` grant, `granted_via = DIRECT`. A CHECK holds the
  pairing and `guard_student_consent_insert` requires a live ROSTER link, for
  every writer. **Trigger before CHECK**: a test of the CHECK must link first.
- **Only the student grants or revokes.** The permissive tenant policy would
  let a college's transaction INSERT or revoke a consent; the RESTRICTIVE
  policies `student_consents_only_the_student_*` stop it. Keep them.
- **Revoking ROSTER ends INDIVIDUAL and the seat in the same statement**
  (`revoke_individual_with_roster`, `release_seat_on_consent_revoke`).
  Revocation is never paywalled.
- **A college reads a student only through `COLLEGE_STUDENT_READS`** — six
  SECURITY DEFINER functions that INNER JOIN live consent for
  `bound_college_tenant()` and take no tenant id. A new `college_*` function
  must be added there with the CTE it joins, or invariant 9 fails; the college
  and analytics repositories may not name a student table.
- **Aggregates carry no identifier and are floored in `analytics.domain`**:
  under `min_cohort_size` only counts. **Above it every number is exact**
  (client, 2026-09-30, answers-log 12.1): `min_cell_size` defaults to 1, set
  on existing databases by `0008_exact_college_analytics` as config version 2.
  Raise it in a row and a cell under it is `null` with a partner (a zero cell
  if nothing else), so the total cannot give it back. A withheld figure is
  `null`, never `0`. The cohort floor is unchanged (10) and the code refuses
  a row below 5: under that a median or a band is one person. Config `analytics.privacy`, strict: a bad row is a 500. Not audited
  — an aggregate is not a reveal. Never cache it.
- **Every list page and every open of `/college/students` is audited in the
  transaction**, ids only; `CollegeStudentResponse`'s field list is an
  invariant, and it is named in the INDIVIDUAL consent words. Widening one
  means changing the other and bumping its version.
- A ROSTER revocation notice to a college (Day 19) **must not name the
  student**: beside a dashboard that just moved, it names their band (E28).

## Admin console, suspension, disputes — Day 19

- **Staff are members of the one PLATFORM tenant** (E10), all with membership
  role `PLATFORM_STAFF` since 2026-11-19. What they may do is their console
  roles -- see _Access management_ below. `guard_membership_tenant_type`
  refuses a staff role in any other tenant and a customer role in ours,
  **generated from `identity.domain.ROLE_TENANT_TYPE`**.
- **Who may call what is permissions, not roles** (2026-11-19; `CONSOLE_ROLES`
  is gone). A new console route uses `can("perm")` (`require_permission`) and
  needs its endpoint in `ROUTE_PERMISSION` in `tests/invariants/test_admin_console.py`,
  which drives every route with every system role and every outsider. `/admin`
  is no longer a cross-tenant surface; that test replaces it.
- **Every cross-tenant read goes through `admin.service._reveal`**: audit row on
  the request's session first, then the read-only bypass session
  (`DATABASE_ADMIN_URL`, `SET TRANSACTION READ ONLY`). Writes stay in the owning
  module's service (`kyb.review`, `integrity.resolve_signal`,
  `college.allocate_seats`, `identity.suspend_tenant`).
- **A drill-down never shows the stored score**: display value and band.
  Since 2026-09-29 the client's full candidate page shows the whole contact
  (`/onboarding`, capability `candidate_contact`), the CV (`/resume`,
  `candidate_resume`) and interview recordings (`candidate_recordings`) --
  each its own endpoint, capability and audit row, never folded into the
  drill-down, which still masks and counts.
- **Suspension is a row and `tenants.status` follows it**, both ways, by trigger
  (`guard_tenant_suspension_write`, `guard_tenant_status`). Never set a tenant
  SUSPENDED by hand -- the guard refuses. It bites on the member's **next
  request** despite the 60s membership cache: `membership.mark_tenant_changed`
  flags the tenant so cached rows are distrusted. Jobs of a suspended employer
  leave the board and refuse applications; a suspended college's seats stop
  (E29). The PLATFORM tenant cannot be suspended.
- **Disputes** (`/disputes` to raise, `/admin/disputes` to work): RLS by tenant,
  candidate and `platform_tenant_bound()`; `guard_dispute_write` lets only a
  PLATFORM-bound transaction change state. Resolving records words and **moves
  nothing else**. A candidate's hire dispute is filed by `admin.open_hire_dispute`.

**Searching and sorting the lists** (2026-10-21, `app/core/listing.py`,
`backend-guide/13` §0.6). Every list takes `sort` + `order` and **one
search box, `q`** (2026-10-22): on a people list it is tried against name,
email and phone at once, a match on any (`_person_where` ORs them). Text is
tried as a phone only when it is shaped like one (`listing.phone_digits`):
the digits of `ravi 2024` would match every number holding a 2024.

- **A cursor carries its sort.** One from another sort or order is
  `invalid_cursor`. A sort's keys end in the id; nullable keys sort last
  either way. Each router `Literal` is held equal to its repository's
  `*_SORTS` table by `tests/unit/test_admin_list_sorts.py`.
- **Part of an email or phone only for `candidate_contact` roles**
  (`domain.partial_contact_search`); others match the whole of it.
  Otherwise a masked list spells out a contact one character at a time.
  Never widen this without widening `candidate_contact`.
- **Audit rows say that a list was searched, never what for**
  (`PersonSearch.audit()`: `searched`, `partial_contact`). Never put the
  text in metadata.
- A candidate's phone is `_CANDIDATE_PHONE`: the account's, else the
  onboarding one. Most candidates have only the second.

**The console dashboard** (`GET /admin/dashboard`, 2026-09-23) is capability
`dashboard`, held by every staff role. Each queue section inside is gated by
`domain.dashboard_sections`, which reads the queue's own capability, so a
new queue section means a new entry there and never a check written by
hand. It is one `_reveal` per load. Its tests assert deltas, because the
counts cover the whole shared database.

## Access management: staff roles and permissions — 2026-11-19

`app/core/staff_permissions.py` (catalogue, system roles), `app/modules/access`
(`/admin/access`), `app/core/auth/staff_access.py` (resolution), migrations
`0036_staff_access` and `0037_editable_built_in_roles`,
`docs/backend-guide/20`. Replaced `CONSOLE_ROLES`.

- **Roles hold permissions; staff hold roles; access is the union.** No deny
  rules. Nine system roles whose permissions start as **code**; custom roles
  are rows. `PLATFORM_ADMIN` became `SUPER_ADMIN` and every other staff member
  kept the role of their old name, so nobody's access changed.
- **Built-in roles are editable (the user, 2026-12-14), never archived or
  renamed.** An edited one holds `staff_role_permissions` rows, which replace
  the code's set; saving the code's own set deletes them, so it follows the
  code again. An edited role **does not get permissions added to the code
  later**. **SUPER_ADMIN's set is never editable** (409
  `super_admin_permissions_fixed`, and the row guard). Read a role's set with
  `staff_permissions.permissions_of`, never `system_role_permissions` alone;
  SQL that asks who holds one reads the rows first (`holders_of`, the two
  functions in 0037).
- **Asking why is per role and per permission** (2026-12-14). Every role asks
  for a reason on HIGH and CRITICAL unless unticked; **SUPER_ADMIN does not
  unless ticked**. `staff_roles.reason_exceptions` stores only the difference
  from that default (`waived_reasons`). Roles add up: **asked only when every
  grant covering the use asks** (`StaffAccess.asks_reason`). Only the question
  is configurable -- the authenticator, the recent sign-in and the audit row
  are not.
- **`uat`'s newer console features are on permissions too** (merged
  2026-12-14): `analytics.view`, `insights.configure`, `support.view` /
  `support.reply`, and `catalogues.view` / `.edit` / `.import` / `.resolve`
  (job and education lists -- not `taxonomy.*`, which is the employer search
  filters; Taxonomy Manager holds all four). Suggestions are under a row
  policy: `taxonomy_is_admin` is "may resolve" and `taxonomy_staff_can_read`
  is "may view", both reading the assignments, with their system roles frozen
  in 0037 for those nobody has edited. **A suggester's email is masked without
  `candidate_contact.view`.**
- **A permission exists only where a route enforces it.** No refund, job
  moderation or export permission until those routes exist (the user,
  2026-11-19). A test fails on a permission no route names.
- **SUPER_ADMIN alone** holds `roles.manage`, `admins.invite`,
  `admins.manage`, `audit.view` and `kyb.configure` (`super_admin_only`). A
  CHECK generated from `GRANTABLE` stops one being stored on a custom role.
  `candidates.leads` **requires** `candidate_contact.view` (the role is refused
  without it, and its route checks both).
- **The last active SUPER_ADMIN cannot be revoked or suspended**: the service
  says 409 `last_super_admin`, and two triggers hold it for every writer
  under the `staff_access` advisory lock. SUPER_ADMIN is never scoped or
  expiring. **Nobody changes their own access** (`staff_self_change`).
- **There is a route that grants staff access now** (`POST /admin/access/staff`,
  the user's decision 2026-11-19, reversing "no route, deliberately"). What
  makes that acceptable is the step-up below. Keep every access write CRITICAL.
- **The step-up** (`require_permission`): HIGH and CRITICAL need
  `X-Access-Reason` (percent-encoded) where the caller's roles ask one, an enrolled Cognito authenticator
  (`directory.mfa_enabled`, cached one TTL; off only via
  `STAFF_MFA_REQUIRED=false` locally), and CRITICAL a sign-in within
  `STAFF_RECENT_AUTH_SECONDS` (`auth_time`, kept across refreshes). Each use
  writes `staff_sensitive_access` with the reason if any, IP and user agent.
- **Scope is fail-closed.** An organisation-scoped grant counts only on a route
  declared with `tenant_param`; everywhere else it grants nothing. Expiry is
  evaluated per request, not per cache fill.
- **A change bites on the next request**: every write calls
  `staff_access.mark_changed` before commit (the tenant-suspension flag
  technique). Suspending staff also ends their Cognito sessions
  (`AdminUserGlobalSignOut`, best effort after the rows).
- **`/auth/me`'s `role` is kept for the current portal** (`legacy_role`:
  PLATFORM_ADMIN for SUPER_ADMIN, else the old name, else PLATFORM_STAFF); the
  `staff` object is the real answer. Drop `legacy_role` when the portal reads it.
- **Tests:** `_staff(mint_token, role)` takes a system key or an old name,
  enrols MFA in `LocalAccountDirectory` and sends a reason; pass `mfa=False`
  / `reason=False` to test the refusals. A service-level `ctx` for staff
  needs `staff=StaffAccess.from_grants(...)`. **A test that edits a built-in
  role takes the `built_in` fixture** (`test_access_management.py`): every
  other test shares that row.

## Notifications and the relay — Day 19

- **The relay now enqueues** (`celery_app.send_task`) with arguments from
  `routing.TASK_ARGUMENTS`; a routed task needs an entry whose keys match its
  signature (`tests/unit/test_outbox_relay.py`). New task modules go in
  `routing.TASK_MODULES` -- the worker includes exactly those.
- **Which event tells whom is `notifications.domain.plan_for`**, and
  `NOTIFYING_EVENTS` is what routing subscribes. Payloads carry ids only; names
  and contacts are resolved at dispatch and **contacts are never stored**.
- **Every message decided is a row, sent or not**, with `skip_reason`, keyed by
  `dedupe_key` so a redelivered event writes nothing new. Decide in one
  transaction, send each in its own (`app/tasks/notify.py`).
- **No SMS at all since 2026-09-18**: `plan_for` names only EMAIL and IN_APP
  templates, and `test_nothing_is_sent_by_sms` fails the build otherwise. The
  SMS drafts stay, unregistered. Providers default to `none`; tests use the
  `stub_email` fixture (`test_notifications.py`). Only the UPI pre-debit
  notice (now `EMAIL_MANDATE_PRE_DEBIT`) ignores an opt-out.
- **An invitation and the booking for the same time are one message**; a booking
  that moved (`moved` in its payload) is its own. The one-hour alarm is owed to
  the booking whether or not that wrote a message (flag 103).
- **No template may carry the score**: no variable for it, and
  `notifications-never-import-scoring` in `.importlinter`.
- **A message to a college about a revocation never names the student** (E28).
- **Nudges** (`notifications.nudge_page`): config `notifications.nudges`, strict,
  floors in `domain` (no more than daily, at most 6, IST sending hours). The
  nudge number is claimed first (`uq_profile_nudges_sequence`) -- that is the
  cap and the concurrency guard. Tests inject `now` and page with
  `after_id = uuid - 1, limit = 1` to examine one person in a shared database.

## One request, one connection — 2026-12-24

- **An answer is sent after its save** (`DbSession`, `scope="function"`). FastAPI's
  default commits after the answer has gone, so a save that failed was still
  reported as done.
- **A request holds one of fifteen connections** from its first query to its
  answer. Anything slow -- a model, a voice, the resume renderer -- is awaited
  inside `db.connection_given_back(session)`, which ends the transaction, waits,
  and begins another with the same tenant and user bound. So **wait before the
  first write**, check again after the wait whatever can have changed, and only
  read rows loaded before it. `test_slow_calls_hold_no_connection.py` holds the
  ten places; a new slow call belongs there. Tasks keep one transaction.
- **What an interview pays for per call is asked for inside
  `interview.service._one_request_pays`**: one request at a time per person, and
  the others look again when their turn comes. It saves money and nothing else,
  so without Redis the work goes on.
- **Not in the builder's `push`**: its drawing and its rows stand or fall together.
- **An unexpected failure is answered inside CORS**, with the request number that
  is on its log line (`main.py`). Every answer carries `SAFETY_HEADERS`; one that
  was asked for with a token is `no-store`.
- **`/docs` and `openapi.json` exist on a laptop only** (`API_DOCS_ENABLED=true`
  opens them elsewhere). Client teams take the file CI publishes.
- **Somebody else's id is a 404**, held by `test_another_persons_rows.py` for a
  person's rows and `test_cross_tenant_routes.py` for an organisation's. A new
  route with an id fails the build until it is added to one of them.

## What comes in from outside — 2026-12-24

- **An upload lands under `uploads/` and is moved once it was checked**
  (`storage.take_upload`: a copy held to the bytes that were read, then the
  delete), so nobody can swap a file after its check. Its caller holds a lock:
  never inside `connection_given_back`. Expiry rules go on `uploads/` alone,
  never on the prefixes files are kept under.
- **`presign_get` is told the type found in the bytes**, never the one the
  sender named, and `read_whole_object` a maximum. Neither has a default.
- **Text is cleaned where it enters**: `core.schemas.cleaned` for bodies and AI
  answers, `resume.parser._storable` for files, `main.py` for addresses. A null
  character or half an emoji is a 500 in Postgres anywhere past those.
- **A file is judged by what it unpacks to before a library opens it**: the
  `MAX_*` limits in `resume/parser.py`, `taxonomy/tabular.py`,
  `resume/hidden_text_render.py` and `resume/preview.py`. A new kind of file
  needs its own. A parse that never ends is given up after `MAX_STARTS`.
- **An uploaded CV is read and drawn only through `resume/apart.py`**, in a
  process of its own: 20 seconds of the processor's time, a memory of its own,
  three at once in the API and two for one sender (`turns.take`). Never call
  `LocalResumeParser` or `render_pdf` from a route, a service or a task. One
  server reads about one a second, so a hall that uploads all at once waits, and
  a file nobody waits for any more is dropped (`deps.stop_if_gone`).
- **Every limit is in `core/ratelimit.py` and in the table in `docs/APIs.md`**;
  add to both. `RATE_LIMIT_GLOBAL_ENABLED=false` belongs on a laptop only. A
  college's invitations are counted from the sent rows instead
  (`college.domain.invitations_today`): a sending that failed uses none up.
- **A link one person sends another is held to `core/links.py`**, and so is an
  organisation's name, because our emails open with it.
- **Questions about age, gender, marriage, pregnancy or family are refused by
  wording** (`jobs/details.py`), and a CV's personal line by what it *states*
  (`resume_builder.domain.without_personal_details`), one rule for reading, the
  review screen and the builder. Stored jobs still open: these are save rules.
  A wrongly refused one goes into `tests/fixtures/screening_questions.json`
  first: the server and the website each hold a copy of the rule.
- **A CV's date that a save would refuse is left empty**
  (`career.without_refused_dates`): one refusal used to lose the whole form.
- **A password change or reset ends every session.** Both clients ask Cognito's
  `GlobalSignOut` themselves, because Amplify hides its failure, and say so when
  it failed. A token already handed out works until it expires.
- **The website's CSP has three rules and no script rule**
  (`frontend/next.config.ts`): Next.js writes scripts into every page, and one
  would stop the site from starting.
- **A click on a company listing counts once a day per address**, so the
  visitor's browser sends it. Deploy the website and the API together.

## The API has two error shapes, and the schema says so

Found by the fuzzer, 2026-09-22 (`blockers.md` E42).

- An `AppError` is answered by `app_error_handler` as RFC 9457
  **`application/problem+json`** with a stable `code`. **Match on `code`,
  never on `title`** -- the title is English prose and will be translated.
- An **unparseable body never reaches a handler**, so Starlette answers 400
  with its own `{"detail": ...}` as plain `application/json`, which is also
  what FastAPI uses for 422.

`openapi.json` documents both (`ProblemDetail`, `FrameworkError`) rather than
pretending they are one. **Normalising them is a breaking change** for
anyone parsing `detail`, so it is the client's decision.

**Error statuses are added to the schema in one place** --
`main._document_error_responses`, which **wraps `app.openapi`**. Mutating
`app.openapi_schema` once does not work: FastAPI 0.141 regenerates the schema
whenever the route set has changed since it last built one, so a post-process
that runs before the final route is registered is silently discarded and the
served document is the unmodified one.

## Fuzzing: `pytest -m contract`

`tests/integration/test_api_fuzz.py`. 157 operations against hostile input,
authenticated as a real candidate so the input reaches handlers rather than
bouncing off `current_user`.

- **Excluded from the default run** and not yet green (`blockers.md` E43). A
  full run is about fifteen minutes.
- **`positive_data_acceptance` is deliberately not one of the checks.** It
  fails an operation that refuses schema-compliant input, and this API
  refuses plenty, correctly -- `city: ""` satisfies every constraint JSON
  Schema can express and is still not a city. Including it would mean
  watering down the validators to satisfy a test.
- Requests go through the suite's own httpx client, not
  `case.call_and_validate`: schemathesis drives the ASGI app in its own event
  loop, and the shared Redis client is created and disposed in pytest's, so
  the two loops collide in teardown and it looks like a fuzzing finding.

## Privacy, erasure and rate limits — Day 20

- **The deletion policy is `privacy/domain.py`, and it names every table in
  the schema.** ERASE, RETAIN (the financial and audit carve-out the client
  confirmed), NOT_PERSONAL or SELF_EXPIRING, each with its reason.
  `tests/invariants/test_erasure_plan.py` reads the **live database**: a table
  added without a disposition fails the build, and the SQL must delete exactly
  the ERASE set and never touch a retained one.
- **`erase_candidate` is the cascade — one SECURITY DEFINER function, one
  transaction.** Not Python, because the app role holds no DELETE on `scores`,
  `course_completions`, `device_checks` or `application_events` and must not be
  given one; half an erasure is not a smaller erasure, it is a corrupt account.
- **`users` is emptied, never deleted.** It anchors every retained payment and
  audit row. `cognito_sub` is replaced by its **SHA-256, not nulled** — with
  NULL, a token issued before the erasure finds no row and sign-in _creates a
  new account from the erased person's credential_. `_by_subject` matches the
  hash and returns the DELETED row, so the answer is `account_inactive`. The
  Cognito user is deleted too (`directory.delete_user`), *before* the cascade,
  which destroys the subject it is deleted by.
- **Objects before rows.** The S3 keys live on the rows the cascade destroys,
  so deleting rows first orphans the CV. A failure leaves the request RECEIVED
  and the rows in place for the retry. **An export archive this person already
  took is one of those objects** -- it is their whole record in one file, and
  leaving it to the expiry sweep leaves a complete copy of somebody just
  erased. The pointers on the retained request rows are cleared afterwards, in
  Python, because the cascade may not touch a retained table.
- **The task binds the person before it reads** (`set_transaction_user`, 2026-12-30), for the export and
  for the list of files an erasure deletes. Unbound, row security empties both without an error: recordings
  stayed behind and downloads left out applications. **A test of either goes through `run_export` or
  `erase_one`**; one that reads as the migrator proves nothing.
- **A guard on a table can refuse the cascade.** `employer_shortlists` did until `0066`, so nobody ever invited
  could be erased. `app.erasing` is what lets the erasure through, and only inside a function the app role
  does not own. A new guard on DELETE needs the same, and a test through `erase_one` with rows in every state.
  The next erasure migration builds on 0067's `erase_with_interview_feedback`.
- **The export carries the score and not the breakdown.** R11/Q12 — the score
  is never explained, and an export is another door to the same room.
  `EXPORT_FORBIDDEN_FIELDS` is stripped at any depth as a second lock.
- **Deletion has a 24h cooling-off period and can be withdrawn**; the account
  stays usable throughout, because locking it would lock the person out of
  withdrawing. The seat is **released through its guard** and then deleted —
  `seats_used` only ever moves through that guard.
- **`dsr_requests` is deliberately not under RLS**, like `application_events`:
  the sweep binds neither tenant nor user, and a policy loose enough to admit
  it would admit a forgotten binding. Every repository reader takes `user_id`,
  and a test asserts it.
- **Every rate limit is in `app/core/ratelimit.py`.** The global tier (per IP
  in middleware, per user and per tenant in `current_user`) **fails open** and
  is **on unless switched off** (2026-12-24; 3,000 a minute per address, because
  a college hall is one address); the specific ones **fail closed**. OTP and the threshold preview must stay the
  tightest — `tests/unit/test_rate_limit_policies.py` fails on a new limit that
  is tighter, so it is a decision rather than an accident.
- **The index review is a test, not a one-off.** `test_index_review.py` plans
  every hot query with `enable_seqscan = off` and holds every FK on a growing
  table to an index or a written exemption. `users` is exempt as a parent
  _because_ an erasure empties rather than deletes it.

## Sign-up, accounts and discount codes — 2026-09-18

From the client's `docs/Signup_Login_Discussion_Updates .pdf`; the reference
for app teams is `docs/signup-and-accounts.md`.

- **Anyone signs up**, by email and password: candidates, and employers and
  colleges in the business pool (`allow_admin_create_user_only = false`,
  closing E7). A business account with no organisation gets 403
  `no_active_membership` from `/auth/me`, then creates one.
  `current_business_identity` therefore admits strangers now — keep its
  routes as narrow as they are.
- **Phone OTP is deferred, and there is no SMS.** `/auth/otp/start` exists
  only behind `AUTH_PHONE_OTP_ENABLED`; `start_otp_challenge` is kept and
  tested at the service. Cognito sends every code by email (through SES once
  the client's domain exists, `infra/terraform/ses.tf`, E38).
- **Staff create accounts** (`/admin/accounts/*`, PLATFORM_ADMIN): our row
  first, then `app/core/auth/directory.py` asks Cognito `AdminCreateUser`,
  which emails a temporary password. **Invite last**, so a refusal emails
  nobody and a Cognito failure (502) rolls the rows back. Tests read
  `LocalAccountDirectory.sent`. An owner adding a never-signed-in colleague
  sends the same email. Staff never link a student to a college: that link is
  the student's consent.
- **Staff may fill the onboarding, never finish it** (2026-10-03). The
  invites take `kyb_answers` / `onboarding_answers` / name and location,
  saved as an unsubmitted draft. `app.core.forms.validate_staff_answers`
  refuses every CHECKBOX (an undertaking) and FILE. Never let staff submit:
  with approval off, a KYB submit is an approval nobody at the employer gave.
- **First sign-in adopts a pre-made row by email _and pool_** (`_adopt_unlinked`).
  A contact already held by the other pool is 403 `account_contact_in_use`,
  not a 500.
- **Codes are asked for on the plans page, not at sign-up** (2026-12-29):
  discount, friend's and college code behind one "Have a code?" (the app's
  `PlanCodes.tsx`, the website's `plan-codes.tsx`). **Another plan re-prices a code
  that is applied or still being checked**, and the newest answer alone counts. A friend's code is added afterwards by
  `POST /candidate/referrals/claim`, once and only before the first payment. One
  from an invite link is still recorded at sign-up. A college code still asks
  for consent first.
- **Discount codes live in `billing`.** A code lowers the checkout's
  `amount_minor` and is recorded on the payment (`discount_code_id`,
  `list_amount_minor`, both held by `guard_payment_write`). **A use is a
  `discount_redemptions` row written in `_settle`, beside the
  grant** — never at checkout; `guard_discount_redemption` refuses a row
  without this code's verified payment. A code's terms never change
  (`guard_discount_code_write`); staff switch it off and make another. Checkouts
  against one code are serialised by locking its row, and a fresh PENDING
  checkout holds a use for `CHECKOUT_HOLD_MINUTES`. Status is computed, never
  stored. Only a checkout reads a code, so a mandate debit is never discounted.
- **A code may be 100% (client, 2026-10-09).** A checkout that comes to
  zero has no gateway and no callback, so `_settle_complimentary` inserts it
  PENDING with provider `complimentary` and settles it at once through
  `_settle`, the same function a verified callback uses. **This is the one
  grant no gateway signed**; what stands in is the code, locked and checked
  under that lock. `ck_payments_complimentary` holds that a zero payment is
  always `complimentary` with a code, and `complimentary` is always zero.
  Never add another way to reach `_settle`.

## Several jobs, internships, projects and degrees — 2026-12-29

`candidate/career_lists.py`, `candidate/records.py`, `GET`/`PUT /candidate/profile/career`,
`backend-guide/05` and `18`, design
`docs/superpowers/specs/2026-12-29-career-details-everywhere-design.md`. The
server, app and student website are built; the portals (P1, P2) are on their own branch.

- **What is private is never in the resume document.** `professional` holds the entries
  that employers and the model read; salary, notice period, industry and course are
  `career.records`, one for each job (internships left out) and each study, named by the
  entry. Never add one of them to `StructuredResume`.
- **An internship is an `experience` entry whose `employment_type` says so**, printed under
  its own heading by the renderer. There is no fourth list.
- **Stored in the order typed, read in the order printed** (`professional.in_order`): latest
  job first, highest study first, and the student's own order while one level is unknown.
- **One list of boxes and one way to show an entry**: `backend/tests/fixtures/entry_fields.json`,
  `mobile-app/utils/entryFields.ts` and `entryView.ts`, copied to `frontend/lib/career`
  (`career-web-copies.cjs` fails if a copy differs). A screen never writes its own words for one.
- **The profile's single answers follow the latest job and the highest study**, both ways
  (`records.onto`, `records.follow`). `follow` takes only what changed, or an old app would
  undo what the builder holds.
- **Which job those single answers are about** is `professional.jobs_named`: the company,
  then the month, the title, and whether they work there now. More than one left means nothing
  says which. The student's own screens show them beside the latest; **our team's page never
  guesses** (`records.for_staff`, `private_answers`) and no client matches them itself.
- **Only an entry they changed is checked, and nothing missing refuses a save.** A salary
  that cannot be read is not in their answers yet, so it does not count as a change by
  itself: every Save and Close asks the entries for it (`unread`), or it is dropped.
- **The builder's "More" is saved with them** (`career_lists.MORE`), each list optional in
  the request: an app that does not send one must never clear it.
- **Every app panel that comes from the bottom is `BottomSheet`** (`components/layout`), and every
  filter is drawn with `FilterPanel` (`components/filters`), 2026-12-29. Keep the sheet mounted and
  change `visible`; anything that must wait until it has gone goes in `onClosed`. While a filter
  or a list asks again, the last answer stays on screen, about what was asked then. The website's
  are `SlidePanel`, `Modal`, `ConfirmModal` and `ResumePreviewDialog`: **keep them mounted and change
  `open`**, because one that is taken away has no time to leave.
- **`MoreSections.tsx` is the only place the app draws those lists**, in the builder, Check
  your details and Profile details alike, and `ListTitle` is the only Add button.
- **How an app page ends above the phone's own bar is `pageBottom`** in the app's
  `utils/systemNavigation.ts`. A new page that only scrolls is added there; one that pins
  something to the bottom adds `insets.bottom` to it first.

## The sign-up order, app and website — 2026-12-29

Your resume → Check your details → AI comments → the plans → the score being worked out →
the score → notifications → Home (`mobile-app/app/index.tsx`, and the website's
`features/student/onboarding`). The server still names the next step; comments and scoring
are each client's own pages between two of its answers. **Release the server before the
website**: it asks for `/candidate/onboarding`, `/profile/career` and `/referrals/claim`.

- **A blocked employer is hidden from the student** (2026-12-30): its jobs, invitations, messages and their own
  applications to it, by list and by id (404). A new student route that names an employer needs
  `employer_contact_blocked`. Support is where a block is undone.
- **The share card has one picture, kept twice** (2026-12-30): `frontend/public/images/bharatpath-card.svg` and the app's
  `components/cards/cardArtXml.ts`. Change both; a test holds them equal.
- **Insights has no rollout percentage** (2026-12-30). An old console may send one; it is stored as 100.
- **Home and the profile page count the same thing** (2026-12-30). `GET /candidate/onboarding`
  previews what approving the sign-up draft would keep only for a check page ahead; somebody
  who has joined and has a saved resume is counted on what their profile holds. The check
  screens send `?check=true` to be answered about the page instead.
- **Comments are only to read** (`ResumeCommentsScreen.tsx`, `comments-step.tsx`): no edit link, no new ones on a
  press, no download, and the layout is not named. Nothing on that page may stop anyone.
- **Never remove the notifications page without asking for the yes somewhere else**: it is
  the only page that asks for it at sign-up.
- **On a wide screen the website has "Your path" on the left of every counted page**
  (`SignupFrame` in `components/ui.tsx`; the user, 2026-12-29), so a page there has about 650px: lay it out by
  its container (`@container`), not by the screen. A phone has the slides first and no card.

## Portal dashboards — 2026-09-29

Client requests for all four portals (answers-log Round 11); migration
`0005_portal_dashboards`.

- **Every interview question is written by the model -- no fixed questions**
  (client: "only ai"). `INTERVIEW_QUESTION_PROVIDER` is `openai` (the
  default, so **the API refuses to boot without `OPENAI_API_KEY`**) or `none`
  (tests, CI, work without a key): then no interview is sold or started, and
  one already open can still be reopened. Tests start interviews through the
  autouse `fake_question_writer` fixture.
  `interview/questions.py`. The first at session start,
  each next one at `POST …/next-question` after the previous answer is stored
  and **transcribed in-session** (best effort -- a failed transcription just
  means no follow-up). Every question is a row in `interview_session_questions`
  and **everything reads questions from there** (evaluation, report,
  playback), never from `set_for_session`, except sessions from before the
  table, which fall back to their bank set. `bank.py` is otherwise only the
  rubric now.
- **No repeats across sessions**, audio and video counted together, is enforced
  twice: the model is shown every earlier prompt, and `parse_drafted_question`
  refuses the same question in the same words **or in others**
  (`domain.same_ground`, shared subject words; 2026-12-24, after three
  interviews running opened on the same project). A refused draft goes back to
  the model with the reason, up to `MAX_DRAFT_ATTEMPTS` (3). After that a
  *reworded* one is asked anyway, so a short CV never stops a paid interview; a
  word-for-word one never is, and that is a **503** -- nothing written, and a
  failed start spends no purchase. `scripts/smoke_interview_live.py` exercises the
  real OpenAI + Sarvam loop (costs a few cents).
  The CV goes to the model through the confirm gate with contacts stripped
  (`redact_contacts`); the accessibility answer never goes.
- **Staff create courses too** (`POST /admin/courses`, `courses.manage`,
  2026-12-14): off sale, code made by the server. **Title and price cannot be
  changed or the course removed**, so a repeated title is 409.
- **Courses are built in the console** (`course_modules`, `course_lessons`:
  YouTube id or an S3 upload checked by magic bytes), keyed on course
  **code**, not the version row. A course is on sale only when staff publish it
  with a playable lesson; `sync_catalogue` no longer decides `active`.
  **Completion = every published lesson watched**, and watched means **10
  seconds since it was first opened** (`domain.MIN_WATCH_SECONDS`; the user's
  decision, 2026-12-23, replacing 90% reached and half its length elapsed),
  recorded by `record_progress` as SYSTEM.
  Unlisted YouTube is not paywalled; uploads are.
- **Employer messages** (`application_messages`, not under RLS -- read only by
  application id after the application loaded under the caller's policy, like
  `application_events`). Pipeline stages only; 10 per application per day.
  The payload carries the message id; words, time and link are read at
  dispatch. A new template variable needs `notifications.domain.Variable`.
- **A college's widened view needs consent version 2**
  (`INDIVIDUAL_DETAILS_VERSIONS`, frozen in SQL as `DETAILS_CONSENT_VERSIONS`
  in 0005, and a test holds them equal). Re-granting under new words revokes
  and replaces the old INDIVIDUAL row. New `college_*` read functions live in
  migrations with their own `COLLEGE_STUDENT_READS`, which invariant 9 now
  gathers from every revision.
- `erase_candidate` was replaced whole in 0005 to erase the three new personal
  tables. The next table that holds a person's data replaces it again.

## Streak points are not the score

`app/modules/engagement` (added 2026-09-13, `docs/streaks.md`) keeps daily
app-open streaks: −10 per break, +10/+15/+20 at 30/90/365 days. **Those points
are a separate balance and must never reach the 700–990 score.** Applied to
the score they break invariants 1, 2, 3 and 4′ at once: below the 700 base,
past 990, and not replayable. `engagement` and `scoring` are independent under
import-linter, employer-facing modules may not import `engagement`, and
`tests/invariants/test_streak_never_moves_the_score.py` guards both contracts
and the event routing table.

- **The numbers are config, not code:** `config_values` key
  `engagement.streak_rules`. Bad config raises rather than falling back.
  Every ledger row stores `rules_version`.
- **The day is IST and decided by the server.** A check-in carries no date.
- Streak integration tests inject `now`, so a config row they insert must be
  `effective_from` before the simulated day, not the real `now()`.
- **The activity calendar** (`GET /candidate/streak/me/calendar`, 2026-09-29)
  reads `streak_activity_days`: the date only, **opened or not, never a count
  of opens**, kept **one year** (client). The app role cannot delete a day;
  `purge_streak_activity_days` does, and it clamps the cut-off to the
  database's IST day, so a wrong clock can only delete less. Its 365 is frozen
  in migration `0007`; a test holds it equal to `ACTIVITY_RETENTION_DAYS`.
  A day before `first_active_on` is `BEFORE_START`, never `MISSED`.

## Environment

- `backend/.env` — local development (gitignored)
- `backend/.env.aws` — real AWS values, written by Terraform (gitignored, holds a
  secret key). Regenerate: `terraform output -raw env_file`
- `backend/.test-env.sh` — test env for the docker stack

## AWS

Account `335345888157` since 2026-10-01 (the old `592033927084` expired; its
Cognito users did not move), region `ap-south-1` (Mumbai — data residency,
plan §13 N2 is still open). Terraform in `infra/terraform`, **state in S3**
(`backend.tf`, made by `infra/bootstrap`), this deployment's settings in the
gitignored `deploy.auto.tfvars`. See `infra/README.md` for what is
deliberately _not_ provisioned and why.

- **The account is on AWS's Free plan and closes when its credit runs out or
  on 2027-04-01** (`blockers.md` E45). It caps RDS backups at 1 day.
- **Always `terraform plan -out` and read it before applying.** `deploy_rds`
  and the RDS instance carry `prevent_destroy` and deletion protection; a plan
  that wants to destroy the database is refused, and that is the guard working.
- The host costs ~$43/month with RDS; the rest is ~free at idle. Locally,
  Postgres and Redis are still docker, and service containers in CI.

## Conventions

- Money is integer minor units, never a float, and columns are named `*_minor`.
- A tenant-scoped miss is **404, not 403** — a 403 confirms the row exists.
- The baseline migration is not reversible; rebuild with `reset_local_db.sh`.
- **Shared databases (Neon, EC2) move by incremental migrations** since
  2026-09-26 (`0002`…). The baseline builds tables from the *current* models,
  so a later revision that adds an index or column a model already declares
  must be idempotent (`if_not_exists`, `DROP … IF EXISTS`) or a fresh
  database fails -- `0002_college_student_search` and `0003` did until
  2026-09-29. **A brand-new table goes in both**: the baseline's
  `_create_from_metadata` lists (`test_schema_guards.py` requires every model
  there) and a migration that creates it only when missing
  (`0002_search_filter_options`, `0005_portal_dashboards`).
- Seeding uses the **migrator** role (write + BYPASSRLS); the app role is
  genuinely subject to RLS, which is what makes the RLS tests meaningful.
