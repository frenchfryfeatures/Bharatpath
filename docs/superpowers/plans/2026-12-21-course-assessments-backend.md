# Course Assessments, Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Commit steps apply only if the user has asked for commits; otherwise leave the tree uncommitted.

**Goal:** Staff author objective assessments anchored to a lesson, module or course; learners take them; a course completes only when every lesson is watched and every required assessment is passed; colleges see completed courses and nothing about assessments.

**Architecture:** Assessment code lives inside `app/modules/courses` (no new top-level module). A pure `assessment_domain.py` holds the definition document, grading and the attempt gate. Questions are an immutable versioned JSONB document; attempts and answers are insert-only behind a guard trigger. One `progress_percent` function feeds every screen. The completion write path (`record_completion`, SYSTEM) is unchanged and is reached from two triggers.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy async, Alembic, Postgres, Pydantic, pytest.

**Spec:** `docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md`. Plans 2-4 (`...-course-assessments-clients.md`, `...-course-analytics.md`, `...-course-nudges.md`) consume this plan's API.

## Global Constraints

- Assessment code inside `app/modules/courses`; `courses` never imports `scoring` (contract `addons-never-import-scoring`). New pure file `courses/assessment_domain.py` joins the `domain-is-pure` contract in `backend/.importlinter`.
- `COMPLETION_RULE_VERSION = "lessons-and-assessments-1-2026-12-21"`. Existing `course_completions` rows keep `lessons-watched-1-2026-09-29`.
- Question types v1: `SINGLE` (true/false is a two-option SINGLE), `MULTI` (chosen set must equal the correct set), `NUMBER` (`Decimal`, tolerance absolute or percent). No short answer, no AI grading, no partial credit, no float anywhere.
- Marks are integers. AUTOMATIC: 1 mark per question. MANUAL: 1-100 per question. Pass iff `marks_awarded * 100 >= pass_percent * marks_total`.
- Course progress weights: AUTOMATIC equal; MANUAL relative integers 1-100. **Weights never decide completion.** `progress_percent == 100` iff complete; it rounds down.
- Defaults: `pass_percent` 70, `max_attempts` 3, `cooldown_hours` 24, `review_policy` `AFTER_PASS_OR_EXHAUSTED` (others: `NEVER`, `AFTER_EVERY_ATTEMPT`). `MAX_QUESTIONS` 50.
- An assessment unlocks when every lesson in its scope is watched (lesson / all lessons of its module / all lessons of the course). A pending assessment never blocks later videos or assessments.
- One open attempt per learner and assessment; an attempt counts toward the limit only when submitted; after `max_attempts` failed attempts the next opens after `cooldown_hours`, then a fresh round; staff reset opens a fresh round. A pass is a latch. An open attempt is graded on the version it started on.
- Learner response schemas carry no `correct`, answer, tolerance or key field; `reason` and the correct answer appear only in the post-submit review model.
- Permissions, no new ones: `courses.view` (titles, anchors, summaries), `courses.manage` (writes, reading a definition with answers, reset, preview), `courses.publish` (publish an assessment).
- Kill-switch config key `courses.assessments`, version 1 `{"enabled": false}`; publishing an assessment is refused while it is false. Enabling is inserting version 2, never an update.
- Colleges: `StudentCourseResponse` keeps exactly its current seven fields; the consent version does not change.
- Vocabulary: "marks", never "points" or "credit". `scripts/check_vocabulary.py` and `scripts/check_no_age_fields.py` must pass.
- Migration `0046_course_assessments`, `down_revision = "0045_job_ranking"`. Every new table also goes in the baseline `_create_from_metadata` lists in `0001_baseline_schema.py`, and the migration creates it only when missing. Plan 4's migration revises this one; whichever plan is built second takes the next number and chains `erase_candidate` from the first's `erase_*` function (the 0044-from-0038 pattern).
- Run tests the way CI does: `cd backend && source .test-env.sh && pytest <path>` (bare `pytest`, never `python -m pytest`).

## Review Focus

1. A submit naming a question or option that does not exist, a duplicated option, or a MULTI answer that is not a list: refused 422 `assessment_answer_invalid`, never graded as merely wrong. A question left unanswered is wrong, not an error. (Task 2, Task 6)
2. A double tap or two devices submitting one attempt together: exactly one grade, one completion, the other call 409. (Task 6)
3. Staff edit an assessment while a learner has an attempt open: that attempt is graded on the version it started on; a learner who already passed stays passed. (Task 6)
4. A NUMBER answer typed as `1,000`, ` 12.5 `, `१०००`, `1e3`, `NaN`, empty or `true`: the first two are numbers; the rest are 422, not zero and not a crash. (Task 2)
5. Staff switch off a lesson or module that a published assessment is anchored to, or add an assessment to a course a learner already completed: the first is refused 409; the second changes nothing for that learner. (Task 5, Task 6)

---

### Task 1: Completion rule and one progress percentage

**Files:**
- Modify: `backend/app/modules/courses/domain.py`
- Modify: `backend/tests/unit/test_course_completion.py`
- Create: `backend/tests/unit/test_course_progress.py`

**Interfaces:**
- Produces (later tasks import these):
  ```python
  COMPLETION_RULE_VERSION: Final = "lessons-and-assessments-1-2026-12-21"
  MarksMode = Literal["AUTOMATIC", "MANUAL"]
  @dataclass(frozen=True, slots=True)
  class CourseProgress:
      lessons_total: int
      lessons_completed: int
      assessments_total: int = 0      # required and published
      assessments_passed: int = 0
  @dataclass(frozen=True, slots=True)
  class ProgressItem:
      weight: int   # >= 1
      done: bool
  def evaluate_completion(progress: CourseProgress) -> CompletionDecision
  def progress_percent(items: Sequence[ProgressItem]) -> int
  def percent_complete(progress: CourseProgress) -> int   # equal weights, existing callers
  def displayed_percent(items: Sequence[ProgressItem], progress: CourseProgress) -> int   # progress_percent(items), capped at 99 unless evaluate_completion(progress).complete
  ```
  Reason codes: `course_has_no_lessons`, `lessons_incomplete`, `assessments_incomplete`, `complete`. **`displayed_percent` is the number every screen shows**, so 100 means complete and nothing else, even for a course with no lesson but a passed assessment.

- [ ] **Step 1: Write the failing tests** in `test_course_progress.py`:
  `test_a_course_without_assessments_judges_exactly_as_before` (parametrised over (done,total) in 0..4: `evaluate_completion(CourseProgress(t, d))` has the same `.complete` and `.reason` as the old rule); `test_an_unpassed_required_assessment_blocks_completion` (reason `assessments_incomplete`); `test_all_lessons_and_all_assessments_complete`; `test_no_lessons_never_completes_even_with_assessments_passed`; `test_percent_is_100_only_when_every_item_is_done` (all 2^4 done-subsets of four items, each weight in {1,2,3}: `progress_percent == 100` iff all done); `test_weights_are_relative_and_the_percent_rounds_down` (`[ProgressItem(1,True), ProgressItem(3,False)]` -> 25; swapped -> 75; weights `[1,1,1]` one done -> 33); `test_no_items_is_zero_percent`; `test_a_course_with_no_lessons_never_displays_100` (`displayed_percent` of one done assessment item with `CourseProgress(0, 0, 1, 1)` is 99, and 100 once `evaluate_completion` is complete).
  In `test_course_completion.py` change `startswith("lessons-watched-")` to `startswith("lessons-and-assessments-")`.
- [ ] **Step 2: Run to verify failure:** `pytest tests/unit/test_course_progress.py tests/unit/test_course_completion.py -v`. Expected: FAIL (names undefined / version prefix).
- [ ] **Step 3: Implement** the interfaces in `domain.py`. `progress_percent` is `100 * sum(done weights) // sum(weights)`, 0 when empty. `percent_complete` builds one weight-1 item per lesson and per required assessment. Update the module docstring: completion now includes assessments (the 2026-09-29 "no assessment" line is superseded).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): completion needs required assessments; one progress percentage`.

---

### Task 2: Assessment definition, grading and attempt gate (pure)

**Files:**
- Create: `backend/app/modules/courses/assessment_domain.py`
- Modify: `backend/.importlinter` (add `app.modules.courses.assessment_domain` under `domain-is-pure` `source_modules`)
- Create: `backend/tests/unit/test_assessment_domain.py`

**Interfaces:**
- Consumes: `MarksMode` from `courses/domain.py`.
- Produces:
  ```python
  ReviewPolicy = Literal["NEVER", "AFTER_PASS_OR_EXHAUSTED", "AFTER_EVERY_ATTEMPT"]
  class Option(BaseModel): key: str; text: str                      # extra="forbid"
  class SingleQuestion(BaseModel): type: Literal["SINGLE"]; key: str; prompt: str; marks: int | None; reason: str | None; options: list[Option]; correct: str
  class MultiQuestion(BaseModel):  type: Literal["MULTI"];  ...same...; correct: list[str]
  class NumberQuestion(BaseModel): type: Literal["NUMBER"]; key; prompt; marks; reason; value: Decimal; tolerance: Decimal; tolerance_kind: Literal["ABSOLUTE","PERCENT"]; unit: str | None
  Question = Annotated[SingleQuestion | MultiQuestion | NumberQuestion, Field(discriminator="type")]
  class AssessmentDefinition(BaseModel): marks_mode: MarksMode; questions: list[Question]
  def publish_issues(defn: AssessmentDefinition) -> list[str]
  def question_marks(defn: AssessmentDefinition) -> dict[str, int]
  def parse_number(raw: object) -> Decimal | None
  class AnswerInvalid(ValueError): reason: str     # unknown_question | unknown_option | duplicate_option | wrong_shape | not_a_number
  @dataclass(frozen=True, slots=True) class QuestionResult: question_key: str; correct: bool; marks_awarded: int
  @dataclass(frozen=True, slots=True) class GradeResult: marks_awarded: int; marks_total: int; percent: int; passed: bool; per_question: tuple[QuestionResult, ...]
  def grade(defn: AssessmentDefinition, answers: Mapping[str, object], *, pass_percent: int) -> GradeResult
  @dataclass(frozen=True, slots=True) class LearnerQuestion: key: str; type: str; prompt: str; options: tuple[tuple[str, str], ...]; unit: str | None; marks: int
  def learner_questions(defn: AssessmentDefinition) -> list[LearnerQuestion]
  @dataclass(frozen=True, slots=True) class QuestionReview: question_key: str; correct: bool; correct_answer: object; reason: str | None
  def review(defn: AssessmentDefinition, result: GradeResult) -> list[QuestionReview]
  def review_allowed(policy: ReviewPolicy, *, passed: bool, exhausted: bool) -> bool
  @dataclass(frozen=True, slots=True) class Gate: state: Literal["AVAILABLE","COOLDOWN"]; attempts_left: int; available_at: datetime | None
  def attempt_gate(*, failed_submissions: Sequence[datetime], resets: Sequence[datetime], max_attempts: int, cooldown_hours: int, now: datetime) -> Gate
  def assessments_enabled_from_config(value: object) -> bool      # strict: {"enabled": bool} only
  ```
  `publish_issues` codes: `no_questions`, `too_many_questions`, `duplicate_question_key`, `duplicate_option_key`, `question_needs_two_options`, `no_correct_answer`, `single_needs_exactly_one_correct`, `correct_not_an_option`, `manual_marks_missing`, `marks_out_of_range`, `number_tolerance_negative`.

- [ ] **Step 1: Write the failing tests** in `test_assessment_domain.py`, one per line:
  - grading: `test_single_right_and_wrong`; `test_multi_needs_the_exact_set` (superset and subset both wrong); `test_number_tolerance_is_inclusive_at_the_boundary` (value 10, absolute 0.5: 10.5 right, 10.51 wrong); `test_number_percent_tolerance` (value 200, 10%: 180 right, 179 wrong); `test_unanswered_is_wrong_not_an_error`.
  - marks: `test_automatic_marks_are_one_each`; `test_manual_marks_are_used`; `test_pass_threshold_is_integer_arithmetic` (3 equal questions, 2 right: `pass_percent=66` passes, `67` fails).
  - `parse_number`: `"1,000"` -> `Decimal(1000)`, `" 12.5 "` -> `Decimal("12.5")`; `"१०००"`, `"1e3"`, `"NaN"`, `"Infinity"`, `""`, `True`, `None` all -> `None`.
  - invalid answers raise `AnswerInvalid` with the reasons above (unknown question key; unknown option; duplicate option in a MULTI; a MULTI given a string).
  - `publish_issues`: one test per code.
  - `test_the_learner_view_has_no_answer_in_it`: `{f.name for f in fields(LearnerQuestion)} == {"key","type","prompt","options","unit","marks"}`.
  - `attempt_gate`: two fails -> AVAILABLE, 1 left; three fails -> COOLDOWN, `available_at == last + 24h`; after that time -> AVAILABLE with 3 left; a reset after the third fail -> AVAILABLE with 3 left; resets and fails are compared by time, not count.
  - `review_allowed`: default policy hides until `passed or exhausted`; `AFTER_EVERY_ATTEMPT` always; `NEVER` never.
  - `assessments_enabled_from_config`: `{"enabled": True}` ok; `{"enabled": 1}`, `{}`, `{"enabled": True, "x": 1}` raise `ValueError`.
- [ ] **Step 2: Run to verify failure:** `pytest tests/unit/test_assessment_domain.py -v`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `assessment_domain.py` to the interfaces, registering each question type's three behaviours (`issues`, `grade`, `learner_view`) once in a `QUESTION_TYPES` mapping that `publish_issues`, `grade` and `learner_questions` dispatch through, so a later `SHORT_TEXT` type is one more entry and no schema change. `grade` validates every key in `answers` first (raise `AnswerInvalid`), then grades each question; absent keys are unanswered. Numbers are `Decimal` end to end; a percent tolerance is `abs(value) * tolerance / 100`. `attempt_gate` walks failed submissions after the latest reset in order, groups them into rounds of `max_attempts`, and answers from the last round.
- [ ] **Step 4: Run** the same command plus `cd backend && lint-imports`. Expected: tests PASS, contracts kept.
- [ ] **Step 5: Commit** `feat(courses): assessment definition, grading and attempt gate`.

---

### Task 3: Tables, migration and guard trigger

**Files:**
- Create: `backend/app/modules/courses/assessment_models.py`
- Modify: `backend/app/modules/courses/models.py` (add `CourseLesson.weight`; import `assessment_models` at the bottom so `Base.metadata` sees it)
- Modify: `backend/alembic/versions/0001_baseline_schema.py` (the `_create_from_metadata` list that holds `course_lessons`, ~line 360)
- Create: `backend/alembic/versions/0046_course_assessments.py`
- Create: `backend/tests/integration/test_assessment_schema.py`

**Interfaces:**
- Produces ORM classes and tables (no repository code in this task):
  - `course_settings(course_code varchar(64) PK, marks_mode varchar(9) CHECK in AUTOMATIC/MANUAL default 'AUTOMATIC', created_at, updated_at)`
  - `course_lessons.weight integer NULL CHECK (weight BETWEEN 1 AND 100)` (added with `ADD COLUMN IF NOT EXISTS`)
  - `course_assessments(id uuid PK, course_code varchar(64), anchor_kind varchar(8) CHECK in LESSON/MODULE/COURSE, lesson_id uuid NULL FK course_lessons, module_id uuid NULL FK course_modules, title varchar(200), sort_order int, required bool default true, pass_percent int CHECK 1..100 default 70, max_attempts int CHECK >= 1 default 3, cooldown_hours int CHECK >= 0 default 24, review_policy varchar(24) default 'AFTER_PASS_OR_EXHAUSTED', weight int NULL CHECK 1..100, status varchar(9) CHECK in DRAFT/PUBLISHED default 'DRAFT', active bool default true, created_by uuid NULL FK users SET NULL, timestamps)`. CHECK `ck_course_assessments_anchor`: `(anchor_kind='LESSON' AND lesson_id IS NOT NULL AND module_id IS NULL) OR (anchor_kind='MODULE' AND module_id IS NOT NULL AND lesson_id IS NULL) OR (anchor_kind='COURSE' AND lesson_id IS NULL AND module_id IS NULL)`. Index `(course_code, sort_order)`.
  - `course_assessment_versions(id uuid PK, assessment_id FK, version int, definition jsonb, created_by uuid NULL, created_at)` unique `(assessment_id, version)`.
  - `course_assessment_attempts(id uuid PK, user_id FK users CASCADE, assessment_id FK, version_id FK, number int, pass_percent int, started_at timestamptz, submitted_at NULL, marks_awarded int NULL, marks_total int NULL, percent int NULL, passed bool NULL, rule_version varchar(40) NULL)`, unique `(user_id, assessment_id, number)`, **partial unique** `(user_id, assessment_id) WHERE submitted_at IS NULL`, index `(assessment_id, submitted_at)`. CHECK `ck_attempt_settled`: `(submitted_at IS NULL AND passed IS NULL AND marks_awarded IS NULL) OR (submitted_at IS NOT NULL AND passed IS NOT NULL AND marks_awarded BETWEEN 0 AND marks_total AND passed = (marks_awarded * 100 >= pass_percent * marks_total))`.
  - `course_assessment_answers(attempt_id FK CASCADE, question_key varchar(64), answer jsonb, marks_awarded int, correct bool, PK (attempt_id, question_key))`
  - `course_assessment_resets(id uuid PK, user_id FK users CASCADE, assessment_id FK, reset_at timestamptz default now(), reset_by uuid NULL FK users SET NULL)`
  - Trigger `guard_course_assessment_attempt` (BEFORE INSERT OR UPDATE, `SET search_path = public, pg_temp`, like `guard_course_purchase`): INSERT needs `submitted_at IS NULL`, an assessment that is `PUBLISHED` and `active`, and **every active lesson in the assessment's scope completed by that user** (the lesson itself / all active lessons of its module / all active lessons of the course code), so a locked assessment cannot be attempted by any writer; UPDATE allowed only for the single transition `OLD.submitted_at IS NULL -> NEW.submitted_at IS NOT NULL` with `user_id, assessment_id, version_id, number, pass_percent, started_at` unchanged; any update of a submitted row raises `COURSE_ASSESSMENT_GUARD`.
  - Grants: `REVOKE UPDATE, DELETE` from `bharatpath_app` on versions, answers and resets; `REVOKE DELETE` on attempts (the erase function deletes as SECURITY DEFINER).

- [ ] **Step 1: Write the failing tests** in `test_assessment_schema.py` (seed as migrator via `_seed_url()` / `sessions`, act as the app role where a grant is under test):
  `test_a_submitted_attempt_cannot_be_edited`; `test_passed_must_agree_with_marks` (insert a settled row with 1/2 marks, `pass_percent` 70, `passed` true -> CHECK violation); `test_only_one_open_attempt_per_learner_and_assessment`; `test_an_attempt_needs_a_published_active_assessment`; `test_an_attempt_needs_its_lessons_watched` (lesson, module and course anchors, one case each, refused until the last lesson in scope is completed); `test_versions_answers_and_resets_cannot_be_changed_by_the_app_role`; `test_an_anchor_names_exactly_one_target` (one case per bad combination); `test_a_lesson_weight_is_between_1_and_100`.
- [ ] **Step 2: Run:** `pytest tests/integration/test_assessment_schema.py -v`. Expected: FAIL (tables missing).
- [ ] **Step 3: Implement** the models, the baseline list entries, and the migration (`if not sa.inspect(bind).has_table(...)` around each `create_table`; indexes `if_not_exists=True`; trigger via `CREATE OR REPLACE FUNCTION` and `DROP TRIGGER IF EXISTS` then create). Run `python scripts/gen_modules.py --check` (unchanged module list).
- [ ] **Step 4: Run** the test file, then `pytest tests/invariants/test_schema_guards.py tests/integration/test_rls_and_grants.py -v`, then rebuild a fresh DB (`PYTHON=.venv/Scripts/python.exe bash scripts/reset_local_db.sh`) and upgrade a DB at `0045` (`alembic upgrade head`) to prove both paths. Expected: PASS and both builds reach `0046`.
- [ ] **Step 5: Commit** `feat(courses): assessment tables, attempt guard, lesson weights`.

---

### Task 4: Erasure and export

**Files:**
- Modify: `backend/app/modules/privacy/domain.py` (`ERASURE_PLAN`)
- Modify: `backend/alembic/versions/0046_course_assessments.py` (add the erase function)
- Modify: `backend/app/modules/privacy/repository.py` (export section)
- Create: `backend/tests/integration/test_assessment_erasure.py`

**Interfaces:**
- Consumes: the five tables from Task 3.
- Produces: `erase_with_course_assessments() -> str` in the migration, built from `0044_erase_checkpoints.erase_with_resume_checkpoints()` by the same anchor-replace technique (`assert source.count(anchor) == 1`), deleting `course_assessment_resets`, `course_assessment_answers`, `course_assessment_attempts` for `p_user_id` and adding each count to the manifest `m`. Export section `"course_assessments"`: one row per submitted attempt (course code, assessment title, number, `marks_awarded`, `marks_total`, `percent`, `passed`, `submitted_at`), **never** answers, the definition or a reason.

- [ ] **Step 1: Write the failing tests:** `test_erasing_a_candidate_removes_their_attempts_answers_and_resets` (create a candidate with a submitted attempt via direct migrator inserts; run the erasure path used in `tests/integration/test_privacy_requests.py`; all three tables empty for them, other learners' rows intact, manifest counts present); `test_the_export_carries_results_not_answers` (section present; no `answer`, `definition` or `reason` key anywhere in it).
- [ ] **Step 2: Run:** `pytest tests/integration/test_assessment_erasure.py tests/invariants/test_erasure_plan.py -v`. Expected: FAIL (no disposition, rows survive).
- [ ] **Step 3: Implement.** Dispositions: `course_assessment_attempts` ERASE `user_id`; `course_assessment_answers` ERASE `attempt_id` (like `application_messages` links by parent); `course_assessment_resets` ERASE `user_id`; `course_assessments`, `course_assessment_versions`, `course_settings` NOT_PERSONAL (staff-authored content; `created_by` named in the reason like `course_lessons`).
- [ ] **Step 4: Run** the same command. Expected: PASS (the invariant reads the live DB).
- [ ] **Step 5: Commit** `feat(privacy): erase and export assessment attempts`.

---

### Task 5: Authoring service and the kill-switch

**Files:**
- Create: `backend/app/modules/courses/assessment_repository.py`, `backend/app/modules/courses/assessment_service.py`
- Modify: `backend/app/modules/courses/service.py` (anchor guard in `update_module`, `update_lesson`)
- Modify: `backend/scripts/seed_config.py` (a `Tunable` for `courses.assessments`)
- Create: `backend/tests/integration/test_course_assessments_authoring.py`

**Interfaces:**
- Consumes: `AssessmentDefinition`, `publish_issues`, `assessments_enabled_from_config` (Task 2); tables (Task 3).
- Produces in `assessment_service.py`:
  ```python
  ASSESSMENTS_CONFIG_KEY: Final = "courses.assessments"
  class AssessmentNotFoundError(NotFoundError): code = "assessment_not_found"
  class AssessmentsDisabledError(ConflictError): code = "assessments_disabled"
  class AssessmentNotPublishableError(ConflictError): code = "assessment_not_publishable"   # params.issues: list[str]
  class AssessmentAnchorActiveError(ConflictError): code = "assessment_anchor_active"
  async def create_assessment(session, *, code: str, anchor_kind: str, lesson_id: UUID | None, module_id: UUID | None, title: str, required: bool, pass_percent: int, max_attempts: int, cooldown_hours: int, review_policy: str, weight: int | None, definition: AssessmentDefinition, created_by: UUID) -> AssessmentRecord
  async def update_assessment(session, *, assessment_id: UUID, changes: dict[str, object], definition: AssessmentDefinition | None, created_by: UUID) -> tuple[AssessmentRecord, list[str]]   # a definition always inserts the next version
  async def set_assessment_published(session, *, assessment_id: UUID, published: bool, now: datetime | None = None) -> AssessmentRecord
  async def set_marks_setting(session, *, code: str, mode: MarksMode, weights: dict[UUID, int] | None) -> None   # keys are lesson ids and assessment ids of this course
  async def admin_assessments(session, *, code: str, with_definitions: bool) -> list[AssessmentRecord]
  ```
  `AssessmentRecord` is a frozen dataclass: the assessment row fields, `version: int`, `definition: AssessmentDefinition | None` (None unless asked).
  `assessment_repository.py` has its own `current_config(session, *, key, now)` (each module keeps one; copy `notifications/repository.py:178`).

- [ ] **Step 1: Write the failing tests** in `test_course_assessments_authoring.py` (reuse `_course`, `_youtube_lesson`, `_staff` from `test_course_lessons.py` / `test_admin_console.py`; a helper `_enable_assessments()` inserts a `courses.assessments` config row at `coalesce(max(version),0)+1` with a past `effective_from` and deletes it in `finally`):
  `test_publishing_is_refused_while_the_switch_is_off` (409 `assessments_disabled`); `test_publish_refuses_an_invalid_definition_with_its_issue_codes`; `test_publish_refuses_an_inactive_anchor` (issue code `anchor_inactive`, added by the service beside `publish_issues`); `test_publish_and_unpublish_with_the_switch_on`; `test_editing_questions_adds_a_version_and_keeps_the_old_one` (two `course_assessment_versions` rows, version 1 definition unchanged); `test_a_lesson_with_a_published_assessment_cannot_be_switched_off` (409 `assessment_anchor_active`; the same for a module); `test_manual_weights_are_stored_and_automatic_keeps_them`; `test_weights_naming_another_courses_item_are_refused`.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_assessments_authoring.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** repository and service. `create_assessment` inserts the assessment (DRAFT) and version 1. The kill-switch is read in `set_assessment_published` only when publishing, strictly (a bad row is a 500, never a default). Add the `seed_config.py` entry: document `{"enabled": False}`, verify `assessments_enabled_from_config`, note "ours; flip to true only after the mobile build with assessments is in the stores".
- [ ] **Step 4: Run** `pytest tests/integration/test_course_assessments_authoring.py tests/unit/test_config_seed.py tests/integration/test_course_lessons.py -v`. Expected: PASS (existing course tests untouched).
- [ ] **Step 5: Commit** `feat(courses): assessment authoring service and kill-switch`.

---

### Task 6: Learner attempts, unlocking and the completion triggers

**Files:**
- Modify: `backend/app/modules/courses/assessment_service.py`, `backend/app/modules/courses/assessment_repository.py`, `backend/app/modules/courses/service.py`
- Create: `backend/tests/integration/test_course_assessments_learning.py`

**Interfaces:**
- Consumes: Tasks 1-5.
- Produces:
  ```python
  # courses/service.py (public; Task 8 and Plan 3 use it)
  @dataclass(frozen=True, slots=True)
  class Progress: lessons_total: int; lessons_completed: int; assessments_total: int; assessments_passed: int; percent: int
  async def course_progress(session, *, user_id: UUID, code: str) -> Progress   # the only place a percentage is computed
  async def complete_if_done(session, *, user_id: UUID, course_id: UUID, now: datetime, request_id: str | None) -> bool   # True when this call recorded the completion; runs record_completion as SYSTEM
  # courses/assessment_service.py
  class AssessmentLockedError(ConflictError): code = "assessment_locked"
  class AssessmentCooldownError(ConflictError): code = "assessment_cooldown"           # params.available_at
  class AttemptNotOpenError(ConflictError): code = "assessment_attempt_not_open"
  class AnswerInvalidError(ValidationError): code = "assessment_answer_invalid"   # app.core.errors.ValidationError, 422; params.reason
  @dataclass(frozen=True, slots=True) class AssessmentState: assessment: AssessmentRecord; state: Literal["LOCKED","AVAILABLE","COOLDOWN","PASSED"]; attempts_left: int; available_at: datetime | None; best_percent: int | None; question_count: int
  async def assessment_states(session, *, user_id: UUID, code: str) -> list[AssessmentState]
  async def start_attempt(session, *, user_id: UUID, course_id: UUID, assessment_id: UUID, now: datetime | None = None) -> tuple[AttemptRecord, list[LearnerQuestion]]
  async def submit_attempt(session, *, user_id: UUID, course_id: UUID, assessment_id: UUID, attempt_id: UUID, answers: dict[str, object], now: datetime | None = None, request_id: str | None = None) -> SubmitResult
  async def reset_attempts(session, *, assessment_id: UUID, user_id: UUID, reset_by: UUID) -> None
  ```
  `SubmitResult`: `percent`, `passed`, `attempts_left`, `available_at`, `review: list[QuestionReview] | None` (None unless `review_allowed`), `course_completed: bool`.

- [ ] **Step 1: Write the failing tests** in `test_course_assessments_learning.py` (helpers: `_buyer`, `_course`, `_youtube_lesson`, a new `_watch_all(client, me, course_id, lessons)` that moves `first_opened_at` back as `test_watching_every_lesson_completes_the_course_as_the_system` does, and `_published_assessment(client, staff, code, anchor, questions)` calling the Task 8 routes or the service directly):
  - unlock: `test_a_lesson_assessment_is_locked_until_that_lesson_is_watched`; `..._module_assessment_needs_every_lesson_in_the_module`; `..._course_assessment_needs_every_lesson`; `test_a_pending_assessment_never_blocks_later_lessons` (progress on lesson 2 returns 200 while lesson 1's assessment is unpassed).
  - attempts: `test_start_returns_the_open_attempt_again`; `test_questions_carry_no_answers` (response JSON contains none of the correct option keys' flags, `reason`, `tolerance`); `test_submit_grades_and_stores_each_answer`; `test_a_second_submit_of_a_settled_attempt_is_409`; `test_two_submits_together_grade_once` (`asyncio.gather` of two submits: one 200, one 409 `assessment_attempt_not_open`; one `course_completions` row at most); `test_an_attempt_counts_only_when_submitted` (start, abandon, start again returns the same attempt, `attempts_left` still 3); `test_the_third_failure_starts_the_cooldown` (409 `assessment_cooldown`, `params.available_at` = last + 24h); `test_staff_reset_opens_a_fresh_round`; `test_unknown_option_is_422_not_wrong` (reason `unknown_option`).
  - versions: `test_an_open_attempt_is_graded_on_its_own_version`; `test_a_pass_survives_a_new_version`.
  - completion: `test_lessons_and_a_passed_required_assessment_complete_the_course` (completion by `SYSTEM`, `contribution_version == COMPLETION_RULE_VERSION`, `COMPLETION_RECORDED` outbox row once); `test_passing_without_watching_does_not_complete`; `test_passing_one_of_two_required_assessments_does_not_complete` (the submit trigger, not only the lesson trigger); `test_watching_without_passing_does_not_complete_and_percent_is_below_100`; `test_an_optional_assessment_is_not_counted`; `test_adding_an_assessment_after_completion_changes_nothing`; `test_review_hidden_after_a_first_fail_by_default_and_shown_after_a_pass` and the other two policies.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_assessments_learning.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** `start_attempt` takes a per-learner-and-assessment advisory lock (like `lock_checkout`), refuses locked and cooldown states, returns the open attempt if one exists, else inserts one on the latest published version with `pass_percent` copied onto the attempt. `submit_attempt` locks the attempt row `FOR UPDATE`, grades with `assessment_domain.grade` against the attempt's own version, inserts the answers, performs the single UPDATE the guard permits, then calls `courses.service.complete_if_done`. `courses.service.record_progress` calls `complete_if_done` instead of its inline completion block (behaviour for courses with no assessments is identical). `course_progress` builds `ProgressItem`s from published lessons and required published assessments (weight 1 each in AUTOMATIC; stored weights in MANUAL) and `CourseProgress` for `evaluate_completion`, and returns `displayed_percent`.
- [ ] **Step 4: Run** `pytest tests/integration/test_course_assessments_learning.py tests/integration/test_course_lessons.py tests/unit/test_course_completion.py -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): learner attempts, unlocking and the completion trigger`.

---

### Task 7: Learner routes, schemas and the no-answer invariant

**Files:**
- Modify: `backend/app/modules/courses/router.py`, `backend/app/modules/courses/schemas.py`
- Create: `backend/tests/invariants/test_assessment_never_leaks_answers.py`
- Modify: `docs/backend-guide/08-billing-subscriptions-courses-apis.md` (document the routes)

**Interfaces:**
- Consumes: Task 6 service functions.
- Produces (exact JSON the clients in Plan 2 build against):
  - `CourseResponse` gains `assessments_total: int`, `assessments_passed: int`; `lessons_total` and `lessons_completed` keep meaning lessons only; `percent_complete` is now `course_progress(...).percent`, **and is 100 whenever `completed` is true** (a completion is a latch: an assessment staff add later never reopens it, so it must not read as 90%).
  - `AssessmentSummary`: `id, title, anchor_kind, lesson_id | null, required, state ("LOCKED"|"AVAILABLE"|"COOLDOWN"|"PASSED"), pass_percent, attempts_left, available_at | null, best_percent | null, question_count`.
  - `ModuleSchema` gains `assessments: list[AssessmentSummary]` (lesson- and module-anchored; lesson-anchored carry `lesson_id`); `CourseDetailResponse` gains `course_assessments: list[AssessmentSummary]`.
  - `GET  /{course_id}/assessments/{assessment_id}` -> `AssessmentDetail` (`AssessmentSummary` + `open_attempt: AttemptQuestions | null`)
  - `POST /{course_id}/assessments/{assessment_id}/attempts` -> 201 `AttemptQuestions` (`attempt_id, number, questions: [{key,type,prompt,options:[{key,text}],unit,marks}]`)
  - `POST /{course_id}/assessments/{assessment_id}/attempts/{attempt_id}/submit` body `{answers: {question_key: string | string[]}}` -> `AttemptResult` (`percent, passed, attempts_left, available_at, course_completed, review: [{question_key, correct, correct_answer, reason}] | null`)
  - `GET  /{course_id}/assessments/{assessment_id}/attempts` -> `list[AttemptHistoryItem]` (`number, submitted_at, percent, passed`)
  - `courses.service.status_for` (the admin drill-down's course list, `GET /admin/candidates/{id}/courses`) reads `course_progress` too, so its `percent_complete` is the same number.
  - All behind `PayingCandidate`; errors `course_not_purchased`, `assessment_not_found`, `assessment_locked`, `assessment_cooldown`, `assessment_attempt_not_open`, `assessment_answer_invalid` (422, `params.reason`).

- [ ] **Step 1: Write the failing tests** in `test_assessment_never_leaks_answers.py`: `test_no_learner_response_model_has_an_answer_field` (walk `model_fields` recursively from `AssessmentSummary`, `AssessmentDetail`, `AttemptQuestions`, `CourseDetailResponse`; none may be named `correct`, `correct_answer`, `correct_options`, `answer`, `tolerance`, `value`, `reason`); `test_reason_and_correct_answer_exist_only_in_the_review_model` (the walk from `AttemptResult` finds them only inside the model named `QuestionReviewSchema`); `test_a_live_start_response_contains_no_correct_option_marker` (start an attempt through the client; the JSON has no key containing `correct` and no `reason`); `test_a_completed_course_reads_100_after_an_assessment_is_added` (complete a course, publish a new required assessment, `GET` the list and the detail: `completed` true and `percent_complete == 100`); `test_the_admin_drilldown_percent_equals_the_learners` (same learner, same number from `GET /admin/candidates/{id}/courses` and `GET /candidate/courses`, with an assessment pending). Add to `test_course_assessments_learning.py` one request-level test per route for status codes and error `code`s above.
- [ ] **Step 2: Run:** `pytest tests/invariants/test_assessment_never_leaks_answers.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** schemas (all extend `_Base`) and routes; `course_detail` and `list_courses` read `course_progress` and `assessment_states`. Then `python scripts/check_api_guide.py --write` and describe the four routes in guide 08.
- [ ] **Step 4: Run** `pytest tests/invariants/test_assessment_never_leaks_answers.py tests/integration/test_course_assessments_learning.py -v` and `python scripts/check_api_guide.py`. Expected: PASS, guide check clean.
- [ ] **Step 5: Commit** `feat(courses): learner assessment routes`.

---

### Task 8: Staff routes

**Files:**
- Modify: `backend/app/modules/admin/router.py`, `backend/app/modules/admin/schemas.py`, `backend/app/modules/admin/service.py`
- Modify: `backend/tests/invariants/test_admin_console.py` (`ROUTE_PERMISSION`)
- Create: `backend/tests/integration/test_course_assessments_admin.py`
- Modify: `docs/backend-guide/13-admin-console-and-disputes-apis.md`

**Interfaces:**
- Consumes: Task 5 and 6 service functions; `_audit_course` (`AuditAction.COURSE_CONTENT_CHANGED`).
- Produces:
  - `AdminCourseView` gains `marks_mode`, `assessments: list[AdminAssessmentSummary]` (`id, title, anchor_kind, lesson_id, module_id, required, status, active, version, question_count, pass_percent, max_attempts, weight`) and each `AdminLessonView` gains `weight: int | null`. Summaries never carry a definition.
  - `PUT /admin/courses/{code}/marks` body `{mode, weights?: {id: int}}` -> `AdminCourseView` — function `set_course_marks`, `courses.manage`
  - `POST /admin/courses/{code}/assessments` -> 201 `AdminAssessmentView` (summary + `definition`) — `create_course_assessment`, `courses.manage`
  - `GET /admin/course-assessments/{id}` -> `AdminAssessmentView` — `get_course_assessment`, `courses.manage`
  - `PATCH /admin/course-assessments/{id}` -> `AdminAssessmentView` — `update_course_assessment`, `courses.manage`
  - `PUT /admin/course-assessments/{id}/published` body `{published: bool}` -> `AdminAssessmentView` — `publish_course_assessment`, `courses.publish`
  - `POST /admin/course-assessments/{id}/reset` body `{user_id}` -> 204 — `reset_assessment_attempts`, `courses.manage`
  - `POST /admin/course-assessments/{id}/preview` body `{answers}` -> `{percent, passed, review}` (grades in memory, writes nothing) — `preview_course_assessment`, `courses.manage`
  - Every write audited with `course_code`, `assessment_id` and a `change` (`created`, `fields`, `published`, `attempts_reset` naming the learner id).

- [ ] **Step 1: Write the failing tests** in `test_course_assessments_admin.py`: `test_staff_build_an_assessment_end_to_end` (create, read with answers, patch to add a version, publish after enabling the switch; four audit rows); `test_a_view_only_role_sees_summaries_but_not_definitions` (`courses.view` gets the summary in `GET /admin/courses`, 403 on `GET /admin/course-assessments/{id}`); `test_preview_writes_no_attempt`; `test_reset_opens_the_cooldown_for_that_learner_only`; `test_marks_setting_round_trips`. Add the seven function names to `ROUTE_PERMISSION` with the permission sets above.
- [ ] **Step 2: Run:** `pytest tests/integration/test_course_assessments_admin.py tests/invariants/test_admin_console.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement** routes, schemas and service wrappers following `create_course_lesson` and `publish_course` in the same files. `python scripts/check_api_guide.py --write`; add a section to guide 13.
- [ ] **Step 4: Run** the same command plus `pytest tests/invariants -q`. Expected: PASS (the console invariant drives every route with every system role and every outsider).
- [ ] **Step 5: Commit** `feat(admin): staff assessment routes`.

---

### Task 9: The college view

**Files:**
- Modify: `backend/alembic/versions/0046_course_assessments.py` (replace `college_student_courses`)
- Modify: `backend/app/modules/college/repository.py` (`StudentCourseRow`), `backend/app/modules/college/service.py` (`StudentCourse`), `backend/app/modules/college/router.py`
- Create: `backend/tests/integration/test_college_course_progress.py`

**Interfaces:**
- Consumes: `displayed_percent` (Task 1), which the SQL must equal.
- Produces: a SQL function `course_progress_for(p_user_id uuid, p_code text) RETURNS TABLE (lessons_total integer, lessons_completed integer, assessments_total integer, assessments_passed integer, progress_percent integer)` (`LANGUAGE sql STABLE`, invoker rights, grants as 0005 grants its helpers). **It is the one SQL statement of the progress rule** (Plan 3's staff analytics call it too): items are the active lessons of active modules plus required, published, active assessments of the course code, weight `1` in AUTOMATIC and the stored `weight` in MANUAL (`course_settings.marks_mode`; a NULL MANUAL weight counts as the average of the set weights, as `domain` does), `done` from a completed lesson row / any passed attempt; `floor(100 * done_weight / total_weight)`, `0` when there are no items, capped at `99` unless every active lesson is completed, there is at least one, and every required item is done (the SQL form of `displayed_percent`). `college_student_courses(p_candidate_id uuid)` now also returns `progress_percent integer` by calling it, as `100` when its own `completed_at` is set (the latch), else the function's value. It keeps its inner join on live INDIVIDUAL consent and takes no tenant id (invariant 9). `StudentCourseRow` and `StudentCourse` gain `progress_percent: int`; `StudentCourse.percent_complete` returns it. `StudentCourseResponse` keeps its seven fields exactly.

- [ ] **Step 1: Write the failing tests** in `test_college_course_progress.py`: `test_every_lesson_watched_with_an_assessment_pending_is_not_100` (college admin of a consenting student: `percent_complete < 100`, `completed_at is None`); `test_the_sql_percent_equals_the_domain_percent` (a table of scenarios: AUTOMATIC and MANUAL, partial, none, an optional assessment, an inactive lesson, a deactivated assessment, an unpublished one, a course with no lesson and one passed assessment (99, not 100); call `course_progress_for` directly and compare its `progress_percent` and counts with `courses.service.course_progress` for the same learner and course); `test_a_completed_course_is_100_for_the_college_after_an_assessment_is_added`; `test_the_college_response_gains_no_assessment_field` (`set(StudentCourseResponse.model_fields) == {"code","title","purchased_at","lessons_total","lessons_completed","percent_complete","completed_at"}`); `test_a_student_without_consent_is_still_invisible` (empty list). Extend the existing college student-details test only if it asserts the old function's columns.
- [ ] **Step 2: Run:** `pytest tests/integration/test_college_course_progress.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `0046`, `CREATE OR REPLACE FUNCTION course_progress_for(...)` first; then `DROP FUNCTION IF EXISTS college_student_courses(uuid)` and create (the return type changes); re-grant exactly as 0005 does. Keep the `individually_visible` CTE from 0005.
- [ ] **Step 4: Run** `pytest tests/integration/test_college_course_progress.py tests/integration/test_college_student_details.py tests/invariants/test_invariant_09_consent.py tests/integration/test_college_consent.py -v`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(college): course progress follows the shared rule, no assessment detail`.

---

### Task 10: Verification sweep and docs

**Files:**
- Modify: `CLAUDE.md` (a "Course assessments" section: the invariants above in eight bullets, the kill-switch, the migration, where the percentage lives), `docs/progress.md` (what was built, what is not: clients, analytics, nudges)

- [ ] **Step 1: Run the CI equivalent**, from `backend` with `source .test-env.sh`:
  `python scripts/check_no_age_fields.py && python scripts/check_vocabulary.py && ruff check app tests scripts && ruff format --check app tests scripts && mypy app && lint-imports && python scripts/gen_modules.py --check && python scripts/check_api_guide.py && pytest --cov=app`. Expected: every command exits 0.
- [ ] **Step 2: Prove the guard** with `psql` as the app role: `UPDATE course_assessment_attempts SET passed = true WHERE submitted_at IS NOT NULL AND passed = false`. Expected: refused with `COURSE_ASSESSMENT_GUARD`. The matching proof that no route completes an unpassed course is `test_watching_without_passing_does_not_complete_and_percent_is_below_100` and `test_passing_without_watching_does_not_complete` from Task 6; confirm both ran in Step 1.
- [ ] **Step 3: Update `CLAUDE.md` and `docs/progress.md`.**
- [ ] **Step 4: Commit** `docs: course assessments backend`.
