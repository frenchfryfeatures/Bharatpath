# Course assessments, analytics and nudges: plan index

Design: [`../specs/2026-12-21-course-assessments-and-engagement-design.md`](../specs/2026-12-21-course-assessments-and-engagement-design.md) (approved 2026-12-21).
**Status (2026-12-22):** Plan 1 is built (uncommitted; 4704 tests pass). The admin screens and the per-course analytics are built as **Plan 5** below (uncommitted), which replaces where Plan 2's admin builder and Plan 3's console page are placed. The learner screens, web and app (Plan 2 Tasks 1-4), are built too (uncommitted; the app's not yet run on a phone). Plan 4 (the reminders and the funnel, `0047`) is built too (uncommitted; its console section is in the course workspace's Analytics tab).

| # | Plan | Delivers | Needs |
|---|---|---|---|
| 1 | [Backend: assessments](2026-12-21-course-assessments-backend.md) | Completion rule, grading, tables (`0046`), learner and staff APIs, kill-switch, the college percentage, erasure | nothing |
| 2 | [Clients](2026-12-21-course-assessments-clients.md) | Admin builder and marks setting, web learner screens, mobile learner screens | Plan 1 Tasks 1-8 |
| 3 | [Analytics](2026-12-21-course-analytics.md) | Per-course totals, per-learner standing and inactivity, console page | Plan 1 |
| 4 | [Nudges and funnel](2026-12-21-course-nudges.md) | `course_views`, weekly in-app and push nudges, staff funnel (`0047`) | Plan 1 (Plan 3 optional) |
| 5 | [Course grid, workspace and Analytics tab](2026-12-22-course-workspace.md) | `/admin/courses` as a grid; `/admin/courses/<code>` with a Content tab (modules, lessons, assessments, marks) and an Analytics tab. Builds **Plan 3 Tasks 1-3** and **Plan 2 Task 5's editor**, placed in the workspace | Plan 1 |

## Order

1 first. Then **5** (the user's current priority; it contains Plan 3's backend and the admin half of Plan 2). Then 2, 3 and 4 are independent of each other and can be built in any order or in parallel; the only shared files are small and named in each plan (Plan 3 and Plan 4 both add routes to `admin/router.py` and entries to `ROUTE_PERMISSION`; Plans 1, 3 and 4 each add a block to `CLAUDE.md` and `docs/progress.md`; Plan 1 and Plan 4 both replace `erase_candidate`, Plan 4's chained on Plan 1's).

## Before anything reaches users

- `courses.assessments` is seeded **disabled** by Plan 1. No assessment can be published until it is enabled (inserting version 2), which should wait for the mobile build with Plan 2's learner screens to be in the stores: an installed build cannot take an assessment, so its buyers could never finish a course that has one. There is no app-version gate.
- The nudges (Plan 4) are live as soon as their migration and Beat entry are deployed, whatever the assessment switch says. Stop them with version 2 of `notifications.course_nudges` (`"enabled": false`).
- Defaults that are ours, not the client's: pass mark 70, 3 attempts, 24-hour cooldown, review after a pass; nudge cadence 7 / 1 / 2 days, weekly, four per episode, 09:00-21:00 IST; the non-English message text. Each is a config value or a flagged placeholder.
- Vocabulary: marks, never points or credit; no message or screen ties a course or assessment to the BharatPath score.

## Review checklist for the person reading these

1. The question types (single, multiple, number) and the marks toggle at two levels.
2. Failure rule, review default and the unlock rule (a pending assessment never blocks a video).
3. What colleges see: completed courses and a percentage, no assessment detail.
4. The nudge cadence and the one-a-day cap.
