# 18 — The resume builder

**For the web and mobile app teams, and the console team.** Added
2026-10-13. Module: `backend/app/modules/resume_builder/`.

A candidate who has no CV, or would rather not upload one, builds one: picks
one of thirteen templates, a font, an accent colour and (optionally) their
profile photo, edits a draft filled in from their CV (if one was
uploaded and read) and their onboarding answers, downloads it as a PDF and
uses it as their resume. **No AI is called here.** The first draft is the
CV as the review screen already shows it, with the answers in its gaps, and
the templates print exactly what is in the draft.

Read [04](04-resume-and-scoring-apis.md) first. A built resume becomes an
ordinary resume version, confirmed and scored the same way as an upload.

---

## 1. Where it sits in onboarding

```
sign up → name → onboarding questions (career profile)
        → "Upload a CV" or "Build my resume"        ← the new step
        → subscription (payment)
        → confirm the resume version → scored
```

- **Nothing here needs a subscription.** It is the step before payment.
- **Nothing here scores.** Using a built resume ("push") creates an
  *unconfirmed* version, exactly as an upload does. Scoring starts only when
  the candidate pays and confirms it with the existing
  `POST /candidate/resume/versions/{id}/confirm`.
- Choosing "Upload a CV" is unchanged: the existing upload flow.

## 2. The editor screen

Left: the form. Right: the preview. Suggested client behaviour:

1. On open, `GET /candidate/resume-builder/draft`. If `saved` is `false`,
   the content is a first draft (CV and onboarding answers, §4) and nothing
   is stored yet.
2. While the candidate edits, call `POST /candidate/resume-builder/preview`
   with the **current form state** about half a second after typing stops,
   and draw the returned pages. Unsaved content is fine. Do not call it on
   every keystroke: it is rate-limited to 60 a minute per person.
3. Autosave with `PUT /candidate/resume-builder/draft` (also debounced).
4. "Download": save first, then `POST /candidate/resume-builder/download`.
5. "Use this resume": save first, then `POST /candidate/resume-builder/push`,
   then go to the subscription screen with the returned `resume_version_id`.
6. If the draft says `out_of_date: true`, show a banner such as "You
   uploaded a newer resume on {newer_resume_at}. Refill from it?" with two
   answers: **Refill** (`POST …/draft/reset`) or **Keep my draft**
   (`POST …/draft/keep`). See §3b.

## 3. Endpoints

All require a **candidate** token. Others get 403, no token 401.

| Method and path | What it does |
|---|---|
| `GET /candidate/resume-builder/templates` | The thirteen layouts (`key`, `name`, `description`, `columns`, `supports_photo`, `font`, `accent`), plus `fonts` and `accents` to choose from (§3a) |
| `GET /candidate/resume-builder/draft` | The saved draft, or a first draft from the CV and the onboarding answers (`saved: false`) |
| `PUT /candidate/resume-builder/draft` | Save (autosave). Body: `template_key`, `content`, optional `style` (§3a) and `records` (below); omitted keeps the saved one |
| `POST /candidate/resume-builder/draft/from-resume` | Send `resume_version_id` to open that specific version. Returns `{readable, draft}`. If unreadable the draft is null and saved work stays intact. On `409 draft_has_answers`, offer Keep (POST draft/keep) or repeat with `replace: true` after consent. A version belonging to someone else returns 404. |
| `POST /candidate/resume-builder/draft/reset` | Start again from the CV and the onboarding answers, keeping the template. `?source=PROFILE` never reads the uploaded CV: it takes the published profile, or before that the profile's answers over the lists its own pages show |
| `POST /candidate/resume-builder/draft/keep` | Keep the draft as it is although a newer CV exists: clears `out_of_date` without changing the content. `404 resume_builder_draft_missing` if nothing is saved |
| `POST /candidate/resume-builder/preview` | Draw a draft without saving it. Body: `template_key`, `content`, optional `style`. PNG only since 2026-12-03 (`format: "svg"` is 422) |
| `POST /candidate/resume-builder/download` | The **saved** draft as `application/pdf`. Counted |
| `POST /candidate/resume-builder/points` | Three ways to improve the saved draft (below) |
| `POST /candidate/resume-builder/push` | Use the saved draft as my resume: an unconfirmed `BUILDER` version with the PDF as its file |
| `GET /candidate/resume-builder/skills?q=` | Suggestions for the skills box (§3, below), `{"items": ["FastAPI", …]}`, at most 8 |

### Skill suggestions (2026-12-12)

The employer filter's skill catalogue (`/admin/search-filters`) and the
spellings the review screen already knows. Up to eight names, those starting
with what was typed first; an empty `q` returns nothing.

A catalogue entry's other names exist to widen an employer's search (`SQL`
also answers to `PostgreSQL`), so they count for less here: a known name is
left out only when an entry is the same skill spelled another way
(`Microsoft Excel` and `MS Excel`), and an entry is found by another name only
from the start of a word, with three letters or the whole name (`js` finds
`JavaScript`).

A suggestion only: any other text the candidate types is still a skill, and
nothing is checked against the list on save.

Cities come from the public `GET /reference/cities` (guide 05 §7b).

### Templates (2026-12-03)

Drawn by `resume-renderer/`, an internal service built from Reactive
Resume's PDF packages (MIT; see
[`../reactive-resume-integration.md`](../reactive-resume-integration.md)).
The names are ours; the upstream layout each one uses is an implementation
detail the API never sends.

| `key` | Name | Columns | Default font · accent |
|---|---|---|---|
| `classic` (default) | Classic | 1 | IBM Plex Serif · navy |
| `modern` | Modern | 1 | Inter · royal blue |
| `minimal` | Minimal | 1 | Source Sans 3 · charcoal |
| `sidebar` | Sidebar | 2 | Lato · teal |
| `executive` | Executive | 1 | Merriweather · black |
| `corporate` | Corporate | 1 | Open Sans · navy |
| `professional` | Professional | 1 | Source Serif 4 · navy |
| `elegant` | Elegant | 1 | EB Garamond · maroon |
| `structured` | Structured | 1 | Roboto · royal blue |
| `timeline` | Timeline | 2 | IBM Plex Sans · teal |
| `prestige` | Prestige | 2 | Libre Baskerville · navy |
| `spotlight` | Spotlight | 2 | Montserrat · indigo |
| `contemporary` | Contemporary | 2 | Nunito Sans · forest |

The four keys of the Typst era (`classic`, `modern`, `sidebar`, `minimal`)
are kept, so a saved draft opens in a template of the same name; it looks
different, which is why `TEMPLATES_VERSION` moved. Every template has room
for the photo (`supports_photo: true`), and the field stays so a future one
need not. **Read the list from `/templates`, never hard-code it.**

The designs are **placeholders of ours** (`TEMPLATES_VERSION` starts
`placeholder-`). Replacing them is a client decision.

### 3a. The look: font, colour, photo (2026-12-03)

```json
"style": {"font": "Lora", "accent": "maroon", "show_photo": true}
```

- `font`: one of `/templates` → `fonts[].family` (14 Google fonts, mirrored
  inside the renderer, so a PDF never depends on a CDN). `null` = the
  template's own.
- `accent`: one of `accents[].key` (`navy`, `royal_blue`, `teal`, `forest`,
  `maroon`, `indigo`, `charcoal`, `black`; each with a `name` and `hex` for
  the swatch). `null` = the template's own.
- `show_photo`: print the candidate's **profile photo** (`/profile/photo`,
  [16](16-profile-images-apis.md)). **Off by default**, and off
  unless the candidate turns it on. With no photo uploaded it does nothing;
  the draft's `photo_available` says whether there is one, so the switch can
  offer "Add a photo" instead.

The draft returns `style` (the stored one, `{null, null, false}` for a draft
saved before styles existed) and `photo_available`. `PUT` without `style`
keeps the stored one, so an app that predates this change cannot wipe it.
`preview` without `style` draws the template's own look with no photo.

**Where the photo goes.** Only into the PDF this builder draws: the preview,
the download and the pushed resume file. An employer or college sees it only
by opening that resume, the same way they would see a photo on an uploaded
CV. It is never added to a card, list, search document or any API field for
anyone else -- `tests/invariants/test_profile_photo_reach.py` still holds
every employer- and college-facing schema to that. Turning it off and pushing
again writes a resume without it.

### `content`: the same document as the review screen

`content` is **`StructuredResume`**, the object both apps already draw on the
resume review screen (`structured_resume` in [04](04-resume-and-scoring-apis.md)):

```json
{
  "full_name": "Priya Sharma",
  "headline": "Data Analyst",
  "location": "Pune",
  "summary": "Three years turning retail data into weekly dashboards.",
  "contacts": {"email": "priya@example.com", "phone": "+919876543210",
               "linkedin": "linkedin.com/in/priya", "others": [{"label": "Portfolio", "url": "priya.dev"}]},
  "experience": [{"job_title": "Data Analyst", "company": "Reliance Retail", "location": "Mumbai",
                  "start_date": "2022-07", "end_date": "", "is_current": true,
                  "description": "…", "highlights": ["…"], "skills_used": ["SQL"]}],
  "education": [{"qualification": "B.Com", "field_of_study": "Accounting",
                 "institution": "Fergusson College", "start_date": "2018", "end_date": "2021",
                 "grade": "8.4 CGPA"}],
  "skills": ["SQL", "Power BI"],
  "projects": [{"name": "…", "role": "…", "description": "…", "technologies": ["Python"], "url": "…"}],
  "certifications": [{"name": "…", "issuer": "…", "issue_date": "2022-03"}],
  "languages": [{"name": "Hindi", "proficiency": "Native"}],
  "achievements": ["…"],
  "interests": ["Chess"],
  "other_sections": [{"heading": "Volunteering", "items": ["…"]}]
}
```

Every field is optional, and an empty list hides its section. Section
headings on the PDF are in English.

**The first draft, for a candidate who uploaded a CV** (2026-10-15): the
CV's `structured_resume` -- the review screen's view, written when it was
read -- whole: every job, every qualification, summary, projects,
certifications, languages, achievements, interests, links. The answers then
fill only what it leaves blank: name, headline, city, email and phone only
where the CV has none (until 2026-12-11 the answers' name, headline and city
won over the CV's); skills are the CV's plus the answers', one of each; jobs
and education from the answers only if the CV lists none. A personal-details
line the CV carried is dropped and a date a template cannot print is left
empty, so the first draft always saves. Only the **newest** CV is used, and
only its own chain: a CV read before 2026-10-06 has no structured view and
is not read again, so that candidate gets the answers-only draft below.

**Otherwise it fills in:** name (profile), email (account), phone, city,
headline (or desired role), skills, the current job if they are employed,
and their highest qualification. It **never** copies gender, salary, notice
period or preferred locations. None of those belong on a resume.

**A draft already saved is not refilled.** A candidate who opened the
builder before 2026-10-15 has the answers-only draft stored; "Fill in from
my profile" (`POST …/draft/reset`) rebuilds it with the CV.

**Edits never write back to the onboarding answers.** "Fill in from my
profile" is `POST …/draft/reset`.

### 3b. Keeping the draft and the resume in step (2026-10-22)

The builder's draft and the review screen are **two different things**. The
draft is a working copy in `resume_builder_drafts`. The review screen shows
a resume *version*. They meet in two places only: the draft is filled in
from the CV (first open, or a refill), and the draft becomes a version on
push. Uploading, pasting or correcting a CV on the review screen never
rewrites the draft, because the draft holds the candidate's own edits.

Instead, `GET /draft` (and the `PUT`) say when the draft is behind:

```json
{"out_of_date": true, "newer_resume_version_id": "…", "newer_resume_at": "2026-10-22T09:30:00Z", "…": "…"}
```

- **What counts:** a CV read from text (an upload, a paste, or a
  correction of one) created after the draft last caught up. That is
  exactly what a refill reads. The builder's own pushed version does not
  count, and neither does a form-built version, which holds only the
  answers the draft already started from.
- **What catches it up:** the first save, `POST …/draft/reset` (refill),
  `POST …/draft/keep` (keep, on purpose), or `POST …/push`. An autosave
  does **not**: typing is not catching up.
- `out_of_date` is always `false` on an unsaved draft (`saved: false`),
  because that one was just filled in.

The other direction stays explicit. Edits in the builder reach the review
screen only through push, never by being written into the uploaded CV's
version chain. That would replace the CV's own prose with text rendered
from fields, and a correction would then lower a score.

### What a draft is refused for (422)

| `code` | Why | `params` |
|---|---|---|
| `resume_builder_personal_detail` | `other_sections` or `interests` **states** a date of birth, age, gender, marital status, religion, caste, nationality or family member. The platform never records these, so they are refused rather than silently dropped. A line that only uses one of the words ("Taught at an old age home") is kept | `fields`: paths such as `other_sections[0].items[1]` |
| `resume_builder_invalid_date` | A date that is not `YYYY`, `YYYY-MM` or empty, or an end before its start | `fields` |
| `resume_builder_too_long` | The draft is over 40,000 characters as JSON (a dense two-page CV is under 10,000) | `max_chars` |
| `resume_builder_incomplete` | (push only) No name, or none of a job, an internship, a project, a qualification or a skill | `fields` |

The review screen's edit (`POST /candidate/resume/versions/{id}/edit`) answers
with the same codes, and reading a CV drops such a line by the same rule.

Show the message next to the field the path names. Preview and save refuse
the same things, so the preview pane can show the error while the candidate
types.

If the renderer is not reachable, preview, download and push answer **503
`resume_renderer_unavailable`**: try again later; nothing was changed.

### `preview` response

```json
{"pages": ["iVBORw0KGgo…"], "mime": "image/png", "page_count": 1}
```

Base64, one per page (at most 10), A4 at 110 dpi (909 × 1286 px). Draw each
as `data:image/png;base64,<page>`. The same format as
`GET /candidate/profile/resume/preview`.

### `download`

`200 application/pdf` with `Content-Disposition: attachment;
filename="Priya-Sharma-Resume.pdf"`. Web: fetch as a blob and save it.
Mobile: write the bytes to a file and open the share sheet. `404
resume_builder_draft_missing` means nothing is saved yet.

**Every download is recorded** (`download_count`, `first_downloaded_at`,
`last_downloaded_at` on the draft). That is what the console's follow-up
list reads (§5).

### Points and better lines (2026-12-28)

Both work on the **saved** draft, so save first. Both answer
`status: "READY"` or `"UNAVAILABLE"`: no AI, no answer, or past the hourly
limit (10 and 20 per person). `UNAVAILABLE` is never an error and must never
stop the student.

**`POST /candidate/resume-builder/points`** gives up to three points on how the
resume is written:

```json
{ "status": "READY",
  "points": [ { "section": "experience", "entry": 0, "advice": "Say what changed after your work." } ] }
```

An uploaded resume has its points already, and points are asked for again only
after an edit. The draft carries them as `points`, with `points_current: false`
once the resume changed: mark them as older and offer "Get new points". They are
the student's alone, and never mention the score.

**What each job and course holds beside the resume** travels with the draft as
`records` (2026-12-28), on `GET` and on `PUT`:

```json
{ "experience_years": 7, "experience_months": 0,
  "jobs": [ { "company_name": "HDFC Bank", "job_title": "Teller", "employment_start": "2023-02",
              "annual_salary_currency": "INR", "annual_salary": 600000,
              "notice_period": "30_DAYS", "industry": "Banking", "industry_id": "…",
              "department": "…", "role_category": "…", "job_role": "…", "taxonomy_others": {} } ],
  "education": [ { "qualification": "M.Tech", "institution": "IIT Bombay", "starting_year": 2018,
                   "highest_qualification": "Post Graduation (Masters)", "highest_qualification_id": "…",
                   "course": "M.Tech", "course_id": "…", "specialization": "…",
                   "education_others": {}, "course_type": "FULL_TIME" } ] }
```

- **It is the student's own, and never part of the resume.** `content` goes to
  employers, so it has no place for a salary. `records` is kept on their profile.
- `jobs` is in the order of the jobs in `content.experience`, internships left
  out; `education` is in the order of `content.education`. A record names its
  entry, so send `company_name`, `job_title` and `employment_start` (or `qualification`,
  `institution` and `starting_year`) exactly as the entry has them. The title only tells
  apart two jobs that began together at one company.
- An internship is an entry in `experience` with `employment_type: "Internship"`;
  a project is an entry in `projects`. Neither has anything private.
- **An entry with nothing typed in it may stay in the draft** (2026-12-28), so a
  screen can keep one the student opened and closed. It counts as nothing:
  not printed, not scored, not on the profile, and an uploaded file beside it is
  still their own. `employment_type` and `is_current` alone are not an answer.
- `experience_years` null means count it from the dates. A number is theirs and wins.
- `content.education[0]` is read as the highest study. A resume we read that lists
  school first is put latest first, when every entry has a year.
- Leave `records` out of a `PUT` and nothing in it changes.
- Approving gives the profile the answers of the latest job and of the first
  entry in `education`, and drops the record of an entry that is gone.
- **The student writes their own description.** One line for each thing they
  did goes into `highlights`; a project has `description`, one line each. No
  model rewrites it.

### `push` response

```json
{"resume_version_id": "…", "resume_file_id": "…", "created": true, "confirmed": false}
```

- A new resume version with `source: "BUILDER"`. Its file is the PDF, so the
  existing `…/versions/{id}/document` and `…/preview` show it, and an
  employer who opens the candidate later receives exactly that PDF.
- The career profile's `resume_version_id` now points at it. The onboarding
  answers are untouched.
- Pushing an **unchanged** draft again returns the same version with
  `created: false`. `pushed_is_current` on the draft says whether it has
  changed since the last push.
- **A built resume is edited in the builder, never on the review screen.**
  `POST /candidate/resume/versions/{id}/edit` on a `BUILDER` version answers
  `409 resume_version_built`. Edit the draft and push again: that writes a
  new version and a new PDF together.

## 4. Scoring a built resume

The score is calculated exactly as for an upload: the confirmed version goes
through the same model reading. What the model reads is the draft as text
(roles, dates, descriptions, bullets, qualifications, skills, projects,
certifications, languages, achievements). **It never sees the name, contact
details, links, location or the year a qualification was completed.** The
score is never printed on the resume.

## 5. Console: the sales follow-up list

Two staff endpoints, capability `sales_leads`: **platform admin and support
agent**, exactly the roles that already see a whole phone number and email on
the candidate page. A test keeps the two equal.

| Method and path | What it returns |
|---|---|
| `GET /admin/leads` | Active candidates by follow-up stage, newest sign-up first, keyset-paged (`cursor`, `limit` ≤ 100). `stage` may be repeated. Default: every stage before paying. Also `q` (part of the name, email or phone, 2026-10-22), `signed_up_from`/`signed_up_to` and `sort` = `created_at` \| `full_name` \| `last_downloaded_at` with `order` (2026-10-21, [13 §0.6](13-admin-console-and-disputes-apis.md#06-searching-and-sorting-every-list-2026-10-21)) |
| `GET /admin/leads/summary` | How many active candidates are at each stage |

**Stages**, computed on every read (the first that holds wins):

| `stage` | Meaning |
|---|---|
| `PAID` | Has a candidate subscription (lapsed included: they paid) |
| `COLLEGE_SEAT` | Has access through a college seat |
| `RESUME_DOWNLOADED` | Downloaded a built resume, has not paid |
| `RESUME_READY` | Approved their resume and reached Payment, has not paid (2026-12-28). **The main sales list**: sign-up no longer offers a download |
| `PROFILE_COMPLETE` | Finished the onboarding questions, no download |
| `SIGNED_UP` | An account and nothing else |

"Signed up but no download" is `stage=SIGNED_UP&stage=PROFILE_COMPLETE`.

Each row: `id`, `full_name`, `email` and `phone` (**unmasked**, because the
list exists for calling), `locale` (call them in it), `city`,
`signed_up_at`, `stage`, `profile_completed`, `has_uploaded_resume`,
`resume_builder` {`template_key`, `template_name`, `font`, `show_photo`
(the switch, never the photo), `first_downloaded_at`,
`last_downloaded_at`, `download_count`, `pushed_at`}, and
`contact_suppressed`: staff already stopped contacting this person (a
bounce, a complaint, a request to support), so leave them alone.

**Every page is an audit row** (`ADMIN_BYPASS_SESSION_OPENED`, metadata
`{"view": "leads", "stages": [...]}`, plus how it was searched and sorted -- never the terms), written before anything is read. No
score, CV or photo is in the list.
