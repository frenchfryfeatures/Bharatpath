# One resume, a reviewed draft, and ten score updates a month

Design, 2026-12-14. Status: **awaiting approval.**

## Intent

A candidate has **one resume**. Editing it costs nothing and is unlimited.
Their Bharatpath Score changes only when they ask for it, with a button in the
resume builder, **at most 10 times per subscription month**. History screens
and the confusing draft states go, because they load the system and make the
product hard to operate. The builder draft stays, but as a clear middle
ground: nothing reaches the resume until the candidate has seen what changes.
A re-score request that changes very little is warned about first, so nobody
spends one of their ten by accident.

Web portal and mobile app must offer the same builder and resume operations,
showing the same data.

## Goals

1. One resume per candidate, as far as the candidate can see.
2. The builder draft is the only place edits happen; "Save to my resume"
   shows the changes and applies them only on the candidate's say-so.
3. "Update Bharatpath Score" is a separate button in the builder. It scores
   the saved resume and uses one of **10 per subscription month**.
4. Below **2 %** change from the last *scored* resume, the candidate is warned
   that the score may not change. Going ahead is a full re-score (an OpenAI
   call) and still uses one of the ten.
5. Web and app match, screen for screen.

## Non-goals

- Reusing an old score for a nearly-unchanged resume. Decided against: a
  request the candidate makes after the warning is always a real re-score.
- Deleting stored resume versions or scores (see Constraints).
- Any change to how a score is computed.

## Anti-goals (a failure even if it works)

- A save that silently scores, or a score that silently spends an update.
- A way to reach scoring that skips the confirm gate (SRS 1.4.4).
- A candidate's ten updates spent by a retry, a double tap or a lost response.
- An old high score carried onto a very different CV through many small saves.

## Constraints

- **Invariant 1, replayability.** Every score must be re-computable from the
  stored resume text and model response. Past versions therefore stay in the
  database as the record behind past scores; only the *history screens and
  endpoints* are removed. This is what removes the load the user cares about.
- **The confirm gate is the only door to scoring.** `resume.version_confirmed`
  is the event scoring consumes; `get_scorable_version` reads the latest
  confirmed version.
- **Config is rows.** The new numbers go in a `config_values` row seeded by
  `seed_config.py` from a code default, read strictly.
- **Mobile builds in the stores keep calling old endpoints** until updated.

## Approaches considered

- **A — the score button is the confirm (chosen).** Saving stores an
  unconfirmed version; pressing "Update Bharatpath Score" confirms it, which
  is what already starts scoring. The 15-day cooldown inside `confirm_version`
  is replaced by "fewer than 10 confirmations in this subscription month",
  under the existing per-candidate lock. No new table, no new path to scoring.
- **B — a separate ledger of score requests.** A new table per press, apart
  from confirming. More flexible (re-scoring the same text), but a new table
  needing an erasure and export disposition, and a second path to scoring
  beside the gate. Rejected: nothing in the request needs what it adds.

The user chose A on 2026-12-14, after hearing how the small-change check
fits it.

## The design

### 1. The subscription month

The allowance window comes from the subscription that gives the candidate
access:

- **Their own** candidate subscription, if live: anchored on its
  `current_period_start`. That column stays put when a live subscription is
  extended (`subscriptions.domain.paid_period`), so months keep counting from
  the original purchase across early renewals.
- **Otherwise their college's**, for a student on a live college seat (user,
  2026-12-14): the college subscription's `current_period_start`, read through
  a SECURITY DEFINER function beside `candidate_has_college_seat` (the seat
  tables are under the colleges' RLS).
- **Neither:** no score updates (402 `subscription_required`, as the confirm
  route already answers). Editing and saving stay open.

Month *k* is `[add_months(start, k), add_months(start, k+1))`, clipped to
`current_period_end`. Updates do not carry over. A tenure that lapses and is
bought again starts a new row, so a new month 1.

*Builder's call:* a candidate with both their own subscription and a college
seat uses their own.

### 2. The allowance and the small-change warning

One config key, **`resume.scoring_allowance`**:
`{"per_month": 10, "min_change_fraction": 0.02}`, both the user's numbers
(2026-12-14). Strict reader: bad row = 500. `per_month` 1–100,
`min_change_fraction` 0–0.5. The old `resume.scoring_interval` key is retired
(its rows stay; nothing reads them).

**Counting** = confirmations (`confirmed_at`) in the current month. A
re-confirm of an already-confirmed version is the idempotent retry and costs
nothing, as today.

**Change** = how different the *saved resume's scoring text* is from the
*last scored version's scoring text*. Scoring text is what Layer 1 reads:
`raw_text` for an upload or paste, `render_structured_resume` output for a
builder or manual version. Measured on normalised word tokens as
`1 - difflib.SequenceMatcher(...).ratio()`, in `resume/domain.py` (pure).
Always against the **last scored** version, never the last save, so many
small saves cannot drift a CV away from its score.

`POST /candidate/resume/versions/{id}/confirm` gains a body
`{"acknowledge_small_change": bool}`:

| Situation | Answer |
|---|---|
| No allowance left this month | 409 `resume_scoring_allowance_used`, params `next_month_starts_at`, `per_month` |
| Text identical to the last scored version | 409 `resume_unchanged`. Nothing spent |
| Change < `min_change_fraction`, not acknowledged | 409 `resume_change_too_small`, params `change_fraction`, `min_change_fraction`. Nothing spent |
| Change < threshold, acknowledged | Confirmed; full re-score; one used |
| Change ≥ threshold, or nothing scored yet | Confirmed; full re-score; one used |

The warning lives on the server so a client cannot skip it. "A full
re-score" means the ordinary scoring task. The extraction cache (keyed on
text) still answers identical text without a model call, which the
`resume_unchanged` refusal makes reachable only by returning to an older
scored text.

`GET /candidate/resume/scoring-window` is reshaped (same path) to:
`per_month`, `used`, `remaining`, `month_started_at`, `next_month_starts_at`,
`subscription_ends_at`, `has_access`, and for the saved resume
`change_fraction`, `below_threshold`, `unchanged`. The builder reads it to
show "7 of 10 updates left this month" and to raise the warning *before* the
press.

### 3. The draft as the middle ground

- **Every edit lands in the draft** (`resume_builder_drafts`, unchanged).
  Autosave stays.
- **"Save to my resume"** opens a change list (draft vs the current resume,
  from the existing `draft-changes` helpers on both platforms) and applies it
  on confirmation. Applying is today's push: a new unconfirmed `BUILDER`
  version, free and unlimited. It does **not** score.
- **"Update Bharatpath Score"** is a second, separate button in the builder.
  It scores the saved resume. If the draft has unsaved changes, the button
  says so and offers to save first (change list, then score), so nothing is
  scored that the candidate has not seen.
- The "Draft changes waiting" note on the resume page stays, worded as
  "Unsaved changes in the builder", linking to the builder.

### 4. Uploads: the file is the resume

Decided by the user, 2026-12-14: **an uploaded resume is used as it is.** Its
details are read out (for scoring and for the candidate to see), but the file
itself is what employers receive. It is **never redrawn in a Bharatpath
template unless the candidate chooses to** use the builder afterwards.

What that means in the UI (web and app alike):

- **Preview and download of an uploaded resume show the original file**
  (`/versions/{id}/document`), never a template rendering
  (`/versions/{id}/render`). Today the review screen's Preview and Download
  buttons call `render` for every resume, which shows an upload redrawn in a
  template: that is the bug to fix. `render` stays for typed, pasted and built
  resumes, which have no file.
- **An uploaded resume's read-out details are view-only.** Today a section's
  Edit on the review screen opens the builder and "Save resume changes"
  turns the upload into a template resume, without saying so. That path
  goes. *My call, with the reason:* editing extracted text while the original
  file is what employers get would make the scored text and the CV disagree.
- **Two ways to change an uploaded resume**, both stated plainly:
  "Upload a new file", or "**Use a Bharatpath template**", which opens the
  builder filled from this upload and says that saving will make the
  template version their resume (through the change list, §3).
- **A new upload replaces the current resume** as soon as it is read (no
  draft step: nothing is restructured, so there is nothing to review but the
  read-out, which is shown). It does **not** touch the builder draft. If a
  draft exists, the builder says "Your resume is now an uploaded file;
  saving here will replace it with this template version", and offers to
  start the draft again from the upload. That replaces the old
  `out_of_date` / Refill / Keep my draft banner.
- The 2% check works the same, on the upload's `raw_text`.

### 5. History removed

- **Web and app:** the history list, "Viewing: version from …", "return to
  previous resume" and reopening old versions go. The resume page shows the
  one current resume and its score status.
- **API:** `GET /candidate/resume/versions` answers only the current version
  (a one-item list), so installed app builds keep working. A
  `GET /candidate/resume/current` route is added for new clients.
  `GET /versions/{id}` (and `/document`, `/preview`, `/render`) answer only
  for the current version and the last scored one; any other id is 404.
- Stored rows are untouched (Constraints).

### 6. Web and app parity

Both platforms get the same builder and resume page: template, font, colour,
photo toggle, live preview, download, Save to my resume (with change list),
Update Bharatpath Score (with allowance and warning), unsaved-changes note,
upload, and the score status. The check is a written side-by-side list of
operations and fields, verified on the running web portal and the app's web
build, with every difference fixed or recorded.

### 7. Tests, docs, cleanup

- Unit: month windows (month-end dates, clipping, extension), change
  fraction, config reader. Integration: allowance counting, the 409s,
  college-anchored months, retries cost nothing, history 404s.
- `tests/conftest.py`'s `age_resume_confirmations` is replaced by a helper
  that resets the count (moves `confirmed_at` back a month as the migrator).
- `CLAUDE.md` (confirm gate section), `backend-guide/18`, the resume guide and
  `docs/progress.md` updated. `check_api_guide.py --write` after the route
  change.

## Left to the builder

- Exact copy for the warning, the allowance and the change list, in all six
  priority locales (flagged for a native-speaker pass like the rest).
- Normalisation details for the change measure, within "words, lower-cased,
  whitespace collapsed".
- Migration shape for the college-period function.

## Questions for the user

1. ~~Uploads~~ — answered 2026-12-14, see §4.
2. **What employers see between updates.** Employers receive the resume that
   was last *scored*, so that the CV always matches the score. A saved typo
   fix reaches employers only after the next score update. Is that right, or
   should employers always see the latest saved resume?
