# Primary resume, profile and job applications

A candidate has one primary resume. Drafts and saved versions have different purposes. Saving shared profile fields also regenerates a builder primary. Web and mobile show the latest ten primary saves, including the current version. Private drafts, previews, cancelled uploads and scoring do not create checkpoints.

## Version history

Apply Alembic revision `0039_resume_checkpoints` before releasing the API. Existing primary, builder, confirmed and previously submitted versions provide evidence for backfill. Earlier uploads without evidence of publication are excluded. Sequence numbers continue beyond ten. Names and bookmarks are private and do not extend the window. Older records remain available internally for existing applications and privacy obligations.

Use `/candidate/resume/history` to list saved versions. Comparing and restoring require the expected current version ID. Restore creates a new unconfirmed primary using the saved file and professional snapshot. Account contact details and previously submitted applications stay unchanged. Private edits are rebased and conflicting sections require review. Where the full profile snapshot is missing, restore merges readable details and keeps existing profile data for unavailable sections.

Recorded scores are shown only with score access. Restores never transfer a score or charge a scoring credit. Candidates may request a writing comparison using the configured OpenAI resume structuring model. It receives selected professional text with contact filtering. It has no score input or scoring authority. If unavailable, the regular comparison still works.

## Candidate actions

| Action | Result |
| --- | --- |
| Import a first resume during onboarding | Extracted information can prefill the incomplete profile for review. Account contact information remains separate. |
| Save profile answers | Update shared professional facts and refresh a builder PDF using its published template and visibility. An uploaded original stays intact. Salary and preferences stay off the PDF. |
| Upload a replacement | Review the original and the extracted information. Cancel keeps the previous primary. |
| Save the reviewed upload | Apply the reviewed changes to the shared profile. Keep missing data, account identity and preferences. Make the original primary. If there is no readable structured content, only the file changes. |
| Edit a builder draft | Saves draft content independently. No score request. |
| Save a builder resume | Publish the professional details and render a PDF from visible sections. Hiding retains the underlying facts. Removing an entry deletes it from shared data. A previously uploaded original remains in storage. |
| Request scoring | Confirm the chosen version explicitly. No change-percentage check or outdated status. |
| Submit an application | Capture the selected document and any assessment available at submission. Later changes do not alter that submission. |

The profile stores the complete professional record alongside its summary fields in the career JSON. The first current job (otherwise the first listed job) and first education entry supply the short form. Profile edits update those entries in place. Full history, descriptions, projects, languages and links remain editable in the builder. Older accounts are initialized on use. No bulk rewrite of old documents is required.

The two clients request `GET /api/v1/candidate/profile/resume/{version_id}/changes` for an upload comparison, then send its revision when saving. The server compares jobs by company and start date, qualifications by institution and qualification, and projects by name. Review the result for duplicate entries if identifying text changes. A file upload cannot prove that a missing item should be deleted.

Draft saves are private. A profile save merges unrelated edits into the draft. A conflicting section requires a choice of draft or profile before publication. Concurrent stale saves return HTTP 409 when a revision is provided. The server uses a per-candidate transaction lock. A failed PDF render rolls back the shared update.

The save endpoint is `POST /api/v1/candidate/profile/resume/{version_id}/save`. The primary pointer takes precedence over the legacy latest-confirmed fallback. Clients can send `expected_resume_version_id` with an application. A mismatch returns HTTP 409 so the candidate can review the changed document.

## Upload name checks

Each successfully read file is checked against the account holder’s saved profile name at upload time. Missing names, unreadable files and initials alone are inconclusive. The check accepts common differences in capitalization, punctuation, word order, middle names and initials. Draft edits, pastes, page refreshes and retries of the same upload do not count.

The first and second mismatches show warnings. The third opens one medium-severity item in the existing staff integrity queue. The candidate sees an under-review notice while it is open. Further uploads do not duplicate that case. A staff decision ends the notice and starts a new count for future mismatches. A matching upload does not erase prior mismatches. The notice is private and has no automatic effect on scores, applications or visibility.

## What employers receive

For a new application, the list shows the submitted profile name, location, skills, experience, badges and score band where available. Skills and experience fall back to the assessment's search record when profile fields are absent. The opened application includes screening answers and the display score if available. Owners and recruiters can also see account contact details, the submitted file and extracted sections. The file may contain contact details of its own. Links are generated at read time. Existing visibility, role and audit checks still apply.

The resume used for the score can differ from the primary resume sent to a job. The submission records both references. An employer viewing a past application receives the frozen submission. Applications created before migration 0037 have no reliable historical snapshot and keep the legacy live lookup. Employer discovery keeps assessed eligibility, badges and ranking. Published profile skills and experience supply the search filters and cards. After an authorized reveal the employer receives the saved primary, subject to document integrity checks. An unreviewed upload or draft never replaces that document. No candidate visibility switch is exposed.

## Scoring and access

Scoring reads the confirmed resume text or the builder's scoring fields and uses existing platform add-ons. Editing profile fields does not trigger scoring. Paid accounts have ten updates per subscription month, anchored to the personal subscription or otherwise the college seat period. The server reserves a credit before queueing work, counts pending and completed requests, and releases terminal failures. Repeating a request for the same version is idempotent. A failed request can be retried. Legacy versions confirmed before the usage ledger do not consume a new credit retroactively.

The job subscription requirement remains separate. Jobs with a score threshold require a qualifying assessment. A job without a threshold can accept a reviewed primary resume without a score. Application integrity checks run on the submitted text when it differs from the assessed version.

## Release

Run Alembic through `0038_score_usage` before deploying the API and scoring worker together. Release the web and mobile clients against that API. Verify a PDF and a Word upload, a builder save, a score request, and an application opened by a recruiter and a restricted viewer. Check that a replacement resume leaves the earlier submission unchanged.
