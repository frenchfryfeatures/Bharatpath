# Course Engagement Funnel and Nudges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Commit steps apply only if the user has asked for commits; otherwise leave the tree uncommitted.

**Goal:** Record who opened a course without buying and who reached checkout without paying; send an in-app message (which the existing relay turns into a push) weekly, for a few weeks, to those people and to buyers who have gone quiet on an unfinished course; stop on purchase, completion, activity, opt-out or lapse of access.

**Architecture:** One new hourly Beat sweep copies the profile-nudge machinery (`nudge_page`, a claimed-before-written ledger, strict config, IST sending hours). Reading "who is due" is the `courses` module's business (it owns the tables); deciding, claiming and writing is `notifications`. No new push path: a nudge is an `IN_APP` row, and the existing 30-second `push_pending` job already turns an unread one into a push for opted-in devices.

**Tech Stack:** Python 3.12, SQLAlchemy async, Celery Beat, Alembic, pytest; Next.js and React Native for the one destination case.

**Spec:** `docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md` (sections 6 and 8, funnel and nudges). **Build after Plan 1** (the attempt tables define "last activity", and this plan's migration is `0047`, revising Plan 1's `0046` and chaining `erase_candidate` from the function that migration defines). If the order is ever reversed, swap the two `down_revision`s and the erase chain. Plan 3 is optional for Tasks 1-6; Task 1 and Task 7 touch its files only if it has been built.

## Global Constraints

- Kinds and rules (spec values): `COURSE_CONTINUE` (bought, not complete, no activity for `inactive_after_days` = 7), `COURSE_FINISH_CHECKOUT` (a `COURSE` payment still `PENDING` or `FAILED`, none succeeded for that course, 1 day after it was created), `COURSE_VIEWED` (opened the course, never started checkout, 2 days after the last open). Repeats at least `interval_days` = 7 apart, at most `max_per_episode` = 4 per episode. An **episode** is identified by its anchor: last activity (or purchase when never started) for CONTINUE, the abandoned payment's `created_at` for FINISH_CHECKOUT, `last_viewed_at` for VIEWED; new activity changes the anchor, so the count restarts. Purchase, completion, or a succeeded payment ends all three for good.
- At most **one course nudge per person per IST day**, priority `COURSE_FINISH_CHECKOUT` > `COURSE_CONTINUE` > `COURSE_VIEWED`, then the oldest anchor, then course code. `COURSE_FINISH_CHECKOUT` beats `COURSE_VIEWED` for the same course.
- Only to people with **current course access** (active USER subscription or a live college seat, the two limbs of `require_active_subscription`), an `ACTIVE` account, `nudges_enabled` true, inside sending hours. Opened-but-not-bought is therefore a subscriber population by construction: all course screens are subscriber-only.
- Config key `notifications.course_nudges`, strict (unknown key, wrong type or a value below its floor raises `CourseNudgeRulesError`; a bad row is a 500-class failure, never a silent default). Fields and defaults: `enabled` true, `inactive_after_days` 7, `checkout_after_days` 1, `viewed_after_days` 2, `interval_days` 7, `max_per_episode` 4, `send_from_hour` 9, `send_until_hour` 21 (IST, [from, until)). Floors, **ours, not the client's**: `inactive_after_days >= 3`, `checkout_after_days >= 1`, `viewed_after_days >= 1`, `interval_days >= 3`, `1 <= max_per_episode <= 6`, `0 <= send_from_hour < send_until_hour <= 24`. `COURSE_NUDGES_PLACEHOLDER: Final = True` in `notifications/domain.py`, asserted by a test and added to CLAUDE.md's placeholder table.
- `course_views` holds a date, never a count of opens (like `streak_activity_days`); it is recorded only for a course the person has not bought, at most once an hour per person and course.
- Copy: no template body, variable or push text mentions the score, points, ranks or any gain from finishing (invariant R11; `notifications-never-import-scoring`). The only variable is `course` (the title). The push text carries no title (lock-screen privacy): generic copy per kind. Bundles for the six priority locales (en, hi, bn, kn, mr, pa) at full key parity; every non-English bundle keeps `needs_native_speaker_pass: true` (we wrote them).
- A nudge row's destination: `COURSE` with the id the person's own course list shows for that code (the purchased version when bought, else the newest active). No course on sale and none bought -> no nudge.
- No SMS, no email (`plan_for` stays IN_APP/EMAIL only, and these are IN_APP only). Never `mandatory`.
- Beat: exactly one new entry; the task name must be registered in `routing.TASK_MODULES` (`tests/unit/test_beat_schedule.py` catches a misspelling).
- Tests that insert config rows take `coalesce(max(version), 0) + 1`, a past `effective_from`, and delete in `finally`. Tests inject `now`; examine one person with `after_id`/`limit` as the profile-nudge tests do.
- Run tests as CI does: `cd backend && source .test-env.sh && pytest <path>`.

## Review Focus

1. Two sweeps at once, or a redelivered sweep: one person gets one nudge per episode and sequence (the claim row is unique and written before any message); the loser writes nothing. (Task 4)
2. Someone buys, completes, lets their subscription lapse, loses a college seat or is suspended between sweeps: the next sweep sends nothing to them for any kind, and a message already written is not recalled. (Task 4)
3. A person due for three things at once (two courses, three kinds): one nudge today, the checkout one; the others wait and are not marked sent. (Task 4)
4. Activity restarts the count: nudged twice, then watches a lesson, then idle again: the next is nudge 1 of a new episode; after four in one episode, silence until activity. (Task 4)
5. Outside sending hours nothing is claimed (so it is sent when the hours open, not lost), `nudges_enabled=false` writes nothing at all, and `push_enabled=false` still writes the in-app row but queues no push. (Task 4)

---

### Task 1: Rules, config row and the stalled threshold (pure + config)

**Files:**
- Modify: `backend/app/modules/notifications/domain.py`, `backend/app/modules/notifications/service.py`, `backend/scripts/seed_config.py`
- Modify: `backend/app/modules/admin/course_analytics_service.py` (from Plan 3; skip this edit if Plan 3 is not built yet and note it in `docs/progress.md`)
- Create: `backend/tests/unit/test_course_nudge_domain.py`

**Interfaces:**
- Produces in `domain.py`:
  ```python
  COURSE_NUDGES_PLACEHOLDER: Final = True
  CourseNudgeKind = Literal["COURSE_CONTINUE", "COURSE_FINISH_CHECKOUT", "COURSE_VIEWED"]
  COURSE_NUDGE_PRIORITY: Final = ("COURSE_FINISH_CHECKOUT", "COURSE_CONTINUE", "COURSE_VIEWED")
  class CourseNudgeRulesError(ValueError)
  @dataclass(frozen=True, slots=True) class CourseNudgeRules: enabled, inactive_after_days, checkout_after_days, viewed_after_days, interval_days, max_per_episode, send_from_hour, send_until_hour
  DEFAULT_COURSE_NUDGE_RULES: Final = CourseNudgeRules()
  def course_nudge_rules_from_config(value: object) -> CourseNudgeRules
  @dataclass(frozen=True, slots=True) class DueCourse: user_id: UUID; course_code: str; kind: CourseNudgeKind; anchor_at: datetime; course_id: UUID; title: str
  def course_nudge_due(*, kind: CourseNudgeKind, anchor_at: datetime, now: datetime, sent_in_episode: int, last_sent_at: datetime | None, rules: CourseNudgeRules) -> bool
  def choose_course_nudge(due: Sequence[DueCourse]) -> DueCourse | None          # priority, then oldest anchor, then course_code
  def same_ist_day(a: datetime, b: datetime) -> bool
  ```
  In `service.py`: `COURSE_NUDGE_CONFIG_KEY: Final = "notifications.course_nudges"` and `async def load_course_nudge_rules(session, *, now) -> tuple[CourseNudgeRules, int]` (like `load_nudge_rules`; a bad row raises `CourseNudgeRulesInvalidError`, code `course_nudge_rules_invalid`).

- [ ] **Step 1: Write the failing tests** in `test_course_nudge_domain.py`: `test_defaults_equal_the_spec` (7, 1, 2, 7, 4, 9, 21); `test_the_continue_threshold_equals_the_analytics_stalled_threshold` (`DEFAULT_COURSE_NUDGE_RULES.inactive_after_days == courses.domain.STALLED_AFTER_DAYS`); one parametrised `test_each_floor_is_refused` (below-floor and above-ceiling values for every field, a non-dict, an unknown key, a string for an int, a bool for an int); `test_a_valid_row_round_trips`; `test_first_nudge_waits_for_its_kind_delay` (parametrised over the three kinds, one second before and at the boundary); `test_later_nudges_wait_the_interval_and_stop_at_the_cap` (sent 1..4); `test_choose_prefers_checkout_then_continue_then_viewed`; `test_choose_breaks_ties_by_oldest_anchor_then_code`; `test_same_ist_day_uses_india_midnight` (18:29 UTC and 18:31 UTC on one date are different IST days); `test_the_placeholder_flag_is_set`. Config seed: `tests/unit/test_config_seed.py` must pass with the new key (it discovers `*CONFIG_KEY*`).
- [ ] **Step 2: Run:** `cd backend && pytest tests/unit/test_course_nudge_domain.py tests/unit/test_config_seed.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the domain pieces, the loader, and the `Tunable` in `seed_config.py` (document from `DEFAULT_COURSE_NUDGE_RULES`, verified by `course_nudge_rules_from_config`, note "ours; weekly for four weeks"). If Plan 3 is built, change `course_analytics_service` to take `stalled_after_days` from `load_course_nudge_rules(...)` on the request session, and add `test_the_stalled_threshold_follows_the_config_row` to `test_course_analytics_routes.py` (insert version 2 with `inactive_after_days` 10: a learner idle 8 days is `IN_PROGRESS`).
- [ ] **Step 4: Run** the same command plus `mypy app && lint-imports`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(notifications): course nudge rules and config`.

---

### Task 2: Tables, migration and privacy

**Files:**
- Create: `backend/app/modules/courses/engagement_models.py` (`CourseView`, `CourseNudge`); import it from `courses/models.py` bottom
- Modify: `backend/app/modules/notifications/models.py` (`Notification.target_id`)
- Modify: `backend/alembic/versions/0001_baseline_schema.py` (both new tables in `_create_from_metadata`; the new column comes with the model)
- Create: `backend/alembic/versions/0047_course_engagement.py` (`down_revision` = Plan 1's `0046_course_assessments`)
- Modify: `backend/app/modules/privacy/domain.py`, `backend/app/modules/privacy/repository.py` (export)
- Create: `backend/tests/integration/test_course_engagement_schema.py`

**Interfaces:**
- Produces: `course_views(user_id uuid FK users CASCADE, course_code varchar(64), first_viewed_at timestamptz default now(), last_viewed_at timestamptz default now(), PK (user_id, course_code))`; `course_nudges(id uuid PK, user_id uuid FK users CASCADE, course_code varchar(64), kind varchar(24) CHECK in the three kinds, anchor_at timestamptz, sequence integer CHECK >= 1, rules_version integer, created_at timestamptz default now(), UNIQUE (user_id, course_code, kind, anchor_at, sequence))`; `notifications.target_id uuid NULL` (`ADD COLUMN IF NOT EXISTS`). Grants: the app role may INSERT and SELECT `course_nudges`, and INSERT/UPDATE/SELECT `course_views`; no DELETE on either (erasure deletes as SECURITY DEFINER). `erase_with_course_engagement()` in the migration deletes both tables' rows for `p_user_id`, chained by the 0044 anchor technique from the latest `erase_candidate` source, and adds each count to the manifest. Dispositions: both ERASE on `user_id` ("Which courses they looked at, as a date" / "Nudges we sent them"). Export: a `"course_interest"` section (course code, first and last viewed dates).

- [ ] **Step 1: Write the failing tests** in `test_course_engagement_schema.py`: `test_a_nudge_claim_is_unique_per_episode_and_sequence` (second insert of the same five-tuple fails; a different `anchor_at` succeeds); `test_sequence_and_kind_are_checked`; `test_the_app_role_cannot_delete_views_or_nudges`; `test_erasing_a_candidate_removes_their_views_and_nudges` (use the erasure path in `tests/integration/test_privacy_requests.py`; others' rows intact); `test_the_export_has_dates_not_counts` (the `course_interest` rows have exactly `course_code`, `first_viewed_at`, `last_viewed_at`). `tests/invariants/test_erasure_plan.py` must pass.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_engagement_schema.py tests/invariants/test_erasure_plan.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** models, baseline list entries, the idempotent migration (create only if missing, `if_not_exists` indexes), dispositions and export. Confirm both a fresh database (`PYTHON=.venv/Scripts/python.exe bash scripts/reset_local_db.sh`) and an upgrade from the previous head reach `0047`.
- [ ] **Step 4: Run** the test files plus `pytest tests/invariants/test_schema_guards.py tests/integration/test_rls_and_grants.py -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): course views and nudge ledger`.

---

### Task 3: Record that a course was opened

**Files:**
- Modify: `backend/app/modules/courses/repository.py`, `backend/app/modules/courses/service.py`, `backend/app/modules/courses/router.py`
- Create: `backend/tests/integration/test_course_views.py`

**Interfaces:**
- Produces: `courses.repository.touch_view(session, *, user_id, course_code, now) -> None` (one `INSERT ... ON CONFLICT (user_id, course_code) DO UPDATE SET last_viewed_at = :now WHERE course_views.last_viewed_at < :now - interval '1 hour'`); `courses.service.course_detail` calls it for a course the user has not bought. No new route: the existing `GET /candidate/courses/{course_id}` records it, so installed builds count too.

- [ ] **Step 1: Write the failing tests:** `test_opening_an_unbought_course_records_a_view`; `test_opening_it_again_within_an_hour_writes_nothing` (`last_viewed_at` unchanged); `test_opening_it_after_an_hour_moves_last_viewed_only` (`first_viewed_at` unchanged); `test_a_bought_course_records_no_view`; `test_the_list_screen_records_nothing` (`GET /candidate/courses`); `test_a_402_records_nothing` (unsubscribed caller); `test_views_of_two_versions_of_one_course_share_one_row` (keyed by code).
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_views.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** as above; the write happens inside `get_db`'s transaction (the route does not commit).
- [ ] **Step 4: Run** `pytest tests/integration/test_course_views.py tests/integration/test_course_lessons.py -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): remember which unbought courses a person opened`.

---

### Task 4: The sweep

**Files:**
- Modify: `backend/app/modules/courses/repository.py`, `backend/app/modules/courses/service.py` (who is due), `backend/app/modules/notifications/repository.py`, `backend/app/modules/notifications/service.py` (`course_nudge_page`, `_write` gains `target_id`)
- Create: `backend/app/tasks/course_nudges.py`
- Modify: `backend/app/tasks/routing.py` (`TASK_MODULES`), `backend/app/tasks/schedule.py` (`BEAT_SCHEDULE`)
- Create: `backend/tests/integration/test_course_nudges.py`

**Interfaces:**
- Consumes: Task 1 domain and loader; Task 2 tables.
- Produces:
  ```python
  # courses/service.py
  async def course_nudge_candidates(session, *, now: datetime, rules: CourseNudgeRules, after_user_id: UUID | None, limit: int) -> list[DueCourse]   # DueCourse.course_id is the id the learner's own list shows for the code (purchased version when bought, else newest active); no candidate when there is none
  # notifications/repository.py
  async def course_nudge_history(session, *, user_ids: list[UUID], now: datetime) -> dict[tuple[UUID, str, str, datetime], tuple[int, datetime | None]]   # (user, code, kind, anchor) -> (sent, last_sent_at)
  async def last_course_nudge_at(session, *, user_ids: list[UUID]) -> dict[UUID, datetime]
  async def record_course_nudge(session, *, user_id, course_code, kind, anchor_at, sequence, rules_version, now) -> UUID | None   # ON CONFLICT DO NOTHING; None when lost
  # notifications/service.py
  @dataclass(frozen=True, slots=True) class CourseNudgePage: examined: int; nudged: int; outgoing: list[Outgoing]; next_after: UUID | None
  async def course_nudge_page(session, *, now: datetime | None = None, after_id: UUID | None = None, limit: int = NUDGE_PAGE_SIZE) -> CourseNudgePage
  # tasks/course_nudges.py
  @celery_app.task(name="notifications.nudge_course_learners", bind=True, max_retries=3)   # wraps run_async(sweep(now=...)) exactly as profile_nudges does
  async def sweep(*, now: datetime) -> dict[str, int]   # examined, nudged, sent, failed
  ```
  `course_nudge_candidates` returns candidates for the three kinds with the access, activity, purchase and payment rules in the Global Constraints, as one raw-SQL query on tables by name (no model imports from other modules; confirm `payments` columns `purpose`, `item_id`, `status`, `created_at` against `billing/models.py`), using the last-activity definition in Plan 3's constraints: the latest of the learner's lesson `updated_at` in the course and their attempts' `started_at` / `submitted_at`, else the purchase time. Access is `EXISTS (active USER subscription)` OR `candidate_has_college_seat(u.id)`; a test holds that equal to `core.entitlements.has_active_subscription` / `has_active_college_seat` per case. Hook the beat entry `"course-nudges": {"task": "notifications.nudge_course_learners", "schedule": crontab(minute="15"), "options": {"expires": 3000.0}}`.

- [ ] **Step 1: Write the failing tests** in `test_course_nudges.py` (helpers: `_buyer`, `_course`, a `_checkout(user, course, status, created_at)` that inserts a `payments` row as the migrator, `_view(user, code, at)`; examine one person via `after_id`/`limit`; pass `now`):
  - kinds: `test_a_buyer_idle_seven_days_gets_continue`; `test_a_buyer_who_never_opened_gets_continue_from_purchase`; `test_an_abandoned_checkout_gets_finish_checkout_after_a_day`; `test_a_viewed_course_gets_viewed_after_two_days`; `test_checkout_beats_viewed_for_the_same_course`.
  - stops: `test_purchase_ends_viewed_and_checkout_nudges`; `test_completion_ends_continue`; `test_a_succeeded_payment_ends_checkout_for_every_version`; `test_a_lapsed_subscription_gets_nothing`; `test_a_college_seat_without_subscription_still_gets_nudged`; `test_a_suspended_or_erased_account_gets_nothing`; `test_a_course_with_nothing_on_sale_and_nothing_bought_gets_nothing`.
  - cadence: `test_weekly_not_sooner` (day 7, 8, 13 no second; day 14 yes); `test_four_then_silence`; `test_activity_restarts_the_count` (two sent, `touch` progress, idle 7 days: sequence 1 again with a new anchor); `test_one_course_nudge_per_person_per_ist_day_and_the_losers_are_not_claimed` (no `course_nudges` row for the deferred ones).
  - claim: `test_two_sweeps_at_once_write_one_message` (`asyncio.gather` of two `course_nudge_page` calls on separate sessions; one `notifications` row, one `course_nudges` row); `test_a_redelivered_sweep_writes_nothing_new` (same `dedupe_key`).
  - gates: `test_outside_sending_hours_nothing_is_claimed_then_it_sends_when_open` (03:00 IST then 10:00 IST); `test_nudges_disabled_writes_nothing`; `test_push_disabled_writes_the_in_app_row_and_queues_no_push` (run `notifications.push.queue`; no `push_deliveries` row with state PENDING); `test_a_push_is_queued_for_an_opted_in_device`; `test_the_config_row_changes_the_cadence` (version 2 with `interval_days` 3).
  - message: `test_the_notification_carries_the_course_variable_and_the_target_id` (`body` contains the title; `target_id` equals the `id` that `GET /candidate/courses` returns for that code to the same learner, for a bought course and an unbought one).
  - `test_the_candidate_access_sql_equals_the_entitlement_helpers`; `test_the_beat_entry_is_registered` (covered by `tests/unit/test_beat_schedule.py`: run it).
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_nudges.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** `course_nudge_page` mirrors `nudge_page`: load rules; return an empty page when disabled or outside hours **before any claim**; read candidates; read history; keep those `course_nudge_due`; drop users whose `last_course_nudge_at` is the same IST day; `choose_course_nudge` per user; resolve addressees with `_account_addressees` and skip `nudges_enabled` false or inactive accounts; `record_course_nudge` claims the sequence (`history sent + 1`), then `_write` the IN_APP message with `category="NUDGE"`, `values={"course": title}`, `dedupe_key=f"course_nudge:{nudge_id}"`, `target_id=course_id`. Copy `app/tasks/profile_nudges.py` for the task, adding the module to `TASK_MODULES`.
- [ ] **Step 4: Run** the same command plus `pytest tests/unit/test_beat_schedule.py tests/unit/test_outbox_relay.py -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(notifications): weekly course nudges`.

---

### Task 5: Messages, push copy and destination (backend)

**Files:**
- Modify: `backend/app/modules/notifications/templates.py`, `backend/app/modules/notifications/domain.py` (`Variable` gains `"course"`; `DestinationKind` gains `"COURSE"`; `destination_for(..., target_id: str | None = None)`), `backend/app/modules/notifications/push.py`, `backend/app/modules/notifications/service.py:751` (pass `notification.target_id`), `backend/app/modules/notifications/schemas.py` (if the destination kind is a Literal there)
- Modify: `backend/app/core/i18n/locales/{en,hi,bn,kn,mr,pa}.json`
- Create: `backend/tests/unit/test_course_nudge_messages.py`

**Interfaces:**
- Produces: templates `IN_APP_COURSE_CONTINUE` (`in_app.course_continue`), `IN_APP_COURSE_FINISH_CHECKOUT` (`in_app.course_finish_checkout`), `IN_APP_COURSE_VIEWED` (`in_app.course_viewed`), each `("IN_APP", key, english_body, ("course",))`. English bodies: `"Pick up where you left off in {course}."`, `"You were about to start {course}. Finish checking out to begin."`, `"{course} is still waiting for you. Take another look."`. `push_title`: "Your course". `push_payload` bodies without the course name: `"Pick up where you left off."`, `"Your course is waiting for you."`, `"A course you looked at is still waiting."`. `destination_for` returns `Destination("COURSE", target_id)` for the three codes when `target_id` is a UUID, else `Destination("INBOX")` (no new "courses list" kind).

- [ ] **Step 1: Write the failing tests** in `test_course_nudge_messages.py`: `test_the_three_templates_exist_and_are_in_app_only`; `test_no_template_variable_or_body_mentions_the_score` (words `score`, `points`, `rank`, `700`, `990`, `boost`, case-insensitive, over English bodies, push bodies and all six locales' three keys); `test_the_only_variable_is_course`; `test_all_six_priority_locales_have_the_three_keys_and_the_course_placeholder`; `test_non_english_bundles_still_need_a_native_speaker_pass` (the existing test keeps passing); `test_destination_is_course_with_the_id_and_inbox_without_one`; `test_the_push_text_has_no_title_placeholder_and_a_course_title_never_reaches_the_lock_screen` (render `push_payload` for the three codes; no `{`, no title text); `test_plan_for_names_no_course_nudge_event` (nudges are not event-driven: `NOTIFYING_EVENTS` unchanged); existing `test_nothing_is_sent_by_sms` passes.
- [ ] **Step 2: Run:** `pytest tests/unit/test_course_nudge_messages.py tests/unit/test_locales.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** templates, `Variable`, destination, push strings and the six bundle entries (write plain, short, natural translations of the three English lines; they stay flagged for a native-speaker pass and the commit message says so).
- [ ] **Step 4: Run** the same command plus `pytest tests/unit tests/invariants -q -k "notif or i18n or template or nudge"`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(notifications): course nudge messages in six languages`.

---

### Task 6: Open the course from a nudge (web and mobile)

**Files:**
- Modify: `frontend/features/notifications/types/notification.types.ts`, `frontend/store/api/notification-api.ts`
- Modify: `mobile-app/services/notifications/destination.ts`
- Create: `mobile-app/tests/course-destination.cjs`

**Interfaces:**
- Consumes: Task 5's `{kind: "COURSE", id}` destination. Produces: web opens `/student/courses/{id}`; mobile opens the course detail screen (`course-detail` with the same param `CoursesListScreen` passes).

- [ ] **Step 1: Read** `mobile-app/services/notifications/destination.ts` fully (it has both a kind switch and a template-code fallback) and how `CoursesListScreen.tsx` navigates to a course.
- [ ] **Step 2: Write the failing test** `course-destination.cjs` in the `load()` style of `tests/job-sort.cjs`: `test_a_course_destination_parses_and_routes_to_the_detail_screen`; `test_a_course_destination_without_an_id_falls_back_to_the_inbox`; `test_a_kind_this_build_does_not_know_parses_to_null` (`parseDestination({kind: "SOMETHING_NEW", id: "x"}) === null`, which is what an installed build does with `COURSE`); `test_the_three_course_template_codes_map_to_the_course_destination_when_an_id_is_known`.
- [ ] **Step 3: Run:** `cd mobile-app && node tests/course-destination.cjs`. Expected: FAIL.
- [ ] **Step 4: Implement** the mobile change (add `'COURSE'` to `DestinationKind` and `KINDS`, a `case 'COURSE'` in `routeForDestination`, the template fallback) and the web change (type union and a `case "COURSE"` returning the student course path; read `frontend/node_modules/next/dist/docs/` only if a routing helper is touched).
- [ ] **Step 5: Run** `cd mobile-app && npm run ci` and `cd frontend && npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(clients): open the course from a course nudge`.

---

### Task 7: Staff funnel analytics

**Files:**
- Create: `backend/app/modules/admin/course_funnel_repository.py`, `backend/app/modules/admin/course_funnel_service.py`, `backend/app/modules/admin/course_funnel_schemas.py`
- Modify: `backend/app/modules/admin/router.py`, `backend/tests/invariants/test_admin_console.py` (`ROUTE_PERMISSION`), `backend/tests/unit/test_admin_list_sorts.py`
- Modify (only if Plan 3 is built): `backend/app/modules/admin/course_analytics_repository.py` and its schemas (`last_nudge_at` on the learner row), `frontend/store/api/admin-api.ts`, `frontend/features/admin/analytics/course-detail-page.tsx` (a "Funnel" section)
- Create: `backend/tests/integration/test_course_funnel.py`
- Modify: `docs/backend-guide/13-admin-console-and-disputes-apis.md`

**Interfaces:**
- Consumes: Task 2 tables; `payments` (purpose `COURSE`, `item_id` = a course version id of the code, `status`, `created_at`); the window parsing and `_read(...)` of `analytics_service.py` (the same `start`/`end` query as `analytics_courses_strip`).
- Produces (permission `courses.view`, each one `_reveal`; masking, search audit and cursor rules exactly as Plan 3's learner list):
  - `GET /admin/courses/{code}/funnel` (`course_funnel`) -> `CourseFunnel {code, window, viewed, checkout_started, checkout_abandoned, bought}`: distinct people with a first view, a `COURSE` payment created, an abandoned checkout (the payment `FAILED`, or `PENDING` older than `payments_checkout_reuse_minutes`, and no purchase of the code by that person), and a purchase, each **within the window**. These are per-stage counts, not a cohort, and the response says so in its `note`.
  - `GET /admin/courses/{code}/funnel/people` (`list_course_funnel_people`) query `stage` (`VIEWED` | `CHECKOUT_STARTED` | `CHECKOUT_ABANDONED`), `start`, `end`, `q`, `sort` (`at` desc default, `full_name`), `order`, `cursor`, `limit` -> `{items: [{user_id, full_name | null, email | null, phone | null, contact_masked, at, bought: bool, last_nudge_at | null}], next_cursor}`.
  - Route functions `course_funnel` and `list_course_funnel_people` in `ROUTE_PERMISSION` as `{"courses.view"}`.

- [ ] **Step 1: Write the failing tests** in `test_course_funnel.py`: `test_the_counts_match_the_people_lists_for_each_stage`; `test_a_payment_still_pending_inside_the_reuse_window_is_started_not_abandoned`; `test_a_failed_payment_is_abandoned_until_they_buy` (after a purchase it is started, not abandoned, and `bought` is true in the people list); `test_two_course_versions_count_one_person_once`; `test_a_view_outside_the_window_is_not_counted`; `test_masked_contact_audit_and_cursor_rules_hold` (the four assertions from Plan 3's route tests, against these routes: masked without `candidate_contact.view`, one audit row per page with no search text, `invalid_cursor` across sorts); `test_erased_and_suspended_accounts_are_in_neither_count_nor_list`; `test_last_nudge_at_is_the_latest_nudge_for_that_course` (null with none).
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_funnel.py tests/invariants/test_admin_console.py tests/unit/test_admin_list_sorts.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** the repository (one CTE per stage over `course_views`, `payments` and `course_purchases`, joined to `courses` on `code`), service and routes, following Plan 3 Task 3. Add `last_nudge_at` to the learner row when Plan 3 exists (one more column in its shared CTE, `max(course_nudges.created_at)` per user and code) and a test there. `python scripts/check_api_guide.py --write` and describe the routes in guide 13. For the console section: three numbers with "people" links opening the list by stage; same masking, no chart required. Read the Next.js docs under `frontend/node_modules/next/dist/docs/` before touching the page.
- [ ] **Step 4: Run** the same command plus `pytest tests/invariants -q`, `python scripts/check_api_guide.py`, and the frontend checks if the page was touched. Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin): course funnel analytics`.

---

### Task 8: Verification and docs

**Files:**
- Modify: `CLAUDE.md` (a "Course nudges" block: the episode rule, one a day and the priority, nudges only to people with access, `course_views` holds dates not counts, `COURSE_NUDGES_PLACEHOLDER` row in the placeholder table, the Beat entry), `docs/progress.md`, `docs/backend-guide/` (the notification destination kinds list: grep for `STREAK` to find the file)

- [ ] **Step 1: Run** from `backend` with `source .test-env.sh`: `python scripts/check_no_age_fields.py && python scripts/check_vocabulary.py && ruff check app tests scripts && ruff format --check app tests scripts && mypy app && lint-imports && python scripts/gen_modules.py --check && python scripts/check_api_guide.py && pytest --cov=app`; then the frontend and mobile checks. Expected: every command exits 0.
- [ ] **Step 2: Run one real sweep locally** (`dev_all.sh` plus `celery -A app.worker beat`, or `sweep(now=...)` from a shell with a seeded buyer idle eight days): confirm one IN_APP row, one `course_nudges` row and, with a registered device, a queued push. State what was and was not run.
- [ ] **Step 3: Update the docs.** Say plainly that the nudges are live as soon as the migration and the Beat entry are deployed (they do not wait for the `courses.assessments` switch), and that stopping them is inserting version 2 of `notifications.course_nudges` with `"enabled": false` and the other fields as in version 1.
- [ ] **Step 4: Commit** `docs: course nudges`.
