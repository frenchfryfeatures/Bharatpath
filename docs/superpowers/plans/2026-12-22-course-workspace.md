# Admin course grid, course workspace and Analytics tab: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) or superpowers:subagent-driven-development. Commit steps apply only if the user has asked for commits; otherwise leave the tree uncommitted.

**Why this plan exists (2026-12-22).** The user asked that `/admin/courses` open as a **grid of every course**; that clicking a course opens **one screen where the course, its modules, lessons and assessments are built**; and that **each course has its own Analytics tab** with the details. This **supersedes the placement** in two earlier plans, nothing else in them:

- Plan 2 Task 5 (`2026-12-21-course-assessments-clients.md`) mounted the assessment builder and marks panel inside the single-course page. They now live in the workspace's **Content** tab. Its pure editor state (`assessment-form.ts`), its tests and its question editor are unchanged and used as written.
- Plan 3 Task 4 (`2026-12-21-course-analytics.md`) put the console page at `/admin/courses/analytics/[code]`. It is now the workspace's **Analytics** tab. Plan 3 Tasks 1-3 (the learner status rule, the queries, the three routes) are built exactly as written, first.
- The learner screens (Plan 2 Tasks 1-4) are not touched here.

**Goal:** `/admin/courses` is a grid; `/admin/courses/<code>` is a workspace with two tabs, **Content** (modules, lessons, assessments, marks, publish) and **Analytics** (who enrolled, where each learner stands, how long inactive, how every lesson, assessment and question performs).

**Architecture:** The console already has the pieces: `useAdminHeader`, `AdminTabs` + `useTabParam` (the open tab lives in `?tab=`), `AdminCard`, `AdminToolbar`, `DataTable`, `BackLink`, `useMayAct`. A dynamic route reads its code with `useParams` (as `admin/users/[userId]/page.tsx` does). The 640-line `courses-page.tsx` is split so the grid and the workspace share its editors instead of copying them. Data: `GET /admin/courses` already returns each course with `marks_mode`, modules, lessons (with `weight`) and assessment **summaries** (no answers); the workspace picks its course from that list by code. Analytics come from Plan 3's three routes. The percentage is never computed in the browser.

**Tech Stack:** Next.js 16.3.4 (non-standard: `frontend/AGENTS.md`), React 19, RTK Query, Tailwind, TypeScript; backend FastAPI for Plan 3's routes.

**Spec:** `docs/superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md`. **Depends on** Plan 1 (built, uncommitted in this tree).

## Global Constraints

- Read the relevant guide under `frontend/node_modules/next/dist/docs/` before web code (done for layouts/pages and dynamic routes: a folder in brackets is a dynamic segment; read it in a client page with `useParams`, as the neighbouring `users/[userId]` page does).
- Vocabulary: "marks", "assessment". Never "points" or "credit"; never beside or compared with the BharatPath score. A course percentage is a plain bar or a number, never a gauge or dial (design-system §1).
- A client never grades, never parses a NUMBER answer, shows no answer to anyone who cannot manage courses. Summaries (what the course list returns) carry no definition; the editor loads one assessment's full view (`GET /admin/course-assessments/{id}`, `courses.manage`) only when it is opened.
- Staff see **results, not answers** in analytics (Plan 3's rule): per-attempt percent and pass/fail, per-question `correct_rate`, never a learner's chosen answers.
- Write controls follow `useMayAct`: `courses.manage` (build, edit, preview, reset), `courses.publish` (publish a course or an assessment). A role holding only `courses.view` sees the grid, the workspace and the analytics, and no button that writes. The server still checks every call.
- Question and option keys: `q<n>` / `o<n>`, `n` = highest existing suffix + 1, never reused, never renumbered on reorder.
- Errors by response `code`, never the title: `assessments_disabled`, `assessment_not_publishable` (`params.issues`), `assessment_anchor_active`, `course_not_found`, `learner_not_found`, `invalid_cursor`.
- Web checks: `cd frontend && npm run lint && npx tsc --noEmit && npm test`; new `.mjs` tests are added to the `"test"` script in `frontend/package.json`. Backend checks as Plan 3.
- The `courses.assessments` kill-switch stays off; nothing here flips it. The editor says so when a publish answers `assessments_disabled`.

## Routes and layout

| Route | Shows |
|---|---|
| `/admin/courses` | The existing `CoursesStrip` (range totals), then a **grid of course cards** and a **New course** button. Card: title, Published/Draft pill, code, version, price, modules, lessons, videos ready, assessments, total length. The whole card is the link. |
| `/admin/courses/<code>` | `BackLink` "Back to Courses"; header card (title, pill, code, version, price, Publish/Unpublish, metrics); `AdminTabs` **Content \| Analytics** (`?tab=`). |
| `/admin/courses/analytics` | Unchanged: the console-wide Analytics page. (A static segment wins over `[code]`; no course code collides, codes are `COURSE_...`.) |

**Content tab**, top to bottom: marks panel (Automatic / Manual, the weights table in Manual); modules in order with their lessons (drag order as today); under a **lesson** row its anchored assessments; at the foot of a **module** its module-anchored assessments; a closing **Final assessment** section for course-anchored ones. Buttons: module header `+ Lesson`, `+ Assessment`; lesson row `+ Assessment`; the final section `+ Final assessment`; page level `Add module`. An assessment row shows title, Required/Optional, Draft/Published, question count, pass mark; clicking opens the editor drawer. An empty course says what to do first.

**Analytics tab**, top to bottom: totals strip (enrolled, not started, in progress, stalled, inactive, completed, average percent, average days to complete); lesson funnel (started / completed per lesson); assessments table (attempted, passed, attempts, average best percent, average attempts to pass) expanding to per-question correct rate; learners table (status filter chips, search, sort, Load more) whose row opens a drawer with that learner's lessons and attempts and, for `courses.manage`, a **Reset attempts** button per assessment. Inactivity is plain text ("Inactive 12 days"), muted for Stalled and Inactive; no chart is required.

## Review Focus

1. A course code in the address that does not exist, or a list that is still loading: a clear "course not found" with a way back, never a blank page or a crash; the code is URL-encoded in every API path. (Task 3)
2. The open tab is in `?tab=`: reload and Back land on the same tab; an unknown value falls back to Content. (Task 3, Task 5)
3. A staff role holding only `courses.view`: grid, workspace and analytics all render; no write control appears; assessment rows open nothing that needs `courses.manage` (the editor's GET would be refused), so rows are plain for that role. (Task 4)
4. Staff delete an option marked correct, or change a question's type: the correct selection is cleared and the question reads as incomplete; it cannot be saved with a dangling key. In Manual marks a question or lesson without marks is refused by name; switching to Automatic keeps typed marks. (Task 2, Task 4)
5. A course nobody has bought, or one with no lessons: the Analytics tab shows zeros and "No one has bought this course yet", never `NaN`, `null` or an empty frame; a learner who never opened it shows "Never opened, bought N days ago". (Task 5)

---

### Task 1: Backend analytics (Plan 3 Tasks 1-3, unchanged)

Build **exactly** Tasks 1, 2 and 3 of `2026-12-21-course-analytics.md` (learner status rule in `courses/domain.py`; `course_analytics_repository.py`; schemas, service and the three routes `GET /admin/courses/{code}/analytics`, `/learners`, `/learners/{user_id}` under `courses.view`; `ROUTE_PERMISSION` entries; guide 13). Their tests, review focus and constraints apply as written. Skip only that plan's courses-strip assessment counts (a nice-to-have, ledgered as deferred).

- [ ] Steps: as in that plan. `task-done` runs `pytest tests/unit/test_course_learner_status.py tests/integration/test_course_analytics_repository.py tests/integration/test_course_analytics_routes.py tests/invariants/test_admin_console.py tests/unit/test_admin_list_sorts.py`.

---

### Task 2: Web data layer and pure helpers

**Files:**
- Modify: `frontend/store/api/admin-api.ts` (types, endpoints, hooks)
- Create: `frontend/features/admin/courses/assessment-form.ts` + `assessment-form.test.mjs` (Plan 2 Task 5's pure editor state, signatures and tests exactly as written there)
- Create: `frontend/features/admin/courses/course-learners.ts` + `course-learners.test.mjs` (Plan 3 Task 4's helper: `statusLabel`, `inactivityText`, `learnersCsv`, exactly as written there)
- Create: `frontend/features/admin/courses/course-card.ts` + `course-card.test.mjs`
- Modify: `frontend/package.json` (`"test"` gets the three `.mjs`)

**Interfaces:**
- Produces in `admin-api.ts`: `AdminAssessmentSummary`, `AdminAssessmentView`, `AssessmentDefinition` (the wire format of Plan 1's `AssessmentDefinition`); `AdminCourse` gains `marks_mode`, `assessments: AdminAssessmentSummary[]`; `AdminCourseLesson` gains `weight: number | null`; analytics types `CourseAnalytics`, `CourseLearnerRow`, `CourseLearnersPage`, `CourseLearnerDetail` (Plan 3 Task 3 JSON). Hooks: `useGetAdminCourseAssessmentQuery`, `useCreateAdminCourseAssessmentMutation`, `useUpdateAdminCourseAssessmentMutation`, `usePublishAdminCourseAssessmentMutation`, `useResetAdminAssessmentAttemptsMutation`, `usePreviewAdminAssessmentMutation`, `useSetAdminCourseMarksMutation`, `useGetAdminCourseAnalyticsQuery`, `useListAdminCourseLearnersQuery`, `useGetAdminCourseLearnerQuery`. Course mutations invalidate `{type:"Admin", id:"COURSES"}`; analytics reads are tagged `{type:"Admin", id:"COURSE_ANALYTICS"}` and an assessment reset invalidates it.
- `course-card.ts` (pure): `courseCardFacts(course: AdminCourse): { modules: number; lessons: number; ready: number; assessments: number; seconds: number }` counting only **active** modules and lessons, and only active assessments, exactly the numbers the workspace header shows (one function both use); `durationLabel(seconds): string` ("10 min", "1h 5m"); `money(minor): string`.

- [ ] **Step 1: Write the failing tests:** `course-card.test.mjs`: `test_inactive_modules_and_lessons_are_not_counted`; `test_a_lesson_in_an_inactive_module_is_not_counted`; `test_ready_counts_only_playable_lessons`; `test_inactive_assessments_are_not_counted`; `test_an_empty_course_is_all_zeros`; `durationLabel` (59s -> "1 min", 600s -> "10 min", 3900s -> "1h 5m"); `money(49900)` -> "₹499", `money(49950)` -> "₹499.50". `assessment-form.test.mjs` and `course-learners.test.mjs`: the cases listed in Plan 2 Task 5 Step 1 and Plan 3 Task 4 Step 2.
- [ ] **Step 2: Run:** `cd frontend && node --experimental-strip-types --test features/admin/courses/course-card.test.mjs features/admin/courses/assessment-form.test.mjs features/admin/courses/course-learners.test.mjs`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three helpers, then the types and endpoints (follow the shape of `publishAdminCourse` and the other `Admin` endpoints; `encodeURIComponent` on every code).
- [ ] **Step 4: Run** the tests, then `npx tsc --noEmit && npm run lint`. Expected: PASS.

---

### Task 3: Routes, grid and the shared editors

**Files:**
- Modify: `frontend/features/admin/courses/courses-page.tsx` (becomes the grid page: `CoursesPage`)
- Create: `frontend/features/admin/courses/course-grid.tsx` (the cards), `course-workspace.tsx` (header, tabs, not-found), `course-editors.tsx` (`CourseEditor`, `ModuleEditor`, `LessonEditor`, `PublishDialog`, `CourseDrawer`, moved verbatim from `courses-page.tsx`, props unchanged), `course-parts.tsx` (`Metric`, `StatusPill`, `DragHandle`)
- Create: `frontend/app/(portal)/admin/courses/[code]/page.tsx`, `frontend/app/(portal)/admin/courses/[code]/loading.tsx`
- Modify: `frontend/features/admin/courses/index.ts` (export `CourseWorkspace`)

**Interfaces:**
- Consumes: Task 2's `courseCardFacts`, `durationLabel`, `money`.
- Produces: `<CoursesPage/>` (grid), `<CourseWorkspace code={string}/>`. A card links to `` `/admin/courses/${encodeURIComponent(course.code)}` ``. `CourseEditor`'s `onCreated(code)` navigates to that route with `router.push`.

- [ ] **Step 1: Read** `courses-page.tsx` (done), the dynamic-route guide, and `admin/users/[userId]/page.tsx` for `useParams` + `useAdminHeader`.
- [ ] **Step 2: Move** the editors and small parts out of `courses-page.tsx` into the two new files with no behaviour change (this is a move; the build and lint stay green after it).
- [ ] **Step 3: Implement** the grid (responsive 1/2/3 columns; loading skeleton; error state with retry; empty state with New course; `CoursesStrip` stays above) and the workspace shell: `BackLink`, the course header card and metrics from `courseCardFacts`, `AdminTabs` with `useTabParam(["content","analytics"], "content")`, and a not-found card when the list has loaded and no course has that code. Content and Analytics bodies are placeholders replaced in Tasks 4 and 5.
- [ ] **Step 4: Run** `npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 5: Check in a browser** (Task 6 describes the stack): `/admin/courses` shows cards; a card opens its workspace; Back returns; a made-up code shows not-found.

---

### Task 4: Content tab with assessments and marks

**Files:**
- Create: `frontend/features/admin/courses/course-content.tsx` (the module list, moved from `CoursesPage`, now with assessment rows and buttons), `assessment-rows.tsx`, `assessment-editor.tsx` (drawer), `question-editor.tsx`, `marks-panel.tsx`

**Interfaces:**
- Consumes: Task 2 hooks and `assessment-form.ts`; Plan 1 Task 8 routes.
- Produces: `<CourseContent course canManage canPublish/>`; `<AssessmentEditor course anchor|assessment onClose/>`; `<MarksPanel course/>`.

- [ ] **Step 1:** the form-state tests already exist from Task 2 and pass; add `test_an_assessment_row_group_places_each_anchor_correctly` in `course-card.test.mjs` for a pure `assessmentsFor(course, {lessonId?|moduleId?|course})` selector (lesson-anchored under that lesson only; module-anchored under that module only; course-anchored in the final section only; inactive ones still listed, flagged), then run it RED, then implement `assessmentsFor` in `course-card.ts`.
- [ ] **Step 2: Implement** per the Routes section and Plan 2 Task 5 Step 3: `marks-panel.tsx` (Automatic/Manual, weights table with live shares, a new item starting at the average weight); `assessment-editor.tsx` (anchor chosen when adding: a lesson, a module or the whole course; title; required; pass percent; attempts; cooldown hours; review policy; questions through `question-editor.tsx`; Preview; Publish with `courses.publish`; `assessments_disabled` shown as "Assessments are switched off for learners"; `assessment_not_publishable` lists `params.issues` in words; `assessment_anchor_active` explained where a lesson or module switch-off is refused); read-only role: rows are plain text, no buttons.
- [ ] **Step 3: Run** `npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 4: Check in a browser** as SUPER_ADMIN: add a module and lesson, add a lesson-anchored, a module-anchored and a final assessment, one question of each type, save, reopen, preview, publish with the switch off (message), switch Manual and back.

---

### Task 5: Analytics tab

**Files:**
- Create: `frontend/features/admin/courses/course-analytics.tsx` (the tab), `learner-drawer.tsx`

**Interfaces:** Consumes Task 1's routes through Task 2's hooks and `course-learners.ts`.

- [ ] **Step 1: Implement** per the Routes section: the totals strip, the lesson funnel, the assessment table with expandable per-question correct rates, the learners table (status chips, search, sort, Load more; a CSV button built in the browser from loaded rows with `learnersCsv`), and the learner drawer with a Reset attempts button per assessment (only with `courses.manage`). Empty and zero states per Review Focus 5. Masked contact shows as the server sent it.
- [ ] **Step 2: Run** `npm run lint && npx tsc --noEmit && npm test`. Expected: PASS.
- [ ] **Step 3: Check in a browser** as SUPER_ADMIN and as a view-only role: totals, filter by Stalled, search, open a learner, reset.

---

### Task 6: Verification and docs

- [ ] **Step 1: Run** backend gates and the full suite as CI does, and the frontend checks; start the local stack (`reset55433.sh`-style DB, `dev_api.sh`, `npm run dev`) and walk Tasks 3-5's browser checks, minting a local-provider staff token. Say plainly which screens were run and which were only type-checked.
- [ ] **Step 2: Update** `docs/progress.md`, `CLAUDE.md` (the workspace route, the "summaries have no answers" rule, `courseCardFacts` as the one place the counts are made), `docs/backend-guide/13` (Plan 3's routes), the two superseded plans' notes and the plan index.
