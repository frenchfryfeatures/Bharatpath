# Course Assessments, Clients Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Commit steps apply only if the user has asked for commits; otherwise leave the tree uncommitted.

> **2026-12-22:** Task 5 (admin builder) is now built inside the course workspace described in [`2026-12-22-course-workspace.md`](2026-12-22-course-workspace.md) (Tasks 2 and 4 there); its pure editor state, tests and signatures below are used unchanged, only the mount point differs (the workspace's Content tab, not `courses-page.tsx`).

**Goal:** Staff build assessments and set marks in the admin console; learners take them on the web portal and in the mobile app; a lesson, module or course shows its assessment where it was anchored.

**Architecture:** Three clients over the backend API of Plan 1. The logic that must behave identically on both learner clients (building the answer payload, "is it answered", the cooldown label) is one small dependency-free file written twice and held equal by a test, the pattern already used for `describeLines`. Screens stay thin; the server grades and validates everything, so no client parses a number or decides a pass.

**Tech Stack:** Next.js (non-standard version, see constraints) + RTK Query + TypeScript for web and admin; Expo / React Native + TypeScript for mobile.

**Spec:** `docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md`. **Depends on Plan 1** (`2026-12-21-course-assessments-backend.md`): every route, field and error code below is defined there. Build Plan 1 Tasks 1-8 first.

## Global Constraints

- **`frontend/AGENTS.md`: this is not the Next.js you know.** Before writing any web code, read the relevant guide under `frontend/node_modules/next/dist/docs/` and heed deprecation notices. Follow how neighbouring files in the same folder do routing, data and client/server boundaries.
- Vocabulary: "marks", "assessment", "quiz". Never "points", "credit", "score" (the BharatPath score is a different thing; `scripts/check_vocabulary.py` scans the backend only, so hold this by hand in copy). A learner's result is a percentage and pass/fail, never shown beside or compared with the BharatPath score.
- The score is never drawn as a gauge or dial (design-system §1). A course percentage is a plain bar or number.
- A client never grades, never parses a NUMBER answer, never sees a correct answer before submit. It sends the raw string typed. The response models (Plan 1 Task 7) contain no answer field and the clients must not invent one.
- Question and option `key`s are stable ids the server stores in attempts. Editors generate them as `q<n>` / `o<n>` with `n` = highest existing suffix + 1, never reusing a deleted one, and never renumber on reorder.
- An assessment state is one of `LOCKED | AVAILABLE | COOLDOWN | PASSED`. A pending assessment never blocks a lesson; the UI never disables a video because an assessment is open.
- Error handling uses the response `code` (`assessment_locked`, `assessment_cooldown`, `assessment_attempt_not_open`, `assessment_answer_invalid`, `assessments_disabled`, `assessment_not_publishable`, `assessment_anchor_active`), never the title.
- Web checks: `cd frontend && npm run lint && npx tsc --noEmit && npm test`. Mobile checks: `cd mobile-app && npm run ci`. New web test files are added to the `"test"` script in `frontend/package.json`; mobile tests are picked up automatically from `mobile-app/tests/*.cjs`.
- Old installed mobile builds cannot take assessments. There is no app-version gate (spec, Rollout 3); the `courses.assessments` kill-switch stays off until the build below is in the stores. Nothing in this plan flips it.

## Review Focus

1. A double tap on Submit, or a retry after a flaky network: the button disables on the first tap, one request leaves, and a `409 assessment_attempt_not_open` reply is shown as "already submitted" and refreshes the state instead of an error. (Task 2, helper `submitGuard`)
2. A learner closes the app or tab mid-attempt and returns: Start returns the open attempt, the screen shows it with nothing lost server-side; a stale attempt id after a cooldown or reset shows the fresh state, not a crash. (Task 3, Task 4)
3. A NUMBER answer typed as `1,000`, `१०००` or `12.5 kg`: the field sends the raw string unmodified; a 422 `assessment_answer_invalid` with `reason: not_a_number` shows "Enter a number" under that question. (Task 2, Task 3)
4. Staff delete an option that was marked correct, or change a question's type, in the editor: the correct-answer selection is cleared and the question is shown as incomplete; it can never be saved as a question with a dangling correct key. (Task 5)
5. Staff in MANUAL marks mode add a question without marks, or leave a lesson weight empty: the form refuses to save and names the field; switching to AUTOMATIC keeps the typed marks hidden but intact, and switching back restores them. (Task 5)

---

### Task 1: Shared learner helper and types (web and mobile)

**Files:**
- Create: `frontend/features/student/courses/assessment-answers.ts`
- Create: `mobile-app/utils/assessmentAnswers.ts` (byte-identical to the web file)
- Create: `frontend/features/student/courses/assessment-answers.test.mjs`
- Create: `mobile-app/tests/assessment-answers.cjs`
- Modify: `frontend/package.json` (`"test"` script gets the new `.mjs`)

**Interfaces:**
- Produces (no imports; the same text in both files):
  ```ts
  export type AssessmentState = 'LOCKED' | 'AVAILABLE' | 'COOLDOWN' | 'PASSED';
  export type AnswerValue = string | string[];
  export type DraftAnswers = Record<string, AnswerValue>;
  export interface QuestionShape { key: string; type: 'SINGLE' | 'MULTI' | 'NUMBER' }
  export function isAnswered(q: QuestionShape, value: AnswerValue | undefined): boolean
  export function toggleChoice(q: QuestionShape, current: AnswerValue | undefined, optionKey: string): AnswerValue
  export function buildSubmission(questions: QuestionShape[], draft: DraftAnswers): DraftAnswers   // only answered questions; NUMBER raw
  export function unansweredKeys(questions: QuestionShape[], draft: DraftAnswers): string[]       // in question order
  export function cooldownLabel(availableAt: string, now: Date): string                           // "now" | "in 12m" | "in 3h 20m" | "in 2d 4h"
  export function stateLabel(state: AssessmentState): string                                      // "Locked" | "Ready" | "Try again later" | "Passed"
  ```

- [ ] **Step 1: Write the failing tests** (`assessment-answers.test.mjs` for web with `node:test`, `assessment-answers.cjs` for mobile in the `load()` + `vm` style of `tests/job-sort.cjs`; the same assertions in both):
  `isAnswered`: SINGLE `""` false, `"o1"` true; MULTI `[]` false, `["o1"]` true; NUMBER `"  "` false, `"0"` true (zero is an answer), `"1,000"` true; `undefined` false.
  `toggleChoice`: SINGLE replaces; MULTI adds then removes, order of selection preserved; NUMBER never used.
  `buildSubmission`: omits unanswered keys; passes `"1,000"` and `"१०००"` through byte-for-byte (no trim, no coercion); does not mutate the draft.
  `unansweredKeys` returns question order, not draft order.
  `cooldownLabel`: 0 or negative -> `"now"`; 45s -> `"in 1m"` (rounds up); 12m -> `"in 12m"`; 3h20m -> `"in 3h 20m"`; 28h -> `"in 1d 4h"`.
  `stateLabel` covers all four states.
  Mobile test only: `test_the_web_and_app_copies_are_the_same_file` reads both `.ts` files and `assert.equal(a, b)`.
- [ ] **Step 2: Run to verify failure:** web `cd frontend && node --experimental-strip-types --test features/student/courses/assessment-answers.test.mjs`; mobile `cd mobile-app && node tests/assessment-answers.cjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the six functions in the web file, then copy it byte for byte to the mobile path. No default exports, no imports.
- [ ] **Step 4: Run** both commands again plus `cd mobile-app && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(courses): shared assessment answer helpers`.

---

### Task 2: Web learner data layer

**Files:**
- Modify: `frontend/store/student/learning.api.ts`
- Modify: `frontend/store/student/index.ts` (export the new hooks and types if the file re-exports)
- Create: `frontend/features/student/courses/submit-guard.ts` and `submit-guard.test.mjs`
- Modify: `frontend/package.json` (`"test"`)

**Interfaces:**
- Consumes: Plan 1 Task 7 JSON.
- Produces in `learning.api.ts`:
  ```ts
  export type AssessmentSummary = { id: string; title: string; anchor_kind: 'LESSON'|'MODULE'|'COURSE'; lesson_id: string|null; required: boolean; state: AssessmentState; pass_percent: number; attempts_left: number; available_at: string|null; best_percent: number|null; question_count: number };
  export type AttemptQuestions = { attempt_id: string; number: number; questions: Array<{ key: string; type: 'SINGLE'|'MULTI'|'NUMBER'; prompt: string; options: Array<{ key: string; text: string }>; unit: string|null; marks: number }> };
  export type QuestionReview = { question_key: string; correct: boolean; correct_answer: AnswerValue; reason: string|null };
  export type AttemptResult = { percent: number; passed: boolean; attempts_left: number; available_at: string|null; course_completed: boolean; review: QuestionReview[]|null };
  ```
  `CourseDetail` gains `assessments_total`, `assessments_passed`, `course_assessments: AssessmentSummary[]`, and each module `assessments: AssessmentSummary[]`. Hooks: `useStartAssessmentAttemptMutation({courseId, assessmentId})`, `useSubmitAssessmentAttemptMutation({courseId, assessmentId, attemptId, answers})`, `useGetAssessmentQuery({courseId, assessmentId})`. Mutations invalidate the course detail tag.
  `submit-guard.ts`: `createSubmitGuard(): { run<T>(fn: () => Promise<T>): Promise<T | undefined>; busy(): boolean }` — a second `run` while one is in flight returns `undefined` without calling `fn`.

- [ ] **Step 1: Write the failing test** `submit-guard.test.mjs`: `test_a_second_call_while_busy_does_not_run` (fn counter is 1 after two overlapping `run`s; both resolve); `test_it_is_free_again_after_settling_and_after_a_throw`.
- [ ] **Step 2: Run:** `node --experimental-strip-types --test features/student/courses/submit-guard.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `submit-guard.ts` and the endpoints. Follow how `useUpdateLessonProgressMutation` is declared in the same file for tags and the `baseApi.injectEndpoints` shape.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit` and `npm run lint`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(student-web): assessment data layer`.

---

### Task 3: Web learner screens

**Files:**
- Create: `frontend/features/student/courses/assessment-panel.tsx` (list row + start button + state/cooldown), `assessment-runner.tsx` (the questions, submit), `assessment-result.tsx` (percent, pass/fail, review)
- Modify: `frontend/app/(portal)/student/courses/[courseId]/page.tsx`

**Interfaces:**
- Consumes: Task 1 helpers, Task 2 hooks.
- Produces: `<AssessmentPanel courseId assessment onChanged />` rendered (a) after the lesson it is anchored to (`assessment.lesson_id`), (b) at the end of its module, (c) after the last module for `course_assessments`. The page shows `percent_complete` as a plain bar and "N of M assessments passed" beside "lessons completed".

- [ ] **Step 1: Read** the Next.js guide named in the constraints, and read `[courseId]/page.tsx` fully before editing.
- [ ] **Step 2: Implement** the three components:
  - `AssessmentPanel`: LOCKED shows "Watch the lessons above to unlock" (names nothing else, never disables a video); AVAILABLE shows Start and "attempts left"; COOLDOWN shows `cooldownLabel(available_at, now)`; PASSED shows "Passed" with `best_percent`. A required assessment is labelled "Required"; an optional one "Optional".
  - `AssessmentRunner`: one question per card; SINGLE as radio group, MULTI as checkboxes with "Select all that apply", NUMBER as a text input (`inputMode="decimal"`, unit suffix) sending the raw string. Submit goes through `createSubmitGuard`; with unanswered questions it asks "N unanswered, submit anyway?". On `assessment_answer_invalid` it highlights the named question; on `assessment_attempt_not_open` it shows "Already submitted" and refetches; on `assessment_cooldown` / `assessment_locked` it refetches and returns to the panel.
  - `AssessmentResult`: percent, Passed / Not passed, attempts left or "try again {cooldownLabel}", and the review list only when `review` is non-null (correct answer, the learner's choice, the reason when present). No score or BharatPath-score text anywhere.
  - The page passes `onChanged` to refetch the course; when `course_completed` is true it shows the same completion message the lesson flow shows today.
- [ ] **Step 3: Verify:** `cd frontend && npm run lint && npx tsc --noEmit && npm test`. Expected: all pass.
- [ ] **Step 4: Check in a browser** against a local stack with the kill-switch enabled (insert `courses.assessments` version 2 `{"enabled": true}` in the local DB only): create a course with a lesson-anchored and a course-anchored assessment through the admin routes, buy it as a test candidate, and confirm LOCKED -> AVAILABLE after watching, a failed attempt, a pass, the review, the cooldown after three fails, and that videos stay playable while an assessment is pending. Report what was and was not exercised.
- [ ] **Step 5: Commit** `feat(student-web): take assessments on the course page`.

---

### Task 4: Mobile learner screens

**Files:**
- Modify: `mobile-app/types/course.ts`, `mobile-app/services/api/courses.ts`
- Create: `mobile-app/screens/courses/AssessmentScreen.tsx` (or a modal beside `LessonPlayerModal.tsx`, following whichever the module already uses for a full-screen task), `mobile-app/components/courses/AssessmentCard.tsx`
- Modify: `mobile-app/screens/courses/CourseDetailScreen.tsx`
- Create: `mobile-app/tests/assessment-api.cjs`

**Interfaces:**
- Consumes: Task 1 helper (`utils/assessmentAnswers.ts`), Plan 1 Task 7 JSON.
- Produces in `types/course.ts`: the same type names as Task 2 plus `CourseSummary.assessments_total / assessments_passed`, `CourseModule.assessments`, `CourseDetail.course_assessments`. In `services/api/courses.ts`: `startAssessmentAttempt(courseId, assessmentId): Promise<AttemptQuestions>`, `submitAssessmentAttempt(courseId, assessmentId, attemptId, answers): Promise<AttemptResult>`, `getAssessment(courseId, assessmentId)`, and `assessmentErrorCode(error: unknown): string | null` (reads `code` from the problem body).

- [ ] **Step 1: Write the failing test** `tests/assessment-api.cjs` in the `load()` style: `assessmentErrorCode` returns `assessment_cooldown` from a problem body, `null` for a network error and for a body with no code; the request path builders produce `/candidate/courses/{id}/assessments/{aid}/attempts` and `.../submit`; `submitAssessmentAttempt` sends `{answers}` unmodified.
- [ ] **Step 2: Run:** `cd mobile-app && node tests/assessment-api.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement** types, API functions and screens. `AssessmentCard` renders the state with `stateLabel`, `cooldownLabel` and a Start button, below its lesson row / module / course end, and never disables the lesson player. `AssessmentScreen` mirrors the web runner (radio, checkbox, numeric `keyboardType="decimal-pad"`), double-tap protection via a local in-flight ref, the "unanswered, submit anyway?" confirm through `AppAlert`, and the result view with the review when present. Add `AppAlert` completion text when `course_completed`.
- [ ] **Step 4: Run** `cd mobile-app && npm run ci`. Expected: typecheck, lint and all test files pass.
- [ ] **Step 5: Check on a device or the simulator** if one is available (kill-switch on locally, as in Task 3 Step 4); otherwise say plainly that the screens were type-checked and linted but not run.
- [ ] **Step 6: Commit** `feat(mobile): take assessments in the course screen`.

---

### Task 5: Admin console builder

**Files:**
- Modify: `frontend/store/api/admin-api.ts` (types, endpoints, hooks)
- Create: `frontend/features/admin/courses/assessment-form.ts` + `assessment-form.test.mjs` (pure editor state)
- Create: `frontend/features/admin/courses/assessment-editor.tsx` (list + editor drawer), `question-editor.tsx`, `marks-panel.tsx`
- Modify: `frontend/features/admin/courses/courses-page.tsx` (mount points only), `frontend/features/admin/courses/index.ts`
- Modify: `frontend/package.json` (`"test"`)

**Interfaces:**
- Consumes: Plan 1 Task 8 routes.
- Produces in `admin-api.ts`: `AdminAssessmentSummary`, `AdminAssessmentView` (summary + `definition: AssessmentDefinition`), `AdminCourse` gains `marks_mode: 'AUTOMATIC'|'MANUAL'` and `assessments`, `AdminCourseLesson` gains `weight: number | null`; hooks `useCreateAdminCourseAssessmentMutation`, `useGetAdminCourseAssessmentQuery`, `useUpdateAdminCourseAssessmentMutation`, `usePublishAdminCourseAssessmentMutation`, `useResetAdminAssessmentAttemptsMutation`, `usePreviewAdminAssessmentMutation`, `useSetAdminCourseMarksMutation`.
  `assessment-form.ts` (pure):
  ```ts
  export type EditorQuestion = { key: string; type: 'SINGLE'|'MULTI'|'NUMBER'; prompt: string; marks: number|null; reason: string; options: Array<{ key: string; text: string }>; correct: string[]; value: string; tolerance: string; toleranceKind: 'ABSOLUTE'|'PERCENT'; unit: string };
  export function nextKey(existing: string[], prefix: 'q'|'o'): string
  export function addQuestion(questions: EditorQuestion[], type: EditorQuestion['type']): EditorQuestion[]
  export function removeOption(q: EditorQuestion, optionKey: string): EditorQuestion       // clears a dangling correct key
  export function changeType(q: EditorQuestion, type: EditorQuestion['type']): EditorQuestion  // resets correct and numeric fields
  export function setCorrect(q: EditorQuestion, optionKey: string, on: boolean): EditorQuestion  // SINGLE keeps exactly one
  export function moveQuestion(questions: EditorQuestion[], from: number, to: number): EditorQuestion[]  // never renames keys
  export function issues(questions: EditorQuestion[], mode: 'AUTOMATIC'|'MANUAL'): string[]  // same codes as Plan 1 publish_issues
  export function shares(weights: number[]): number[]                    // each weight as a percentage of the sum, one decimal; [] and all-zero give zeros
  export function averageWeight(weights: number[]): number               // rounded, at least 1; the starting weight of a new item
  export function toDefinition(mode, questions): AssessmentDefinition   // wire format; value/tolerance stay strings
  export function fromDefinition(defn): { mode; questions: EditorQuestion[] }
  ```

- [ ] **Step 1: Write the failing tests** in `assessment-form.test.mjs`: `test_keys_are_never_reused_after_a_delete` (`q1,q2,q3`, remove `q2`, add -> `q4`); `test_removing_the_correct_option_clears_it_and_flags_the_question`; `test_changing_type_clears_correct_and_numeric_fields`; `test_single_keeps_exactly_one_correct`; `test_reordering_keeps_keys`; `test_manual_mode_flags_a_question_without_marks`; `test_automatic_mode_ignores_marks_but_keeps_them` (switching `issues` mode back and forth leaves `marks` untouched); `test_shares_are_relative_and_add_up_to_100` (`[1,3]` -> `[25.0, 75.0]`; `[]` -> `[]`); `test_a_new_item_starts_at_the_average_weight` (`[2,4]` -> 3; `[]` -> 1); `test_toDefinition_and_fromDefinition_round_trip`; `test_a_number_keeps_its_text` (`"12.50"` stays `"12.50"`); the `issues` codes equal Plan 1's list (`no_questions`, `question_needs_two_options`, `no_correct_answer`, `single_needs_exactly_one_correct`, `manual_marks_missing`, `marks_out_of_range`, `number_tolerance_negative`, `duplicate_option_key`).
- [ ] **Step 2: Run:** `cd frontend && node --experimental-strip-types --test features/admin/courses/assessment-form.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `assessment-form.ts`, then the endpoints and components:
  - `marks-panel.tsx`: the AUTOMATIC / MANUAL switch (copy: "Automatic gives every question and every item equal marks. Manual lets you set them.") with the weights table (lessons and assessments of the course) shown only in MANUAL, each row showing the share it gives as a live percentage (`weight / sum of weights`, one decimal) and a newly added item starting at the current average weight; saves through `useSetAdminCourseMarksMutation`; shows the 409 / 422 problem message.
  - `assessment-editor.tsx`: lists a course's assessments under its modules with anchor, status, question count; "Add assessment" asks for the anchor (a lesson, a module, or the whole course) and title; the drawer edits title, required, pass percent, attempts, cooldown hours, review policy, and the questions with `question-editor.tsx` (type picker; options with a correct tick; NUMBER with value, tolerance, kind, unit; marks field in MANUAL only; an optional "Reason shown after submit" text per question). A Preview runs `usePreviewAdminAssessmentMutation`. Publish uses `courses.publish`; `assessments_disabled` shows "Assessments are switched off for learners" and `assessment_not_publishable` lists `params.issues` in words.
  - A "Reset attempts" action takes a learner id from the analytics page (Plan 3), not a free-typed id here.
  - `courses-page.tsx`: mount `<MarksPanel/>` and `<AssessmentEditor/>` per course, no logic.
  - Hide write controls for a role holding only `courses.view`, following how the page already gates `courses.manage`.
- [ ] **Step 4: Run** the test, then `npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 5: Check in the browser** as a SUPER_ADMIN: build a three-question assessment (one of each type), save, reopen, preview, publish with the switch off (message) and on, switch to MANUAL and back. Report what was exercised.
- [ ] **Step 6: Commit** `feat(admin-web): assessment builder and marks setting`.

---

### Task 6: Docs

**Files:**
- Modify: `docs/progress.md` (the clients built, what was and was not run)
- Modify: `CLAUDE.md` (two bullets under the Course assessments section Plan 1 Task 10 added: the helper duplication and its parity test; the kill-switch must stay off until the mobile build is released)

- [ ] **Step 1: Run** `cd frontend && npm run lint && npx tsc --noEmit && npm test` and `cd mobile-app && npm run ci`. Expected: all exit 0.
- [ ] **Step 2: Update the two docs.** State plainly which screens were run in a browser or on a device.
- [ ] **Step 3: Commit** `docs: course assessment clients`.
