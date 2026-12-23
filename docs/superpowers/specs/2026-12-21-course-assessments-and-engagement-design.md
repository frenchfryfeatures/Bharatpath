# Course assessments, course analytics and course nudges

Design, 2026-12-21. Status: **approved 2026-12-21.** Nothing is built; the
implementation plan comes next and the user says when to start.

## Intent

A course is complete today when every published lesson is watched
(`courses/domain.py`, client decision 2026-09-29: "there is no assessment").
The user now wants a candidate to **watch the videos, then prove it** with
assessments that staff author in the console, placed after any lesson, any
module or the whole course. The course is complete only when the videos are
watched **and** the required assessments are passed. A completion moves the
candidate's score by up to 30, so grading is a scoring-adjacent rule and is
treated as one.

Staff also get real insight into every course: who bought it, how far each
person is, how long they have been silent. That drives weekly in-app and push
nudges to people who stalled in a course, who opened one and never bought, or
who started a checkout and never paid.

## Goals

1. Staff add assessments anchored to a **lesson, a module or the course**,
   with objective questions and the correct answer (and an optional reason)
   stored on the server.
2. **Completion = every published lesson watched + every required, published
   assessment passed.** A course with no assessments behaves exactly as today.
3. A **marks toggle, AUTOMATIC or MANUAL**, at two levels (see Marks).
   AUTOMATIC is always equal shares.
4. Per-course and per-student analytics for staff, including inactivity.
5. A funnel for courses that were opened or checked out but not bought, and
   weekly in-app plus push nudges, for a few weeks, for three audiences.
6. A college sees the courses a consenting student has **completed**, and no
   assessment detail.

## Non-goals

- **Short-answer / key-term questions.** Left out of v1 on the user's call
  (objective answers instead). The question-type registry is built so the
  type can be added later without a schema change (Question types).
- AI grading of any answer. A pass can trigger +30; grading must be exact and
  replayable.
- Translating assessment content (staff write each question in one language).
- Email nudges (in-app and push only), time limits, question pools or random
  subsets, partial credit, certificates.
- Letting a non-subscriber open the course catalogue (see Constraints).
- Re-opening a completed course. A completion is a latch.

## Anti-goals (a failure even if every test passes)

- A course completion, and so +30, for a course whose required assessments
  were not passed, by **any** path.
- A correct answer reaching a learner response before the review policy
  allows it.
- A percentage that reads 100 while the course is not complete, in **any**
  screen (learner, admin drill-down, college).
- A paying candidate locked out of finishing for good.
- A nudge sent twice, at night, after opt-out, after the person bought or
  finished, or to someone who can no longer open the course.
- Staff reading candidate contact through the new analytics without an audit
  row, or with the contact unmasked.

## Constraints (found in the code)

- **`courses` never imports `scoring`** (contract `addons-never-import-scoring`).
  A completion reaches scoring only through `record_completion` and the
  `courses.completion_recorded` event. Assessment code lives **inside
  `courses`** (and analytics inside `admin`, nudges inside `notifications` +
  `app/tasks`); no new top-level module, because several import-linter
  contracts name modules explicitly.
- **The completion rule is versioned** (`COMPLETION_RULE_VERSION`, stored on
  every `course_completions` row). It is bumped; existing rows stay frozen
  under `lessons-watched-1-2026-09-29`.
- **Lessons and modules hang off the course code, not a version row**, so
  everything new that belongs to a course is keyed by `course_code`.
- **Every candidate course route sits behind an active subscription** (402
  otherwise). "Opened a course" and every nudge therefore concern subscribers
  only. A nudge to someone who cannot open the course would mislead.
- **Installed mobile builds** keep calling today's endpoints. They cannot take
  an assessment.
- **Push is an in-app row.** `notifications.push_pending` turns an IN_APP
  message into an Expo push for opted-in devices. Push copy is generic by
  design (no detail on a lock screen).
- **Beat is a singleton clock; sweeps are idempotent** and a misspelt task name
  fails silently (`tests/unit/test_beat_schedule.py`).
- **Config is rows**, strict readers, seeded by `scripts/seed_config.py` from
  the code default (never retyped).
- **A new table goes in both** the baseline's `_create_from_metadata` lists and
  an incremental migration that creates it only when missing (next revision
  after `0045`). `privacy/domain.py` must give every new table a disposition,
  and `erase_candidate` is replaced whole in the same migration
  (`test_erasure_plan.py` reads the live database).
- **R11, the score is never explained.** No learner schema says what a course
  or assessment is worth to the score. Question points are called **marks**.
  `check_vocabulary.py` forbids financial framing; keep clear of it.
- Frontend work starts by reading the Next.js docs under
  `frontend/node_modules/next/dist/docs` (`frontend/AGENTS.md`).

## Approaches considered

- **A. First-class assessments inside `courses` (chosen).** Anchored
  assessments, immutable versioned definitions, insert-only attempts. More
  tables, but replayable and analysable.
- **B. An assessment as a new kind of lesson.** Reuses ordering and progress,
  but a lesson requires a duration and a video, progress is "seconds
  watched", and "after a module" or "after the course" has nowhere to sit.
- **C. Reuse `questionnaire`.** It has no correct answers, is worth zero by
  design, and is not tied to a course.

## Design

### 1. Data model

New, all keyed by `course_code` or an id below it:

- `course_settings(course_code PK, marks_mode)`: AUTOMATIC | MANUAL for the
  course's progress shares.
- `course_lessons.weight` (nullable, 1-100): used only in MANUAL.
- `course_assessments`: course_code, `anchor_kind` LESSON | MODULE | COURSE,
  `lesson_id` / `module_id` (CHECK that exactly the matching one is set),
  title, sort_order, `required` (default true), `pass_percent` (default 70),
  `max_attempts` (default 3), `cooldown_hours` (default 24), `review_policy`,
  `weight` (MANUAL only), `status` DRAFT | PUBLISHED, `active`. Switched off,
  never deleted. Optional (`required = false`) assessments are shown and
  graded but count for nothing.
- `course_assessment_versions`: assessment_id, version, `definition` JSONB
  (below), insert-only, unique `(assessment_id, version)`. A published
  assessment's questions are never edited in place: an edit is a new version.
- `course_assessment_attempts`: user_id, assessment_id, version_id, number,
  started_at, submitted_at, marks_awarded, marks_total, percent, `passed`,
  `rule_version`. Insert plus one submit transition, held by a guard trigger
  in the style of `guard_course_purchase` (no editing a submitted attempt,
  `passed` cannot be written except by the submit, no attempt on an
  unpublished or locked assessment).
- `course_assessment_answers`: attempt_id, question_key, answer JSONB,
  marks_awarded, correct. Insert-only.
- `course_views` and `course_nudges` (section 6).

Not under RLS (candidate-owned, like `course_lesson_progress`): every reader
takes `user_id` and a test asserts it.

**Definition document** (validated by a Pydantic discriminated union, as
`jobs.details` is): `marks_mode`, then questions, each with a server-issued
stable `key`, `type`, `prompt`, `marks`, `reason` (optional), and the type's
own fields. Stable keys let per-question analytics survive a new version in
which that question did not change.

### 2. Question types (v1: objective only)

| Type | Staff enter | Correct when |
|---|---|---|
| SINGLE (radio; true/false is a two-option SINGLE) | options, exactly one correct | the chosen option is the correct one |
| MULTI (checkbox) | options, one or more correct | the chosen set equals the correct set |
| NUMBER | value, tolerance (absolute or percent), optional unit label | within tolerance |

All-or-nothing per question. Money-style precision rules apply: numbers are
`Decimal`, never float; a learner's input is trimmed, grouping commas removed,
and anything that is not a number is a 422, not a wrong answer.

Each type is registered once with three functions: `validate_definition`,
`grade`, and `learner_view` (the projection with no answer in it). A later
SHORT_TEXT type (key-term groups with an all-of / at-least-N rule, Unicode-
normalised so Indic scripts match) is one more registration.

### 3. Marks (the toggle)

Same two modes at two levels:

- **Within an assessment:** AUTOMATIC gives every question one equal mark;
  MANUAL lets staff set each question's marks (integer 1-100). Passing is
  `marks_awarded * 100 >= pass_percent * marks_total`, integers only.
- **Across the course:** how each lesson and each required assessment counts
  toward the displayed progress. AUTOMATIC: every item an equal share.
  MANUAL: staff set a relative integer weight per item; the console shows the
  resulting percentages live and a new item starts at the current average.
  Weights are relative, so they need not total 100 and adding an item to a
  live course never breaks a total. Switching back to AUTOMATIC keeps the
  entered weights.

**Weights shape the percentage and the analytics only. They never decide
completion**, which is always "every required item done". Because every
weight is at least 1 and the percentage rounds down, **100 means complete and
only complete**; a test holds that.

### 4. Learner rules

- **Unlock:** an assessment opens when every lesson in its scope is watched
  (its lesson / all lessons of its module / all lessons of the course). **A
  pending assessment never blocks later videos or other assessments.**
- **Attempts:** at most one open attempt per assessment; start returns the
  open one (the recovery path). An attempt counts toward the limit only when
  **submitted**, so closing the app costs nothing. After `max_attempts` failed
  attempts the next opens after `cooldown_hours`, then a fresh round. Staff
  can reset attempts. **Nobody is locked out for good.**
- **A pass is a latch.** Passing version 1 is not undone by version 2; a
  learner who has not passed takes the current published version; an attempt
  begun on version 1 is graded on version 1.
- **Review** (`review_policy`): NEVER, AFTER_PASS_OR_EXHAUSTED (default), or
  AFTER_EVERY_ATTEMPT. Percent and pass/fail always show. Per-question
  verdicts, the correct answers and the reasons show only when the policy
  allows, and never before a submit. Staff may leave any reason blank.
- **Adding an assessment to a live course** applies to everyone who has not
  completed it; completed courses stay completed, and a learner's percentage
  may fall. Changing weights or the mode does the same.

### 5. Completion

`CourseProgress` gains assessment counts. `evaluate_completion`: complete
only if there is at least one lesson, all published lessons are watched and
all required published assessments are passed. `COMPLETION_RULE_VERSION`
becomes `lessons-and-assessments-1-2026-12-21`.

Two triggers, one function: `record_progress` (a lesson became watched) and
`submit_attempt` (a pass) both call a shared `_complete_if_done`, which runs
`record_completion` as SYSTEM exactly as today (idempotent, audited,
outbox event to scoring). No new route writes a completion.

**One percentage function** (`domain.progress_percent(items, mode)`) is used by
the course list, the course detail, the progress response, `status_for`
(admin drill-down), the analytics strip and the college view. Anything else
re-deriving it is the anti-goal above.

`set_published` refuses an assessment with no questions, a question with no
correct answer, fewer than two options, a MANUAL assessment with a question
missing marks, or an anchor that is no longer active. Switching off a lesson
or module that a published assessment is anchored to is refused (409) until the
assessment is moved or switched off.

### 6. Funnel and nudges

**Funnel.**
- `course_views(user_id, course_code PK, first_viewed_at, last_viewed_at)`,
  written by `course_detail` for a course the candidate does not own, at most
  once an hour per pair, so installed apps need no release. **Never a count of
  opens.** ERASE disposition.
- Checkout stage from `payments` (purpose COURSE, item = the course): started
  = a row exists; abandoned = FAILED, or PENDING older than the checkout reuse
  window (`payments_checkout_reuse_minutes`), with no purchase. There is no
  EXPIRED status.
- Funnel per course and window: viewed, checkout started, bought, with the
  people at each stage (masked, audited, section 8).

**Three nudges** (all NUDGE category, so `nudges_enabled` governs them; the
existing push queue decides push by device and `push_enabled`):

| Kind | Who | First after |
|---|---|---|
| COURSE_CONTINUE | bought, not complete, no activity (progress, attempt, else purchase) | 7 days |
| COURSE_FINISH_CHECKOUT | abandoned course payment, no purchase | 1 day |
| COURSE_VIEWED | viewed, never started a checkout, no purchase | 2 days |

Rules: weekly (at least 7 days between nudges for one person, course and
kind); at most **4 per episode** (an episode starts at the activity, view or
checkout the nudge answers, so real activity restarts the count); stops on
purchase or completion; FINISH_CHECKOUT beats VIEWED for the same course;
**one course nudge per person per day across all courses**; only to someone who
currently has course access; IST sending hours.

`course_nudges(user_id, course_code, kind, anchor_at, sequence)` is unique,
claimed **before** the message is written, so two sweeps send one nudge
(copying `profile_nudges`). The in-app row's dedupe key names the same tuple.

Numbers live in config key **`notifications.course_nudges`** (strict, with
floors and ceilings like `notifications.nudges`), seeded by `seed_config.py`;
the analytics "stalled" threshold reads the same `inactive_after_days`, so a
person the dashboard calls stalled is a person who gets nudged. The defaults
are ours, not the client's: they carry a placeholder flag a test asserts, and
a row goes in CLAUDE.md's placeholder table.

Plumbing: three in-app templates (English default plus keys in the six
priority locales, still flagged `needs_native_speaker_pass`); push copy per
template (generic, no course title); a `COURSE` destination kind carrying the
course id; one Beat entry (hourly, the task enforces the window) with its
module in `routing.TASK_MODULES` and a case in `test_beat_schedule.py`.
A nudge has no source event, so the course id cannot ride on one: the
`notifications` row gains a nullable `target_id` that `destination_for` reads.
Checked: an installed mobile build drops a destination kind it does not know
(`parseDestination` returns null) and falls back to the inbox, so an old build
opens the inbox instead of the course.

### 7. Colleges

Today the college's student view lists each purchased course with title,
purchase date, lessons total and watched, a percentage, and `completed_at`,
from the SECURITY DEFINER function `college_student_courses` (migration 0005)
and a lessons-only percentage in `college/service.py`. Under the new rule a
student with every video watched and an assessment pending would show 100%
with no completion.

Requirement: the college sees **which courses the student has completed**
(title, completion date) and the same single progress percentage a learner
sees. **No assessment field, count or score**: the response field list does
not grow, so the INDIVIDUAL consent words and version do not change. The
function is replaced by a new revision that keeps its inner join on live
consent and takes no tenant id (invariant 9); `lessons_total` and
`lessons_completed` stay lessons-only. The percentage there must come from
the one shared function, or from a SQL mirror a test holds equal to it
(the `meets_experience` precedent).

### 8. Staff: authoring and analytics

**Authoring** (existing console courses page): course-level marks toggle and
weights; add an assessment at a lesson, module or the course; add questions by
type; mark the answer and an optional reason; assessment-level toggle and
marks; pass mark, attempts, cooldown, review policy; preview as a learner
(grades in memory, writes nothing); publish. Routes under
`/admin/courses/{code}/assessments` and `/admin/course-assessments/{id}`.
`courses.manage` writes (including **reset a learner's attempts**, which opens
a fresh round and is audited with the learner and assessment named),
`courses.publish` publishes, and **only
`courses.manage` can read a definition that contains answers**; `courses.view`
sees titles, anchors and pass rates. Every write is audited through
`admin.service` like the existing course edits.

**Analytics** (in `admin/analytics_*`, `courses.view`):
- *Per course:* enrolled, and not started / in progress / stalled / inactive /
  completed; average progress; days to complete; drop-off at each lesson and
  assessment in order; per assessment pass rate, attempts to pass, average
  marks; per question percent correct (finds a bad question or a lesson that
  is not landing); the funnel above. The existing `course_strip` stays and
  gains assessment counts.
- *Per student:* purchase date, percentage, lessons watched, assessments
  passed / failed, attempts, last activity, days inactive, status, last nudge.
  Sort and `q` through `app/core/listing.py`; the cursor carries its sort; each
  router `Literal` equals its repository sort table (`test_admin_list_sorts`).
- Inactivity needs no new tracking: it is the latest of
  `course_lesson_progress.updated_at`, an attempt's submit time and the
  purchase time.
- **Student rows are candidate data**: read through `admin.service._reveal`
  (audit row first, read-only session); contact masked unless the role holds
  `candidate_contact.view`; part-of-contact search only for those roles; the
  audit row says a list was searched, never what for.

### 9. Rollout

1. Assessment engine (tables, grading, completion rule), dark.
2. Staff authoring (API, console).
3. Learner screens, web and mobile. (No app-version gate exists: nothing sends
   an app version and nothing checks a minimum. Building one is out of scope,
   so the kill-switch below and the store release are the only guard.)
4. Analytics.
5. Funnel and nudges (independent of 2 and 3; needs 1 for "progress").

**Assessments must not be published on a course that has buyers until the
mobile build with the learner screens is in the stores**, or those buyers can
never complete it. A config row `courses.assessments` (`{"enabled": false}`
until the build ships) makes `set_published` refuse an assessment, and so
holds the line in code. `seed_config.py` writes version 1 as disabled; once
the build is out, **enabling it is inserting version 2** (`{"enabled": true}`),
never an edit. Existing tests that complete a course by watching
lessons must stay green untouched: that is the check that no-assessment
courses are unchanged.

## Tests that must exist

- Learner assessment schemas carry no answer, key-term, `correct` or `reason`
  field (a schema walk, as `MaskedCandidate`'s field list is held).
- Completion is never recorded with a required published assessment unpassed,
  through either trigger; `progress_percent == 100` iff the course is complete.
- Attempts and answers cannot be edited (guard trigger); `passed` is only set
  by the submit.
- Grading, per type and mode, as pure unit tests with boundary marks.
- A new version leaves an old pass standing; an open attempt grades on its own
  version; the cooldown opens a new round; a reset opens one.
- A lesson with a published anchored assessment cannot be switched off.
- College view: no assessment field; percentage equals the learner's.
- Nudges: one claim per tuple under two sweeps; nothing after opt-out,
  purchase, completion or lapsed access; one per person per day; restart on
  activity; the beat schedule and routing tests; the config seed test; the
  six-locale key parity test.
- Every analytics list: masked contact, audit row, listing sorts, no text in
  audit metadata.
- Erasure: attempts, answers, views and nudges are in `privacy/domain.py`
  and `erase_candidate`; the export carries attempt results.
- After adding routes: `python scripts/check_api_guide.py --write`.

## Left to the builder

Table and column names beyond those above; the cut-off between "stalled" (the
config's `inactive_after_days`, default 7) and "inactive" (default 30 days,
not nudged differently); the exact push wording; the
Pydantic shape of the definition; how the console's builder is laid out; the
paging of the nudge sweep (follow `daily_reminder_page`).

## Calls made without being asked (check these)

- The marks toggle applies at **both** levels (question marks and course
  progress shares). Strike the question-level one if you only meant progress.
- A pending assessment unlocks on its own scope's videos and blocks nothing.
- Failure rule: pass mark 70, three attempts, 24h cooldown, never a permanent
  lock; defaults are staff-editable per assessment.
- Review default: after a pass or when attempts run out.
- Content is single-language; colleges see no assessment detail; no email.
- Analytics reuse `courses.view` and add no new permission.
- A kill-switch config row guards the first publish, for old app builds.
- A person can get a course nudge in the morning and the streak reminder in
  the evening. Stacking them further was not designed away.
