# Course Analytics (Enrolment, Standing, Inactivity) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Commit steps apply only if the user has asked for commits; otherwise leave the tree uncommitted.

> **2026-12-22:** Tasks 1-3 are built as written (they are Task 1 of [`2026-12-22-course-workspace.md`](2026-12-22-course-workspace.md)). **Task 4's page is now the Analytics tab of the course workspace** (`/admin/courses/<code>?tab=analytics`), not `/admin/courses/analytics/[code]`; its helper, tests and content are used unchanged.

**Goal:** Staff open a course in the console and see who enrolled, where each learner stands (lessons, assessments, percent), how long each has been inactive, and how each lesson, assessment and question is performing.

**Architecture:** Three read-only staff endpoints under the existing `courses.view` permission, each one `_reveal` (audit row first, then the read-only bypass session). New files in `app/modules/admin` keep the large admin modules from growing. The progress percentage is **not recomputed here**: the SQL function `course_progress_for` from Plan 1 Task 9 is called, so the list, the totals, the learner's own screen and the college view cannot disagree.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy async raw SQL on the bypass reader, pytest; Next.js + RTK Query for the console page.

**Spec:** `docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md` (sections "Staff analytics" and "Colleges"). **Depends on Plan 1** (tables, `course_progress_for`, `assessment_service.assessment_states`, the reset route). Plan 4 later makes the stalled threshold follow its config row.

## Global Constraints

- Permission: **`courses.view`** for all three routes; no new permission. Contact (email, phone) is masked unless the caller holds `candidate_contact.view` (`admin.domain.mask_email` / `mask_phone`); search by part of a contact only for `candidate_contact` roles (`partial_contact_search`, as every other list).
- Every response is built from one `_reveal` (action `ADMIN_BYPASS_SESSION_OPENED`). The audit row names the view and course code, the status filter and **how** the list was searched (`PersonSearch.audit()`), **never the search text**. A learner's detail audit row carries the user id and course code and nothing else.
- Staff see **results, not answers**: per-attempt percent and pass/fail only. No learner's chosen answers, no question text, no correct answer, no reason. Question statistics are `position` (1-based) and `correct_rate`.
- Status words and rules (exclusive): `COMPLETED` (a `course_completions` row exists), `NOT_STARTED` (no lesson opened and no attempt), `INACTIVE` (started, not complete, idle for `INACTIVE_AFTER_DAYS` = 30 or more), `STALLED` (started, not complete, idle for `STALLED_AFTER_DAYS` = 7 or more but under 30), `IN_PROGRESS` (otherwise). Both constants live in `courses/domain.py`; Plan 4 makes the config row `notifications.course_nudges.inactive_after_days` the source of the 7 (the spec's shared "stalled" threshold; a person the console calls stalled is a person who is being nudged). `days_inactive` = whole elapsed 24-hour periods since `coalesce(last_activity_at, purchased_at)`.
- **Last activity** = the latest of the learner's `course_lesson_progress.updated_at` in this course and their `course_assessment_attempts.started_at` / `submitted_at` for this course. Purchase is not activity.
- **One row per learner per course code**, however many course versions they bought (purchases belong to a version row; lessons are keyed by code). The earliest purchase is `purchased_at`.
- The list and the totals count the same people: `ACTIVE` candidate accounts holding a purchase of the code. Erased and suspended accounts are in neither (revenue is the existing strip's business and still counts every purchase).
- A completion is a latch: a learner with a completion row shows `COMPLETED` and `percent` 100 even if an assessment was added after. No percent is computed in Python or in a second SQL expression here.
- No server-side CSV and no export endpoint (spec non-goal). The console may build a CSV in the browser from the page it already holds, as `features/admin/analytics/csv.ts` does.
- Run tests as CI does: `cd backend && source .test-env.sh && pytest <path>`; web checks `cd frontend && npm run lint && npx tsc --noEmit && npm test`.

## Review Focus

1. A learner who watched, or submitted an assessment, yesterday is `IN_PROGRESS`, never `STALLED`: last activity must move on a changed heartbeat position and on an attempt start and submit (not only on a lesson's first open). (Task 2)
2. Bought but never opened: `NOT_STARTED` with `days_inactive` counted from purchase, never `STALLED`, and still in the list. (Task 1, Task 2)
3. A learner who bought two versions of one course appears once, with the earliest `purchased_at`, and the totals count them once. (Task 2)
4. Contact masking, audit and cursor: a role without `candidate_contact.view` sees masked contact and cannot find a person by part of an email; the audit row holds no search text; a cursor from another sort or order is 400 `invalid_cursor`. (Task 3)
5. A completed learner stays `COMPLETED` at 100 after staff add a required assessment; the same call counts an erased or suspended learner nowhere; list length equals the sum of the status totals. (Task 2)

---

### Task 1: Learner status rule (pure)

**Files:**
- Modify: `backend/app/modules/courses/domain.py`
- Create: `backend/tests/unit/test_course_learner_status.py`

**Interfaces:**
- Produces:
  ```python
  STALLED_AFTER_DAYS: Final = 7
  INACTIVE_AFTER_DAYS: Final = 30
  LearnerStatus = Literal["NOT_STARTED", "IN_PROGRESS", "STALLED", "INACTIVE", "COMPLETED"]
  def days_inactive(*, last_activity_at: datetime | None, purchased_at: datetime, now: datetime) -> int
  def learner_status(*, completed: bool, last_activity_at: datetime | None, now: datetime, stalled_after_days: int = STALLED_AFTER_DAYS, inactive_after_days: int = INACTIVE_AFTER_DAYS) -> LearnerStatus
  ```

- [ ] **Step 1: Write the failing tests:** `test_completed_wins_over_everything` (completed with an old last activity is `COMPLETED`); `test_no_activity_is_not_started_however_old_the_purchase`; `test_recent_activity_is_in_progress`; `test_the_boundaries_are_seven_and_thirty_days` (`now - last` of 7 days less a second is in progress, exactly 7 days is stalled, 30 days less a second is stalled, exactly 30 days is inactive; pick `>=` so the nudge rule "idle for 7 days" and the status agree); `test_days_inactive_counts_whole_24_hour_periods` (23h59m -> 0; 24h -> 1; 50h -> 2); `test_days_inactive_without_activity_counts_from_purchase`; `test_the_threshold_is_a_parameter`.
- [ ] **Step 2: Run:** `cd backend && pytest tests/unit/test_course_learner_status.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions in `domain.py` (pure, no clock: `now` is passed in).
- [ ] **Step 4: Run** the same command and `lint-imports`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): learner status and inactivity rule`.

---

### Task 2: Read queries

**Files:**
- Create: `backend/app/modules/admin/course_analytics_repository.py`
- Create: `backend/tests/integration/test_course_analytics_repository.py`

**Interfaces:**
- Consumes: Plan 1 tables and `course_progress_for(p_user_id, p_code)`; `Ordering` / `SortField` / `Key` from `app/core/listing.py`; `PersonSearch` and `_person_where` as `repository.leads` uses them (import from `app.modules.admin.repository` rather than copying).
- Produces (all take the read-only `reader: AsyncSession`):
  ```python
  COURSE_LEARNER_SORTS: dict[str, SortField]   # purchased_at (desc), last_activity_at (asc, nullable last), percent (asc), full_name (asc, nullable)
  async def learners(reader, *, code: str, now: datetime, stalled_after_days: int, statuses: list[str] | None, person: PersonSearch, ordering: Ordering, limit: int) -> list[RowMapping]
  async def status_totals(reader, *, code: str, now: datetime, stalled_after_days: int) -> dict[str, int | None]   # keys: enrolled, not_started, in_progress, stalled, inactive, completed; average_percent; average_days_to_complete (completed_at - purchased_at, whole days, None when nobody has completed)
  async def lesson_funnel(reader, *, code: str) -> list[RowMapping]               # lesson_id, title, module_title, started, completed (active lessons, module order)
  async def assessment_stats(reader, *, code: str) -> list[RowMapping]            # per assessment: learners_attempted, learners_passed, attempts, average_best_percent, average_attempts_to_pass (over learners who passed; None when none)
  async def question_stats(reader, *, assessment_id: UUID) -> list[RowMapping]    # latest version: position, question_key, attempts, correct_rate
  async def learner_lessons(reader, *, code: str, user_id: UUID) -> list[RowMapping]
  async def learner_attempts(reader, *, code: str, user_id: UUID) -> list[RowMapping]
  async def learner_row(reader, *, code: str, user_id: UUID, now: datetime, stalled_after_days: int) -> RowMapping | None
  ```
  The learner row columns: `user_id, full_name, email, phone, purchased_at, completed_at, last_activity_at, lessons_total, lessons_completed, assessments_total, assessments_passed, assessments_failing (attempted, none passed yet), attempts (submitted), percent, status, days_inactive`. `status` is computed in SQL by one `CASE` that mirrors `domain.learner_status`; `percent` is `CASE WHEN completed_at IS NOT NULL THEN 100 ELSE cp.progress_percent END` from a lateral `course_progress_for(...)`.

- [ ] **Step 1: Write the failing tests** (seed as the migrator with the Plan 1 helpers `_course`, `_youtube_lesson`, `_buyer`; add a helper that inserts progress rows with chosen `updated_at`):
  `test_a_learner_who_never_opened_is_not_started_and_listed`; `test_a_learner_active_yesterday_is_in_progress`; `test_a_learner_idle_eight_days_is_stalled`; `test_a_learner_idle_forty_days_is_inactive`; `test_a_completed_learner_is_100_after_an_assessment_is_added`; `test_one_row_per_learner_across_two_course_versions` (two `courses` rows with one code, the same user bought both; one row, earliest `purchased_at`); `test_erased_and_suspended_accounts_are_in_neither_list_nor_totals`; `test_the_list_length_equals_the_sum_of_the_status_totals`; `test_the_sql_status_equals_the_domain_status` (a table of timestamps compared with `courses.domain.learner_status` for the same inputs); `test_last_activity_moves_on_a_watched_position_and_on_an_attempt` (call the real `courses.service.record_progress` with a new position and `assessment_service.start_attempt` / `submit_attempt`; `last_activity_at` advances each time); `test_sorting_by_last_activity_puts_never_started_last_either_way`; `test_question_stats_use_the_latest_version_only` and `test_correct_rate_is_null_with_no_attempts`; `test_assessment_stats_count_learners_not_attempts_for_pass_rate`.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_analytics_repository.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** with one `_LEARNERS_CTE` shared by `learners`, `status_totals` and `learner_row` (so list, totals and detail cannot drift). If `test_last_activity_moves_on_a_watched_position...` shows the heartbeat does not move `course_lesson_progress.updated_at`, fix `record_progress` to set it explicitly rather than weakening the test.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin): course learner and assessment queries`.

---

### Task 3: Service, schemas and routes

**Files:**
- Create: `backend/app/modules/admin/course_analytics_schemas.py`, `backend/app/modules/admin/course_analytics_service.py`
- Modify: `backend/app/modules/admin/router.py`, `backend/tests/invariants/test_admin_console.py` (`ROUTE_PERMISSION`), `backend/tests/unit/test_admin_list_sorts.py` (the new Literal)
- Create: `backend/tests/integration/test_course_analytics_routes.py`
- Modify: `docs/backend-guide/13-admin-console-and-disputes-apis.md`

**Interfaces:**
- Consumes: Task 1 and Task 2; `assessment_service.assessment_states(reader, user_id=, code=)` from Plan 1 Task 6 (read-only; runs on the bypass reader); `domain.mask_email` / `mask_phone`.
- Produces (exact JSON for Task 4):
  - `GET /admin/courses/{code}/analytics` (`course_analytics`) -> `CourseAnalytics`: `code, title, stalled_after_days, learners: {enrolled, not_started, in_progress, stalled, inactive, completed}, average_percent, average_days_to_complete | null, lessons: [{lesson_id, title, module_title, started, completed}], assessments: [{assessment_id, title, anchor_kind, required, status, learners_attempted, learners_passed, attempts, average_best_percent | null, average_attempts_to_pass | null, questions: [{position, question_key, attempts, correct_rate | null}]}]`
  - `GET /admin/courses/{code}/learners` (`list_course_learners`) query `status` (repeatable), `q`, `sort`, `order`, `cursor`, `limit` -> `CourseLearnersPage {items: [CourseLearnerRow], next_cursor}`; `CourseLearnerRow`: `user_id, full_name | null, email | null, phone | null, contact_masked: bool, purchased_at, status, percent, lessons_completed, lessons_total, assessments_passed, assessments_failing, assessments_total, attempts, last_activity_at | null, days_inactive, completed_at | null` (Plan 4 adds `last_nudge_at | null`)
  - `GET /admin/courses/{code}/learners/{user_id}` (`get_course_learner`) -> `CourseLearnerDetail`: the row plus `lessons: [{lesson_id, title, module_title, position_seconds, furthest_seconds, first_opened_at | null, completed_at | null}]` and `assessments: [{assessment_id, title, anchor_kind, required, state, attempts_left, available_at | null, attempts: [{number, submitted_at, percent, passed}]}]`
  - 404 `course_not_found` for an unknown code; 404 `learner_not_found` for a user who has not bought this code or is not an active candidate.

- [ ] **Step 1: Write the failing tests** (`_staff(mint_token, role)`; use a role that holds `courses.view` and not `candidate_contact.view`, chosen from `staff_permissions.permissions_of`):
  `test_the_overview_counts_match_the_list`; `test_a_view_only_role_sees_masked_contact` (email like `a***@x.com`; `contact_masked: true`); `test_a_contact_role_sees_it_whole`; `test_part_of_an_email_finds_nobody_without_contact_access`; `test_every_page_writes_one_audit_row_without_the_search_text` (search for a distinctive name; the audit metadata JSON does not contain it; it does contain `searched: true`); `test_a_cursor_from_another_sort_is_invalid_cursor`; `test_status_filter_and_paging_walk_every_learner_once`; `test_learner_detail_has_attempts_with_percent_and_no_answers` (assert the JSON has no key named `answers`, `answer`, `correct`, `reason`, `prompt`); `test_the_detail_state_comes_from_the_learners_own_rules` (a learner mid-cooldown shows `COOLDOWN` and `available_at`); `test_an_unknown_code_and_a_non_buyer_are_404`. Add the three function names to `ROUTE_PERMISSION` as `{"courses.view"}`; extend `test_admin_list_sorts.py` with `COURSE_LEARNER_SORTS`.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_analytics_routes.py tests/invariants/test_admin_console.py tests/unit/test_admin_list_sorts.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** following `list_leads` (router + `service.list_leads`) for the list and `_read(...)` in `analytics_service.py` for the overview. The service reads `STALLED_AFTER_DAYS` from `courses.domain` and passes it down. Also extend the existing `repo.course_strip` rows and `CoursesStrip`'s `CourseStripRow` with `assessment_attempts` (submitted in the window) and `assessment_passes` (passed attempts in the window), so the courses strip gains assessment counts as the spec says; the existing strip tests stay green untouched and gain one case (`test_the_strip_counts_assessment_attempts_and_passes_in_the_window`). Run `python scripts/check_api_guide.py --write` and describe the routes in guide 13.
- [ ] **Step 4: Run** the same command plus `pytest tests/invariants -q` and `python scripts/check_api_guide.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin): per-course learner analytics routes`.

---

### Task 4: Console page

**Files:**
- Modify: `frontend/store/api/admin-api.ts` (types and `useGetAdminCourseAnalyticsQuery`, `useListAdminCourseLearnersQuery`, `useGetAdminCourseLearnerQuery`)
- Create: `frontend/features/admin/analytics/course-learners.ts` + `course-learners.test.mjs`
- Create: `frontend/features/admin/analytics/course-detail-page.tsx`
- Create: `frontend/app/(portal)/admin/courses/analytics/[code]/page.tsx`
- Modify: `frontend/features/admin/analytics/detail-pages.tsx` (`CoursesAnalyticsPage`: each course row links to its page), `frontend/features/admin/analytics/index.ts`, `frontend/package.json` (`"test"`)

**Interfaces:**
- Consumes: Task 3 JSON.
- Produces (`course-learners.ts`, pure): `statusLabel(status): string` ("Not started" | "In progress" | "Stalled" | "Inactive" | "Completed"); `inactivityText(days: number, status): string` ("Active today" | "Inactive 3 days" | "Never opened, bought 12 days ago" | "Finished"); `learnersCsv(rows: CourseLearnerRow[]): string` (header + one line per row, fields quoted, a leading `=`, `+`, `-` or `@` in a text field neutralised with a leading `'` to block formula injection, exactly the rule `csv.ts` applies; reuse its escaper if it exports one).

- [ ] **Step 1: Read** the Next.js guide under `frontend/node_modules/next/dist/docs/` for dynamic route params in this version, and read `UsersAnalyticsPage` in `detail-pages.tsx` for the filter/paging idiom.
- [ ] **Step 2: Write the failing tests** `course-learners.test.mjs`: label and text cases for all five statuses including singular "1 day"; `test_csv_neutralises_formula_cells` (a name `=HYPERLINK(...)` starts with `'`); `test_csv_quotes_commas_and_quotes`; `test_csv_has_no_contact_when_masked` (the masked address appears masked, never whole).
- [ ] **Step 3: Run:** `cd frontend && node --experimental-strip-types --test features/admin/analytics/course-learners.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement** helper, endpoints and page: a totals strip (the four statuses, "enrolled", average percent), the lesson funnel as a table of started/completed, the assessment table with pass rate and per-question correct rates, and the learners table (status filter chips, search box, sort, "Load more") whose row opens a drawer with the learner's lessons and assessment attempts and a "Reset attempts" button per assessment that calls Plan 1's reset route (only when the role holds `courses.manage`). Inactivity is plain text with a muted style when STALLED or INACTIVE; no chart is required.
- [ ] **Step 5: Run** `npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 6: Check in the browser** as a view-only staff role and as SUPER_ADMIN: masked vs whole contact, filter by Stalled, open a learner, reset an assessment. Report what was exercised.
- [ ] **Step 7: Commit** `feat(admin-web): per-course analytics page`.

---

### Task 5: Verification and docs

**Files:**
- Modify: `docs/progress.md`, `CLAUDE.md` (a bullet block under "Course assessments": the one-row-per-learner rule, results not answers, the status rule's single definition, `STALLED_AFTER_DAYS`)

- [ ] **Step 1: Run** from `backend` with `source .test-env.sh`: `ruff check app tests scripts && ruff format --check app tests scripts && mypy app && lint-imports && python scripts/check_api_guide.py && pytest tests/unit tests/invariants tests/integration/test_course_analytics_repository.py tests/integration/test_course_analytics_routes.py -q`; and the frontend checks from the constraints. Expected: every command exits 0.
- [ ] **Step 2: Update the two docs;** state which console views were run in a browser.
- [ ] **Step 3: Commit** `docs: course analytics`.
