# Progress log

Running record of what has been built, what is blocked, and what is next.
**Update this at the end of any session that changes state.**

`plan.md` §14 holds the formal tracker; this file holds the narrative and the
operational detail — resource IDs, gotchas, and the reasoning behind partial
states. Newest entries first.

---

## 2026-12-30 — AI feedback on an employer's interview, for that employer

The user asked for employers to get the detailed feedback students get on a practice interview, and to be sent it.

- After an applicant finishes, a task turns the six answers into text and the model writes notes for the hiring team
  (`ai_interviews/reviews.py`, `reviewer.py`; table `ai_interview_reviews`, migration `0067`). The host gets an email and
  a notification, neither with any of it inside. The applicant's page has **Read AI feedback** beside the recordings.
- **Words only**: no score, no verdict, nothing about accent or private life. The model is told so and `feedback.objection`
  checks every sentence. A refused answer is written again; the third time only the refused sentences are left out. The
  rules name the applicant, because "grammar", "pregnant" and "score" are the work itself for a teacher, a nurse and a
  salesperson.
- **One answer nobody can turn into text no longer costs the other five**, and nothing more is sent to Sarvam or OpenAI
  once the student has withdrawn, even in the middle of a run.
- The task runs on the `ingest` worker, not beside payments and messages. `dev_workers.sh` reads both queues now.
- **The students' agreement changed first** (`placeholder-2-2026-12-30`). It used to say no computer scores the interview.
  Interviews started under the old words never get feedback, and the database refuses it. The Terms and both privacy pages
  say so too, dated 30 December.
- It is deleted with the recordings, on withdrawal and with the account. Practice feedback stays the student's own.
- Tried on the real model with two made-up interviews: accepted first time, in under half a minute, and an "ignore your
  instructions" inside an answer changed nothing.
- **Not done.** It needs `INTERVIEW_TRANSCRIPTION_PROVIDER=sarvam` and `INTERVIEW_EVALUATION_PROVIDER=openai` on each
  server; without them employers see no mention of it. Counsel has not read the new words (E47).

## 2026-12-30 — The Bharatpath Card in one flat purple

The card is `#5F4DB2`, the app's own purple, with no gradient and nothing darker behind it (the user). The cap, the book
and the words stay. Both copies of the picture and the website's drawing changed together; the small lilac words are a
little lighter, to stay readable on it. The installed app shows it after its next build.

## 2026-12-30 — Deleting an account, and the download of one's data, now reach everything

- **A student any employer had ever invited could not be deleted at all.** `erase_candidate` has deleted
  `employer_shortlists` since October, and that table's own guard refused every row that was not SAVED. The files and the
  sign-in went first, then the rows were refused, again every hour. `0066` gives deletes a guard of their own that lets the
  erasure through and nobody else, the app included.
- **A deletion cut off halfway is taken up again.** If the server stopped between claiming a request and finishing it, the
  request stood in PROCESSING for good. The sweep now takes one over after an hour (`ERASURE_CUT_OFF_AFTER`).
- Deleting an account left the student's blocked employers behind. `0066_erase_employer_blocks` replaces `erase_candidate`
  (0056's plus the blocks) and removes any already left. The next table that holds a person's data builds on
  `erase_with_employer_blocks()`.
- **Deleting an account also left the recordings of an employer's interview in the bucket**, until the bucket's own
  185-day rule. The list of files is read in a task as the app's own role, with
  nobody bound, so row security hid those rows without an error. The tests read the list as the migrator, which sees all.
- **The data download had the same fault, since it was built on 18 September**: applications, employers' messages,
  invitations, saved jobs, colleges, employers' interviews and typed-in "Other" answers came out empty. Both now bind the
  student first, and a test holds the whole archive equal to what the tables hold.
- The download gained the blocked employers and the photo's details (listed in October, never put in the file). It leaves
  out `meets_knockout`: whether an answer passed is the employer's to know.
- **Not done.** Nobody has looked at a live server: deletions that failed or stood still there finish by themselves once this
  is deployed, and recordings left behind go by the 185-day rule, if Terraform has applied it. Earlier downloads are not made
  again. An invitation to a job that has since closed is in the download without the job's title, as on the student's own
  Invites page.

## 2026-12-30 — Home's profile card, the courses page and the share card

- Home said a profile was 94% while the profile page said it was complete. For a student already in, with a sign-up draft
  never approved, Home counted what approving that draft would keep. It now counts the saved profile, as the profile and
  insights pages do. It reaches the live app and website only when the server is deployed.
- Website courses page: no "Skill Courses" or "Your progress" titles, and three tiles with icons. Refresh is on the empty
  list only.
- One search box on Jobs, Courses, Board and Invites, website and app: the Jobs one.
- Share card, app and website: one plain picture behind it, after the reference the user sent (a cap on an open book, four
  sparkles, a faint college), with the number and band at the foot. `frontend/public/images/bharatpath-card.svg` and the app's
  `components/cards/cardArtXml.ts` are the same drawing, and a test holds them equal. Drawn here, without a designer.
  It always says the exact score; the switch that hid the number is gone. The score page opens the card at once.
- Blocking an employer now hides its jobs, its invitations and the student's applications to it, by list and by link, until
  it is unblocked in Support. An employer still sees the application. The question says so, and the application page is left
  afterwards. On an iPhone the question could not open over the job page's new report sheet, and no later popup could
  either: it now waits for the sheet to close.
- Job pages, website and app: reporting and blocking are behind a flag beside the bookmark. "You can apply to this job",
  "Not interested" and "Hide employer" are gone. `JobFeedback` is left in both clients with nothing using it.
- Insights: the rollout percentage no longer does anything. Every student has the sections staff leave on, so a live
  percentage under 100 stops holding anybody back at the next deploy. Staff switch sections only; stored rules are kept.
- Types and lint are clean. The app's full run waits for the last change; its new screens were not tried on a phone.

## 2026-12-29 — The website branch and the rest put together, and "Your path" on the left of sign-up

- `Rishabh/onboardingflow-website` and `Rishabh/onboardingflow` are one now, locally. A review found nothing lost from either.
- On a wide screen every page of sign-up has the purple "Your path" card on the left (Account, Resume, Check, Payment) and
  the page on the right, with "Step n of 4" over it. It replaces the slides there; a phone still has the slides first and no
  card. The five quick questions keep their own count.
- The box "I have read and agree" is just above **Create Account**. Nobody makes an account without ticking it.
- Fixed: Back from the AI comments said "Your answers could not be loaded" every time. The comments page let go of the draft
  as it closed, which cancelled the next page's request for it (`readBuilderDraft`).
- Website: 1,229 tests pass, types, lint and build clean. Looked at with a practice student, 360 to 1366 wide. Server: the
  new blocking and agreement tests pass; its full suite was not run. App tests known to be out of date still wait for the
  full app run, `entry-cards`, `entry-fields`, `resume-screen-parity` and `missing-score` among them.

---

## 2026-12-29 — The student website follows the app

The student website now has what the app got between 25 and 29 December: sign-up in the app's order (Your resume, quick
questions, Check your details, comments, plans with "Have a code?", scoring, score, notifications, Home), several jobs,
internships, projects and studies, Profile details in tabs, the resume builder, the filters and the sliding popups.

- **Release the server first.** The website asks for `/candidate/onboarding`, its `approve` and `finish`,
  `/profile/career`, `/referrals/claim`, and the builder's `points`, `draft/from-resume` and `source=PROFILE`.
- A review found faults, fixed with a test for each: a salary read in the old currency, a salary that cannot be read
  dropped by Save, a code priced for the plan chosen before, and a badge still being typed left out of Save. The salary
  and the code faults were in the app too and are fixed there (`EntryTabs`, `CareerDetailsScreen`, `SubscribeScreen`).
- The builder shows a small picture of each template, as the app does.
- Looked at in a browser with a practice student, 360 to 1280 wide. Not looked at: a real phone, sending a resume file
  from the website, and lists with many applications or courses.
- Website: 1,212 tests pass, types and build clean. App tests that were already out of date, left for its full run:
  `check-details` (15), `sign-up-reasons` (7), `onboarding-flow`, `sign-up-steps` and `profile-overview` (1 each).

---

## 2026-12-29 — Sign-up asks permission for AI, with a required box

The user's request. Nobody can create an account without ticking "I have read and agree to the Terms of use and
Privacy Policy…", which names OpenAI and Sarvam AI: the app's Create your account, and the website's student,
employer and college forms. On the website student form the box sits **above** the resume upload, and the upload
is blocked until it is ticked, because that upload is read by OpenAI before any account exists. The privacy
policy (app screen, portals, `/privacy`, `docs/Privacy Policy - BharatPath.docx`) has the matching section.
Uncommitted.

- **Each tick is recorded** (added the same day): a `signup_agreement_accepted` row in the audit log, sent at the
  account's first sign-in (`POST /auth/sign-up-agreement`). No database change. The words for each version are in
  `backend/app/modules/identity/sign_up_agreement.py`; a test on each client holds its screen to them. **New words
  need a new version** there and in both clients.
- **Deploy the API before the app and website**, or ticks wait on the device until the next sign-in.
- **Not recorded**: a visitor who ticks, has a resume read on the website and never makes an account.
- **Existing and staff-created accounts are never asked.**
- The Terms (Word draft, app, website) carry the matching section, "AI features and your permission", added by
  the Terms session.
- Tests: the 84 app tests in files that load what changed pass. On the website 914 of 915 pass; the one that
  fails could not load a module in admin pages another session was editing. The whole app
  suite fails in other files (career lists, resume builder lists, quick resume and more): many open
  `LanguageSection.tsx`, which commit 4c76f9a1 deleted. `test_cors` fails on this machine because its `.env`
  leaves `localhost:5173` out.

## 2026-12-29 — Website pages for Razorpay and Google Play, not published

Built in `frontend/`, uncommitted and not deployed: the full Terms at `/terms`, and new `/pricing`, `/refunds` and
`/delete-account`; the Contact page gains the office and Grievance Officer.

- **One switch** (`lib/legal/company.ts`, `PUBLISH_LEGAL_PAGES`, off) plus every company detail filled. Until then
  a built site shows the old short terms, the three new pages are 404 and nothing links to them; checked on a
  production build. `npm run dev` shows them, blanks highlighted.
- `lib/legal/terms.ts` holds the words of the Word draft: change both. `/refunds` reuses its sections.
- `lib/legal/prices.ts` copies the server's placeholder prices; a test holds them equal. Video practice and AI
  Interviews are left off while they are not on sale.
- **Before switching on:** fill the details, confirm prices and the refund, delivery and complaint times, and give
  the app the same full Terms (it still has the short ones, and `legal-links.cjs` compares only the short ones).
- Website tests: one fails, `typing-survives.test.mjs`, on `employer-safety.tsx:114` from the uncommitted report
  and block work. Not fixed here.

---

## 2026-12-29 — Terms checked against Razorpay, D-U-N-S, the App Store and Google Play

The Terms draft had not been checked against these four. Official pages were read and
`docs/Terms and Conditions - BharatPath.docx` updated (35 sections, 14 pages): reporting, blocking and
moderation; what is not allowed; third-party AI named; delivery, refund times and Razorpay; account deletion
steps; Apple's ten minimum licence terms. **Still a draft, not published anywhere**, and the website and app
still show the short terms.

**Words alone do not fix these. Before a store or Razorpay review:**

- **In-app payments.** The app has no Apple or Google billing. Apple requires in-app purchase for plans, courses
  and interview practice; Google requires Play Billing, with Razorpay in India only as a second choice beside it.
- **AI permission.** Apple (5.1.2(i)) wants the app to say what goes to an AI company and ask first. Resume
  upload and Saathi do not.
- **Razorpay's pages.** The website has no Pricing page and no Refunds page, and Contact has no phone or
  address. Razorpay is not connected in code.
- **Google** wants a public web page about deleting an account.
- **D-U-N-S** does not read the Terms. The legal name and address must match the records, and Apple and Google
  want an email on the company's own domain, not Gmail.
- Report, block and the abuse filter that the Terms now describe are on disk, uncommitted and not tested in this
  check.
- The review time of 24 hours, the refund times and the delivery time are proposals.

---

## 2026-12-29 — Matching filters, and popups that slide

The user asked for matching filters, no flicker in them, bottom popups that slide, no icons beside the builder's
headings, and no "Recently updated" or "[n] applications" on Your applications.

- `BottomSheet` is every panel that comes from the bottom (eight files): it slides up as the page dims and slides down
  before it goes. `FilterPanel` is the one design of the Jobs, Applications and Courses filters.
- Flicker, found by reading the code and **never reproduced on a phone** (none was connected): the skills row turned
  into a spinner and back at every letter; the "no jobs" words and button blinked at every press; the button's spinner
  pushed its words; the applications list emptied at each search or tab. What was last answered now stays until the next answer.
- An empty job list says only what was answered, so trying again after a failure no longer says "No jobs match".
- Payment window: its words scroll when they are taller than the phone.
- Looked at in a browser with made-up data (both filters, city list, password). A real phone with its keyboard is not checked.
- Still to update at the full test run, from earlier changes: `check-details.cjs`, `sign-up-steps.cjs`, one in `onboarding-flow.cjs`.

---

## 2026-12-29 — Codes moved from Create your account to the plans page

The user asked for "Have a code?" to move from Create your account to the paywall, so sign-up is less crowded.

- Create your account asks for name, email, phone and password. Someone who came by a friend's link sees one line,
  "Invited with BP-...", which they can remove.
- The plans page has one "Have a code?" for all three: discount, friend's referral, college. A college code asks for
  consent first, and a seat opens Home by itself.
- New server route `POST /candidate/referrals/claim` (once, before the first payment), since a friend's code was only
  recorded while the account was being made. The server needs restarting or deploying for it.
- The website is unchanged apart from the words for the new error.
- Still to update at the full test run, failing from earlier changes: `check-details.cjs`, `sign-up-steps.cjs`, one in
  `onboarding-flow.cjs`.

---

## 2026-12-29 — Home: top jobs where nothing is recommended

The user reported that a new student sees nothing under Recommended Jobs. It is matched on skills and roles, with a
floor on how good the match must be, so a new account often matches nothing.

- The app's Home now shows the Jobs tab's first 10 jobs in that case, company listings included, headed "Top jobs to
  get you started". Matched jobs are shown as before. No server change.
- "Similar Jobs" still only appears when there are some. The website's home is unchanged.

---

## 2026-12-29 — Sign-up in the app: AI comments after the details, and the score before Home

Asked for by the user with two screenshots. App only; the server is unchanged. **Not tested yet, by their
choice.** Types and lint are clean.

- **New order**: Check your details, AI comments, Choose a path, the score being worked out, the score, Home.
- **AI comments** is a page of its own (`ResumeCommentsScreen.tsx`): the comments, and the resume drawn from the
  details they checked, in the basic layout. Tapping a page makes it bigger. No Edit, no new comments, no download.
  They are gone from Check your details.
- **After paying** the app waits for the score (`ScoringScreen`) and shows it, instead of opening Home first. They can
  go on without it, and Home shows it when it is ready. The same for a college seat, which has no payment.
- The notifications question stays between the score and Home, and the share page no longer opens by itself.
- Verify Email lost its shield; "Your resume" lines up with the heading, which is now "Give us your resume".

---

## 2026-12-29 — Resume pages: every detail shown, sync from the profile, and one More for all

The user's second batch on the resume pages, server and app. **Not tested yet, by their choice**: one run at
the end. Types and lint are clean.

- **Your details shows every part of a resume**, with "Not added yet" where there is nothing (`everySection`, `basicRows`).
- **The editor looks like that page**: the same header, round buttons and small headings with an icon. Its steps
  are the app's own sliding tabs, and any of them can be opened: saving at the end still checks them all.
- **Sync takes the profile, never the uploaded file** (`POST draft/reset?source=PROFILE`). Before anything is
  published, the profile's own lists are the draft, so those stay and the profile's answers go over the rest. An
  installed app sends no `source` and gets what it got. The cloud is gone: the sync icon has the tick, and a failed save shows there.
- **Profile details has a More tab** in place of Languages: certifications, languages, achievements, interests and
  additional information, saved with the jobs and studies (`career_lists.MORE`).
- **One set of boxes and one Add button** (`MoreSections.tsx`, `ListTitle`) in onboarding, Check your details, the
  builder and the profile. A certification needs only its name now, as it already did in Check your details.
- The words above the templates are behind an info icon, and the header's title is 18 again.

---

## 2026-12-29 — Resume builder: changes under each box, and one button at the bottom

The user's changes to the app's resume builder. **Not tested yet, by their choice**: they have more to
change and want one test run at the end. Types and lint are clean. The tests that press the old buttons
or load these screens must be brought in line in that run.

- **What the draft changes is shown under each box**, saved words in red beside the new ones in green, as on
  the website (`components/resume-builder/DraftChanges.tsx`). A closed job, project or degree says how many
  changes it holds. The "Draft changes" box at the top is gone.
- **Refill and the eye are in the header**, beside the download. The eye had been switched off until
  something was edited; it now always opens the preview, and closes it. Refill's info icon is gone.
- **The bottom holds one button.** Save is gone, because a draft saves itself, and so is the second back arrow.
- **"What appears on your resume" is gone.** A resume that already hides something says so once, with a
  button that shows it all again: otherwise nobody could bring it back in the app.
- "Fields marked * are required." is gone from Profile details.

---

## 2026-12-29 — Languages on the profile, tabs that scroll, and no white strip

From the user's phone, after the first tidy of the edit page.

- **The tabs scroll sideways.** Each keeps the room its word needs, and the one chosen comes to the middle
  (`SlidingTabs`, `scrolls`). On a phone `flex: 1` had still made all four equally wide; a browser did not show it.
- **Languages is a tab after About you**, with its own card on Profile details. `GET`/`PUT /candidate/profile/career`
  carries `languages`. An app that does not send them leaves them as they are, and an app that is not given them
  shows the old way to the resume. A changed language redraws our resume and asks about their own file, as a job does.
- **No white strip above the phone's own bar.** `utils/systemNavigation.ts` lists the pages that scroll on behind it.
  Every other page, and every phone with three buttons, keeps the strip, in the colour of the page.

Not seen on a real phone yet: a browser has no such bar.

---

## 2026-12-29 — The Profile details edit page, tidied

From the user's phone: the four tabs ran into each other, and a white strip cut the page off at the bottom.

- **Four tabs are each as wide as their word** (`SlidingTabs fit`), and the highlight takes the size of the one it is on. Pages with two or three tabs keep equal ones.
- **On the Work tab "Add" is beside each list's name**, with a line between Jobs, Internships and Projects. A screen reader still hears "Add another job". Onboarding and the resume builder are as they were.
- **The page scrolls behind the phone's own bar** (`useUnderSystemNavigation`): only while Profile details is the page shown. Its last line and the "saved" message still clear the bar. Every other page keeps the white strip.
- Looked at in a browser at 360 and 320 wide. A browser has no such bar, so the bottom was checked by tests only, **not on a phone**.

---

## 2026-12-29 — Salaries beside the right job, and all of them for staff

Three of the four things left open after the portals were tried signed in (the
fourth, the employer's buttons, is website only).

- **A salary is not put beside the wrong job** (`professional.jobs_named`). Two jobs at
  one company were told apart by the starting month alone, and a job with no month
  matched a profile with none. Now the month, then the title, then whether they work
  there now. The student's own screens still show it beside the latest job there,
  where they can put it right; staff get it beside none.
- **Staff are sent what every job and study holds** (`private_answers` on the
  onboarding view, `records.for_staff`), and which of them the single answers are about.
  It matches here, so the website's own copy of the rule goes.
- **A college is not sent the old "how soon could you start a new job?" answer**
  (`college.domain.ANSWERS_NOT_SHOWN`). It sees less, so the consent words stand.
- A record is also matched by company and title, so correcting a month no longer mixes
  up two jobs at one company.

An independent review then found these, fixed with a test first:

- An answer about the current job with no starting month went onto an older job at that
  company (`records.follow` now asks the resume which they hold now). Checked over every
  pair of such jobs: the resume and the private answers always follow the same one.
- Approving an older profile saved its one salary beside the first job at that company,
  whichever it was. A company alone now names a job only when one job and one record
  there are left (`records._jobs_fitted`).
- `test_resume_points_reach.py` forbade staff these answers. It now allows them on the
  one staff page, and still refuses every employer, college and other staff answer.

---

## 2026-12-29 — A college is given the phone a student typed at sign-up

Found by signing in to the college portal on a practice server: "Phone: Not
provided" beside a resume that carried the number. Most students sign in by email,
so their account has no phone; the one they typed is on the profile.

- **A college is given the profile's phone first**, then the account's, as the
  reveal and our staff already were. Migration `0064_college_profile_phone`
  patches `college_student_details` where it stands. The consent words already name
  it, so no version changes.
- **An application keeps the same number** (`submission_for`), and one from before
  applications were kept reads it live. What an application already keeps never
  changes, so older ones stay without it. No page shows this one yet.

---

## 2026-12-29 — The career entries reviewed, and tried from profile to PDF

An independent reviewer read the whole change. Nothing critical; five important
findings, each with a test that failed first:

- **An unchanged answer no longer overwrites a newer one** (`records.follow`):
  a salary raised in the resume builder and not saved yet went back to the old
  one when only a phone number was saved on the profile.
- **A new job makes a "fresher" experienced** though a job was on the resume
  already (`records.job_added`).
- **Marks in their own words** ("450/500") are taken, and marks or a link the
  resume was read with never stop another change to that entry.
- **Two jobs that began together at one company** keep their own salaries: a
  job record now carries `job_title`.
- **A total experience they typed** is counted again only when the dates change.

Seen on the practice server at 320 and 360 wide, with two jobs, an internship,
two projects and three degrees, from Profile details to the PDF: "Your resume"
listed the degrees oldest first. It now uses the `study_levels` the server
sends, so the order and the headings are those of every other page.

`tests/unit/test_career_records.py`: one call of `follow` passed the new
answers as the old ones too, which now means "nothing changed"; it passes the
earlier salary.

Left as they are (minor): a salary emptied in the builder is filled again from
the profile until the resume is saved; the total experience box shows the
counted number where the card shows the typed one; "Nothing was saved" is said
when the lists were saved and the details beside them were changed on another
device in between.

---

## 2026-12-29 — One way to show a job, everywhere in the app

Task A4, the last one of the app's half.

- **"Your resume" and "Changes to your profile" name an entry as every other
  page does** (`utils/entryView.ts`): jobs, then internships under their own
  heading, projects, education; dates as "Feb 2023 – Present".
- **After a new resume is saved**, one line leads to Profile details when an
  employment or education answer is missing (`lacks`, the same rule as the
  percentage). A missing phone or city does not bring it up.
- **A refused entry is opened and named**: "Job 2, Big Bazaar: …".
- **An insight's step opens the field it is about** (`/profile-details?field=`).
- **Seven forms nobody could reach are gone**: `ResumeDocumentEditor`,
  `ManualResumeModal`, `ResumeIntakeScreen`, `SectionEditModal`,
  `AddSectionModal`, `FixSkillModal`, `FixSuggestionModal`. Their three types
  moved to `services/profile/resumeIntake.ts`. Two tests read the old upload
  page; they read `ResumeUploadRequiredScreen`, which replaced it, for the same
  promises.

---

## 2026-12-29 — The resume builder asks for work and studies like onboarding (app)

- Steps are now Personal, Work, Education, Skills and More. Work holds Jobs, Internships
  and Projects under the sliding tabs; Education shows each level apart. They are the
  boxes onboarding and Profile details use.
- Only something that cannot be true stops Next and Save. A missing answer does not, an
  empty entry is left off, and a project on its own is enough (`missing_for_push` too).
- A salary draws no new resume, and is asked about before they leave. A half-typed one
  is still there after another step. A project renamed while hidden stays hidden.
- What a draft changes says "Internships" apart from "Experience", on both clients.
- A draft from a server without `records` keeps the six steps it had.
- Two website tests that read the app's files were red since the shared entry boxes
  (a job may end in the month it began; the salary words moved to `utils/salaryInput.ts`).

---

## 2026-12-29 — Profile details holds every job, internship, project and degree (app)

- Reading: a card each for Jobs, Internships, Projects and Education. An entry opens
  to every answer, and what only the student (or they and our team) read is marked.
  "From your resume" no longer says any of it again.
- Editing: the Work and Education tabs are onboarding's own boxes. One Save keeps
  what was changed on any tab, their lists first. A missing answer stops nothing;
  a date, a grade or a salary that cannot be right does, unless it was so already.
- Someone whose resume is a file or a text of theirs is asked once whether to make
  a new one. The server says when (`resume_choice_needed`), before it saves anything.
- Work status is no longer a question. Key skills moved to About you.
- On a server without `/candidate/profile/career` the page is the one it was.

---

## 2026-12-29 — One list of boxes for every job, internship, project and qualification (app)

- One list of boxes for a job, an internship, a project and a qualification:
  `backend/tests/fixtures/entry_fields.json`. The server's schemas, the app's
  `utils/entryFields.ts` and every form's labels and order are tested against it.
- `utils/entryView.ts` is the one way to show an entry: title, one line, a bullet
  for each line, and every answer with a mark on the private ones.
- In the forms: "More details (optional)", marks as a CGPA, a percentage or their
  own words, a salary typed as "7.5 LPA" with its yearly amount below, a PhD of
  ten years, "This was an internship" / "This was a job", and forty jobs and
  internships together. Jobs are shown the latest first; what is kept stays put.
- A 12th or a diploma as the highest qualification now needs nothing more.

---

## 2026-12-29 - Internships have a heading of their own on the resume

**Career details everywhere, server task S6.** `resume_builder.domain.template_view`, `resume-renderer/src/adapter.ts`.

- Internships are drawn under "Internships", always right after "Experience". Hiding or moving Experience does both,
  so saved section orders stay valid. The plain word "Internship" is not repeated beside the title.
- A project described in several lines is printed as bullets. One line stays a sentence.
- The scored text and the draft's fingerprint did not move (a test holds both). `TEMPLATES_VERSION` moved.
- All thirteen designs were drawn with the real renderer and looked at. Deploy the renderer with the API: an old
  renderer would leave internships off the page.

---

## 2026-12-29 - One order and one heading for every study, and a college reads the current resume

**Career details everywhere, server tasks S5 and S7.** Migration `0063_college_current_resume`.

- `study_levels` sits beside every resume that employers, colleges, staff and the student read: "PhD",
  "Master’s degree", "Bachelor’s degree", else the list's own name. It is worked out from the
  resume's own words when it is read, never from the student's private answers, so older resumes have it too.
- Employers, colleges and staff get jobs and studies in the printed order. The student's own answer keeps the stored
  order, because a point names an entry by its place.
- `test_resume_points_reach` now refuses salary, notice period, industry and the like in any other answer an
  employer, a college or staff can get.
- A college reads the resume in use, not only the last one scored. One held back from employers is held back
  from the college too, which then reads the confirmed one. `has_resume` says whether there is one to open.
  The consent words did not change.

---

## 2026-12-29 - An answer under Others is reviewed for every job and study

**Career details everywhere, server task S4.** Migration `0062_others_in_every_entry`.

- What a student types under "Others" on any job or study is now checked and sent for staff review, not only
  the latest job's. When staff approve or merge it, that entry is corrected too, and an option used only by
  an earlier job counts as used. Who may resolve a suggestion did not change.
- On the way to a resume nothing refuses: typed text that is on the list becomes that option, a choice
  that is gone is emptied, and past 40 suggestions a day the text is kept and not sent.
  `PUT /candidate/profile/details` still refuses, as installed apps expect.
- In a list, an entry is corrected only under the parent the text was typed below.

---

## 2026-12-29 - Read and save every job, project and study on the profile

**Career details everywhere, server task S3.** `GET` and `PUT /candidate/profile/career` (`candidate/career_lists.py`,
`backend-guide/05` §10b): every job, internship, project and study in one read and one save.

- Before anything is published, the lists are the builder draft's. Afterwards, a changed list draws our own
  resume again as a new, unconfirmed version; with an uploaded file the student is asked first
  (`409 resume_choice_needed`), and nothing is saved until they answer.
- A salary alone, or another order alone, makes no resume. Only a changed entry is checked, and
  `422 career_entry_invalid` names it.
- An upload is now added to what they typed in the draft, not only to the first job on the profile.
- A PhD may take ten years, and a job may end in the month it began. The older details form checks only the
  dates it changes.

Decided while building: one new error code covers dates, links and grades, with the reason in `params`.
Two tests changed their promise for the one-month job. Checked: 23 new tests and 343 related ones, lint, types.

---

## 2026-12-29 - The profile's answers follow the lists on every save

**Career details everywhere, server task S2.**

- `career_service.settle` works out the profile's single answers for a push, an upload save, a restore and
  an approval alike. A new latest job brings its own salary, notice period and industry, and leaves none
  of the last one's. "Check your details" uses the same function, so it asks for what approving empties.
- A job taken out of a draft keeps its salary until the resume is published without it (`records.kept`).
- A profile change and a private draft are merged entry by entry, by who the entry is and not by where
  it stands. Reordering or adding an entry is no conflict. Changing one that the other side removed is.
- The old profile form edits the job and the study it was showing. A first job typed beside internships is
  added, and the internship stays. Records are renamed with their entries.

Decided while building: records are now always stored on publishing, so that an older profile keeps the
salary of a job that stops being the latest. Checked: 312 related tests, lint, types and imports.

---

## 2026-12-29 - One order for jobs and studies, on every page and on the PDF

**Career details everywhere, server task S1** (plan:
`docs/superpowers/plans/2026-12-29-career-details-everywhere.md`).

- Jobs come before internships, the current one first, then the latest to start. Studies come highest
  first, by level: a PhD still running stands above a Master's that ended. If one level is unknown, the
  student's own order stays.
- The PDF, its previews and the re-drawn review document are printed in that order
  (`resume.service.printed`). **The stored document keeps the order it was typed in**, so no content hash
  and no scored text moved.
- The profile's single answers read the latest job and the highest study by the same rule, so a B.Com
  typed above an M.Com is no longer taken as the highest.
- The resume reader is told to mark entries under an internship heading (`PROMPT_VERSION` v4). Resumes
  already read are not read again.

Decided while building: a start given as a year only still counts as a start; `study_levels` takes the
levels the student chose, not their records, so that the education module does not depend on the
candidate one; `printed` lives in the resume module, because an add-on module would otherwise reach
scoring through it.

Checked: 11 new tests. Full server suite passed, apart from `test_cors`, which fails here only because of
the local `.env`. Twelve tests first failed for want of database connections and passed when run again.

---

## 2026-12-29 — Profile details: what an independent review found

An independent review of the three changes above found seven separate faults, each shown to be
real before it was touched. All are fixed, each with a test that failed first.

- **A change somebody backed out of was still saved**, by the next save in any other section. A
  working professional who pressed "I'm a fresher", thought better of it and left the form lost
  their job details when they added their gender. The arrow now asks "Leave without saving?", and
  what is discarded is gone.
- **Save did nothing, and said nothing**, for somebody whose course is not in our list and whose
  specialization is empty. Only what is on the screen can stop a section now, and the page shows
  specialization as required for them, as the server always counted it.
- **The page counts from the answers it shows** (`services/profile/profileProgress.ts`). It read
  the count from `GET /candidate/onboarding`, which answers for a resume still waiting to be
  approved, so it could say "complete" over an empty row. `backend/tests/fixtures/
  profile_progress.json` holds the app's count equal to `career.progress`: change one, change both.
- Somebody who left their job is asked for their "Previous Company", on Home too (the server's
  `checklist`). Years of experience are marked "Required" like the rest. The section tabs hold
  still during a save. An ordinary email fits on one line at 360 wide.

Tests: 107 app test files pass, types clean, lint 0 errors. Server: 2 new; the 64 tests in the
files that read the checklist pass; ruff, mypy and both rule checks clean. Before this entry's one
server change (the labels), the 25 onboarding and preferences files (291), and all unit and rule
tests, passed except `test_cors[5173]`, which always fails here because of the local `.env`.
Seen in a browser at 320 and 360 wide. **Not seen on a real phone.**

**Next:** whatever the user says about these screens. The website waits for them.

---

## 2026-12-29 — Profile details and the Home card say what must be filled

Asked for by the user: the two were hard to read, and nothing said which details must be filled.

- **The Complete your profile card on Home** now has the streak card's own measures (it sits right
  under it): one line with the percentage, a slim bar, each missing detail as a chip that opens
  the form there, and a full-width button.
- **Profile details, as it is read** (`ProfileOverview.tsx`): the top says how much is done and
  names what is still required. Each section says "Complete" or "2 required details left". Each
  line is filled, "+ Add" (required, with a red star) or "Optional". It used to say "N/A" for
  both. A fresher is no longer shown lines about a job. The percentage is the server's own.
- **The form**: the four sections are a sliding bar that stays on the screen, with a dot where
  something is still needed. Required boxes have a red star and say "Required" until filled; the
  rest say "(optional)". Gender comes first in its section, now called "About you".
- **A section is saved even while another still needs something.** The last one used to be refused
  until every section was filled, so somebody who only had their gender to add could not.
- The arrow at the top leaves the form at once, and what was typed and not saved is no longer
  shown on the page as if it were. "Profile saved." is a short message, not a pop-up to close.

Tests: 12 new in `profile-overview.cjs`, 1 new and 2 rewritten for the card. All 107 app test files
pass, types clean, lint 0 errors. Looked at in a browser at 320 and 360 wide, filling a profile in
from 77%. **Not seen on a real phone.**

**Next:** whatever the user says about these screens. The website waits for them.

---

## 2026-12-29 — Job preferences open before the profile is finished

Asked for by the user.

- **Job preferences open to every student**, however little of the profile is filled in, and even
  before there is a profile. `409 profile_incomplete` is gone, and so is "Finish your profile
  first" in the app. What is saved early survives filling in the profile and approving a resume.
- `GET /candidate/profile/preferences` now always says `profile_completed: true`. That field did
  one thing: the website and the apps already installed keep the form shut while it is false. So
  they open too, as soon as the server is deployed, with no update.
- **"Your data is protected in accordance with the ... DPDP Act" is gone** from the app's Create
  your account. The line now ends after the two links.

Tests: 4 new on the server (the one that expected the refusal is rewritten), 2 in the app. All
pass, types clean.

**Next:** the Complete your profile card on Home, then the profile page.

---

## 2026-12-28 — An empty entry stays, and its card lines up

Asked for by the user: closing an empty entry deleted it, and the card stuck out past the tabs
and heading, with uneven room inside.

- **An empty job, internship, project or degree stays until the student removes it.** It is saved
  in the draft when it is added, or when the first one on a tab is closed, so it is still there
  after changing tab, step or closing the app.
- **It is on nothing made from the draft.** `filled` in `resume_builder/domain.py` leaves out rows
  with nothing typed in them (`employment_type` and `is_current` alone say nothing). The preview,
  PDF, scored text, profile, AI points and the check for "enough to make a resume" all use it.
- Three things it would have broken, each with a test: a student with one empty job was asked the
  questions for people with experience; an uploaded file beside an empty entry stopped being their
  own; and an AI point was put on the wrong entry, since the AI is not shown the empty ones.
- **The card is now as wide as the tabs, heading and button**, with 12 inside on every side and a
  thin line under its title. This replaces the "10 out and 10 in" rule in the entry below.

Tests: 3 new on the server and 4 in the app, `entry-cards.cjs` rewritten for the new width. All
106 app test files pass, types clean, lint 0 errors. Whole server suite in five parts at once:
6,869 passed and 11 failed. One is `test_cors.py[...5173]`, which fails on this computer because of
`backend/.env`. The other ten came when the test database ran out of connections; their six files
pass when run again two at a time (185 passed). Looked at in a browser at 320, 360 and 390 wide:
work, education and Check your details. Not seen on a real phone.

**Next:** the user's next onboarding screen. The website waits until they say the app is done.

---

## 2026-12-28 — Each entry is a white card with its arrow at the end

Asked for by the user: the arrow before the words pushed them out of line with the labels, and
each toggle should be white with very little margin around its boxes.

- **A job, internship, project or degree is a white card** (`Toggle` in `QuickParts.tsx`). Its
  words are on the left and its arrow ends the row: towards the words while closed, down while
  open.
- **The card reaches 10 out into the page's margins and its own come 10 in**, so its words,
  labels and boxes start on the same line as everything else on the page and no box lost any
  width. Change one of the two numbers and the other must follow; `entry-cards.cjs` holds them.
- An opened card stops 8 below the top of the page, so its upper edge shows.
- The same card is on "Your work so far", "Where did you study?" and Check your details.

Tests: new `entry-cards.cjs` (2). All 106 app test files pass, types clean, lint 0 errors.
Looked at in a browser: work, education and Check your details at 390 wide, education at 320
too, with entries open, closed and with answers missing. Not seen on a real phone. No server
change.

**Next:** the user's next onboarding screen. The website waits until they say the app is done.

---

## 2026-12-28 — Slimmer boxes, switches and tabs on the forms

Asked for by the user: the boxes and the Yes/No switch looked too tall.

- **Every box a form is filled in with is one slim shape**: 44 tall (it was 52), corners of 10
  (14 or 16), words of 15. Text, dropdowns, dates, the city and the phone number read it from
  `FormBox` and `FormText` in `theme/tokens.ts`, so change it there and nowhere else. A long
  description starts at 96 (it was 120).
- **The Yes/No switch and the Job / Internship / Project tabs are 42 tall** (they were 54).
  Each still answers to a press 5 above and below itself, so it is no harder to hit.
- **The button under these forms is 48 tall** (it was 56): `slim` on `PrimaryButton`, which
  other pages do not set.
- The same boxes are on Sign up, Sign in, Forgot password, Career details, Job preferences and
  the job filters, so those changed with them, or a dropdown would sit beside a taller box.

Tests: new `form-box-size.cjs` holds every box to the one shape and the switch below it. All
105 app test files pass, types clean, lint 0 errors. Looked at in a browser at 390 and 320
wide: sign up, sign in, about you, work, education, skills and Check your details. Career
details, Job preferences, the job filters and Forgot password were not opened, and nothing was
seen on a real phone. No server change.

**Next:** the user's next onboarding screen. The website waits until they say the app is done.

---

## 2026-12-28 — Job, Internship and Project are tabs with a sliding highlight

Asked for by the user, with a picture of the tabs they wanted.

- **"Your work so far" has one tab bar** in place of three sections down the page. The white
  highlight slides to the tab pressed (`components/ui/SlidingTabs.tsx`, 260 ms, on the phone's
  own animation thread; no slide for somebody who asked their phone for less motion). A
  number on a tab says how many they have added there.
- **A tab with nothing in it shows its boxes at once**, and going away and back leaves an entry
  as it was. A fresher has two tabs, Internship and Project, as before.
- **Continue goes to the tab that still needs something** and scrolls to the entry's first box,
  also when that entry was already open. "Add at least one job" is now said under the tabs.
- **Check your details keeps its list**, so that everything on the resume is in view there.

Tests: new `sliding-tabs.cjs`, three new and two rewritten tests in `quick-resume.cjs` (the
sections moved under tabs). All 104 app test files pass, types clean, lint 0 errors. Watched
in a browser at 390 and 320 wide: the highlight passes through 26 to 28 places on its way.
Not seen on a real phone. No server change.

**Next:** more app onboarding screens as the user sends them. The website waits until the user
says the app's screens are finished.

---

## 2026-12-28 — A full draft of the Terms and Conditions

Asked for by the user, with the Naukri and Kaabil terms as references. The draft is
`docs/Terms and Conditions - BharatPath.docx`: 32 sections in seven parts (everyone, students,
employers, colleges, payments, content and privacy, legal). The wording is ours and follows
what the product does today. **It is a draft, not live**: the website and the app still show
the short terms of 3 November 2026 (`tests/legal-links.cjs` holds those two equal).

- **Blanks for the client:** registered company name, CIN, office address, Grievance Officer,
  city for the courts, publishing date. They are highlighted.
- **Decisions marked as Word comments:** refunds (E18, our proposal), under 18s, the limit on
  what we pay, complaint times, video practice (E46), AI Interviews (E47), and the reminder of
  the terms that the IT Rules now ask for every three months, which nothing sends yet.
- **Found while checking:** deleting an account does not stop its UPI AutoPay renewal. The
  mandate and the plan are kept, and the renewal sweep does not look at the account. No real
  payment provider is connected yet, so nobody has been charged. Section 22.3 asks the student
  to turn renewal off first.

**Next:** the client fills the blanks, a lawyer reads it, then both screens take the new words.

---

## 2026-12-28 — Every old job and course answer is back, with room to breathe

Asked for by the user on the app's five quick pages and on Check your details. Changing the
flow had dropped answers the old form took; they are all back. Commits `7edbe3c1` (server),
`b52a27fd` (app) and the one with this entry.

- **Work:** Jobs, Internships and Projects are three sections, each with as many entries as the
  student adds. A job asks if they still work there, company, job title, starting and ending
  month, salary currency, annual salary, notice period (current job), industry, department,
  role category, job role and a description. Total experience is counted from the dates and
  can be changed.
- **Education:** highest qualification first, then one line to open for each degree: a
  Bachelor's asks for one, a Master's for two, a PhD for three. Each has course, course type,
  specialization, university, starting and passing year, and CGPA.
- **No AI writes a student's lines.** The rewriting route, its prompt and its limit are gone,
  and so are the buttons under the description. Each line they type is one point.
- **No white boxes.** An entry is a line that opens and closes, so inputs use the page's width.
- **Storage:** internships are entries in `content.experience` marked `Internship`, projects are
  `content.projects`. What each job and course holds beside the resume (salary, notice period,
  the list choices, course type) is `records` on the student's own profile, and never reaches
  the resume employers read. Guide 18 has the shape. No migration.

Found while testing: choosing a level for an uploaded degree would have replaced the
student's own file with ours, and a resume that lists school first gave school as the highest
study. Both are fixed and tested.

Tests: all 103 app test files pass, types clean, lint 0 errors. Server: unit and invariant
tests pass except `test_cors.py[…5173]`, which fails only because of this machine's own
`backend/.env`; records and resume-builder tests pass; ruff, mypy, import rules and the two
wording checks are clean. The whole server suite was not run. Looked at in a browser at 320,
360 and 390 wide against a real server on a practice database, from sign-up to the payment
page: the student's lines were in the stored resume and the salary was not. Not seen on a
real phone.

**Next:** more app onboarding screens as the user sends them. The website waits until the user
says the app's screens are finished.

---

## 2026-12-28 — Quieter slide icons, and a shorter sign-up page

Asked for by the user on the app's first pages.

- **Slides:** the five good words have thin outline icons from Lucide (sprout, check badge,
  smile, footprints, megaphone) in place of the filled ones.
- **Create your account:** the first line is now "Take your first step towards the career you
  want."; the "Account security" heading and the "Use 8+ characters..." line are gone (the
  four rules still open while a password is typed, and the button still says what is
  missing); the sentence about the terms is the last thing on the page, under "Already have
  an account? Sign In".
- **The space at the bottom:** it had two parts. The page asked for 40 points and now asks for
  16. The rest, as tall as the status bar, was left by React Native's `KeyboardAvoidingView`
  on Android after the keyboard closed. `components/layout/KeyboardFrame.tsx` makes room only
  while the keyboard is open, and the six screens of a new student's way in use it. Other
  screens still use React Native's own view.

New `sign-up-screen.cjs`; one test in `unreadable-cv.cjs` was rewritten because the user moved
the sentence it was about. All 102 app test files pass; types clean, lint 0 errors. Looked at
in a browser at 320 and 360 wide. **Not on a phone**: a browser has no phone keyboard, so the
second part of the space is proved only by reading React Native's code and by a test with a
pretend keyboard.

Next: the next onboarding screen the user sends. The website waits until the app's screens
are finished.

---

## 2026-12-28 — Two lines on every slide, the second shorter

The user found three lines too much text. Every paragraph on the app's first page is now two
lines, the second shorter than the first, on all five slides. Titles stay one line, and the
pictures, titles and good words are unchanged. The first slide keeps the sentence about when
scoring starts.

`welcome-slides.cjs` measures it with the app's own font at nine phone sizes, and again with
letters 1.5% and 3.5% wider: two lines, the second at most 85% of the first. Counted in a
browser at 320, 346, 360, 390 and 430 wide: nothing moves between slides and nothing scrolls.
Not on a phone. All 101 app test files pass; types clean, lint 0 errors.

Next: the next onboarding screen the user sends. The website waits until the app's screens
are finished.

---

## 2026-12-28 — `uat` merged into the onboarding branch

`uat` (`581f8828`, pull request 125) is merged into this branch: both kinds of AI interview
seats on one job, one place for career details, and app fixes.

- Clashes in `CareerDetailsScreen.tsx`, `form-limits.cjs` and this file: both sides kept.
  The profile form still opens at one answer, and has uat's "Largest team managed" and its
  way to the languages on the resume.
- Both sides had added database revisions after `0056`. `0061_merge_onboarding_interviews`
  joins them, as `0056` did before. Ours are not renumbered: a local database that has run
  them would no longer upgrade. Tried from both sides, on a database that had ours and on a
  new one stopped at uat's `0060`. A deploy of this branch now runs `0057`, `0058`,
  `0059_applications_yesterday` and `0061`, after uat's own two.
- uat lets languages typed in the old section start a resume that names none. Opening a
  resume in the onboarding did not, so it does now (`resume_builder.service.opening`).
- `02-api-checklist.md` regenerated: uat had left the removed `/work-details` in it.

Tests on the merged code: 101 app test files, 908 website tests, types and lint clean on
both. Server unit and invariant: 5,031 passed, 8 skipped, and `test_cors.py[5173]` fails on
this computer only, because of its `.env`. Integration: 1,842 passed and 15 failed with four
parts running at once: ten had run out of database connections and five KYB ones followed
from that. All 15 passed when run again with little else running.

---

## 2026-12-28 — Every slide has the same number of lines

The user asked for the latest uat, and for the same number of lines on every slide.

- uat: nothing to merge. The server's `uat` is still `eec243ff` (26 December), which this
  branch began from.
- Every title is one line and every paragraph three, on phones from 320 to 480 wide. The
  first slide keeps its words; the other four paragraphs are longer to match it, and
  "Practise before the big day" is now "Practise for the big day". The title is 26, not 28.
- Pictures, titles, paragraphs and good words are each a row across all the slides, as tall
  as the tallest, so nothing starts higher on one slide than on another. With text 1.3
  times the size one title stays on one line while the others take two, and still nothing jumps.
- `tests/support/text-lines.cjs` works out line breaks from the app's own font files, so
  new words that break the rule fail `welcome-slides.cjs` (13 tests).

Counted in a browser at 320, 346, 360, 390 and 430 wide. Not on a phone. All 100 app test
files pass; types clean, lint 0 errors.

---

## 2026-12-28 — The app's first page has five moving slides

The user asked for four or five positive slides that keep moving, in our purple.

- `WelcomeSlides.tsx`: career profile (the same picture and words), jobs, mock interview,
  courses and streak, good news. Each has a picture, a title, a sentence and a good word.
- Six seconds each, round and round, with five bars on top. A finger holds the timer, a
  swipe goes either way, and it stops while another page is on top. Nobody is moved along
  who asked for less motion or uses a screen reader.
- The top of the page goes from lavender to our cream. `FeatureArt` has a jobs drawing and
  a purple version of the interview one; Home's cards are unchanged.
- Found by watching it, not by the first tests: the timer was drawn inside its own slide's
  bar, and React Native stops an animation when what shows it leaves the page, so the
  slides moved once and stopped. One bar now goes from slide to slide. Both this and a
  circle painted over the drawings have a test.
- `welcome-slides.cjs` is new (11 tests). `first-screen` and `sign-up-reasons` look for the
  picture and the scoring sentence where they are now.

Looked at in a browser at 320, 360 and 430 wide, a full round, a swipe, and away to the
Terms and back. Not on a phone. All 100 app test files pass; types clean, lint 0 errors.

---

## 2026-12-28 — The app's first page has a white panel with the ways in

From the user's own reference. The picture, the title and the words are the same.

- Below them is a white panel: "Create Account", "Have an account? Sign In", and
  "By continuing, you agree to our Terms and Privacy Policy." Both names open their page.
- The page is a little warmer (`surface.tint`) so the panel stands out from it.
- The picture is never taller than its own shape, and gives way on a small phone.
- No Apple or Google button: neither sign-in exists.
- `tests/first-screen.cjs` (7 tests). Looked at in a browser at 320, 360 and 430 wide.

All 99 app test files pass; types clean, lint 0 errors. The website keeps its own first
page for now: the user wants the app's screens finished before the website starts.

---

## 2026-12-28 — The student onboarding, walked through in the app

The app was built for the browser and driven at phone size against its own server, a new
database (every migration from empty, `0059` included, then the seeders), a real worker,
the real resume renderer and a local file store. **No AI key was set**, so this was also
the "AI is down" run. All of it is taken down again.

- *Build one:* sign up, five screens, check, approve, test payment. Home opened by itself,
  the version was confirmed and its PDF was filed. The card under the streak read 63%.
- *Finish profile* opened the education section, where the first missing answer is.
- *Upload a DOCX:* read in seconds. With no AI it said the file is saved, and "Use my
  file as it is" went to payment with the original file kept.
- Reopening the app on the payment page came back to the payment page.
- No error from the server and none in the browser's log.

*Seen, not changed:* after reopening, the payment page says "Choose a path" and not
"Almost there, Meena", because the name is not read again there.

*Not tried:* the AI's resume lines and its three suggestions, a score, a real phone, a
real payment.

---

## 2026-12-28 — Student onboarding B5: the old sign-up form and chat are gone from the app

B5 is finished, and with it Part B, the app.

- `CareerDetailsScreen` lost the sign-up form and the chat, which only sign-up opened:
  2,340 lines became 1,192. A member's profile form works as before.
- Tests that read the old form now hold the same promises on the screens that replaced
  it: `sign-up-steps`, `profile-not-loaded`, `validation-navigation`, `legal-links` and
  `sign-up-reasons`.
- *Left on purpose:* `ConversationPrompt`, the chat's questions and storage, and
  `PaidScoringScreen` are no longer opened, but tests outside the plan's list still read
  them. Removing them with those tests is a separate decision.

All 98 app test files pass; types and lint are clean. The app needs a new store build,
after the server is deployed. Not tried with a real AI or a real phone.
Next: Part C, the website, on its own branch.

---

## 2026-12-28 — Student onboarding B5, step 3: finishing the profile, and the words about AI

- "Finish profile" opens the profile form in editing, at the first missing answer.
  Any section can finish the profile: the server completes it when nothing is missing.
- The score page no longer says that nothing is suggested. It says that the score is not
  explained and that we do not suggest how to raise it, in the app and on the website.
- The privacy policy (app, website and the public page) says that AI turns what they
  typed into resume lines and suggests ways to write it better. Dated 28 December 2026.

The three website files here are words only. They are safe to publish before the rest.

---

## 2026-12-28 — Student onboarding B5, step 2: the Home card and the first score in the app

The second of B5's three steps.

- `CompleteProfileCard` sits under the streak: the percentage as a bar, the first three
  missing answers by name, and "Not part of your Bharatpath Score." It is gone at 100%.
  Somebody with no saved resume is asked to add or check it first.
- `useHomeSetup` asks the server each time Home is opened. A paid student whose score was
  never asked for has it asked for once, and Home looks again every ten seconds, for ten
  minutes, until it is ready.
- Pressing the first score opens the reveal, then the notification question. Each account
  carries a mark on the phone; one that already had a score is marked as seen.
- The share step of sign-up now opens `/share-result`, which was already there.

Tests: `home-setup.cjs` is new (7) and failed first. All 98 app test files pass; types
and lint are clean. Next: "Finish profile" opens the exact answer, and the old chat goes.

---

## 2026-12-28 — Student onboarding B5, step 1: the payment page in the app

The first of B5's three steps. Inside sign-up the plans page now:

- opens Home by itself once access is open: paid, a free code or a college seat;
- asks again whether access is open each time it is shown, without reloading prices;
- has "My college is paying", support, the privacy policy, delete account and log out,
  because somebody who has not paid cannot reach Home.

The same page inside a member's resume screen is unchanged.
Tests: `plan-page.cjs` has three more, which failed first. All 97 app test files pass.
Next: the Home card and starting the score, then the reveal.

---

## 2026-12-28 — Student onboarding B4: Check your details

One screen for an upload and a quick build alike
(`screens/onboarding/CheckDetailsScreen.tsx`). It shows every section, open to edit,
with no preview and no download. "This is right, continue" is the approval, and it
sends the few extra details (gender, course type, salary, notice period) with it.

- `ResumeFlowScreen` is the one page for the five screens and this one, because one
  draft is open for both. Opening an upload fills the draft from it once.
- Three points sit on top, each with Edit. They are marked older after an edit, with
  "Get new points". A quick build asks for its points by itself. No AI, no card.
- "Use my own words" puts back what they typed, until they edit the lines.
- Jobs and internships are sorted once, on opening; the file's own order is kept.
- The line above the button says what employers get: their own file, or a new resume
  in our layout. Pasted text is always the second.
- A file we cannot sort into sections offers "Use my file as it is" or "Build one
  instead". Typed answers and a file: they are asked which one to use.
- `ParsingScreen` no longer writes to the profile. What they approve is what is saved.
- *Found while testing:* a student with a saved draft who built one instead of using an
  unreadable file was sent back to that file each time. The draft is now marked as kept.
- *Ruling:* on this screen an entry only has to say what it is; the rest is marked as
  still needed. Only a missing name stops them.

Tests: `check-details.cjs` is new (15) and failed first. All 97 app test files pass;
types and lint are clean. Not tried with a real AI or a real phone.
Next: B5, payment and Home.

---

## 2026-12-28 — Student onboarding B3: Your resume and the five quick screens

"Your resume" offers two ways: upload one, or answer five quick screens (name and
city, fresher or working, work, study, skills). `screens/onboarding/quick/`.

- One draft is open for all five, saved as they type together with the screen they
  are on. Closing the app or changing phone opens where they stopped. It says when
  the draft could not be loaded, when answers stayed on the phone, and when another
  device changed them. Nothing is saved over a newer draft.
- Work: a fresher may skip it and a working professional adds at least one job. A
  fresher who adds a job is asked whether it was an internship. The internship rule
  is the server's, and a test holds the two equal.
- After the work screen the AI turns their words into lines while they go on. Lines
  go in only where the words are still the ones it was given.
- The count of applications sent yesterday shows only when the server gives one.
- *Ruling:* a job may start and end in the same month here; the long form refuses it.
- *Ruling:* city, graduation year and marks are optional, as in the screenshots.
- `OnboardingProgress` takes a total. The old builder left sign-up; it stays on the
  resume page.

Tests: `quick-resume.cjs` is new (14) and failed first. All app test files pass;
types and lint are clean. Next: B4, "Check your details".

---

## 2026-12-28 — Student onboarding B2: Sign Up in the app

Sign Up asks for a name, an email, a phone, a password and, behind "Have a code?",
a friend's code and a college code. City, work status and the resume left it. The
sentence agreeing to the terms sits right above the button.

- What was typed is kept on the phone under the account's email until the account
  has it, also with no file chosen (`keepSignUp`). Closing the app before the email
  code used to lose the phone and the college code. Never the password; anybody
  else signing in on that phone deletes it, and so does logging out.
- Then: the name, the phone (never over one the account has), the college
  agreement, and "Your resume". The agreement comes back if the app was closed on it.
- *Ruling:* "Confirm password" stays, because the design does not list it as leaving.

Tests: seven new ones in `onboarding-flow.cjs` and two on the real form failed
first. All app test files pass; types and lint are clean. Next: B3.

---

## 2026-12-28 — Student onboarding B1: the app follows the server

The app follows the server. `GET /candidate/onboarding` decides every step:
opening the app, after sign-up, after logging in, the email code, the paywall.
The six places in `app/index.tsx` that worked it out from "is the profile
complete" are gone, with `nextAfterProfile`, `opensHome` and `onboardingDestination`.

- One check stands in front of every page (`components/OnboardingGate.tsx`), so a
  notification or link opens nothing to somebody who has not paid. Open before
  that: sign-up, `/college`, support, the two policies, the plans.
- A failed check moves nobody. A member is asked about once per run.
- After paying, the app calls `finish` and opens Home by itself.
- `/?step=resume` lets a member with no saved resume add one from Home.
- *Ruling:* until B4 replaces it, "Check your details" is still the old form, and
  finishing it approves the resume it was opened with.

Tests: `onboarding-flow.cjs` is new (12) and failed first; `unreadable-cv` now runs
the new route. All 95 app test files pass; types and lint are clean.
Next: B2, the sign-up screen.

---

## 2026-12-28 — Student onboarding A10. Part A is complete

`GET /candidate/onboarding` has `applications_yesterday`: how many applications
everybody sent yesterday, Indian time. `applications_sent_on(day)` (migration
0059) returns one number and nothing else, because a student's own session sees
only their own applications. Counted once a day; null under 100 or without Redis.

Tests: `test_applications_yesterday.py` (6), which failed first; the wider run is
under A8. **Before deploying Part A: migrations 0057, 0058 and 0059.**

Next: the app (Part B), after the go-ahead. The website (Part C) then goes on its
own branch, and Part D checks the whole flow.

---

## 2026-12-28 — Student onboarding A9

Staff can see who approved a resume and has not paid. New follow-up stage
`RESUME_READY`, in the Unpaid list, its counts and the weekly table. Without it
the sales list would have stopped filling, because sign-up no longer offers a
download. A download still wins when both are true.

- The sign-up funnel follows the new order: signed up, resume in, approved, paid,
  details complete, then scored, applied and hired. "Resume in" is a file, a saved
  version or a builder draft. A confirmed resume from before today is "approved".
- **A bug on the live staff page, fixed:** a student's onboarding page was a 500
  as soon as they had saved job preferences, a work profile or had a name check.
  It read those as answers.
- The website half is on `Rishabh/onboardingflow-staff` (6f023d65): types and lint
  clean, 901 website tests pass. **Publish the server first**: an older server
  refuses the new stage.

Tests: `test_onboarding_staff.py` (5), which failed first; the wider run is under
A8. Next: A10.

---

## 2026-12-28 — Student onboarding A8

A typed resume gets its three points (`POST …/resume-builder/points`) and better
lines for what they typed about their work (`…/polish`, `resume/polish.py`).

- Neither can stop anybody. No AI, a bad answer, Redis away or the hourly limit
  is `UNAVAILABLE`, and their own words stay.
- Points are asked for once, and again only after an edit. An edit made while the
  AI was answering means they are not kept.
- A line with a number, amount or private detail they never wrote is dropped. An
  entry whose lines lost one of their numbers keeps their own words.
- `polish` answers with the lines and leaves the draft alone: by then the student
  is typing on the next screen, and its next save would undo a change made here.
- The name and contacts are not sent.

Tests, for A8 to A10 together: 923 related integration tests and 5,028 unit and
invariant tests passed, 8 skipped. One unit test failed (`test_cors.py`): this
computer's own `.env` no longer lists `localhost:5173`, and it passes without that
file. Ruff, format, mypy, import contracts, age, vocabulary and module checks
pass. No real AI was asked, so how good the lines and points read is not known yet.
Next: A9 (staff).

---

## 2026-12-28 — What two reviews found in A6 and A7, fixed

Two independent reviews ran their own tests against A6 and A7 and reported
twenty problems. Nineteen are fixed, each with a test that failed first
(`test_onboarding_approval_cases.py`, `test_resume_points.py`). The worst:
somebody who read their file again after approving it paid and was never scored;
a resume built before 16 December never reached Payment; an upload saved before
this release could not be approved, or lost its file; "Fresher" over dated work
was a 500; sections hidden in the builder were missing from the approved resume;
a second unread file wiped typed answers; a notice period of "Immediately" was
made up for people in a job.

Decided here:
- A resume of ours that they typed or corrected leaves its answers on the
  profile when they then use a file we cannot read. Only answers we read from an
  upload go.
- A save changes only the answers that changed in the resume. It used to read the
  whole job or college again and empty what they had typed beside it. This
  reaches the builder and history that installed apps use.
- **Kept as the plan says, the twentieth:** a one-month job or a nine-year course
  leaves the later date empty, in the builder too. The form refuses such dates,
  so its next save was a 422 before.

Tests: every backend test ran. Unit and invariant: 5,008 passed, 8 skipped.
Integration: 1,822 passed; two of those first failed on the test database's
connection limit and passed alone. Ruff, format, mypy, import contracts, age,
vocabulary and module checks pass. No real AI, AWS or running app was used.
Next: A8 (points and better lines for a typed resume).

---

## 2026-12-28 — Student onboarding A6 and A7

**A6.** `POST /candidate/onboarding/approve` and `/finish`. An untouched upload
keeps its own file. Anything else becomes a new PDF, which needs a name and one
of experience, internship, project, education or skills (the user, today; a
project counts on its own here and still not on the builder's own button).
Dates, skills and names the profile cannot hold are left empty, never refused.
A later save of their own moves the approval with it. New error
`resume_details_missing`, with words on the website and the app.
**A7.** The three points come in the same AI request as the fields and are kept
beside them. A bad point is dropped and never costs the fields. No employer,
college or staff answer can hold one (`test_resume_points_reach.py`). The AI was
not called: the tests use a stand-in answer, so the real wording is unseen.

The whole backend suite ran in four parts at once, each on its own database:
6,732 passed and 11 failed. Seven of those were the test database running out of
its 100 connections and an eighth failed beside them. All eight passed when run
alone. Two were A7's own (the
no-age checker and the rule index) and are fixed. One came from A2: a full
profile now counts as finished, so the unfinished case in
`test_admin_candidate_page.py` leaves one answer out. The user approved that.
Run at most two parts at once on that database. Next is A8.

---

## 2026-12-28 — Student onboarding A5

Added owner-scoped import of a named version, private edit protection and
source tracking. Unreadable files leave the draft untouched. Brought the A8
contact-free hash forward. The existing prefill already removes invalid dates.
347 related tests plus one date regression passed. Seven static checks passed.
API guide regenerated with 76 pre-existing gaps. Website passed 900 tests,
lint (11 warnings) and build. App typecheck, lint (40 warnings) and 94/94 files
passed, including the 94/94 rerun after build. Full backend coverage continues.
Next is A6. The user clarified that a new PDF needs experience, an internship,
a project, education or skills. An unchanged upload keeps its original file.
Signup uses name, phone, email and password with email verification.

---

## 2026-12-28 — Student onboarding A4

Mixed histories now use jobs for duration, title, employer and edits. The
builder shares the existing placement detector and labels placements in new
version fields (parser 2). Stored versions are untouched. All 372 related
tests passed, including replay, as did all seven static checks. Next is A5
draft source tracking. A6's name-only approval question is pending.

---

## 2026-12-28 — Student onboarding A3

Insights uses the saved profile checklist. Required fields come first and
optional suggestions follow by weight then order. Every gain is zero.
Staff page only on Rishabh/onboardingflow-staff at 363d8ff8. Release after server.
26 backend tests and all seven static checks passed. App typecheck passed,
lint had 40 warnings, 94/94 test files passed. Staff site passed 901 tests,
lint (11 warnings) and build. App reruns passed 94/94 in both worktrees.
The full backend coverage run continues. Next is A4 internships.

---

## 2026-12-28 — Student onboarding A2

Name, location and career saves now update the shared percentage. Student saves
complete a full profile automatically. Staff prefills leave completion alone.
Added the staff read and a null-only backfill at the end of migration.
The approved downloaded-student fixture change preserves its assertions.
92 related tests passed. Backfill filled 3 rows then 0 on repeat. Ruff, format,
mypy, import boundaries, module, vocabulary and age checks passed.
The A1 full coverage run is still running. Next is A3 profile insights.

---

## 2026-12-28 — Student onboarding A1

Added the candidate-only next-step read, quick-build position, preview checklist
and owner-scoped upload lookup. Brought forward the shared calculation and
migrations 0057–0058 for A2/A5/A6. The user confirmed that a paid member with
no resume activity gets HOME/NONE and an upload awaiting review gets HOME/WAITING.
Approval opens payment even with details left. For B/C use the seven supplied
screenshots for structure and keep BharatPath styling.

The new endpoint first returned 404. Then 66 related tests passed, including
eight onboarding cases. Both invariant scripts, Ruff, formatting, mypy,
15 import contracts and module registration passed. The guide regenerated
481 operations and reported 76 existing missing descriptions. Full coverage
run started. Local Compose project bp-onboardingflow uses ports 55478 and
56478. From backend in Git Bash activate the venv, source .test-env.sh,
then export the ignored .env overrides before bare pytest. Next is A2.
The user authorised changing only the downloaded student's setup in the
existing SQL-stage test to give it one missing answer.

## 2026-12-26 — Phone app: Refer & Earn, interview reports, You

From the user's screenshots. App only.

- **Capsules gone** from Saathi ("Your career navigator") and sign-in ("Welcome back").
- **Refer & Earn.** The QR box has no web address, and its code has a copy icon. Copying
  or sharing says so in a toast and nowhere else. The grey behind the code was Android's
  mark for a selectable text that has the focus, so the code is no longer selectable.
- **"QR Code" read "QR"**, and "Copy Code" read "Copy": from Android 15 the phone draws
  words a little wider than React Native 0.81 measures them, and the last word falls on a
  second line nobody sees (facebook/react-native#53286). `Label` in `ReferralScreen.tsx` leaves
  room. The same can happen to any short label elsewhere in the app; the cure for all of
  them is `android:useBoundsForWidth="false"` in the Android theme, which needs a new build.
- **A blank strip cut the end of the list.** `SystemNavigationFrame` already keeps the space
  above the phone's bar, and a `SafeAreaView` that names no `edges` keeps it again. Fixed here
  and in resume history, interview set-up, interview privacy and company listings.
  `tests/system-navigation.cjs` fails on the next one.
- **Interview reports has an Audio and a Video tab** (`components/navigation/TabSwitch.tsx`,
  which the Track tab uses too). It opens on the kind of the latest interview.
- **You**: every menu icon is navy, and Logout ends 18 above the bottom bar, not 76.

## 2026-12-26 — "Languages and leadership" is gone from the student profile

Students typed languages in this section and again on their resume, and nothing kept
the two alike. The user asked for one place. Web, app and server.

- **Languages live on the resume only.** The profile shows them from there under
  *Professional details*, with a link to the resume builder.
- **"Largest team managed" is an Employment answer** (`career.details.team_size_managed`),
  shown in the profile to everybody and never asked at sign-up: `visible_when` is
  `PROFILE`, which an older app does not know and so leaves out. An older app that sends
  the profile back without it does not clear it.
- **Nothing typed before is lost.** `0060_team_size_in_employment` moves the number. The
  languages stay in `career.work_profile`: they start a resume that names none, and
  interviews use them until the resume has some. They are not added to a resume somebody
  has already saved, because employers read that and its owner has not agreed to it.
- Interviews are told the languages (with how well, when the resume says) and the team size
  as before.
- `GET` and `PUT /candidate/profile/work-details` are removed. A test build of the app from
  before today shows an error on that one screen until it is updated. **Deploy the server
  before the website and the app**: an older server refuses the new answer.

## 2026-12-26 — A job can have audio and video interview seats

Buying audio seats for a job used to lock it to audio, because the first package
fixed the job's kind. The user asked for both. Now each kind is bought, counted and
used on its own, and the employer picks the kind when inviting an applicant.

- `0059_both_interview_kinds` changes two database functions and no rows: the seat
  guard counts per kind, and the job's label reads the packages. **0057 and 0058 are
  taken by the store-launch branch**, so joining the two needs a merge revision.
- `POST …/invitation` now needs `{"kind": …}`, and `seats_by_kind` is new. `kind` is
  gone from the job's panel, and so is the error `ai_interview_kind_fixed`.
- A job with both is labelled video. The words on the web and in the app now say
  "on camera or in your own voice", which was already true of a video interview.
- Still off everywhere but on the developer's own computer (`blockers.md` E47).

## 2026-12-25 — UAT interviews and paid referrals

Combined UAT PR #121 with the referral branch. `0056_merge_referrals_interviews`
preserves both the interview and referral erasure rules and staff permissions.
Tested upgrades from a blank database, the UAT head, and a copy with a paid
referral and a staff grant. Local signup and a failed payment earned zero.
A successful simulated subscription earned 100 points, once, including after
replaying the callback. Profile, Rewards and admin Analytics agreed.

## 2026-12-25 — Personal referrals and rewards

Added candidate invites to web and mobile, paid-only rewards in billing, and
a Referrals tab to admin Analytics. Migration `0052_referrals` backfills existing
candidates. [Rollout and metric definitions](referrals.md) cover the signup
origin, mobile rebuild, access controls, and the configurable award.

Refer & Earn opens from a button on Profile, beside Bharatpath Builder, on web and
mobile. It is not a tab on Profile (the user, 2026-12-25). Old links to the tab
still open it.

## 2026-12-25 — Video interviews and AI Interviews brought together with `uat`

`uat` at `98eed895` joined to this branch, for a pull request into `uat`. The entries of 23 to
25 December below about interviews that say *Not committed* are committed with it.

- **Our database updates have new numbers.** `uat` had used 0048 to 0051 meanwhile, so ours are
  `0052_video_interviews`, `0053_interview_agreements`, `0054_ai_interviews` and
  `0055_interview_language`, after `0051_merge_employer_searches`. **A database that ran them under
  the old numbers cannot go on from there**: rebuild it. No shared database did.
- **`uat`'s newer rules hold for the new screens too.** Uploads land under `uploads/` first; slow
  calls give their database connection back; there are no stand-in AI providers in the app, so a
  `.env` that still says `stub` for one stops the API from starting. An ended plan leads to
  the plans, also in the middle of an interview; feedback that failed opens its page; a failed
  refresh leaves the page where it is.
- **After an answer is recorded the question can be played again**, by pressing it. It never starts
  by itself a second time.
- **Both features are still off** (`interview.video`, `ai_interviews.sale`). What they wait for is
  `blockers.md` E46 and E47. The new recordings bucket is in Terraform and **not applied**.

**Released to UAT the same day** (pull request 121, `3f911c90` on the host): database steps
`0052_video_interviews` to `0055_interview_language`, with no account or interview lost. Before it,
the host kept a database backup and the settings in `/opt/bharatpath/backups` (`*before-0055*`) and
the old images as `before-0055`. Production is untouched. **Not tried there: signing in and taking
an interview.**

- **Video interviews are switched on at UAT, for testing** (the user, the same day):
  `INTERVIEW_VISION_PROVIDER=openai` in the host's `.env` (the one before it is
  `backups/env.before-video-20261225`) and `interview.video` version 2, `{"enabled": true}`. The
  picture review answered there for a drawn room, and the offer shows video at the placeholder
  price. Everything `blockers.md` E46 asks for is still owed before a real student uses it. To
  switch it off, insert version 3, `{"enabled": false}`. **AI Interviews stay off.**

- **The website goes out by itself when `uat` changes, before the server does.** Vercel does it, and
  only while the repository is public or the author is in its team.
- **A false alarm in the server checks, fixed the same day.** Three runs in two days (pull requests
  119 and 121, and `uat` after it) failed with one test, a different one each time, that never
  started. The set-up opens a new Redis connection before each of the 6,692 tests and gave up after
  the app's own second. It now waits up to 30 (`REDIS_PATIENCE_SECONDS`, `tests/conftest.py`). The
  app still gives up after one, and `tests/unit/test_suite_setup.py` holds both.
- **A second false alarm, fixed the next day.** The audit test searched the log entry for the
  score's digits, and a score of 824 was found inside a random id. It now compares the whole entry,
  which is stricter. Two other tests could trip on an id or a time in the same way: search for a
  short number with `tests/plain_text.without_ids_and_times`.

## 2026-12-25 — Leaving an interview is asked in our own dialog

The client sent a picture of the browser's own pop-up ("localhost:3000 says") over a mock
interview. **Not committed.**

- One dialog now, for the audio and the video interview: **Leave this interview?**, **Stay**,
  **Leave**. It opens for any link and for the Back button, and says an answer will be lost only
  when there is one. It was the website's only browser pop-up; the phone app never had one.
- **Tried in a browser**, both interviews: Stay, Leave, Back, the menu, 390 px wide. A recording
  carries on while the dialog is open, and leaving turns the camera off.
- **Closing or reloading the tab still shows the browser's own warning.** No website may replace it.
- A browser without the Navigation API does not ask about the Back button, as before.

## 2026-12-25 — An interview in English, Hindi or Hinglish

Asked whether the video interview handles all three, the honest answer was "answers yes, questions
no": the question's language was the account's, and nobody could pick Hinglish. **Not committed.**

- **The choice** is on the audio page and in the video set-up, on the website and in the phone app,
  with the last one selected first. One small dropdown, on the client's word: it was three cards. Migration `0055_interview_language`; tried on a database with
  55 interviews, which keep the account's language. A session's language never changes.
- **Three faults found on the way, and fixed.** Quotes were missing from the feedback because the
  model puts quotation marks round them. Hindi questions mixed alphabets. Repeats in Hindi and
  Hinglish were judged on words like "aapne", so new questions were refused; the English meaning is
  compared now.
- **The Hindi wording was measured, not guessed.** One order of the same instruction left "night
  shift" in English letters in 9 questions of 10. With the wording kept, 15 of 16 were right first
  time and none was wrong after a retry.
- **Tried for real** (OpenAI and Sarvam, a made-up CV): six questions, the voice and the feedback in
  each language, and in a browser a Hindi audio interview and a Hinglish video one. **The phone
  screens have only been tested by their tests**, and nobody has listened to Ishita speak Hinglish
  except a machine, which understood her.
- **A Hinglish answer is transcribed in Hindi letters**, so its "better answer" is too.

## 2026-12-25 — More live tips, better flags, 2-minute answers, analytics apart

The client tried the video interview and sent two pictures: somebody standing behind them, and a
face filling the picture, both with four green ticks. **Not committed.**

- **Flags.** Tried in a browser with those pictures as the camera: a second person in 1.8 s, too
  close in 2.6 s, eyes covered in 2.7 s, an empty chair in 3.4 s. The website now runs two face
  finders, because one was too busy with the student to see the room.
- **Found while trying it:** the finder loses somebody behind the student for a few looks, so the
  warning blinked and its tip was gone in two seconds. A check now needs two looks to clear, and
  "Someone else?" four.
- **Tips** come every minute or two, from what is wrong now, what the review of earlier answers saw
  (`GET .../camera/tips`), and coaching. Until now the review reached the student only in the report.
- **Covered eyes** are a live check and a review issue (`EYES_HIDDEN`, rules `camera-3`, prompt
  `vision-3`). Tried only with a patch over the eyes, **never a real hand, and not on a phone**.
- **Answers are 2 minutes** everywhere: the mock interviews, and, on the client's word the same
  day, the employers' AI Interview (its written request said 3). The database keeps room for 3.
- **The logo** on camera screens is navy and orange on white; "Bharat" was white.
- **Admin analytics** lumped audio and video together. They are apart now, with the employers' AI
  Interviews beside them, each with a CSV. Employers' package payments were being counted as
  money from candidates; fixed before any was taken.
- **Checks**: server suite, website (290) and phone (280) tests, types, lint, import rules, both
  invariant scripts, the sound tests with a real `ffmpeg`, and 0053 → 0054 on a database with
  rows. One failure, `test_cors.py` for `localhost:5173`, comes from this computer's own `.env`.

## 2026-12-24 — AI Interview for employers: built, not yet on a phone

The client said yes to the plan, with the suggested answers. `ai_interviews` module, migration
`0054_ai_interviews`, website and phone app. **Not committed. Off until its sale switch is on.**

- **Server and website**: built and tried in a browser against a real server, from buying seats to
  an employer playing a student's recording.
- **Phone app**: invitation, consent, camera and microphone check, interview, job label and
  notification are built. 267 phone tests, the type check and lint pass. **It has never run on a
  phone**: it needs a new app build, then a real Android and a real iPhone. Listen on the iPhone in
  a video interview, where the question may come quietly from the earpiece.
- **Guide**: `backend-guide/21-ai-interviews-apis.md`. What the client still owes is
  `blockers.md` E47.

## 2026-12-24 — The interviewer is Ishita

The client chose the voice: Sarvam `bulbul:v4-flash`, `ishita_enhi_companion`, pace 1, for audio
and video mock interviews. **Not committed.**

- It replaces `shubh` on `bulbul:v3`, and is fixed in `interview/sarvam.py`. The two settings
  `SARVAM_TTS_MODEL` and `SARVAM_TTS_SPEAKER` are gone; a host that still sets them is ignored.
- The website fell back to the browser's own voice when ours did not load. It now offers *Hear the
  question* and leaves the text. The phone never had a second voice.
- Questions kept in the old voice are spoken again the next time they are played (the voice is in
  the stored object's metadata).
- **Language.** The client's sample says `hi-IN`. Hindi questions use it; the others use their
  own, because an English question sent as `hi-IN` said 2024 as "do hazaar chaubees". Heard live in
  all nine languages and read back correctly by speech-to-text.

## 2026-12-24 — AI Interview for employers: plan only

The client asked for a paid AI interview employers can add to a job. **No code then.** The review of
what exists, the plan and ten open questions are in
`superpowers/specs/2026-12-24-employer-ai-interview-design.md`. Two things hold it back: no real
payment provider (D3), and the video interview work, which was not on `uat` then.

## 2026-12-24 — The room comes after privacy, and a box is ticked once

The client's two requests, on the website and in the app. **Not committed.**

- **Order.** Choosing Video opens Interview privacy, and "Get your room ready" comes straight
  after it. The device check, the consent, payment and the preview follow, and only the ones
  still needed are shown.
- **A box ticked once is not shown again**: privacy for each format, the recording terms and
  the score line. Going ahead saves it with the database's own time in `interview_agreements`
  (`0053`); the first time is kept. The server side was already written and nothing called it.
  Asked again only when the wording changes or a failed camera was turned off.
- **Fixed on the way:** `interview_agreements` was missing from the baseline's table list, which
  failed two schema tests. The website briefly showed the consent page again after "Start
  interview".
- **The privacy page says recording, not frames or images**, and that the camera recording is
  deleted after processing (`privacy-2`, so video asks once more). The audio answers are kept
  for the student to replay, and the page says so. **Live tips may go over three**, by the
  client's choice: one a question at most.
- **A database before `0053` needs `alembic upgrade head`** before this code: the offer reads the
  new table.

**Checked.** Server: the whole suite on a database built from scratch, 4,984 passed (one of them,
about allowed web addresses, only with the default list instead of a developer's own `.env`). Website 156 tests, app 52 test files, types and lint. In a real browser against a real server with
a test student and a fake camera: a first interview up to the payment, two return visits, one
paid for and one not, through to the interview, "Continue interview", and audio twice. The saved times were read back
from the database. **Not checked:** these screens on a phone.

## 2026-12-24 — Choose Audio or Video before device checks

Home and Add-ons lead to a choice with no default, including for a paid session.
Both clients keep unavailable formats visible and disabled. An unfinished
interview still goes through Resume. Video continues to the recording terms
and camera preview after the shared device checks.

The local API had no vision provider and the local database had version 1 of
`interview.video` disabled. Enabled version 2 locally with the stub vision
provider. The release defaults and rollout requirements are unchanged.
See `mobile-app/README.md` for local setup.

Verified Home through the picker and device checks with fixture data in
Chromium and a React Native Web preview of the Android screen. With valid
checks, the portal reached video setup and the mobile screen routed to it.
Verified the local offer and storage probe separately. Metro served the Android
bundle. All 52 mobile test files, 141 portal suite tests, both type checks and
lint on the changed screens passed. Physical camera and microphone testing is
still outstanding.

## 2026-12-24 — Video interviews on the student website

The same interview as in the app, on the same routes. **Not committed. Switched off**
with the app's (`interview.video`). No migration, and one new package.

- **Mock Interview** shows Audio and Video, each with its price, when the server offers
  video. Video has its own three steps at `/student/interview/video`: getting the room
  ready, the consent, and a look at yourself. Payment comes last and the interview then
  starts by itself.
- **The interview** is the student's face full screen, the question on black glass, a
  photo every 5 seconds, live checks at the side and tips with a switch.
  If the camera fails, an answer in hand is kept and the interview carries on with voice.
- **Shared rules**: the live checks and the photo timer are the app's files, held equal
  by a test. Writing the second copy found a fault in the first: photos of a take that
  failed could join the next one. Fixed in both.
- **Face finding runs in the browser** with `@mediapipe/face_mesh`, served from our
  own site. The newer package reports usage to Google, so it was not used.
- **Changed the same day, on request, in the app and on the website.** Students are told
  they are *recorded*, never that photos are taken: the consent (version
  now `placeholder-4-2026-12-24`), every screen, the report and the iPhone camera prompt. The
  corners no longer blink with each photo. The button that turned the camera off, "Do an
  audio interview instead" and the choices to leave out posture or eye contact are gone,
  the last from the server too (`leave_out` was dropped from `0052` before it ran anywhere
  but a developer's machine). A camera that fails still offers audio. Counsel's points
  are in `blockers.md` E46.

**Checked.** Website: types, lint, 130 tests (23 new), and a production build. App: types and all 52 test
files. Backend: the 74 test files that touch interviews and every invariant, 2,152 passed,
with ruff and both invariant scripts clean. Every screen was looked at in one browser at
1440 by 900, 1366 by 650 and 390 by 780, with a stock photo of a person as the camera:
off centre, dark, covered, camera refused, missing, in use and lost, and photo sending
and switching off with the server unreachable. One answer went the whole way: six photos
were sent, described by the real model and deleted from storage. **Not checked:** a real
webcam or microphone, Firefox, Safari or a phone's browser, a whole video interview from
start to report, or UAT.

**Checked again after the wording change.** Website 130 tests, app 52 test files, backend
2,076 tests, with types, lint and both invariant scripts clean. On the website: the terms, the
camera check, a refused camera, recording, and a camera that stops partway. **Not checked:**
these screens on a phone.

**Later the same day, five more things from the backend lead.** Still not committed.

- **Questions are not repeated in other words either.** Every earlier question, audio and
  video, already went to OpenAI, but only a word-for-word repeat was refused, and three
  interviews running opened on the same project. `domain.same_ground` now refuses a
  rewording and sends it back. After three tries a reworded question is asked rather than
  stopping a paid interview. The same project in entirely different words can still get by.
- **No ticks for an empty chair.** The live checks ran only while an answer was recorded, so
  between answers the last ticks stayed on screen. They now run whenever the camera is on, in
  the app and on the website, and nothing is ticked without a face in the picture.
- **BharatPath at the top left** of every camera screen, in both.
- **Full screen on the website**, asked for by *Start interview*, with a warning over the
  interview when it is left. The answer goes on recording.
- **Where the eyes look**: live on the website, and in the report for both, with "An
  interviewer may think you are cheating". This needed the irises, so the website moved from
  `@mediapipe/face_detection` to `face_mesh` (same maker, same terms, about 10 MB). The phone's
  face finder cannot see eyes, so there is no live check there.

**Checked.** Backend 5,047 tests, website 138, app 52 test files, with types, lint, import rules
and both invariant scripts clean. Real OpenAI: 24 questions for a made-up CV with 11 earlier ones, 10
drafts refused and rewritten, no repeat asked; and 27 sample faces, where all 12 looking at the
camera were read right and every one looking away was caught. In a real browser with a test
student: ticks gone within a second of leaving, the eyes tip after about 9 seconds, the
full-screen warning, and phone, tablet and laptop sizes. **Not checked:** a live person's moving
eyes, a real phone, Firefox or Safari, a whole video interview to its report, or UAT.
**Known gap:** on the website, eyes lowered with a level head are missed live; the report catches them.

## 2026-12-23 — Video interviews, and answers of 3 minutes

`superpowers/specs/2026-12-23-video-interview-design.md`, all tasks of its plan.
Migration `0052`. **Not committed. Switched off.** The client reversed "Audio only.
No video." and asked for the student's own face on screen, the question on black glass
over it, a photo every 5 seconds, and a higher price than audio.

- **In the app**: Mock Interview offers Audio and Video, each with its price. Video
  goes through getting the room ready, the consent (18 or older, and photos to
  OpenAI, neither ticked beforehand) and a look at yourself with live checks, and only
  then payment. The interview is the same six questions over the full-screen camera.
  Live checks run on the phone; at most three short tips interrupt, and a switch turns
  them off. The camera can be turned off for good at any time.
- **In the report**, app and website: *On camera*, with what was seen, why it matters
  and what to do, for light and background, framing, posture, looking at the camera
  and presentation. Another person, lying down, an empty frame or a covered camera are
  noted for the student alone.
- **On the server**: each answer's photos are described by `gpt-6-luna` just after the
  answer is saved, then deleted. About ₹1 an interview, ₹1.75 at most.
- **Answers may last 3 minutes**, audio and video. Installed apps pick this up by
  themselves. The next question no longer waits longer than 20 seconds for the last
  answer to be transcribed.

**Before it can be switched on**: `blockers.md` E46.

**Checked.** Backend: the whole suite, 5,031 passed and none failed (the 3 `contract` fuzz tests are
left out by default), with ruff, mypy, import rules and both invariant scripts clean. App: types, lint and 144 tests. Website: types, lint, its 107
tests and the report's own. The new screens were looked at in a browser with a drawn
face and pretend readings, down to a 360 by 592 phone, where the record button was cut
off until it was fixed. **Not checked: anything on a real phone** (the camera, face
detection, the tilt sensor, whether photos disturb the audio), a real photo through the
real model, `terraform validate` (not installed here), or UAT.

**Already failing before this work**, and left alone: `course opening precedes
completion` in `frontend/tests/bugfix-web-parity.test.mjs` (not part of `npm test`), and
`check_api_guide.py`, which will not rewrite the checklist until the job and education
list routes have a section, so the four new routes were added to it by hand.

## 2026-12-25 — Pay limits in the employer AI search are rounded to steps

A limit on expected pay moves out to the end of a wide step (2, 4, 6, 8, 10, 12, 15, 20, 25,
30, 40, 50, 75, 100, 200 lakh; `discovery.domain.pay_step`), so the results say which step a
candidate's figure lies in and nothing finer. "Under 12 LPA" and "up to 12 LPA" are now the
same search. "At least 12 LPA" is "over 10 LPA". The page names the limit that was used.

- **It is done where the filters are read**, so a search kept before this is rounded too, and
  there is no migration.
- **The steps are ours, not the client's.** Up to a crore each holds at least two whole lakhs,
  because that is how people state their pay; a unit test holds that.

**Checked:** the new test in `test_ai_search.py` failed first. One line of an older test there
changed with the rule: a candidate asking exactly 12 LPA is now found by "under 12 LPA".

---

## 2026-12-24 — `uat` merged into this branch, for the UAT release

`uat` at `a5f08545` brought one feature this branch did not have, the AI Candidate
Search (its entry is below). The entries of 22 to 24 December below that say
*Not committed* are committed now, on `Rishabh/SecurityChecks`.

- **Migration `0051_merge_employer_searches`** joins `0048_employer_searches` to
  `0050_merge_communications` and does nothing else. Nothing was renumbered.
- **The search follows this branch's rules.** It asks the model inside
  `connection_given_back` and checks the employer's approval again after; its limit is
  `discovery.ai_search` in `core/ratelimit.py`; its refusals say what to do next.
- **One candidate list.** `uat` had moved it into `candidate-list.tsx`, so what this branch
  changed in the old one went with it: cards stay on screen while the list is asked for again,
  and on the AI search too.

**Released to UAT the same day** (pull request 119, `0f528a04` on the host): six database
steps, `0046_communications` to `0051_merge_employer_searches`. Before it, the host kept a
database backup and the settings in `/opt/bharatpath/backups` (`*before-0051*`) and the old
images as `before-0051`. Tried there: the move of an uploaded file, reading and drawing a CV
in its own process, the resume renderer, the AI search's model, and the console signed in.
**The Terraform part is not applied** (its settings files were not on the PC that deployed),
and production is untouched.

---

## 2026-12-24 — The alert an hour before an interview

- **103.** An invitation and a booking for the same time are one message. The one-hour alert
  was written only together with the booking's own message, so a student who was invited
  first never got it. It is written for every booking now, once for each time.
- **104.** An interview moved from Tuesday to Wednesday and back to Tuesday told the student
  nothing the third time: Tuesday had been said before. A booking that moved says so
  (`moved` in the event) and is always its own message.

An invitation without a booking still rings nobody. Not committed.

**Checked:** two new tests in `test_notification_choice.py` failed first, then passed, and the
notification, pipeline, unit and invariant tests with them.

---

## 2026-12-24 — Security checks: what was repaired

On `Rishabh/SecurityChecks`, which comes out of `Rishabh/MajorUatChanges` and is meant for
`uat` only. Not committed. **The full list of findings, with what is still open, is with the
owner and not here: this repository is public.** The rules the next change has to keep are in
`CLAUDE.md`, _One request, one connection_ and _What comes in from outside_.

**Answers and failures**

- A change is saved before its answer is sent (`DbSession`, `scope="function"`). A save that
  failed used to be answered as done.
- An unexpected failure is answered inside CORS and logged with its request number. Both
  clients show that number and ask people to give it to Support.
- 154 refusals had no words of their own on either client. Every code now says what happened
  and what to do next, and `frontend/tests/error-words.test.mjs` fails on a new code without.
- `POST /candidate/profile/prefill/{id}` answers 503, not 500, when the CV cannot be read
  right now (flag 57), and a date the CV has wrong no longer stops the rest from filling in.

**Signing in**

- Only a contact its owner has confirmed opens or joins an account (`core/auth/cognito.py`):
  `account_email_unverified` (403), `sign_in_unavailable` (503).
- A password change or reset signs out every device, within the hour a token already handed
  out still works, and the screens say when it failed. Signing out of the app cancels the
  phone's own token.
- Changing the password leaves the page, so a page with unsaved details asks about them first.
  A sign-in error that names Support shows the address.
- Settings meant for a laptop stop the server from starting anywhere else.

**Limits**

- The overall request limit is on by default, 3,000 a minute per address because a college
  hall is one address, and a body over 2 MB (12 MB for a résumé) is refused. Every limit is in
  the table in `docs/APIs.md`.
- A file is measured before a library opens it, so a small crafted file can no longer use up
  the server's memory. The API and both workers have a memory ceiling in
  `deploy/docker-compose.prod.yml`, and a parse that never ends is given up after three starts.
- A CV is read and drawn in a process of its own (`resume/apart.py`): 20 seconds of work, a
  minute in all, three at once and two for one sender. A file whose sender hung up while
  waiting is not read and not paid for. One server reads about one CV a second.
- Requests at the same moment pay once for an interview question, for hearing an answer and
  for the voice (`interview.service._one_request_pays`), and 60 questions an hour is the limit.
- A college sends at most 5,000 invitations a day, counted from the invitations themselves.
- Slow calls to an AI service, a voice or the renderer hold no database connection.

**What comes in**

- An upload is moved to its own key once it was checked, so it cannot be swapped afterwards.
- A null character or half an emoji in a search box, a form or a file no longer fails the server.
- Screening questions about age, gender, marriage, pregnancy or family are refused by their
  words; LLP numbers are accepted; job links must be plain `https`; an organisation's name
  holds no web or email address. An unpaid internship can still be posted. The honest uses of
  the same words are in `tests/fixtures/`: add a wrongly refused one there first.
- A page larger than A3 is drawn smaller, and words hidden on it are still found.
- Both clients check the same limits as the server, and say them beside the box.

**Headers and logs**

- Safety headers on every answer of the API and the website; `/docs` and `openapi.json` on a
  laptop only (`API_DOCS_ENABLED=true` opens them elsewhere).
- Logs keep no personal details, and the host's access log hides what staff type in a search.

**Before this goes to a server**

1. No host's `.env` may say `RATE_LIMIT_GLOBAL_ENABLED=false`, `AUTH_ALLOW_LOCAL_TOKENS=true` or
   `STAFF_MFA_REQUIRED=false`. `deploy/ship.sh` now checks the settings before it stops
   anything, and reads the Caddyfile first.
2. `terraform plan`, read it, then apply: Cognito (confirmed addresses, cancelled tokens) and
   the one-day expiry on `uploads/`. Terraform was not run here.
3. Deploy the website and the API together: a click on a company listing is now sent by the
   visitor's browser.
4. On UAT, once: a PDF and a Word résumé, a KYB document and one interview answer, each opened
   afterwards; then sign out, a password change and a reset with a test account. The copy
   between storage keys and Cognito's sign-out were only tested against stand-ins.

What the extra protections would cost is in `docs/worst-case-cost-analysis.md` §8.

**Checked:** 6,217 server tests, 679 for the website and 495 for the app; types, style, module
rules and both CI invariants; the website build and the Android export. The 82 tests that need
the résumé renderer passed in a run of their own, before the last changes, which do not touch
it. Four tests of the reader's limits run on Linux only, so CI is the first to run them.
**Not run:** `pytest -m contract`, and anything against a real Cognito or S3.

---

## 2026-12-24 — Score out of 1000, and ticket numbers on the website's Support

Two of the points left for the owner below, decided by the user the same day.

- **The score's top is 1000 everywhere a student looks.** The server's scale stops at 990,
  and the website's score page printed that in the last band's label. The one number for
  this is `UI_SCORE_MAX` (`frontend/features/student/formatters.ts`, and
  `mobile-app/services/api/scoring.ts` for the app). Nothing on the server changed.
- **The website's Support has the ticket number and *My issue is solved*,** as the app
  has. The number is in the list and at the top of an open ticket, where one click selects
  it. When a ticket was opened, closed and reopened is told between the messages. The words
  are the app's, so the website says *ticket* now where it said *conversation*.

**Checked:** two new test files (`score-out-of-1000`, `support-ticket`) failed first, then
passed; types and lint are clean.

## 2026-12-24 — The student website and the app, compared point by point

Not committed. Asked for by the user: is what this branch changed really there, and
right, on both the student website and the app? 95 points were compared, and a second
reader checked every gap. Most of the branch was in place on both. About 45 small gaps
were not, and a review of the fixes found 11 more. They are fixed; what was left alone
is at the end.

**Flag 70: what this computer shows is not this branch.** The website on port 3000 and
the server on 8099 run from the `VideoInterview` folder. The app on 8081 is this
branch's, but it talks to that same server. Before judging a change by eye, check which
folder the program was started from.

**Money**

- **82.** Closing the payment window in the app after paying could offer the interview or
  the plan for sale again. It now asks the server what is owned first.
- **76.** The payment box and course prices dropped the paise: ₹319.20 read ₹319.
- **78.** A student whose plan had ended was told *Try again*, which could never work.
  Score, jobs, courses, interviews and the chat now lead to the plans.
- **85.** The website's sign-up could reach payment without a resume file.
- **79.** Two prices on the website's Home were typed in. They come from the server now.
- The app's pretend payment window spoke of a "stub gateway". Both sides now say *This is
  a test payment. No money will be charged.*

**A lost connection**

- **77.** 21 website pages were replaced by an error when a refresh failed, with the
  answers on them already loaded. `givesWay` (`frontend/lib/api/error-message.ts`) is the
  rule: a page gives way only when it has nothing to show or the server said no. Use it
  on a new page instead of `isError`.
- **81, 90.** A signed-in student was sent to the login page while the server restarted,
  and the employer and college sign-ups showed an empty new-account form. All say *We
  could not reach BharatPath. Your sign-in is safe.* and can be tried again.
- **88.** An app with no connection asked for the next page of jobs without end.
- **89.** A refused resume download lost its reason.

**Words and small things**

- **80.** "Parsing failed", "scoring engine" and payment codes are gone from the app. The
  sentence for a server code is the same in `frontend/lib/api/error-message.ts` and
  `mobile-app/services/api/errorMessages.ts`: a new code goes in both.
- **83.** The app greeted a student with no name as "Priya". **84.** It refused a resume
  over 5 MB; the limit is 10 MB, as on the website and the server.
- **86.** *Contact support* in the app vanished with the apply window, or opened behind the
  chat. **87.** A deletion the student withdrew was called "Declined".
- **91.** *Your data is ready* named a page that does not exist. It is *Your data, on the
  Privacy Policy page* now, in all nine languages.
- **71 to 75**, told to the user as they were found, are part of the same list.
- **Students now read our answer to a dispute** on Support, on both. The words staff
  write when they close one are shown to the student as *Our reply*. The console's box is
  now labelled *Reply to the person who raised this*; it said *Resolution note*.

**Left alone, for the owner to decide**

- *Interview adjustments* is only on the website; it was taken out of the app on 18 Dec.
- Small differences that mislead nobody stay: *Salary not disclosed* against *Not
  disclosed*, the city under the app's Jobs title, a course price on the website's Home
  only.

**Checked:** each new test failed first, then passed. All 585 website tests and all 79 app
test files pass, with types clean on both and the 499 server tests about wording and
notifications. The changes made after that one full round had their own tests run again.
By eye with test students, on both: the plan page, an ended plan, Support, Your data and
the server switched off. On the website only: a discount in paise and the interview list.
In the app only: a course bought through a college seat and a resume that cannot be read.
**Not checked:** a real phone.

---

## 2026-12-23 — One switch for offers, in the Privacy Policy, and a box at sign-up

Not committed. Asked for by the user: one switch instead of the notification
settings card, inside the Privacy Policy above *Your data*, a clause for it, and a
box at sign-up if the app stores require one.

- **Now.** A student has one switch, *Job suggestions, reminders and offers*,
  directly above *Your data* in the Privacy Policy (the app's You tab, the website's
  Profile), under a new clause, *Notifications and offers*. One tap, and it works at
  once. The settings card is gone from all four portals. An employer's owner keeps
  the daily applicant email. Interviews, hiring, messages, payments, support and
  account messages have no switch and always go.
- **The box is there for Apple, not for Google.** App Review Guideline 4.5.4 wants a
  yes inside the app before promotional alerts, and a way inside the app to take it
  back. So the box beside *Allow notifications* starts empty, and it says where the
  switch is. From 13 May 2027 India's data protection law wants taking a yes back to
  be as easy as giving it, so **the switch must not move any deeper**. Name the place
  in the App Review notes: You tab, Privacy Policy, the switch above Your data.
- **Flag 62, fixed.** After *Not now* on a phone that already allows alerts, the app
  never asked again. The Notifications page now asks whenever alerts are off,
  whatever the reason.
- **Flag 63, fixed.** A renewal that fails the day before access ends, and an
  interview booked at night for before 9 am, now reach the phone.
  `billing.payment_failed` carries `access_until` for the first.
- **A yes now draws on all sixteen kinds of message in the library**, where it used
  to draw on five. Still at most two a day.

**What a review of the change found, all fixed:**

- **Flag 66, would have blocked the launch.** Chrome and Edge in India call the clock
  `Asia/Calcutta`. Debian 13, under the server's image, knows only `Asia/Kolkata`, so
  every yes from them would have been refused on the live server and nowhere else:
  Windows knows both. `tzdata` is a dependency now. **It takes effect when the image
  is rebuilt**, which the next deploy does.
- **Flag 67.** A yes given while the phone refused alerts, or *Not now* after a
  refusal, left the phone silent for good, even once alerts were allowed in its
  settings.
- **Flag 68.** Turning the switch off did not stop the course and profile reminders in
  the Notifications list. It now sets `nudges_enabled` both ways.
- **Flag 69.** Recruiters and view-only members could ask for the daily applicant
  email, which only the owner is ever sent. Only the owner sees it now.
- Smaller: a ticked box was lost when the phone could not be set up; the switch could
  show the opposite of what was saved after a lost answer; two links were too small to
  tap; two staff texts still spoke of the old choices.
- One of the new tests left phones waiting for alerts, which made
  `test_notifications.py` fail when it ran after it, as it does in CI. Fixed.

**Not built.** Students who signed up before this are not asked, so the switch is the
only place they can say yes. The website's sign-up has no box. Neither was asked for.

**Checked:** each new test failed first, then passed; all 2,959 unit and 740 rule
tests, and the 97 notification tests against a database, the new file before the
older one as in CI; all 69 app test files and all 467 website tests; types, style and import rules. By eye: both
app screens at a small phone's size, and the website's switch with real clicks. The
missing clock name was reproduced on Debian 12 with the system's own names hidden,
and the package fixed it. **Not checked:** a real phone, and the server's own image.

---

## 2026-12-23 — The mock interview has no stubs any more

Not committed. Asked for by the user after the chatbot's. The interview's
questions, transcription, feedback and voice now come from OpenAI and Sarvam or
from nobody.

- **What was wrong (flag 59).** Four stubs were part of the product, refused in
  staging and prod only, while both live hosts run `ENVIRONMENT=dev`.
- **It had already happened once, locally.** One interview from 2026-12-18 was
  asked all six questions by the stub, because the local settings still said
  `stub`; they were corrected that day. That interview is still in the local
  database, untouched. The live databases were not looked at.
- **The phone app hid it (flag 60).** `formatQuestionPrompt` cut "Stub question
  1 (…):" off the front, so a made-up question looked real. It now shows the
  server's own words.
- **Now** each of the four is the real provider or `none`, and `stub` stops the
  API from starting, in every environment. With `none`: no interview is sold or
  started and nothing is spent, a report stays pending, a question is text only.
- **Two gaps closed on the way.** With no model the shop would have gone on
  selling interviews that cannot start; it now says `on_sale: false` and the
  checkout answers 404 `interview_not_on_sale`. Coming back to an open interview
  no longer needs a model.
- **The tests keep their stand-ins**, in `tests/fake_interview.py`.
  `tests/invariants/test_no_stand_ins.py` holds the rule for the chat and the
  interview together: the allowed settings, every environment, and that no other
  class in `app/` can answer, under any name. It also fails on **any** new
  setting that offers `stub`, payments and email/SMS excepted.
- **Before the next deploy:** if a host's `.env` says `stub` for any
  `INTERVIEW_…_PROVIDER` or `ASSISTANT_PROVIDER`, change it, or the API will not
  start. The hosts' settings template says `openai` or `none`. The hosts
  themselves were not looked at.
- **Checked:** the new tests failed first, then passed; every interview test,
  all unit and invariant tests, types, style and import rules; the app's
  interview tests and types; and one real question from OpenAI for a made-up CV.

**Merge order, decided by the user (2026-12-23), flag 61.** This branch
(`Rishabh/MajorUatChanges`) goes into `uat` before the video interview, and
whoever merges that fixes these there, not here:

- `Rishabh/VideoInterview` still has the old stubs and adds one of its own
  (`StubVisionProvider`, `INTERVIEW_VISION_PROVIDER=stub`). The test above fails
  until they are gone.
- `0048_video_interviews` follows `0047_course_engagement`, as this branch's own
  `0048_evening_marketing` does (0049 and 0050 after it). It must be renumbered to
  follow whatever is last in `uat` by then, or `alembic upgrade head` stops on
  several heads.

**Overtaken the same day for NL2SQL, flag 65.** It was to come after this branch too,
but it is already in `uat`: the AI candidate search, pull request 118 (`a5f08545`),
with `0048_employer_searches` after `0047_course_engagement`. So this branch takes
`uat` in **before** it is pushed, and one small migration joins
`0048_employer_searches` with `0050_merge_communications`. Nothing is renumbered,
because a database may already have run either.

**Still stubs, on purpose:** the payment gateway (none is chosen, D3), and email
and SMS (`NOTIFICATIONS_…_PROVIDER=stub` records a message nobody received). The
hosts' template uses the payment stub, real email and no SMS.

---

## 2026-12-23 — The chatbot has no stub any more

Not committed. Asked for by the user: no stub assistant in the chatbot, ever.
BharatPath Saathi is now answered by OpenAI or by nobody.

- **What was wrong (flag 58).** A stub that matched a few English words ("Stub:
  here are some jobs.") was part of the product, for work without a key.
  `Settings` refused it in staging and prod only, and both live hosts run
  `ENVIRONMENT=dev`, so nothing would have refused it there. `.test-env.sh`
  also switched it on for anyone who sourced that file and then started the API
  without the start scripts.
- **Where it was switched on.** Not in the local `.env` (`openai`), and neither
  `deploy/` nor `infra/` names the setting, so both hosts should be on the
  default, `openai`. The hosts themselves were not looked at.
- **Now** `ASSISTANT_PROVIDER` is `openai` or `none`. `stub` stops the API from
  starting, in every environment. `none` (tests, CI, work without a key) answers
  503 `assistant_unavailable`, which both clients already show as "unavailable".
- **The tests keep their stand-in**, in `tests/fake_planner.py`, out of any
  setting's reach. One test fails if a second planner appears in `app/`, under
  any name; another drives the chat through HTTP with no model and expects 503.
- **Before the next deploy:** if a host's `.env` does say
  `ASSISTANT_PROVIDER=stub`, change it to `openai`, or the API will not start.
- **Checked:** the new tests failed first (the chat answered 200 with the stub's
  own line), then passed; two real questions to OpenAI on a separate copy.

**Flag 59**, the same gap in the mock interview, was closed the same day: see
the entry above.

---

## 2026-12-23 — Similar jobs are shown only when there are some

Not committed. Asked for by the user: no empty "Similar jobs" box. The section,
heading included, now appears once there is a job to put in it, on Home and on a
job's page, on the website and in the app. It is not there while it loads, when
there are none, when the call fails or without a membership. "Jobs for your
profile" still says what is missing, and the full page of similar jobs is never
blank.

- **The website's job page loses its side column with the section**, so the job
  uses the full width instead of leaving an empty strip. The column is kept while
  similar jobs load, or the page would narrow when they arrive.
- **In the app** `RecommendedJobsSection` draws its heading with its jobs.
  Similar means `similar-to-applied`, or any list with an `excludeJobId`.
- **Tests:** `similar-jobs.test.mjs` (website) and `similar-jobs.cjs` (app).
  `ended-membership.test.mjs` expected a message in this section on Home; that
  message is gone on purpose, so the check now covers the profile section only.
- **Checked:** the tests that load these screens, types and lint, and both
  clients in a browser before and after applying to a job. The full suites were
  not run again.

**Noticed (flag 57, small; fixed on 2026-12-24):** `POST /candidate/profile/prefill/{id}`
answered 500 instead of 503 when the AI service could not be reached. Both clients
already told the student to type the details instead.

---

## 2026-12-23 — The latest `uat` merged into this work, and two app screens fixed

Not committed. The branch moved up to GitHub's `uat` (`a0692674`); everything
that was uncommitted is still uncommitted, now on top of it. What came in:
course assessments, a workspace and analytics per course, who looked but did
not buy, weekly course reminders, a lesson counting after 10 seconds.

**How the 13 clashing files were settled.** Both sides kept, except: the staff
course list is `uat`'s new one, and the tests keep running by pattern
(`npm test`), which picks up `uat`'s new files by itself. No migration was
renamed: `0050_merge_communications` joins `0047_course_engagement` and
`0049_push_library`. A new database, `main`, `uat`, this branch and a copy of
the local database all reach it, with the same functions and no row lost.

**What did not clash but would have gone wrong**

- **Course reminders reached phones without a yes.** They were written before
  the consent rules existed. On a phone one is now a promotion: only after a
  yes to promotions, silent, no course name, inside the daily room, and one
  course at most once in seven days across reminders and the message library.
  The inbox still gets every one. `CLAUDE.md` holds the rule.
- **The new staff course pages lost typing** when a refresh failed, and a failed
  video upload followed by Save added the lesson twice. Both fixed.
- **A student whose onboarding status could not be reached** was sent to
  onboarding. The page stays now.
- **"Watch most of it"** was still the message for a lesson that counts after 10
  seconds. Both clients say 10 seconds. The count runs from the *first* opening,
  so coming back later finishes a lesson with no press of Complete. That is the
  rule as decided, not an effect of the merge.

**Fixed on request, in the app:** no "Dismiss" under a notification (the
website's small x inside the row stays), and the password rules wrap instead of
running off, on sign-up and on Change password; sign-up scrolls the whole box
above the keyboard. Also the closed settings card is centred, and the two wide
tables in the console's Communications page scroll instead of splitting words.
Seen in a browser at phone size, not on a phone.

**Tests on the merged code:** backend 5,195, website 440, app 67 files, all
passing; types, import rules and both legal checks pass. One backend test
failed first: the reminder tests left pushes waiting that the next file then
sent. They put their phones away now.

**Watch out**

- **A local database must be upgraded before the new code runs on it.**
  `scripts/dev_all.sh` and `dev_api.sh` do it; starting `uvicorn` directly does
  not. `python -m scripts.upgrade_local` alone does nothing: it reads the
  database from the environment, so load `backend/.env` first, as they do.
  This machine's was upgraded to `0050` on 23 Dec, with no row lost, and the
  API, worker and relay restarted on the merged code.
- **On Windows, ending `scripts/dev_workers.sh` from outside leaves its relay
  loop running** (a bare `python.exe -`). Eleven had piled up. They only repeat
  work, but they fill the queue whenever no worker runs.
- **Course reminders start with the first deploy**, and the first run reaches
  everybody who ever went quiet on a course.
- Assessments stay off until `courses.assessments` is switched on.

## 2026-12-22 and 23 — Launch test: what was fixed, and what still blocks a launch

Not committed. Every change of behaviour has a test that failed before it; a
few changes of wording do not. Nothing was deployed, and production was only
read (public GETs).

**Fixed (API, website and app unless one is named)**

- **Paying for a score and not getting one.** The apps now tell "not asked
  for", "being worked out" and "could not be worked out" apart:
  `GET /candidate/score/me` has a third status, `NOT_REQUESTED`, and its 402
  covers no plan. An empty answer from the model is refused, not stored as 700.
- **A college seat is a plan.** `GET /candidate/subscription` counts the seat
  in `has_access` and says so in `through_college`; the app no longer shows
  those students a paywall. **Deploy the API before the website.**
- **Claims that were not true:** "+30 score" on courses, "28 more to next
  band", languages the product does not offer, "free for every candidate",
  score speedometers (design system §1), and a public privacy page that named
  no processor (that page only: see flag 56). Courses and interviews have added
  nothing to the score since 2026-12-04; `CLAUDE.md` and `interview/bank.py`
  still say they do.
- **Discount codes** are applied in the checkout dialog itself on all four
  payment pages, so they no longer depend on the pretend payment window. A code
  typed but not applied stops the payment. A 100% code needs no gateway.
- **Unfinished employer and college accounts** return to the organisation step
  instead of an empty dashboard.
- **New jobs start with no minimum score** (they started at 750) and the
  slider ends at 900, the most a resume can earn.
- **College figures the server withholds are "—", never 0.** This was fixed on
  2026-10-09 and undone the same day by a bulk revert (`5261c9d`).
- **Resume reading:** a file with no readable text is refused with a reason; an
  internship counts as experience; names, dates and symbols the renderer drew
  as "?" are fixed for the scripts it has fonts for (not Malayalam, Odia or
  Urdu). `TEMPLATES_VERSION` moved.
- **Limits:** request bodies are capped (`core/body_limit.py`); reading a CV is
  300 an hour per address before sign-up (a campus shares one) and 60 an hour
  per person after it (`resume.read`); a referral code 1,000 an hour per
  address. Five routes that answered 500 to hostile numbers answer 422.
- **Job list:** 230 ms to about 80 ms, one query per page instead of one per
  company listing.
- **App:** the guided chat survives closing the app; someone whose plan ended
  is no longer sent back through sign-up; Terms page, and the sign-up notice
  links to it.
- **Website:** real company jobs no longer say "Example listing"; security
  headers; sign-up shows the terms; `npm test` runs every test file, not 9.
- **On phones the floating assistant covered Apply** on every job page and the
  last plan's pay button. `usePinnedBar` (`components/assistant/pinned-bar.ts`)
  tells it how tall a pinned bar is. A new pinned bar needs that hook and
  `data-pinned-bar`; `assistant-clearance.test.mjs` fails without them.
- **A college plan that ended could never be bought again** (website).
- **"Use sample CV" is development-only** in both clients: one tap put an
  invented person's work history into a real, scored profile.
- **A student who only needs a CV** comes back to "Add your resume", not to
  step 1 of 4 (website).
- Failure messages in plain words in both clients.
- **A dropped connection no longer throws away typing** (both clients, 23 Dec).
  A page swaps to its error only through `givesWay` (`lib/api/error-message.ts`):
  refused, or nothing loaded yet. A form is never refilled over unsaved typing.
  `typing-survives.test.mjs` scans every page for the old habit; the app's twin
  is `kept-on-refresh.cjs`. Lists no longer blank out on return to a tab.
- **Applying from the chat** asks the employer's questions (both clients), and an
  interrupted application is not offered to the next person on a shared
  computer (website).
- **An ended plan leads to the plans**, never to "Try again" (both clients; the
  app's job page and the description under an application were the last two).
- **The app stuck new sign-ups on step 1** after the email code; a lost upload
  showed raw technical text.
- **In the app, the interviewer's voice cut recordings short** (iPhone) or was
  recorded into them (Android). The question is not played while recording.
- **The app's photo window promised employers never see the photo, and the
  resume builder then printed it.** Only the candidate switches it on now, as
  the rule of 2026-12-03 says, and the window says so (`photo-promise.cjs`).
- **An application filed from an accepted invitation** showed the employer
  different experience and skills from search and the shortlist; it reads the
  same facts now (`discovery/repository.py`).
- **Freshers:** senior roles ("General Manager" included) no longer come first,
  nor read "Low match" for want of data.
- **App details:** one font everywhere (`components/AppText.tsx`), every icon
  button named for screen readers, unused phone permissions removed, a real
  page for a lost link, and the contact address is a setting
  (`EXPO_PUBLIC_CONTACT_EMAIL`; the website's is `NEXT_PUBLIC_CONTACT_EMAIL`).
- **Website details:** the live job form says at the top why it is locked, with
  "Pause job" beside it; no "0 applications" while loading, nor "0 jobs" above
  the renew box; made-up phone alerts, stray black borders and developer words
  removed.
- `infra/terraform/cognito.tf`: deletion protection is `ACTIVE`. **Not
  applied.**

**Tests whose expected answer changed:** `save-and-continue.cjs` §3,
`job-application-flow.cjs` (label), `invites-and-score.cjs` (reads one more
file), `bugfix-web-parity.test.mjs` (course banner words) and the download
name of "D'Souza" in `test_resume_domain.py`.

**Website moved from Next.js 16.3.4 to 16.5.3** (23 Dec), and `sharp` to 0.35.6
with it. 17 published advisories applied to 16.3.4, three of them critical;
`npm audit` lists none for 16.5.3.

- The exposure was small. The site uses neither `next/og`, `use cache` nor
  Server Actions, and SVG is off in its image service; the published way round
  that switch is for self-hosted sites, and the live one is on Vercel.
- The move itself changed no application code. A Linux install from the lock
  file works. Opened after it: the 12 public pages, sign-in, the not-found page
  and 68 portal pages, with no script error. `next dev` starts.
- **13 more listed packages updated**, `zod` 4.5.4 to 4.6.7 among them, with
  `npm audit fix --before=2026-12-16`: the plain command would have brought in
  releases made the same day. Only the lock file changed. The site's own
  sign-in and listing rules gave the same verdict and words under both `zod`
  versions, on 4,670 made-up entries and on 602 listings.
- **Nine are left**, all from `cheerio`, which only the government-jobs scripts
  use. No fix exists yet: do not run `npm audit fix --force`, it goes back to
  `cheerio` 0.22.

**A shared company job now says which job it is** (flag 53). Every
`/jobs/external/{id}` page showed "BharatPath · Jobs, hiring … · BharatPath" in
its tab and in a WhatsApp preview. The page now asks the API for the job (three
seconds at most, kept five minutes) and falls back to "Company job listing".
The public layout's own title is `absolute`: the root layout adds the name to a
`default`, which is where the second one came from.

**Last run (23 Dec):** backend 4,649 pass, none fail, and 82 of 82 against the
real resume renderer; website 397 of 397 and a clean production build, both on
Next.js 16.5.3; app 64 of 64 files. Types and lint have no errors.
`check_api_guide.py` still fails: at least 60 routes are described in no guide.

**Tried on screen** in the website and in the app's browser build: sign-up,
CV, free-code checkout, score, jobs, applying, the paid interview, courses, an
ended plan, a college seat, the employer, college and staff portals, and
checkout with payments off. **Not tried, and needs a real phone:** push
notifications, a real microphone (interview audio on an iPhone above all), the
camera, and the store build.

**Still blocks a launch (decisions or accounts, not code)**

1. Production runs `ENVIRONMENT=dev`: the stub gateway and
   `POST /billing/dev/payments/{id}/simulate` are live. Set
   `PAYMENTS_PROVIDER=none` until a gateway exists.
2. Employer approval is off by default (R15; the client accepted the risk on
   2026-09-15, with payment as the gate). A stranger can create an "employer",
   use a free plan and open candidates' contact details. **The home page says
   the opposite** (flag 54): "Only verified employers", "Reviewed by our team"
   (`trust-grid.tsx`, `trust-demos.tsx`). The colleges page, onboarding and
   "who saw me", on the web and in the app, say "verified" too. The live site
   does not say it yet. Before the next website deploy, switch approval on or
   reword these.
3. The GitHub repository is public, with personal email addresses in
   `mobile-app/services/api/auth.ts`. **Make it private before this entry is
   pushed**: it says what is open in production.
4. Email still goes out through Cognito's own sender (about 50 a day) and
   SES is in its sandbox (E38).
5. No refund policy, registered office, grievance officer or account-deletion
   page.
6. The live website is an old build: `/signup`, `/privacy`, `/terms` and
   `/jobs` answer 404. Deploy the API first.
7. The published contact address cannot receive mail: `bharatpath.com` has no
   mail record.

**Before launch, not blockers:** the store app would be tied to the free
DuckDNS address; nothing reports an outage or a crash; the AWS account is on
the Free plan; customers get no invoice or receipt; OpenAI needs a spending
limit, and the voice balance covers about 30 interviews
(`docs/worst-case-cost-analysis.md`).

**Privacy pages that disagree** (flag 56, not fixed). The public page (22 Dec)
says OpenAI reads CV text outside India and Sarvam hears interview answers. The
one inside the student portal and the app (20 Nov) names neither, nor says that
anything leaves India (`policy-content.ts`, `PrivacyPolicyScreen.tsx`).

**Waiting for a decision** (besides flag 54)

- Should courses and interviews raise the score again? They add nothing today.
- Should the score still say "out of 1000"? 900 is the most anyone can reach.
- Should members keep their courses and interview reports after a plan ends?
  They lose both today.
- How long are interview recordings kept? There is no limit today (E22).

**The 26 design try-out pages stay** (decided 23 Dec): `app/(c2)`, `app/(t2)`,
`test01`, `test02`, `colorsheet02`. Each is marked do-not-index, none is in the
sitemap and no real page links to one; the live site gets them with its next
deploy. Two said interviews are "in your own language" (flag 55, fixed), and
`public-site.test.mjs` now holds them to the same claims as the real pages.

**Watch out**

- `backend/alembic/assets/push_v1.json` is untracked and `0049` reads it:
  commit them together.
- The first `npm run dev` on Next.js 16.5.3 rewrites the tool's own block in
  `frontend/AGENTS.md` and adds one about security-upgrade reminders. Expected.
- GitHub's `uat` was ten commits ahead of this copy. It is merged now: see the
  entry above.

**Smaller, found and not fixed**

- 11 backend tests pass only when another file has loaded the prices first: ten
  in `test_interview_questions.py`, one in `test_email_case.py`.
- The website has no checks on GitHub; the API and the app have.
- ~~The API host's access log keeps whole URLs, so what staff type in the search
  box~~ (hidden since 2026-12-24, `deploy/Caddyfile`).
- ~~The website sends no Content-Security-Policy, and the API no safety headers at
  all~~ (both do since 2026-12-24).
- `docs/push-notifications-setup.md` names a different Expo project from
  `mobile-app/app.json`. Settle which is right before a push build.
- `supportsTablet` is on, so the App Store needs iPad screenshots, and the iPad
  layout is untested.
- Only 3 of the 83 portal pages have a browser-tab title of their own, and both
  clients spell the name two ways, "BharatPath" and "Bharatpath".

---

## 2026-12-23 — AI Candidate Search in the Employer Portal

Owners and recruiters can use `/employer/ai-search` to describe a search, refine it,
save its filters or run it again. Each page uses discovery’s live subscription,
KYB and integrity checks, masked cards, impression receipts and audited profile opening.
Match order uses the public band, then whole years of experience and a stable ID.
A request can specify a top limit up to 100. Page size is independent.

The search page uses a responsive prompt with editable examples, search tips and
separate history and saved-search dialogs. Results keep the refinement field and
applied filters above the shared candidate list. The prompt and results share a
wider layout. Back to search restores the original draft in memory and New search
clears it. Sorting uses the employer portal's AppSelect. Browser tests with simulated
responses covered navigation, sorting, refinement, saving, reopening and deletion
at widths from 320 to 1905 pixels.

Apply Alembic revision `0048_employer_searches` before serving this version.
The backend uses the existing `OPENAI_API_KEY`, `OPENAI_BASE_URL` and
`CANDIDATE_SEARCH_MODEL_ID` (default `gpt-6-luna`) for structured output.
Only the request and previous filters
go to the model. The service validates its output and binds values to fixed SQL.
New requests are limited to 60 per organisation per hour. Reruns and pagination
do not call OpenAI. The usual discovery page limits still apply. A missing key or
provider failure leaves manual search and existing saved filters available.

History holds up to 30 recent unsaved plans and 30 saved plans per recruiter and
organisation. Row-level security enforces both identifiers. No prompts or result
pages are stored. Expected pay uses a completed profile’s preferred annual INR
amount. Company type is unavailable as a structured field, so the product company
filter requires a literal mention in published work history. It cannot verify a
company’s business model.

## 2026-12-22 — Course reminders, and who looked but did not buy

`superpowers/plans/2026-12-21-course-nudges.md`, all tasks. Migration `0047`.
**Not committed.** This was the last open phase of the course assessments plan.

- **Three reminders**, in the app and as a push to an opted-in phone: *pick up where
  you left off* (bought, quiet for 7 days), *finish checking out* (a day after an
  unpaid checkout) and *still waiting for you* (two days after a look). One a day per
  person at most, a week between two of a kind for a course, four in one quiet spell.
  They stop on buying, finishing, losing access or opting out. In six languages, ours
  and unreviewed.
- **Tapping one opens that course**, on the web and in the app. An app build that does
  not know the new kind opens the course list.
- **Course opens are recorded** (`course_views`): first and last date per person and
  course, before they own it. Not a count. There is nothing before `0047` is applied.
- **Console**: "From looking to buying" in a course's Analytics tab, with the people
  behind each number, when each was last reminded, and masked contacts for every role.
- The console's *stalled* now reads the reminders' own setting, so the two agree.

**Found in review and fixed:** opening the course from a reminder counted as a new
look, so the next one could come after two days instead of a week.

**Goes live on deploy.** Unlike assessments there is no switch to turn on: once `0047`
and the Beat entry are out, the next hourly run between 9 am and 9 pm sends. **The
first run also reaches everyone who went quiet, or left a checkout, at any time in the
past.** To hold them back, insert version 2 of `notifications.course_nudges` with
`{"enabled": false}` before Beat starts.

**Checked.** Full backend suite in six parts, three at once: 4,871 passed, 73 skipped,
6 failed. Five of the six were the test database running out of connections (a demo ran
beside it); their four files were rerun whole and pass. The sixth is `test_cors.py`,
which fails only because the local `backend/.env` leaves out `localhost:5173`. Web 104
tests, app 48 test files, types and lint. The real Celery task was run twice on a demo
database: 5 of 7 people reminded, then none. The console section and a tapped reminder
were looked at in a browser. **Not checked:** a push arriving on a real phone, and any of
it on UAT or production.

## 2026-12-22 — Students can take an assessment, on the web and in the app

`superpowers/plans/2026-12-21-course-assessments-clients.md`, tasks 1-4 and 6
(task 5, the console's builder, came with the workspace below). **Not committed.**

- **Course page, both clients**: an assessment sits after the video it follows, at
  the end of its module, or after the last module, with its state, attempts left
  and best result. A pending one never holds a video back. The progress line counts
  passed assessments, and says so when they are all that is left.
- **Taking one**: a dialog on the web, a full-screen modal in the app. Closing keeps
  the answers while the page stays open; a question left out is asked about before
  sending; two quick presses send once; a failed connection keeps the answers.
- **Result**: passed or not, the percentage, the wait before the next round, and the
  answers with reasons when the assessment's review rule sends them.
- **API**: `assessment_answer_invalid` now carries `params.question_key`, so the
  screen marks the right question.

**Checked in a browser**, against a fresh database: the web flow from locked to a
completed course (both kinds of choice question, an unreadable number, no
connection, an attempt already sent from another tab, the 24-hour wait, a staff
reset, phone width). The app's assessment card and modal were run the same way, as
a web render of the real components and API code.
**Not exercised:** the app on a phone or emulator, so not its course screen, its
keyboard, or the lesson pausing when the questions open; that pause was not
observed on the web either.

**Tests:** web 104, app 47 files, types clean. Whole backend suite: 4749 pass, 73
skip (they need the resume renderer running), and `test_cors.py` fails for the
`backend/.env` reason in the entry below.
`mobile-app/screens/courses/CourseDetailScreen.tsx` has one older lint error (an
unescaped apostrophe) that `npm run lint` does not reach: `expo lint` skips
`screens/`.

**Still off:** `courses.assessments` stays `{"enabled": false}` until the app build
with these screens is in the stores.

## 2026-12-22 — Courses as a grid, a workspace per course, and its analytics

`superpowers/plans/2026-12-22-course-workspace.md`, asked for by the user after
finding no assessment button in the console. **Not committed.**

- **Grid** (`/admin/courses`): a card per course with its state, price, modules,
  lessons, assessments and length. A new course opens straight into its workspace.
- **Workspace** (`/admin/courses/<code>`), tab **Content**: modules and lessons as
  before, plus assessments after a video, a module or the whole course; an editor
  for radio, checkbox and number questions with reasons, a preview the server
  grades, publish and take down; course marks Automatic or Manual with live shares.
- Tab **Analytics**: bought, not started, in progress, stalled, inactive,
  completed; how many finish each video; pass rates and the questions people get
  wrong; every learner with percentage and days quiet; one learner's videos and
  attempts, and a fresh round of attempts for someone who has run out.
- Three new reads: `GET /admin/courses/{code}/analytics`, `/learners` and
  `/learners/{user_id}` (`courses.view`, audited, contacts masked).

**To run it:** the database needs migration `0046` (`alembic upgrade head`), or the
courses list itself fails.

**Checked in a browser** on a fresh database built by the migrations: grid; a new
course with a module, a YouTube lesson and a published checkbox assessment; radio
and number questions, edit and preview; the refusal while assessments are switched
off; manual marks; the learners filter, search and all five orders; one learner and
a reset; an unknown code; a course nobody bought; a view-only role; phone width.
**Not exercised there:** dragging to reorder, uploading a video file, and paging
past one page of learners.

**Tests:** the whole backend suite passes but one: `test_cors.py` expects
`http://localhost:5173`, which this machine's `backend/.env` leaves out of
`CORS_ALLOWED_ORIGINS` (it passes with it). Web: 93 tests, types and lint clean.

**Found on the way:** Escape on "Leave without saving?" reopened the question,
because answering it re-enabled the drawer before the same key press reached the
window.

**Still off, still to build:** `courses.assessments` stays `{"enabled": false}`
until students have the screens to take one. The learner screens (web and mobile)
and the nudges (migration `0047`) are not started.

## 2026-12-21 — Course assessments: backend built (Plan 1)

`superpowers/plans/2026-12-21-course-assessments-backend.md`, tasks 1-10, built
in this working tree and **not committed** (no commit was asked for).

**What exists.** Migration `0046` (six tables, `course_lessons.weight`, the attempt
guard, the erasure function, `course_progress_for`, the college read). Staff build
an assessment after a video, a module or the whole course: three objective
question types, marks AUTOMATIC or MANUAL, pass line, attempts, cooldown, review
policy, preview and a per-learner reset (`/admin/courses/{code}/assessments`,
`/admin/course-assessments/*`, guide 13). A learner takes them at
`/candidate/courses/{id}/assessments/*` (guide 08 §5c-§5f). A course completes
when every published lesson is watched and every required assessment passed; the
percentage has one Python statement and one SQL statement, held equal by a test.
The college sees the same percentage and no assessment detail.

**Switched off.** Config `courses.assessments` is seeded `{"enabled": false}`.
Publishing needs it on, and it should not be turned on for a live course until
the mobile build with the learner screens is in the stores.

**Not built** (the other three plans): the admin builder and the web and mobile
learner screens; per-course analytics for staff; the weekly stalled-learner
nudges and the viewed-but-unbought funnel (migration `0047`).

**Found on the way:** a learner who has done everything but one required
assessment is never completed when staff take that assessment down (both
completion triggers are the learner's own act), so taking one down, switching
it off or making it optional now completes them
(`courses.service.complete_waiting_learners`); switching off a *video* or
module has the same older gap and was left alone. `ApiSchema` does not clean strings inside a nested plain
model, so a NUL byte in a question reached Postgres and answered 500
(`AssessmentDefinition` cleans itself now); a `numeric` cast to `integer` rounds,
which made the SQL percentage read 67 for 66.7 until the equality test caught it.
`scripts/check_api_guide.py` still fails on routes this work did not add
(`/candidate/insights`, `/taxonomy/*`, `/education-taxonomy/*`,
`/candidate/profile/work-details`, `/employer/insights/*`), so the checklist
rows for the eleven new operations were written by hand.

## 2026-12-21 — Design: course assessments, analytics, nudges

Design only. No code, migration or config changed. Written up in
[`superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md`](superpowers/specs/2026-12-21-course-assessments-and-engagement-design.md),
**approved by the user 2026-12-21**. The implementation plans are written (see
below); building starts only when the user says so.

**Plans** (`superpowers/plans/`, start at
[`2026-12-21-course-assessments-index.md`](superpowers/plans/2026-12-21-course-assessments-index.md)):
backend assessments (migration `0046`), clients (admin builder, web and mobile
learner screens), per-course analytics, nudges and the staff funnel
(migration `0047`). Plan 1 goes first; 2, 3 and 4 then stand apart. A check of
the code while writing them corrected the design in two places: there is no
app-version gate to build a minimum-version prompt on (the kill-switch and
the store release are the only guard), and a nudge has no source event, so
`notifications` gains a nullable `target_id` for its destination.

- **Reverses the 2026-09-29 client rule "there is no assessment".** A course
  would be complete when every lesson is watched *and* every required
  assessment is passed. The completion rule version is bumped; completions
  already recorded stay frozen under the old one.
- **Objective questions only in v1** (radio, checkbox, number), graded by
  code on the server. Short answer with key terms was left out on purpose and
  slots in later as one more registered type.
- **Colleges** keep seeing completed courses and one percentage, with no
  assessment detail. Their current percentage counts lessons only, in its own
  SQL function, so it would read 100% for a student with an assessment still
  pending: it moves to the shared percentage function.
- **Not built yet:** everything. Before any assessment is published on a live
  course, the mobile build with the learner screens must be in the stores.

## 2026-12-18 — Local demo employers; servers restarted on the new code

Local database only. No code changed.

- **Five made-up employers, 18 published jobs**, one per student group: Nimbus
  Codeworks (B.Tech/BCA/MCA), Saffron Ledger (B.Com/M.Com/MBA), GreenLeaf
  Health (nursing, lab, pharmacy), Vayu Engineering (ITI, diploma, mechanical),
  Marigold Retail (12th pass, arts, design). Verification marked approved with
  no documents; plan bought through the stub gateway. Their `example.com`
  accounts cannot sign in. `scripts/seed_demo_jobs.py` rewrites every published
  job, these included.
- **The local database was at `0044`; upgraded to `0045_job_ranking`.** The API
  and worker had been running since before that day's ranking commits, and the
  worker failed every notification with `cannot import name 'JobExposure'`.
  Restarted; the ten failed tasks (all from the seeding) re-ran cleanly.
  **After pulling: `alembic upgrade head`, then restart the API and worker** --
  neither reloads by itself.

## 2026-12-18 — Interview payment step, Profile insights, report wording

Not committed.

- **Interview payment step** (app and web): a checkbox with an error replaces
  the score-cap toggle, the button stays at the bottom, payment opens from
  below.
- **Mobile Profile insights** redrawn and shortened. The web page is unchanged.
- **Interview report showed internal question codes** ("S7Q1-S7Q4") inside the
  evaluator's sentences. `assemble_report` now says "Q1-Q4", for saved reports
  too; the code references the screens link on are unchanged.
- **Report, web and app:** the tick sits beside the title instead of on a row
  of its own; "A strong answer includes:" repeated the text after it, now
  "What we looked for:"; skill headings start with a capital.
- `tests/conftest.py` now pins `INTERVIEW_QUESTION_SPEECH_PROVIDER=none`: a
  local `.env` naming Sarvam stopped every test from starting.
- Local only: the AI providers were not set in `backend/.env`, so questions
  repeated and no feedback arrived.

## 2026-12-16 — Merged into `uat`

The entries below that say *Not committed* or *(uncommitted)* are committed
with this merge. Fixed on the way in, because `uat`'s checks would have failed:

- `resume_checkpoints` is in the baseline's table list (0039 now creates it only
  when missing) and `erase_candidate` names it (`0044_erase_checkpoints`, built
  on 0038's function), which also indexes `candidate_profiles.primary_resume_id`.
- The two employer name-search tests name the candidate *before* applying: an
  application keeps a frozen copy of what the employer sees.
- Tests use an in-memory queue when none is configured. CI had none, so
  `uat`'s own `backend-ci` was failing on a route that queues a task.

Merging does not deploy the API: the UAT host still needs `ship.sh`.

## 2026-12-16 — Applications tab failed on phones; two You tab changes

Not committed.

- **`GET /candidate/applications/board` answered 422 to the phone app.**
  React Native's `fetch` adds `_=<time>` to a GET sent with
  `cache: 'no-store'`; `BoardFilters`, the only query-parameter model in the
  API, inherited `extra="forbid"`. It now ignores unknown parameters. The
  local API was restarted with it. The route is not on UAT or
  production yet (it is still uncommitted), so nothing deployed was affected.
- **You tab:** the Skill courses row and its course-count fetch are gone
  (courses are reached through Add-ons), and the Add-ons tile reads "Courses &
  interviews" in ordinary weight instead of a bold "Rewards".

## 2026-12-16 — Three mobile layout fixes: resume page, You tab, job sort

Not committed. Mobile app only; the website is unchanged.

- **Resume page:** the score-updates line, "Review draft" and "Version
  history" are rows of one card under the actions (`ResumeShortcuts`), with the
  reset date written "19 Dec 2026" in India time (`scoreUpdatesLine`).
- **You tab:** an Add-ons tile replaces "Courses completed", and the Add-ons
  menu row is gone.
- **Jobs tab:** "Sort by" is a dropdown (`DropdownSelect`, `triggerStyle`)
  instead of three chips.
- Checked: `tsc` clean, 41/41 mobile test files, and the three screens in a
  web render with made-up data. Not checked on a device.

## 2026-12-16 — Recommended jobs gate on experience; smaller carousel card

Not committed.

- **A job asking for more experience than the profile states was still
  recommended.** The 2026-12-04 change made apply refuse it and labelled the
  card, but the ranking still only *weighed* experience. It now gates: both
  home sections and the chat leave it out (filtered in SQL before the 300-job
  pool), and the Jobs tab's "relevant" order keeps it in the last group.
- **A profile that never stated experience read as zero months**, because a
  saved profile writes `experience_years: 0`. It is now unknown, which blocks
  nothing, as `meets_experience` always said -- so apply no longer refuses
  those candidates for experience either.
- Jobs above the candidate's **score** threshold still appear, last
  (client, 2026-11-30). Unchanged.
- **Mobile recommendation card** is compact: work mode beside the city, one
  line of match reasons, two skills, "View"/"Apply" (327 to 236 px in the
  card rendered on web; not checked on a device).

## 2026-12-16 — A notifications screen in all four portals, one back button

Not committed. Web only.

- **`/{student,employer,college,admin}/notifications`**, reached from "See all
  notifications" at the foot of the bell's panel. One component for all four;
  the panel and the screen share `features/notifications/use-notification-inbox.ts`.
  Staff need no permission for their own inbox (`staff-access.ts`).
- **Billing notices now open the reader's own billing page** (employer and
  college were sent to the student one), and support replies are clickable.
- **"Back to …" links** are one `components/common/back-link.tsx`.
- **Staff & roles:** "What they can do" is grouped by area, with an All /
  Sensitive filter (`features/admin/access/permission-summary.tsx`).
- Viewed with sample data in the employer portal only, desktop and mobile.

## 2026-12-16 — Employer portal: jobs list, application views, dashboard

Not committed. **Restart the local API** to get the new fields.

- **Jobs page:** the five stage columns moved inside a job; search, filters and
  sort run on the server across all of an organisation's jobs.
- **Applications page:** opens as a grid of cards, with a list and the old
  drag-and-drop board one click away (remembered per browser).
- **Dashboard:** rebuilt in the admin console's look. `GET /employer/dashboard`
  now also returns `funnel` (how far applications ever got), `review_speed`
  (median hours to first open), `jobs_without_applicants`, and `unreviewed` /
  `hired` per top job. Still counts and ids only. The web hides these against
  an older API.

## 2026-12-16 — Candidate search filters: Reset, and a resizable panel

Employer web, Candidates page. **Reset filters** in the panel header (now fixed
above the scrolling filters) clears the search box, both lookup boxes, band,
skills, state, cities and experience, and returns to page 1. On wide screens
the panel's left edge drags between 240 and 480 px (arrow keys, Home, End;
double-click or Enter for the default 268), never leaving the cards under
480 px. The width is a browser preference in `localStorage`. The top box's
placeholder now says "Search words in skills", which is what `q` does.

Checked in the browser with sample API responses (the signed-in local account
has no organisation), not against real candidates. Not committed.

## 2026-12-16 — Company career-site boards ship with migration 0042

`0042_external_job_sources` follows `0041_merge_resume_builder_uat`. A normal
`alembic upgrade head` loads `backend/data/0042_external_job_sources.json` in UAT
and PROD. **Add future boards with a new numbered migration and its own data file.
Never edit an applied migration or its data.**

- The seed enables 60 Greenhouse boards at version 2 and leaves 40 Workday boards
  paused at version 1. Verify a real Workday board from the server before enabling
  it. The Windows development client received HTTP 429.
- The migration freezes the admin tool's company and board key rules. It stores
  the lower-case key `workday:boeing.wd1.myworkdayjobs.com:external_careers` and
  preserves `EXTERNAL_CAREERS` in the config. Descriptions default to published.
  Each environment computes its own employer blocks. No override is seeded.
- The case-insensitive lookup protects older keys. `ON CONFLICT (key) DO NOTHING`
  preserves staff edits and lets unrelated constraint errors surface. A new
  regression test reproduced a silently skipped board on an unrelated ID
  collision before the conflict target was narrowed. Downgrade leaves rows intact.
- **No listings are seeded.** Celery Beat schedules the nightly read on `ingest`.
  Staff can also choose **External jobs → Sync all enabled**. No sync or deployment
  was performed during verification.
- All 100 entries matched the supplied list. On disposable Postgres, an empty
  database migrated to 100 boards with zero blocks, overrides or listings. An
  upgrade from 0041 with three matching keys and one unrelated board added 97
  rows and preserved the four existing rows exactly.
- All 30 seed tests passed, including a second run with zero inserts and a
  comparison against the admin import route. Both invariant scripts, Ruff lint
  and format, mypy, all 14 import contracts and the module map check passed.
- Full CI pytest with coverage recorded **4,362 passed, 8 failed, 3 deselected**
  and 82% coverage. Seven failures reproduced on a separate database at 0041
  before seeding. They cover employer name filters (2), a missing foreign-key
  index (1), job details (1), the erasure plan (1) and schema guards (2).
  The eighth, an async error in the fake JPEG upload test, passed on rerun.
  All 58 tests in the combined profile-image, seed and admin-console rerun passed.
  The admin-console permissions test stubs queue dispatch for **Sync all enabled**.

## 2026-12-15 (merge, later) — `uat` (`ca6cb48`) merged into `Rishabh/ReactiveResumeInte`

Merge commit `bde9711`, **local only, not pushed**. uat brought admin RBAC, external
jobs and the government bulletin, job-feed sorting and the filters drawer (271 files).
The uncommitted work was stashed first (`git stash push -u`), the merge committed, and
the stash re-applied; `stash@{0}` is kept as a backup until the result is checked.

- **Textual conflicts, nine in all.** Merge: `docs/progress.md` (both kept),
  `job-feed.tsx` (uat's extracted `job-filters-drawer.tsx` wins), `recommended-jobs.tsx`
  (our hover-shadow padding plus uat's hidden scrollbar). Re-apply: `jobs/repository.py`
  (uat's `_board_filters`), `city-combobox.tsx` (one component: uat's `popular`/`chosen`
  props and the dropdown mode both work), `gov-bulletin.tsx` (uat's `BulletinDropdown`
  wins), `admin-support-page.tsx` (our `SelectDropdown` with uat's `canReply` rule),
  `job-feed.tsx` (uat's drawer wins again, so the old `SkillInput` goes), `progress.md`.
- **Two that git merged without a conflict and that were broken anyway.** (1) Two
  Alembic heads, `0040_consolidate_preferences` and `0040_job_listing_permissions`:
  added `0041_merge_resume_builder_uat` (no schema change). (2) uat's company
  career-site apply calls `handleApply()` with no arguments, while our `handleApply`
  takes `(resumeId, adjustments)`: both are now optional and the refs are set only on
  the in-app path (`mobile-app/screens/jobs/JobDetailScreen.tsx`).
- **The "no score yet" eligibility rule** (`Job.min_score IS NULL`) was ported into
  uat's new `_board_filters` helper, so `search_board`, the helper and `search_pool` agree.
- **Known red, not caused by the merge.** 8 web tests in `tests/auth-session.test.mjs`
  fail identically on `origin/uat` (its `auth.service.ts` imports `@/lib/auth/staff-access`
  and the test's stub list lacks it). `tsc` in `mobile-app` reports `/external-jobs` until
  Expo regenerates `.expo/types`.
- **Fixed afterwards, all from the uncommitted resume work (backend unit suite 2484 green,
  ruff, mypy and all 14 import contracts clean):**
  - **Invariant 4' was broken.** `interview.service` imported `candidate.service`, which
    imports `scoring`. `interview_details` moved to `candidate/interview_view.py`, which
    depends only on the profile's own repository; interview imports that. Unit-tested
    (`test_interview_view.py`): pay, contact and private notes never reach the question writer.
  - Test fakes lacked fields the code now reads: `primary_resume_id` on the profile,
    `source`/`resume_file_id`/`parsed`/`user_id` on an uploaded version, and `has_draft`
    (the profile save now refreshes the master document). No assertion was changed.
  - **`ApplyRequest` gained two fields**, `expected_resume_version_id` (refuse an apply if the
    resume changed since it was reviewed) and `interview_adjustments` (a 500-character note the
    employer reads on the opened application), so its field-list test lists them. Still nothing
    naming a stage, tenant or score.
  - **"Score first, then apply" stays, for every job (the user, 2026-12-15).** The uncommitted
    work had relaxed it so a job with no threshold took an unscored candidate; that is undone in
    `jobs.domain.eligibility` (identical to the committed version again), `applications.service.apply`
    (`score_pending` whenever there is no score), and the board's `eligible_only` (no score, no
    jobs). `test_marketplace_domain` and the two marketplace integration tests are back to the
    committed expectations, and `test_applicant_profiles` now asserts that a saved primary resume
    is not a score. The integration tests were not run (they need Postgres).
  - `resume.compare_ai` (10 an hour, a paid model call) declared deliberate in the rate-limit
    test, next to `resume.preview`; its comment had drifted onto the wrong line.
  - Four over-long SQL strings in `test_job_preferences.py` split (same SQL; that test needs
    Postgres and was not run).
- **Web profile:** "Languages and leadership" (`work-details.tsx`) was a bare `<details>` dropped
  under the header card, outside the profile's groups because it saves through the work-profile
  endpoint. It is now a card after "Basic details", styled like the groups and listed in Quick
  links: the three values as text, and a pencil that opens the form in a modal (Save closes it,
  Cancel too), as the other cards do. Not looked at in a browser.
- **The web Jobs page said "Jobs unavailable" after the merge (404).** The API on :8099 was
  started before the merge, without `--reload`, so it had never loaded uat's `/candidate/job-feed`
  routes; and the project database (`bp-rr-uat-pg-54432`, Postgres on :54432) was still at
  `0040_consolidate_preferences`, so none of uat's eleven migrations (staff access, external jobs,
  government sources, lower-case emails, listing permissions) had run. **After pulling `uat`:
  `alembic upgrade head`, then restart the API, the worker and beat.** The database was dumped first
  (`before_uat_merge.dump`, custom format, in the session scratchpad: restore with `pg_restore`),
  upgraded to `0041_merge_resume_builder_uat`, and a fresh server answered 401 on both feed routes.
  The company listings list is empty locally until an ingest has run.
- **Admin sign-in failed locally (API log `token_rejected: unknown_issuer`, 401 on `/auth/me`).**
  The `next dev` on :3000 had been started with the two *candidate* `NEXT_PUBLIC_COGNITO_*`
  variables only, so the business ones fell back to the production pool in
  `frontend/lib/auth/cognito.ts`: Cognito accepted the sign-in and the local API, which trusts the UAT
  pools only, refused the token. The account itself was fine (`SUPER_ADMIN`, active, not revoked).
  Fixed with a git-ignored `frontend/.env.local` holding all five UAT values (public ids); a running
  `next dev` picked it up without a restart. Not signed in as the admin by me (no password).
- Not run: backend integration and invariants suites (need the Docker stack), anything in a
  browser or on a device. `check_api_guide.py` lists `/admin/education-taxonomy/...` routes
  no guide describes (not in CI, not from this work).

## 2026-12-15 (merge) — `uat` merged into `Rishabh/ScrapeJobs`

`uat`'s staff roles and permissions (0036-0038) replaced the `CONSOLE_ROLES` capability
map this branch's admin routes were written against. What changed here:

- **The two admin route groups moved onto permissions**: `/admin/external-jobs`
  (every company-listing route) needs `external_jobs.manage`, and
  `/admin/government-job-sources` needs `government_sources.manage`
  (`app/core/staff_permissions.py`, module "Job listings", LOW risk). SUPER_ADMIN and
  OPERATIONS_ADMIN hold both and no other built-in role does, which is what the old
  `PLATFORM_ADMIN` check allowed. **A built-in role someone has edited keeps the set it
  was given**: tick the two in the role editor.
- **`0040_job_listing_permissions`** joins the two migration heads (0039 here, 0038 there)
  and adds the two keys to the CHECK on `staff_role_permissions`. One head again.
- The console menu and `canSeeAdminPath` read the same two keys
  (`frontend/lib/auth/staff-access.ts`); `test_admin_console.py` lists every new endpoint.
- `0001_baseline_schema.py` merged without a conflict.

## 2026-12-15 — Sub-headings in job descriptions are bold (branch `Rishabh/ScrapeJobs`)

No migration, no backend change. Web and app.

- **Why a pattern:** a description is stored as plain text, one block per line;
  the company's markup is stripped at ingestion, so no line says it was a
  heading. `describeLines` (web `features/jobs/description-lines.ts`, app
  `utils/descriptionLines.ts`, identical, no imports) reads the shape of each
  line instead. Measured on all 1,184 stored company descriptions (about 49,000
  lines) before it was written.
- **Bold:** a line ending in a colon or in ALL CAPS; a Title Case line unless it
  is in a run of three or more short lines (a list); a sentence-case line only
  when alone and starting like a heading (What/Why/About..., Key/Required/
  Preferred..., or a topic word such as Responsibilities, at most three words).
  Never a bullet, a link, a line ending in a full stop, or the last line.
  **"Label: value" lines** (label up to four words) get a bold label.
- **Plain on purpose:** isolated sentence-case lines with no heading word
  ("Competitive salary", "Parental leave options") -- in the data they are list
  items, and a bold list item is worse than a plain heading.
- Rendered by `JobDescriptionLinks` on both clients, so BharatPath employers'
  own descriptions get it too (they are single paragraphs today, so nothing
  changes for them). Links still work per line.
- `mobile-app/tests/description-headings.cjs` pins the rule, and loads the web
  copy too: the two files must read a text identically.
- **Later option, not done:** keep `<h*>`/`<strong>` at ingestion
  (`adapters.DescriptionText`) so the source's own markup decides.

## 2026-12-15 — Sorting the job feed: Relevant, Newest, Closing soon (branch `Rishabh/ScrapeJobs`)

Not committed. No migration: query and UI changes.

- **Why the list looked unarranged:** the job engine ranks BharatPath's own jobs
  only (eligible first, then profile fit, applied-job fit and recency, from the
  newest 300). Company listings are not ranked by anything: they were read in
  random uuid order and slotted in about one in four, so the list looked shuffled.
- **Now:** `GET /candidate/job-feed?sort=relevant|newest|deadline`. `relevant`
  is the engine as before, with company listings newest first. `newest` and
  `deadline` are one order across both sources (a merge of two sorted reads,
  `feed._sorted`, keys in `jobs.domain.feed_sort_key` and
  `external_jobs.repository.ordered_rows`). `deadline`: still to come soonest
  first, then no deadline, then passed. Cursors carry their order; the count has
  none. New fields: `BoardJobSummary.deadline`, and `valid_through` was already on
  company listings.
- **Web:** Relevant / Newest / Closing soon on the Jobs page, "Closes in 3 days"
  on cards. **App:** the same row on the Jobs screen and the same card line.
  Checked in the browser against a disposable API and database: a 9-job demo set
  came back in the right order in each mode, 9 jobs in all three, matching count.
- **Decisions to confirm:** the two explicit orders are pure -- no "eligible
  first" -- unlike Relevant. A BharatPath job's deadline is shown and sorted on
  but not enforced: past its day it stays listed and open to applications (this
  was already so; nothing in `jobs` or `applications` reads it). Company listings
  past their closing date are already hidden. Posted/closing sorts read BharatPath's jobs from
  the same 300-job pool as the ranked list. The public marketing board
  (`/public/external-jobs`) is still in random uuid order -- not touched.
- **Tests:** `tests/integration/test_job_feed_sort.py` (10), written red first
  (7 failed) and mutation-checked (marketplace offset and posted direction each
  broken: 3 tests fail each); app `tests/job-sort.cjs` (checked by sending a sort
  to the count: fails). Backend: ruff, mypy, import-linter, 127 integration tests
  and 3,136 unit/invariant tests pass; web and app `tsc` and `eslint` clean; app
  35/35 test files.
- **Not done:** ranking company listings by profile fit (they have no
  eligibility and the engine's inputs are BharatPath's); the app's sort row was
  not run on a device.

## 2026-12-15 — Three-month limit on company listings, job counts in the filters (branch `Rishabh/ScrapeJobs`)

Not committed. No migration: both are query changes.

- **Rule:** a company listing posted more than three months ago is not shown
  (`domain.MAX_LISTING_AGE_MONTHS`, `repository.posted_on` / `is_recent`, inside
  `publishable`). Staff see it as status `aged`. BharatPath employers' jobs have
  no such rule. On the UAT copy 458 of 1,184 listings are over the limit.
- **Count:** `GET /candidate/job-feed/count` returns how many jobs the feed lists
  for the same filters. The filters drawer (web, redesigned) and the filter sheet
  (app) show it under the title and on the button ("Show 197 jobs", or "No jobs
  match these filters" with the button off); the web list heading uses it too.
  This reverses the earlier "no count" note on the client's request; no number
  about the score is shown. Marketplace jobs are counted from the 300-job pool the
  first page ranks.
- **Web filters:** a drawer rebuilt around the count: a verified-jobs switch card,
  a multi-city dropdown (the shared `CityCombobox`, now opening with popular cities,
  up to five, removable chips), work-mode cards, salary and skill chips, a sticky
  footer with Clear all and Show N jobs. Checked in the browser against a disposable
  copy of the company listings: count 887, Pune 197 (equal to the feed's own
  total), and the empty state.
- **Found on the way:** company listings ignored a comma-separated multi-city or
  multi-skill filter (the app sends them that way), so any multi-city search
  dropped every company listing -- fixed; and the app's salary chips were a
  hundred times too small (10000 paise, not 1,000,000) -- fixed.
- **Tests:** `tests/integration/test_external_job_age_and_count.py` (10), written
  red first and mutation-checked (age rule and multi-city split each removed: the
  tests fail). Backend: ruff, mypy, import-linter, invariants, 107 integration
  tests across the board, feed, recommendations, assistant and external jobs, and
  3,136 unit/invariant tests pass (`test_cors.py` deselected: the local `.env`
  overrides its origins).
- **Not done / for the client:** `docs/backend-guide/02-api-checklist.md` is stale
  and `check_api_guide.py` fails on the committed `education_taxonomy` routes, which
  predate this work; the app's sheet was not run on a device.

## 2026-12-15 (later) — Scraped jobs now show their full description (branch `Rishabh/ScrapeJobs`)

Not committed. Migration `0039_publish_external_text`.

- **Why it was empty:** the descriptions were read and stored (6,000–10,000
  characters for Fivetran's 25 jobs) but every source had `publish_description =
  false`, and `public_job` then returned `""`. All 100 local sources were on the
  default; staff had never switched one.
- **Fix:** the default is true (`SourceInput`, the admin form's box is ticked),
  and `0039` sets existing sources true **except** any with a
  `hide_descriptions` audit row (a person's choice). Tested on a fresh database
  and on four source states (default off, hidden by staff, already on, key
  missing). The per-company **Descriptions** switch stays.
- **Cleaner:** a board that escapes twice left `&amp;` in 2 of 1,166 texts;
  `description_text` now decodes once more, before contact removal.
- **Open:** legal sign-off D1 (`docs/external-jobs.md`) was never given.
  Showing full text rests on it; the switch is how a company is taken off.

## 2026-12-15 — External jobs: every Indian city, four more providers, no duplicates, no onboarded companies, staff CRUD (branch `Rishabh/ScrapeJobs`)

Not committed. Migration `0038_external_jobs_pipeline` (idempotent; backfills existing rows).

**Built**
- **Providers:** Lever, Ashby, SmartRecruiters and Recruitee beside Greenhouse and Workday. Workable was dropped: no live account could be found, and its endpoint answers 200 with no jobs for a company that does not exist, so its shape could not be checked.
- **Any city in India, no fixed list** (`domain.is_india_location`): the provider's country field, or text naming India, an Indian state or union territory, `, IN` or a PIN, or a bare city already seen with India (`external_places`, learned; staff add and remove in **Cities**). A named other country always wins. The product's filter-panel city catalogue seeds bare names and gates nothing.
- **An approved employer's career site is never read or shown** (KYB `APPROVED`, ACTIVE employer tenant): by company key or website domain, through the SECURITY DEFINER `onboarded_employer_names()`. Enforced at creation and import, in `sync_source`, in the public read, by beat every 120 s and before the nightly run. Staff override with `employer_match`.
- **No job shown twice across sources**, at read time: same company + title + cities, or same apply page + company. Staff-added wins, then the earlier first seen. Never dedupe on the apply page alone.
- **Staff CRUD on one source's listings** (`/admin/external-jobs/sources/{id}/jobs`): add, edit, soft delete, restore; edits lock a listing from the read, deletes are never undone by it. Admin console: **Listings**, **Cities**, **Company match**, **Sync all enabled**, bulk import up to 5,000 rows.

**Checked** (throwaway Postgres 16 and Redis, bare `pytest`)
- Full backend suite: 4,120 passed, 3 failed, 3 deselected (the `contract` fuzz tests). The 3 are `test_cors.py`: the local, gitignored `backend/.env` sets `CORS_ALLOWED_ORIGINS`, which overrides the defaults the tests assume. With the defaults restored they pass. After the last code change, unit + invariants + every external-jobs, feed and government-sources test: 3,163 passed.
- ruff, `ruff format --check`, mypy (340 files), `lint-imports` (13 kept), `gen_modules --check`, both invariant scripts: clean. Frontend and mobile `tsc --noEmit` and ESLint on the admin feature: clean. **The admin screens were compiled and linted, not driven in a browser.**
- **Live, real boards, polite pace, 90 seconds:** 67 boards (4 Lever, 1 Ashby, 1 SmartRecruiters, 1 Recruitee, 60 Greenhouse) gave **1,370 listings in India** from 65 boards, across 91 distinct place names, with 54 cities learned. Lever 286 (Meesho 64, Paytm 187, CRED 8, Zeta 27), Ashby 46, SmartRecruiters 25, Greenhouse 1,013. bunq (Recruitee, Netherlands) correctly gave none.
- **The live run found a real bug, now fixed:** SingleStore labels one posting `United States, Portugal, India`; the learner took its first piece, so `United States` became an Indian place and 44 US postings were kept. A country is never a place now, a label naming other countries teaches nothing and is shown as `India`, and work-mode words and office codes (`Remote - Bangalore`, `Bangalore - DD`, `Pune or Bangalore`) are cleaned first. Tests added for each.
- A second finding from reading the edit form against the API: a cleared "Listing page" sent `null` and left a listing with no page address. It now falls back to the apply link (`test_the_admin_forms_full_save_with_empty_optional_fields_is_accepted`).

**Not verified, and open**
- **Workday could not be read from the Windows dev machine**: HTTP 429 to the Python client for every board tried, 200 to curl at the same moment. Not a rate limit (it persisted at one request every 1.5 s) and not HTTP/2. The only way round would be disguising the client, which was not attempted. The adapter is tested against recorded responses only; try one real board from the server.
- The vocabulary screen the design doc proposes (hide listings with lending words) was not built: it would hide most banking and insurance roles. A decision for the client and counsel.
- A city catalogue from the mobile app's `country-state-city` package was not copied: it is GPL-3.0. GeoNames' India file (CC BY 4.0) is an option if a full seed is wanted; downloading needs a yes.
- `02-api-checklist.md` cannot be regenerated: routes from other modules (insights, taxonomy) have no checklist section. The external-jobs routes are described in `backend-guide/05`.
- Merge: this branch has migration heads that differ from `uat`'s (`0036_staff_access`, `0037_editable_built_in_roles`, `0038_lower_case_emails`), and the admin routes still use `require_role("PLATFORM_ADMIN")`; port them to `uat`'s permissions after merging.
- Set `EXTERNAL_JOBS_USER_AGENT` to include a contact page. robots.txt is read for Workday only. A sync holds one transaction for the whole fetch.

---

## 2026-12-15 (later) — Data rights in one place, Attribute check removed (uncommitted)

Follow-up to the entry below: three things that were the same on both but
reached differently, or dead.

- **Export and deletion** now sit at the bottom of the Privacy policy on both,
  as in the app. The website's Profile views page no longer carries them
  (`DataRights` is rendered only by the policy page).
- **App Profile: dead rows removed.** `onDownloadDataPress` (passed from
  `you.tsx`, never drawn) and `onAttributeReportPress` (its row was commented
  out) are gone from `ProfileScreen`, along with the commented block and its
  `Compass` icon. The policy screen still scrolls to "Your data" if opened with
  `?section=your-data`; nothing sends that now.
- **Attribute check removed from both.** It had already been replaced by Job
  preferences: the pages only redirected there and no Profile linked to them.
  Gone now: web `/student/attribute` (page, loading, header and scroll-reset
  entries, `AttributeIntro`, the questionnaire endpoints and hooks, types and
  toast words); app `attribute-check`, `attribute-quiz` and `attribute-report`
  routes, the three screens, `services/api/questionnaire.ts`, the Home screen's
  commented-out "Work preferences" card with its props and styles, and
  `assets/icons/card-attr.png`. README renumbered. **Old links to
  `/student/attribute` now 404** rather than redirect; nothing in the code
  linked to it.
- **Left alone, on purpose**: the backend `questionnaire` module and
  `/candidate/questionnaire` routes (invariants and tests hold them, and the
  admin and college screens read its answers and submitted counts); the older
  mobile audit note that mentions the screens. Nobody can submit the
  questionnaire from either client any more, so those counts will stop rising.
  Retiring it in the backend is a separate decision.
- Checks: website type check clean apart from a stale generated
  `.next/types/validator.ts` that still names the deleted route (it regenerates
  on the next `next dev` / `next build`); app type check clean; eslint 0 errors;
  website 135 tests, app 38 test files, 3 new tests in
  `tests/invites-and-score.cjs`. Not tried in a browser or on a device.

---

## 2026-12-15 — App and website Profile brought level (uncommitted)

Asked for after comparing the two Profiles: whatever one reaches, the other
should. No backend change.

- **App: the Board tab is Invites.** The tab is labelled Invites and opens on
  the employer invitations (the website's Invites page: filter chips with
  counts, search, sort, company, accept or decline with a confirm). A switch at
  the top, Invites | Applications, holds the old board unchanged. Notices about
  applications, interviews and assessments, and the Board links after applying,
  open the Applications view (`/board?view=applications`); the shortlist-invite
  notice template lands on Invites. **Reading of the request**: "change that
  board to invites, screen main, and the board shows other things inside it".
- **Website: Saved jobs** (`/student/profile/saved-jobs`): the list the app has
  had since 12-01, with remove, "Open" / "No longer open", "Saved N days ago".
  Removing one updates the list at once and puts it back if the call fails.
- **Website: Privacy policy** (`/student/profile/privacy-policy`): the app's
  policy, same words, then "Your data" (export, deletion). Held equal by a test
  (`policy-content.ts` against the app screen). **The public `/privacy` page is
  a shorter, older text** (3 Nov, "being finalised with legal counsel") and was
  left alone; the two should be one document once counsel's version exists.
- **Website Profile rows added** to match the app: Saved jobs, Subscription
  (with its status badge), Contact support, Privacy policy. Logout was not
  added: it is in the sidebar.
- **Active applications**: both tiles read one page of `status=ACTIVE`
  applications and show "100+" past it. The app counted all applications before.
- **Third tile and rows**: both say "Courses completed". The app gained the
  Add-ons row (the website's hub for the same things) and "Skill courses" with
  "N available · N completed" in place of "Certified skill courses".
- **Score pages**: the app now has the website's three: the score
  (`/score`: number, band strip, note, last computed, a link to the shareable
  card), "Bharatpath Score details" and "Update your resume". The website's two
  short pages had no way in from its score page; they are linked now. The strip
  shows the band only: no distance to the next band, no breakdown (R11).
- **Not done, found on the way**: the website's Profile header has phone, email,
  salary and % complete that the app's does not; the app's Profile still has an
  "onDownloadDataPress" prop nothing renders. The website's Undo on removing a
  saved job is not there (its toast takes a link, not a callback).
- Checks: website and app type checks clean; eslint 0 errors; app 38 test files
  (new `tests/invites-and-score.cjs`, 12 tests, read the website's source for the
  wording they must share). **Not tried in a browser or on a device.**

---

## 2026-12-14 — An email address is the same in any case (uncommitted)

Cognito's pools are case-sensitive (checked on UAT's), and the web app sent
the address as typed, so a capital letter meant "Incorrect password". The
server kept a self-registered address as typed while invitations were lower
case, so one address could become two accounts. The mobile app already
lower-cased.

* Server: the address from Cognito is lower-cased before it is matched or
  stored (`core/auth/users.py`), and invitations are sent in lower case.
  Migration `0038` lowers existing rows; two accounts differing only in case
  are **left for a person**.
* Every database check also compares in lower case, so an older row is found
  whether or not it was converted: sign-in, invitations, account creation,
  staff invite and the console searches. Before this, an old capitals row got a
  second account beside it (staff invite included). Index
  `ix_users_email_lower`, in `0038`. Where two rows differ only in case, the
  signed-in one is used, and a new sign-in for that address is refused.
* Web: sign-up, sign-in and codes send lower case (`lib/auth/email.ts`). An
  account already registered with capitals is still tried as typed.
* The pools themselves cannot be made case-insensitive without replacing them
  (every account lost), so this stays a client rule.
* UAT today: 0 accounts with capitals. **Production not checked.**

## 2026-12-14 — Modules and lessons are ordered by dragging (uncommitted)

The order boxes let several items share a number (ties fell back to creation
order).

* Admin → Courses: a drag handle on each module and lesson, arrow keys too.
  No order boxes, no "Order N". Lessons stay within their module.
* `POST /admin/courses/{code}/modules/reorder` and
  `.../course-modules/{id}/lessons/reorder`: the whole list of ids, numbered
  from 1; 409 `course_order_stale` otherwise. A new item joins the end (it
  used to get 0, so it came first).
* Existing duplicate numbers need no migration: the first drag renumbers.
* Drag events and arrow keys tried on the real cards with made-up data. **A
  mouse drag by hand is not yet tried**, and touch screens cannot drag.

## 2026-12-14 — Staff can create a course (uncommitted)

The console had no way to make a course; only the seed script could.

* `POST /admin/courses` (`courses.manage`): title and price; off sale, empty,
  code made by the server. 409 `course_title_taken` for a repeated title. No
  migration: the app role could already insert.
* Admin → Courses has a **New course** button, also when there are none.
* **So Content Manager now sets a course's price.** Nothing edits a title or
  price, or removes a course.
* Checked as Content Manager on the local UAT copy and rolled back.

## 2026-12-14 — The course form sends a lesson's length (uncommitted)

Adding a lesson in Admin → Courses always failed: the server requires
`duration_seconds` and the form never sent it (`uat` has the same gap).

* The lesson drawer has **Video length** (minutes and seconds), required, and
  shown filled in when editing. `features/admin/courses/lesson-length.ts`.
* `CourseLessonInput.duration_seconds` is now required, so dropping it again
  fails the type check.
* Checked against the API as Content Manager and rolled back: the old body
  422, the new body 201, an edited length 200. Frontend tests 52 passed, types
  and lint clean. **Not clicked through in a signed-in browser.**
* **Seen, not fixed**: editing a lesson offers to switch between YouTube and
  upload, which the server refuses (`media_kind_mismatch`).

## 2026-12-14 — AWS credit activities completed; the account is still short-lived

Done in the console for account `335345888157`, at the user's request. All
$100 of activity credit is now earned (5 of 7; the other two pay nothing
now). Credits went from **$3.92 to $63.92**. Budget and RDS were already
complete; Lambda, Bedrock and EC2 were done today.

- **AWS forecast $84.54 for December** (production and UAT together), so
  $63.92 is about three weeks — **around early January 2027**, not the
  2027-04-01 plan end. The Free plan account closes when credit runs out.
  Upgrading to the paid plan, or cutting spend, is still undecided
  (`blockers.md` E45).
- Test resources were made in `us-east-1` and deleted: the instance, its
  security group, the function, its role, policy and log group. Nothing in
  `ap-south-1` was touched.

## 2026-12-14 — Built-in roles are editable, and asking why is a box per role (uncommitted)

Asked for by the user: built-in roles can be edited but not deleted, Super
Admin sees sensitive lists with no popup, and the popup is a checkbox in a
role's permissions.

* **Built-in roles**: permissions and reason boxes are editable; never
  archived or renamed. **Super Admin keeps every permission** (narrowing it
  could lock everyone out), so only its boxes change. An edited built-in role
  stops picking up permissions added to the code; saving the shipped set
  again restores that.
* **"Ask for a reason"** beside every sensitive permission a role holds.
  Super Admin starts with all unticked, every other role with all ticked. A
  person with several roles is asked only when every one granting the
  permission asks.
* **Unchanged**: the authenticator check, the recent sign-in for critical
  actions, and the audit row for every sensitive use (reason empty when none
  was asked).
* Migration `0037_editable_built_in_roles`; applied to the local UAT copy.
  Deploy the backend with or before the web app, as before.
* **Local copy**: sensitive lists answered 503, because the authenticator
  check calls Cognito and LocalStack has none. With the user's yes,
  `STAFF_MFA_REQUIRED=false` is now set in the gitignored
  `.claude/uat-local-env.sh`; the lead list, its counts and the sign-up
  figures then answered 200.
* Whole backend suite: 4053 passed.
* Local run: `BugResolution`'s provider keys, the UAT business sign-in pool
  and the first run's UAT data copy (`bharatpath`). Invites use a UAT app
  key the user created, kept in the gitignored `.claude/cognito-keys.sh`
  and read by the API only. Delete that key when testing is over.
* **`ap-south-1_YlPonHUV6`, the pool in `BugResolution`'s env, is
  production's business pool** (see 2026-10-07). Don't test invites on it.
* **Seen, not fixed**: the People list shows "No paid candidates yet" when the
  list failed to load.

---

## 2026-12-14 — Staff and roles are managed from the console (RBAC phase 3, uncommitted)

The backend's `/admin/access/*` API had no screen, so nobody could see or
change staff access, Super Admin included. **Admin → Staff & roles**
(`/admin/access`, needs `admins.view`) now does:

* **Staff**: list, search, invite by email with roles and an optional end
  date, add and remove roles, suspend and restore, and what each person can do.
* **Roles & permissions**: the nine built-in roles (read-only), and custom
  roles: create, edit (says what changes for the people holding it),
  duplicate, archive.
* **History** (Super Admin only): every access change and sensitive action.

Limiting a grant to named organisations is not in the UI; an existing limit is
shown read-only.

**Why a Super Admin is asked for a reason:** the step-up applies to every
staff member, Super Admin included. People opens on the sales follow-up tab,
which carries whole phone numbers and emails (HIGH), and History is HIGH too.
Offered, not done: open People on the masked *All candidates* tab instead.

**Checked** in the browser with fake staff on a throwaway database: invite,
add a role, suspend, create, edit, duplicate and archive a role, History, a
Super Admin's own record, and the view-only auditor. Frontend tests 44/44,
type check, lint and build pass.
**Not checked:** removing a role, restoring a suspended person, and anything
that asks for a password or authenticator code.

**On a local copy with LocalStack**, HIGH and CRITICAL actions answer 503:
LocalStack has no `cognito-idp`, so the authenticator check cannot run.
Invitations fail for the same reason.

## 2026-12-14 — The admin console follows permissions (RBAC phase 1, uncommitted)

* Pages, menus, tabs and buttons are shown by permission, from the `staff`
  block of `/auth/me` (`frontend/lib/auth/staff-access.ts`), not by old role
  names. **Ship the backend before or with the web app**: without that block
  the console offers no pages.
* HIGH and CRITICAL actions ask for a reason. For reading, a reason is reused
  for 15 minutes for the same staff member and subject; every change asks.
* A CRITICAL action on an old sign-in asks for the password (and code) in
  place, without signing out.
* `mfa_required` leads to authenticator setup, which every staff role can now
  reach (Settings, My account).
* New: `npm test` in `frontend/` (Node's own test runner, 29 tests). No CI
  workflow runs anything for the frontend.

**Checked** in the browser with test staff on a throwaway database: menus for
Super Admin, Taxonomy Manager and Finance Manager, the reason box, the
authenticator box and the password box (opened and cancelled).
**Not checked:** confirming with a real password or code, and enrolling an
authenticator. Both need Cognito.

**Open:** the *Invite* button on People calls `POST
/admin/accounts/invitations`, which no backend route serves (so on `uat` too).
Screens to manage staff and roles were built next (entry above).

## 2026-12-14 — `uat` merged into `feat/admin-rbac`, and the branch re-aimed at `uat`

`uat` was 60 commits ahead. Its newer console features still checked the old
role names, which nobody holds after the RBAC migration, so they moved to
permissions **with the access they had**: `analytics.view`,
`insights.configure`, and the two below, split the same day (the user's call,
before deployment because a later rename needs a migration):

* `support.view` / `support.reply`. A view-only reader opening a ticket does
  not mark it read for the team.
* `catalogues.view` / `.edit` / `.import` / `.resolve`. **Taxonomy Manager
  gained all four**, the one widening; without `candidate_contact.view` the
  suggester's email is masked. Suggestions have a row policy, so `0036` also
  adds a read-only one for view-only roles.

* The staff migration is `0036_staff_access` (was `0022`, a number `uat` had
  used), after `0035_taxonomy_neutral_names`.
* `uat`'s `taxonomy_is_admin` database function asked for the membership role
  `PLATFORM_ADMIN`; `0036` replaces it with a permission check.
* The access guide is `backend-guide/20` (`19` is support).

**Not done at the time** (done the same day, above): the web portal gated pages
by role name and sent no `X-Access-Reason`.

## 2026-12-12 — City and skill dropdowns in the resume editors (uncommitted)

- **City.** The website's boxes did use our city list (`/reference/cities`, 67
  cities) but looked like plain text: no arrow, nothing until two letters. In
  the resume editor the box now has an arrow and lists popular cities on click.
  Other city boxes are unchanged. The app already had a city dropdown.
- **Skills** had no suggestions anywhere. New `GET
  /candidate/resume-builder/skills` (employer catalogue plus the review
  screen's spellings, guide 18), used by Skills, Skills used and Technologies
  on the website (the last two are now chips) and in the app. Anything typed is
  still accepted.
- The catalogue's other names widen employer search, so they are used narrowly
  here; otherwise "po" offered Hindi and SQL, and PostgreSQL never appeared.
- **The lists are thin for tech**: 13 of one real 57-skill draft are in them.
- **To check before an app release**: the app's city list comes from
  `country-state-city`, which is GPL-3.0. It was not copied to the website.
- Checks: 3,055 backend unit, invariant, builder and search-filter tests; ruff,
  mypy, import contracts; website type check and 115 tests; app type check and
  37 test files. The app was tried in Expo web with a local test account. **The
  website was tried on a temporary page** with a stand-in skill list, not
  signed in.

---

## 2026-12-12 — Skills and interests run on one line in every template (uncommitted)

- Each was one bold name per row, filling pages with a long list. They are now
  one block of body text, "A | B | C", in all thirteen templates.
- Done in `resume-renderer/src/adapter.ts` as text sections; `vendor/` is
  untouched. `TEMPLATES_VERSION` is `placeholder-2026-12-12`.
- Renderer tests: 73 passed, 26 of them new. All thirteen templates were also
  looked at with a 57-skill draft.
- A resume already pushed keeps its stored PDF until its draft is changed and
  pushed again. A deploy must ship the renderer, or nothing changes there.

---

## 2026-12-12 — The builder lists what a draft would change (uncommitted)

- "Draft changes waiting" did not say what had changed. "Update your resume"
  (website) and the builder (app: first screen and end of the last step) now
  show **Changes from your current resume**: name, headline, city, contacts,
  each section, and the layout or template, against the confirmed resume.
- "Draft changes waiting" now stays hidden when nothing differs.
- The comparison is two identical copies, `frontend/lib/resume/draft-changes.ts`
  and `mobile-app/services/profile/draftChanges.ts`; mobile tests fail if they
  drift. A current resume with no structured view says it cannot be compared.
- Checks: website 115 tests, type check, lint on the changed folders; app type
  check, lint, 37 test files. The app was tried in Expo web with a local test
  account, both states. **The website was not tried signed in**, only the
  panel on a temporary page.

---


## 2026-12-12 — `uat` merged into the resume builder branch (`0df9825`)

- Merged the two newer `uat` commits (website variants C2/T2, self-hosted
  Montserrat). No conflicts; they bring no backend, app or migration changes.
- Aligned on this side: the home and students pages still advertised four
  resume templates (now thirteen), as did a few docstrings and guide lines;
  `pyproject.toml` still listed the removed template and font folders.
- Checks on the merged tree: backend static checks and all 4,025 tests (the 3
  contract tests stay deselected, as in CI) on throwaway Postgres 16 and Redis 7
  with the renderer; website type check, 95 tests and production build; app type
  check, lint and 36 test files. The Docker image build was not run locally.

---

## 2026-12-12 — The app's resume screens match the website's (uncommitted)

- **Why "Review draft" and "Cancel and return to previous resume" were not in
  the app**: they came with website-only commits (9f6a4c1, a996c8a, d9c961c).
  The app still showed one version and no history.
- **Resume page (app)** now has the website's parts: status badge, Upload new /
  Edit resume / Open resume, the draft reminder, the "Viewing" banner, current
  version, history, privacy note, the score button's states and wording, "Save
  resume only" and "Cancel and return".
- **Builder (app)**: score notice, "newer resume was uploaded" banner, the
  template note for uploads, a Save button, "Update Bharatpath Score" (off
  during the 15-day wait), city search that takes a typed town, the proficiency
  list, one/two-column badges, sans/serif font groups. Refill put back what the
  builder was opened with; it now refills.
- **Failed upload (app)** offered only Retry, with the main button still
  spinning. It now has Paste text instead, Try another file and Cancel.
- **"14 days and 24 hours remaining"** was wrong on web and app; fixed in both.
- **One deliberate difference.** The app copies an older version before
  confirming only if it was already scored; a new upload is confirmed as it is.
  **The web copies a fresh upload too** (`restoreFromHistory` is true for any
  version that is not current), as a structured edit, whose `raw_text` is
  rebuilt from the extracted fields. So the score reads that, not the uploaded
  CV. Not changed: **needs a decision.**
- Tried in a browser (Expo web) as a test student on the local UAT copy, not
  on a phone. `.claude/launch.json` (untracked) has `api-app-check` (:8098,
  local dev tokens) and `app-check` (:8082) for that.

---

## 2026-12-11 — Resume screens: fixes from local testing (uncommitted)

- **The builder's first draft and Refill take the name, headline and city from
  the uploaded CV**; the sign-up answers only fill its gaps (the user's call,
  it was the other way round).
- Refill button renamed, with an (i) saying what it does (web and mobile).
  "Edit resume" opens the editor directly; the profile's "Build resume" tile
  and the template dialog are gone.
- **Open resume did nothing when there was no original file.** It now opens a
  PDF made from the saved details, and opens the version on screen.
- **Resume history lists 10** (`MAX_FILE_HISTORY`), always including the
  scored one. Nothing is deleted.
- **"Try again" on a resume with no sections only reloaded it.** It now saves
  the same text as a new version (`/edit`), which is read into sections
  afresh, on web and mobile. (An in-place fix was refused by the append-only
  invariant, rightly.) Locally, the six uploads from before the OpenAI key was
  set are the ones affected (`reason: not_configured`).
- **Resume details buttons** (web) share one purple outline that fills on
  hover (`OUTLINE_BUTTON`, `PillButton variant="outline"`), without drop
  shadows. The shadows on three other student buttons (jobs, college) are gone.
- **Resume previews are popups that scroll** (web `ResumePreviewDialog`, app
  `PreviewDialog`). The web one could not scroll because `useScrollLock` froze
  it too: any overlay that locks scrolling needs `data-scroll-lock-root`. The
  editor's narrow-screen "preview" tab is now a button opening the popup.
  Its zoom bar (web and app) is a centred − 100% + control beside "Fit width",
  joined to the pages instead of floating above them.
- **Resume details no longer scrolls as a page** on wide screens (web). It
  fills the window: the details column scrolls inside it, and the side column
  scrolls without a second scrollbar. Narrow screens are unchanged.
- **Its "Review draft" and "Cancel and return to previous resume" buttons
  show only when they do something** (web). "Review draft" needs a *saved*
  draft not yet applied: the server sends a prefilled draft even when nothing
  was saved. Cancel appears only when another resume is on screen, and the
  15-day scoring wait no longer greys it out. The "Your resume" title also no
  longer collapses to one letter per line in narrow desktop windows.
- Checks: resume builder and history tests (66) on a throwaway database,
  ruff, mypy, import contracts, web 95 tests, mobile 35 test files. Not tried
  on a phone.
- Local only: files uploaded into LocalStack are lost when it restarts.

---

## 2026-12-04 — Resume builder branch moved onto `uat` (`26a0b4c`)

`Rishabh/ReactiveResumeInte` fast-forwarded from `7838a04` with the resume
builder work kept uncommitted on top.

- Three conflicts (test imports, this log, the college student page). The
  page keeps `uat`'s "could not load" handling and our source label.
- Our migration is now `0036_resume_builder_styles`, on `0035`. A database
  stamped `0034_resume_builder_styles` needs
  `alembic stamp --purge 0033_saved_jobs`, then `alembic upgrade head`.
- Backend: 4,005 tests pass, plus the 19 in `test_profile_images.py` run on
  the selector loop; lint, types, boundaries and the vocabulary check pass.
  Web: typecheck and 95 tests pass. Mobile: 34/34 test files pass;
  typecheck needs `npm install` first (`expo-secure-store`, new from `uat`).

---

## 2026-12-04 — `uat` CI: lint, types and boundaries fixed (branch `fix/uat-lint-types-imports`)

The `lint, types, boundaries` job was failing on `uat` before PR #109 and
after it. Fixed with no intended change in behaviour: `openapi.json` and the
Postman export are byte-identical to `uat`'s.

- **ruff:** formatting, import order, over-long lines.
- **Import boundary (invariant 4′):** add-ons reached scoring through
  `resume.service → resume.document → scoring.domain`.
  `render_structured_resume` now lives in `resume/structured_text.py`; its
  body is unchanged.
- **mypy (107 errors):** `profile_insights` was untyped. Annotated, with
  `response_model=None` on its routes so the schema does not move; its purge
  uses `delete(Model)`. Small type fixes in jobs, resume, onboarding policy,
  applications and discovery.

The five lint checks and invariants 5 and 6 pass. 3,978 tests pass locally.
**On Windows** `test_profile_images.py` hangs under the default (proactor)
event loop; all 19 pass under the selector loop.

---

## 2026-12-04 — English only for now: language choice hidden

The student apps focus on English only for now (owner's request in review).

- **Mobile:** the "Pick your language" step (added back by BP-22) is skipped
  and the profile's Language row is hidden. One switch,
  `LANGUAGE_CHOICE_ENABLED` in `mobile-app/services/storage/locale.ts`;
  while off, a choice saved on a device is not written to the account.
- **Web:** the Language card is removed from the student profile. Sign-up
  never showed a picker (`intro-steps.tsx` is imported nowhere).
- **Unchanged:** backend locales and bundles; new accounts default to `en`.
  The public site still says nine languages.

Mobile typecheck and 34/34 tests, web typecheck pass. Get started → sign-up
checked in the browser build; the profile screens (signed in) were not.

---

## 2026-12-03 — Resume builder rebuilt on Reactive Resume's renderer: 13 templates, fonts, colours, optional photo

The approach is `docs/reactive-resume-integration.md`; the API contract is
`docs/backend-guide/18-resume-builder-apis.md` §3, §3a.

- **Typst is gone.** Every builder PDF and preview is drawn by
  `resume-renderer/`, a Node 22 service built from Reactive Resume's five
  renderer packages (MIT), **vendored** at commit `22449107d00b` by
  `scripts/vendor.mjs` -- not the whole project, and not a fork. It is
  internal (localhost / the compose network, no port published), offline
  (fonts mirrored into `fonts/`, any other fetch refused) and stateless. The
  API still validates, stores, counts and scores; the renderer only draws.
  Previews are PNG (pdfium under `PDFIUM_LOCK`, 110 ppi); SVG is 422 now.
- **13 templates under our own names** (Classic ... Contemporary), the four
  old keys kept. 14 fonts, 8 accent colours. `TEMPLATES_VERSION` =
  `placeholder-2026-12-03`: the look employers receive changed.
- **`resume_builder_drafts.style`** (migration `0036_resume_builder_styles`,
  which also widens the template CHECK). `{font, accent, show_photo}`;
  `PUT` without `style` keeps it, so an older app cannot wipe it.
- **The profile photo, opt-in, in the PDF only.** Off by default; printed
  only when the candidate switches it on and has a photo. This narrows the
  2026-10-09 rule ("a photo reaches the student and staff only") for one
  case, at the user's request -- **the client should confirm**. Every schema
  lock in `test_profile_photo_reach.py` still holds; its docstring records
  the exception.
- **Clients.** Web and mobile: font, colour and photo controls beside the
  template picker (mobile opens the existing photo modal in place);
  template keys from one list each, held equal to the backend by
  `test_both_apps_offer_exactly_the_templates_and_colours_we_draw`.
  Employer, college and admin show a built resume as "Built on Bharatpath";
  the console's follow-up list shows template, font and photo on/off.
- **Running it.** `cd resume-renderer && npm ci` once; `dev_all.sh` starts
  it. Production: a `renderer` service in `deploy/docker-compose.prod.yml`,
  built by `ship.sh`. CI starts it before pytest; tests marked `renderer`
  need it (skipped locally without it, a failure in CI), every other test
  uses `tests/fake_renderer.py`.
- **Migration number.** `0036_resume_builder_styles`, after `uat`'s
  `0034_erase_taxonomy_submissions` and `0035_taxonomy_neutral_names`
  (renumbered from 0034 on 2026-12-04).

---

## 2026-12-02 — Design: external jobs from company career sites (not built)

`docs/external-jobs.md`. Companies' own career sites, read nightly through
their hiring systems' JSON (Greenhouse, Lever, Ashby, Workday, …) or the
pages' JSON-LD, into a separate `external_jobs` table, never `jobs` (no
tenant, no KYB, no stated salary, no applications). Apply-out link only.
JobSpy (job-board scraping) was looked at and not adopted: board terms forbid
it and it extracts recruiters' emails. Seven decisions (§13) are the
client's, legal sign-off first. Nothing in code yet.

---

## 2026-12-02 — Student release audit (27 Nov): P0–P3 resolved, branch `BackendBugResolution`

The audit PDF's register, checked against `uat` (37 true, BP-23 and BP-42
partly, BP-21 already fixed, BP-37 not applicable), then fixed. Committed on
2026-12-04 for the merge into `uat`. CI then found one more `uat` failure the
local runs missed: the public city list test needed the seeded catalogue, which
a fresh database lacks. It now creates its own city.

**Backend**
- **BP-38** `other_submissions` / `education_other_submissions` are ERASE,
  in the export (`taxonomy_submissions`), and deleted by `erase_candidate`
  (migration `0034_erase_taxonomy_submissions`, patched onto 0033's). Ten
  taxonomy catalogue tables classified NOT_PERSONAL.
- **BP-30** `storage.delete_object` deletes every version and delete marker
  of the key (versioned buckets kept the "deleted" CV). IAM gains
  `DeleteObjectVersion`, `ListBucketVersions`, `GetObjectTagging`; profile
  images expire noncurrent versions after a day. **Resumes are not given a
  lifecycle rule**: invariant 1 replays from them.
- **BP-35** `resume.parse`, `score_resume`, `evaluate_session` retry
  transient faults (`app/tasks/retry_policy.py`: network, DB, botocore,
  `OpenAIUnavailableError` timeouts/429/5xx, 30 s doubling to 10 min). A
  parse that gives up is FAILED `resume_parse_unavailable`, not PENDING
  forever.
- **BP-36** GuardDuty scanning behind `var.resume_malware_scan` -- see
  `malware-scanning.md` §0. Off everywhere.
- **BP-19** names and cities fold `‘ ’ ʼ` to `'` (API, web, mobile).

**Mobile** BP-01/02 (pending resume and Saathi batch are owner-checked and
cleared on sign-out), BP-03/28 (no PII or tokens in logs; release builds
log nothing verbose), BP-04/05/40 (job pagination generations; a failed
refresh keeps the list; a 402 leads to membership), BP-06/07/39 (uploaded
lessons play; real player position is reported; checkout errors show),
BP-08/09 (a timed stop keeps the clip; "saved" and "next question failed"
are separate), BP-10/11 (push registration is owner-bound and honest),
BP-12/13/16/20 (labels, contrast, reduced motion, field-level errors),
BP-14/32 (college and applications keep data and say when a load failed),
BP-15 (Android back inside support, drafts protected), BP-22 (language step
after Get started, all nine locales, written to the account's `locale`),
BP-24 (tokens in SecureStore), BP-31, BP-41 (home price from the offer),
BP-42 (notification copy matches what is sent).

**Web** BP-23 (open support threads poll, student and staff), BP-25 (sample
rows say Preview, no fake dates), BP-26 (consent refusal vs load failure on
a college student), BP-27 (screening answers kept, errors shown), BP-33
(close/reopen reports and can be retried).

**Tooling** BP-17: `npm test` runs every `tests/*.cjs` (34/34 pass; five
stale tests aligned with the server's current rules, one alias loader
fixed), `npm run ci`, and `.github/workflows/mobile-ci.yml`. BP-18: `npm run
dev` is `scripts/dev.cjs`, which works on Windows. `career-contract` web test
aligned with the server's notice-period rule.

**Not fixed in code, by nature**: BP-29 (no live payment gateway -- D3, the
client's choice), BP-34 (load and failover testing needs an environment and
a plan, not a patch). Native build smoke in CI needs EAS credentials; CI
runs `expo export` instead.

**Backend suite, 2026-12-03:** 3,894 passed, 21 failed, 3 deselected
(serial, about 7 minutes). All 21 fail identically on a clean checkout of
`7838a04` (uat), so none come from this branch: 11 invariant tests (schema
guards, admin console, masked card, route authorisation, vocabulary,
export), 6 integration (admin candidate page, interview replay, job
recommendations, masked search, two resume builder) and 4 unit (career
profile, career prefill, resume document contract). The pre-existing
failures listed in the entry below are unchanged.

**The 21 uat failures, fixed (2026-12-03).** Every one was a feature merged
without its guard or its test catching up; no invariant was relaxed.

- *Schema guards (3).* The job and education taxonomies and profile insights
  (0023, 0025, 0026) were never added to the baseline, so a fresh database
  and an upgraded one were built differently. All 17 tables are now in
  `_create_platform_tables`; the revisions already create only when missing.
  `profile_insight_events` / `_receipts` carry `tenant_id` under 0026's own
  candidate-or-tenant policy, now written into `RLS_EXEMPT` with that reason.
- *Admin console (2).* The taxonomy admin routes checked `PLATFORM_ADMIN` by
  hand. They now use a console capability, `taxonomy` (admin only), and
  their endpoints are in `ROUTE_CAPABILITY`.
- *Route authorisation (1).* The taxonomy and education option lists
  answered anyone; they are read only on signed-in profile screens, so both
  routers now require a user. `/public/jobs` is the marketing board by
  design and is in `PUBLIC` with its reason.
- *Export (1).* The two admin catalogue CSV exports are named in
  `REFERENCE_EXPORTS`; for them the test checks that no candidate or
  applicant schema is reachable, instead of refusing every file.
- *Vocabulary (1).* Four catalogue names broke invariant 6. The seed now says
  SAP FI/CO Consultant, Insurance Risk Assessor, Credit & Risk and Retail
  Credit Officer, and `0035_taxonomy_neutral_names` renames the existing rows
  in place by their seeded ids, because the deploy re-runs the seeder and
  would otherwise add the new names beside the old. Tested on a database
  built from uat: renamed, and the seeder then inserted nothing.
- *Masked card (3).* `impression_receipt` (profile insights) is a random,
  15-minute, per-recruiter token that names nobody; it is now in the agreed
  field list with that reason.
- *Stale tests (10).* Profile saves stopped writing CVs on 2026-11-18
  (14bb50b), phones lose spaces since 2026-11-19, freshers have no job role,
  the interview needs `X-Interview-Device` since 0030, profile answers given
  as names land in `taxonomy_others` / `education_others`, the builder's
  profile needs notice period and specialization, and the resume editor
  contracts were regenerated after dates widened to `YYYY-MM-DD`. CLAUDE.md
  still said completing a profile creates a MANUAL version; corrected.
- *Follow-ons.* Requiring sign-in on the option lists broke 13 calls in
  `test_job_taxonomy.py` / `test_education_taxonomy.py`, which now send the
  staff headers. `tests/conftest.py` sets dummy AWS keys (setdefault):
  presigning is local signing, but on a reused local database an admin list
  walking every candidate presigned earlier runs' photos and raised
  `NoCredentialsError` on a machine with no AWS profile.

**Education prefill: cosine matching, and nothing under Others (2026-12-03).**
A CV's qualification, course and specialization were matched to the
catalogue by exact name, so "Bachelor of Technology" found nothing, became
Others, and the course and specialization under it were filled with the
CV's text.

- `education_taxonomy/matching.py` (pure): cosine similarity over word and
  character-trigram counts, after spelled-out degrees become short forms
  ("Bachelor of Technology" -> btech), level words become the catalogue's
  (HSC -> 12th) and subject abbreviations expand (CSE, IT, ECE, AI & ML). A
  match needs 0.55 and a 0.05 lead over the runner-up; a tie is no answer.
  A course phrase is also read before its separator and, for a degree code
  only, as its first word, with the rest as a specialization guess.
- `service.match_education` runs on both drafts: the signed-in prefill and
  the sign-up `/auth/resume-preview` (which now takes a DB session to read
  the catalogue). A degree with no level written finds the level from the
  course's parent. **A qualification that matches nothing stays as its
  text (Others) and course and specialization are left empty**; a course
  that matches nothing leaves the specialization empty.
- Prefill keeps the candidate's own education whole if they had any,
  rather than mixing it with the CV's (a course under another parent).
- Typed answers are unchanged: `validate_profile` still matches by exact
  name, so a deliberate Others is never re-mapped.
- Tests: `tests/unit/test_education_matching.py` (against the seed CSV) and
  `tests/integration/test_education_prefill.py` (drafts saved through the
  real route).


**The jobs tab said "No jobs in your area yet" beside a full home screen**
**(2026-12-03).** The board ranks jobs the candidate can apply to and that
match their profile first -- exactly the ones they have applied to -- and
the app hides applied jobs after the page arrives. A first page of 20
applied jobs therefore showed nothing, the empty state ignored that more
pages existed, and an empty list never scrolls to ask for one. The
recommendation sections leave applied jobs out in SQL, so they still had
jobs to show.

- `GET /candidate/jobs?exclude_applied=true` leaves them out before the pool
  and the page (`repository.search_board(exclude_applied_by=)`). Default
  off: the web board and older apps are unchanged.
- The app always sends it; if jobs applied to during the visit still empty
  the screen, it fetches the next page and shows a spinner, not the empty
  state, until the board is exhausted.


**Suite after both (2026-12-03, local):** 3,917 passed, 1 failed -- the
`test_profile_images` fake-jpeg case, a Windows asyncio `WinError 995` in
teardown; the file passed three runs in a row on its own.

**BP-36 in UAT: not applied.** This checkout has no Terraform, AWS CLI, AWS
credentials or `uat.tfvars`. The steps are in `docs/malware-scanning.md` §0.1.

---

## 2026-12-02 — Analytics: checked every endpoint, two figures fixed

All 19 analytics endpoints answered 200 over six windows (default, 7 days,
1 day, an empty 2020 month, a range ending in the future, a year); bad
windows are 422 `analytics_window_invalid`. Daily series were summed against
their totals (revenue, sign-ups, applications, jobs, hires, every strip) and
all agree; every status literal the queries filter on was checked against
the live CHECK constraints. The employer table sorts, pages and escapes `%`
and `_` correctly.

Two figures were wrong, both fixed with a test that failed first:

- **"Hidden from employers" left out CONFIRMED signals.** The candidates and
  integrity strips counted HIGH signals in OPEN only; discovery hides OPEN
  *or* CONFIRMED (only CLEARED restores). Now one constant, `_HELD_BACK`,
  shared with the People tab, which already had it right.
- **Net revenue would have taken a refund off twice.** Gross summed
  SUCCEEDED only, and a refund moves a payment to REFUNDED, so its money
  left gross *and* was subtracted as a refund. Gross now counts
  SUCCEEDED and REFUNDED by `settled_at` (`_SETTLED`). No refund flow exists
  yet (`billing.domain`), so no live figure was wrong today; it would have
  been the day refunds ship.

Not this branch's, found on the way (all arrived with the `uat` merges): the
vocabulary check fails on `data/job_taxonomy.json` (FICO, Underwriter,
Lending, Loan); 11 invariant tests fail on the taxonomy, education-taxonomy,
public-jobs and profile-insights routes and tables; `lint-imports` reports
`resume.document -> scoring.domain` breaking invariant 4′; mypy reports 107
errors in `profile_insights`, `jobs`, `applications` and others. None is in
an analytics file.

Same-named figures that differ on purpose: the overview's sign-up-to-paid
counts settled payments; the leads strip's conversion is the follow-up
list's stage (any subscription row, or a college seat).

---

## 2026-12-02 — Analytics: restyled after the client's reference

Frontend only. `features/admin/analytics/ui.tsx` holds the look in one
place: warm neutral cards (`CARD`), a grey inner panel, label/value pills
(`MetaPill`), tinted status chips that always carry words (`Chip`), a dark
"View details" button (`PrimaryLink`). Strips show their period as a pill and
a segmented 7d/30d/90d control; drill-down pages open with a pill back link
and the range; section headings are two-tone sentences. No figure, query or
rule changed; bands are still never drawn as a gauge.

## 2026-12-02 — Analytics: Phases 2 and 3, drill-down pages, and a calmer look

The rest of the People and Employers approach, and the client's three asks
on the analytics UI: no inline "Week by week" folds, a page to drill into
instead, and a look that is no longer "very poor".

- **Every strip has a "View details" page** under its own section
  (`/admin/<section>/analytics`), carrying the strip's range. The page has
  the strip's figures, the day-by-day chart (strips now return `daily`) and
  what the strip used to fold away: the rule table, disputes by kind, help
  topics, the weekly sign-up table with a funnel, one table of courses with
  the lesson drop-off of the one picked (the repeated "Test course" blocks
  are gone; idle courses are one line), most used codes. People and
  Companies & colleges also carry the in-depth tabs. Home's strip links to
  Analytics.
- **Phase 2/3 figures** (`backend-guide/13` §10, "Phase 2 and 3"):
  candidate visibility from `profile_insight_days`, CV and parse quality,
  flags, privacy and help per 1,000, weekly return cohorts, supply against
  demand by city and skill; for employers, job outcomes and applicant
  bands, pace through the stages, search and the shortlist, subscription
  health, trust. Segment filters on both tabs and the employer table.
- **Floors**: free text and medians as before; a cohort cell needs 10 people
  whose week has finished; supply rows print "Under 10" rather than a count.
  The employer search keyword in `profile_insight_days` is not read, and
  search-term logging is not built: it needs a client decision.
- **The look**: strips have a sentence-case title with a caption, figures in
  one divided row, range pills and the details button; KPI tiles drop the
  "new" chips (nothing is said when there is nothing to compare);
  Prettier applied to the analytics files.

Checked: analytics unit and integration tests pass, mypy clean for the
admin analytics modules, ruff clean, age check passes; vocabulary still
fails only on the UAT job taxonomy. Every drill-down page, both segment
bars and the new sections were checked in the browser against the local
database. No route was added, so `ROUTE_CAPABILITY` is unchanged. Nothing
committed.

---

## 2026-12-02 — Analytics: People and Employers tabs in depth (Phase 1)

Two new tabs on the admin Analytics page, built to Phase 1 of the approach
doc (`claude.ai/artifact/2k7j5XfGYnb4KMKwAut8sw`). **People**: KPIs, the
journey of the range's sign-ups with median days to score and to first
application, who candidates are (work status, experience, education, how
long ago the course ended, courses), their field and skills, what they want
(expected pay and its median by experience, notice, modes, types, roles,
relocation), where they are, and bands overall and by experience and
education. **Employers**: KPIs, the journey to first hire, who they are
(type, industry, size, state and city from approved KYB, team), the mix of
jobs published in the range, and a sortable, searchable employer table.

- **Backend**: `admin/analytics_depth_{repository,service}.py`, three routes
  (`/admin/analytics/people`, `/employers`, `/employers/table`), capability
  `analytics`, one `_reveal` audit row each. Dimensions are grouped by the
  stored value in SQL and banded in Python by `admin.domain`, so band edges
  live once and are unit-tested. `backend-guide/13` §10.
- **Floors, and one deliberate departure from the doc**: the doc said every
  cell under 10 folds. Free text does (skills, courses, cities, roles); a
  closed vocabulary (work status, notice period, a band) is a count over the
  whole population and is shown as is, as the Growth tab already shows
  bands. Medians and band splits need 10. Gender is not read.
- **Two data findings**: a job's blank pay period is per month (the board's
  rule, `jobs.domain._PERIODS_PER_YEAR`, now held equal by a test), and
  "open to relocation" exists only for candidates who saved the preferences
  tab -- everyone else is not given, not "no".
- **Frontend**: `features/admin/analytics/depth-tabs.tsx`; shared pieces
  moved to `parts.tsx`. "Not given" is left off the bars (it was 96% of
  every bar while profiles are mostly empty) and stated under them.
- **The employer table pages by offset**, not the console's keyset cursor:
  each row is a set of aggregates over the range. `test_admin_list_sorts`
  holds its sort list equal to the router's in a test of its own.

Checked: unit 63 pass, `test_admin_analytics` 29 pass, every admin route is
in `ROUTE_CAPABILITY`; the console invariants still fail only on the
taxonomy routes, as on UAT. Both tabs verified in the browser against the
local database (sort, search, bands). Not done: the table rows do not link
to an organisation (the console has no deep link to one yet);
`check_api_guide.py --write` and `check_vocabulary.py` still blocked by UAT
as before. Nothing committed.

---

## 2026-12-01 — Admin Analytics page, and a strip of figures on eight console pages

The admin could see queues but not the business. Now there is an
**Analytics** page (Overview group, PLATFORM_ADMIN only) and a strip of
figures above the list on Home, Approvals & flags (KYB and flags tabs),
Disputes, Help requests, People (lead tabs and All candidates), Companies &
colleges (employers and institutions), Courses and Discount codes. The
approach and the market reasoning are in the Claude Doc written before this
work (`claude.ai/artifact/DX9hnMWGiLN5V5y3QBpvjY`).

- **Backend**: `admin/analytics_{repository,service,schemas}.py`, 16 routes
  under `/admin/analytics/*` (`backend-guide/13` §10). Six page views under
  a new capability `analytics` (PLATFORM_ADMIN), ten strips each under the
  capability of the page it sits on. Every load is one audit row and reads
  on the read-only bypass session (`_reveal`). Counts, rates and money only;
  bands, never a score; cities under 10 people fold into Other.
- **Range**: `start`/`end` as IST dates, default the last 30 days, at most
  366; each response carries the previous range of equal length. A rate
  with nothing to divide by is `null` (no data), never 0% -- the overview
  had `or 0.0` on two rates at first; a unit test now holds it.
- **Frontend**: `features/admin/analytics/` -- hand-drawn SVG charts (no
  chart library), palette checked with the dataviz validator, a legend with
  values beside every multi-series chart, CSV download of each tab's
  aggregates. Strips hide themselves from a role without the capability;
  their role sets are held equal to `CONSOLE_ROLES` by hand.
- **Two things that looked like bugs and were not**: `globals.css` greys
  every `svg[role="img"]` (the site's photo look), so charts opt out with
  an inline `filter: none`. And activation steps are *not* nested (an
  employer may pay unverified), so those panels show each step as a share of
  sign-ups, not "carried on" from the step before.

Checked: 37 new tests pass; console invariants 39 pass, and 2 fail exactly
as on clean UAT (taxonomy and education-taxonomy routes missing from
`ROUTE_CAPABILITY`). Every page and strip verified in the browser against
the local test database. Not done because UAT itself blocks it:
`check_api_guide.py --write` stops on 12 UAT routes with no checklist
section (public jobs, insights, taxonomies), and `check_vocabulary.py`
fails on four job titles in `data/job_taxonomy.json` ("SAP FICO",
"Underwriter", "Lending & Risk", "Loan Officer"). Nothing committed.

---

## 2026-12-01 — Job details redesigned, mobile and web (branch `Rishabh/MobileUpdates1Dec`)

Both job pages now follow the client's mockup: lavender backdrop with a
briefcase illustration, round back and bookmark buttons, logo tile, title
and company, chips (job type, employment type, department, urgent), an
eligibility banner, a "Job details" card, a deadline strip, then the
description sections. The apply button is pinned at the bottom on a soft wave.

- **Mobile**: `screens/jobs/JobDetailScreen.tsx`, with the art in
  `components/jobs/JobHeroArt.tsx`. `JobDescriptionSections` now starts with
  the details card and deadline, so the application detail page reads the same.
  The apply logic, screening sheet and resume preview are unchanged.
- **Web**: `features/student/jobs/job-hero.tsx` (`JobHero`, `JobFacts`),
  `job-hero-art.tsx` and `job-locations.ts`. `JobDescriptionView` has a new
  optional `header` prop that replaces its header card. Only the student page
  passes it; the employer pages are unchanged. The web bookmark is now real:
  `setStudentJobSaved` (PUT/DELETE `/candidate/jobs/{id}/saved`, optimistic
  patch of `getStudentJob`). The old local `savedJobIds` in the slice is still
  there but unused by this page.
- **Changes from the mockup**: a salary row (rupee icon), which the mockup
  left out. Places are de-duplicated by city (`uniqueLocations`, mobile and
  web twins, tested in `mobile-app/tests/job-locations.cjs`). "Permanent" uses
  a handshake icon rather than a pin.
- **Not shown**: `min_score`, a gap, or any age or gender field. A banner the
  candidate cannot pass is neutral, never red.
- **Verified**: tsc and eslint on both apps, plus the mobile `saved-jobs`,
  `job-locations` and `job-application-flow` tests. **Not checked by eye** on
  either app: the web preview needs a real sign-in.

---

## 2026-12-01 — Saved jobs (the bookmark works)

The bookmark on the mobile job screen did nothing: no endpoint or table
existed. Now:

- **Backend.** `saved_jobs` (`jobs.models.SavedJob`; baseline list +
  `0033_saved_jobs`, idempotent): candidate, job, `created_at`, unique pair.
  `PUT`/`DELETE /candidate/jobs/{id}/saved`, `GET /candidate/saved-jobs`
  (`backend-guide/05` §7). Saving is paywalled like the board; listing and
  removing are not (a lapsed subscriber keeps their data). RLS under
  `bind_candidate`: a candidate reads/deletes only their own rows and may
  insert only for a job `job_accepts_applications`; **no tenant can read the
  table**, so no employer learns who bookmarked them. `jobs_candidate_board`
  now also admits jobs the candidate saved (as it admits jobs applied to),
  so a saved job that closes stays listed with `is_open: false`. Every board,
  detail and recommended-job response carries `saved`. ERASE in
  `privacy/domain.py`, deleted by `erase_candidate` (replaced in 0033), and a
  `saved_jobs` export section. 10 integration tests
  (`tests/integration/test_saved_jobs.py`), RLS included.
- **Mobile.** `services/api/savedJobs.ts`: one app-wide store, optimistic
  toggle that reverts on failure, safe under rapid taps
  (`tests/saved-jobs.cjs`). The job screen's bookmark uses it. Job cards have
  no bookmark, so none was added there.
- **The job screen keeps its old layout.** A redesign was made and then
  reverted at the user's request; the only change to `JobDetailScreen.tsx`
  is the bookmark button on the right of the top bar ("Job details"), using
  `useSavedJob`. `utils/jobLocations.ts` went with the redesign.
- **Fixes after review (same day).** (1) The widened board policy admits a
  saved -- or applied-to -- job whatever its organisation's state, and the
  board queries filtered only `status = 'PUBLISHED'`, so a suspended
  employer's job came back on the board and its detail screen for anyone who
  had saved it. `repository._employer_active()` (`job_accepts_applications`)
  is now part of `_listed()` and `get_board_job`; test
  `test_saving_a_job_does_not_bring_a_suspended_employer_back`. (2) The
  mobile store outlived sign-out, so the next account on the phone saw the
  last one's bookmarks: `forgetSavedJobs()` is called from `AuthContext`'s
  sign-out, and the cjs test covers it.

- **Saved jobs screen** (`app/saved-jobs.tsx`,
  `screens/profile/SavedJobsScreen.tsx`), from the profile menu between
  Bharatpath Builder and Subscription. Most recent first, paged, pull to
  refresh, fetched again on every visit. The filled bookmark removes a job at
  once with Undo (no Undo for a closed job, which cannot be saved again). A
  closed job stays as "No longer open" and does not open. Unsaving anywhere
  else takes it off the list through the store.
- **"Not open" on every save.** The app read any 404 as `job_not_found`. The
  real cause: the save route is not on any server the app talks to --
  production and UAT answer 404 before auth (a known route answers 401), and
  the local API was started before the code existed, on a database still
  stamped `0028_public_job_summaries` (the pre-renumbering name) with no
  `saved_jobs`. The app now says "not available yet" for a 404 without a
  `code`, and keeps "no longer open" for `job_not_found`. **Saving works
  only once the backend is deployed with 0033.**
- **UAT deployed** (2026-12-01, `35b4c48`). UAT's database was stamped
  `0028_public_job_summaries`, a revision that no longer exists after the
  renumbering, so a plain deploy would have failed in `migrate` and kept the
  API down. Fixed by backing up
  (`/opt/bharatpath/backups/uat_before_0033_202612010930.dump` on the host),
  re-stamping `0027_insights_privacy` and dropping `public_job_summaries`
  (0032 recreates it), then `ship.sh 13.235.1.169`: 0028 -> 0033 applied,
  API healthy, 19 users / 28 jobs unchanged. **Production has not been
  checked or deployed; it may carry the same stale stamp.** The local
  databases (`bharatpath`, `bharatpath_uat_copy`) were fixed the same way.

Verified: `tsc` clean; ruff/mypy/lint-imports clean for the files touched;
backend tests on a fresh database (`bp_saved_jobs_test`; the upgrade path was
checked by downgrading 0033 and re-applying it). Not yet seen on a device.
**Already failing on this branch, not caused by this work:**
`test_schema_guards` / `test_erasure_plan` (taxonomy and profile-insight
tables missing from the baseline and the erasure plan),
`test_route_authorisation` (public taxonomy routes and `/public/jobs`),
`test_job_recommendations::test_jobs_that_fit_the_profile_best_first` (a
role-only match no longer listed), and `check_api_guide.py --write`, which
refuses to write while ~20 insights/taxonomy routes have no section.

---

## 2026-12-01 — The Bharatpath Card is shared as an image

Share used to send one line of text. Now `ShareResultScreen` captures the
card as a JPEG (`react-native-view-shot` 4.0.3, a **new native module: needs
a new dev/EAS build**) and `services/share/shareCard.ts` hands it to the
share sheet. iOS sends the image with the caption; Android sends the image
alone (RN `Share` cannot attach a file there and `expo-sharing` cannot add
text). If capture fails, as on a build without the module, the old text goes
instead. The image is the on-screen card, so it shows the exact score only
when the toggle is on. The onboarding share step (`app/index.tsx`) used to go
home without sharing; it now shares too. The unused `onSave` prop is gone.
`tsc` clean. Not yet tried on a device.

---

## 2026-11-30 — Activity log page removed; Discount codes tidied

- **The console's Activity log page is gone** (client: it did not help
  anyone). Removed: the sidebar item, `features/admin/audit`, the
  `AuditTrail` timeline it alone used, the `getAdminAuditEvents` query and
  the `audit` filter kind. `/admin/audit` redirects to the dashboard.
- **The audit trail itself is unchanged, deliberately.** `audit_events`
  rows back invariant 7′ (every reveal), the college and applicant read
  audits, the admin `_reveal` and the privacy RETAIN carve-out, all held by
  tests in `backend/tests/invariants`. The backend `GET /admin/audit-events`
  route still exists; it has no caller in the web console now.
- Discount codes: search, Filters and *Create code* on one row; status as
  `StatusBadge`; *View* is a `Button`; an empty-state line; the policy
  version footer dropped.
- **No breadcrumbs anywhere** in the web portals: the header no longer draws
  them and `Breadcrumb` is gone from `header-context`. The admin candidate
  page has a *Back to People* link in their place.

## 2026-11-30 — One layout for every admin page

Client request: tables, tabs and headers looked different on every page.
`features/admin/shared/layout.tsx` is now the frame every admin page is
built from -- add a page with it, not beside it:

- `useAdminHeader(key, subtitle, {trail, action})`: the title is the
  sidebar's name, breadcrumbs are Admin › Group › Page [› detail]. The
  candidate profile's back link became a breadcrumb.
- `AdminTabs` (page / sub) replaces five copies of the underline bar and
  the taxonomy pills; `useTabParam` keeps the tab in `?tab=`.
- `AdminToolbar`: search and filters left, actions right. `AdminCard` for
  non-table blocks. `ADMIN_STYLE`, `formatAdminDate` ("30 Nov 2026").
- Every list is `DataTable` (now with `rowProps`, for drag-to-reorder, and
  `hidePagination`): the job and education lists, the insights counts and
  the skills import preview moved onto it. Errors are `ErrorState` with
  Retry; badges are the one `StatusBadge` (a `danger` tone added); buttons
  are `Button`. Outer borders are one grey.
- Queue tabs read "Employer approvals (KYB)" and "Flagged candidates".

## 2026-11-30 — The admin console, regrouped and renamed for management

Client request: the tab names were hard to follow, and taxonomy and the
insights settings were scattered. Front end only; no endpoint, permission or
audit row changed.

- **Sidebar: 14 flat tabs become 11 in five groups** (`config/navigation.ts`,
  headings drawn by `portal-sidebar.tsx`): Overview (Home), Reviews
  (Approvals & flags, Disputes, Help requests), People (People, Companies &
  colleges), Content (Lists & options, Courses, Discount codes), Admin
  (Activity log, Settings). Page titles match. The hard-coded badges (10, 3)
  and the unused second list in `admin-shell.tsx` are gone.
- **Lists & options** (`/admin/lists?tab=`) holds Job roles, Education,
  Skills, Cities and Suggestions to review. The two "Others Submissions"
  queues are one tab, with the waiting count. Tabs are filtered by role
  (`route-access.ts` `LISTS_TAB_ROLES`, held to the backend: taxonomy is
  PLATFORM_ADMIN, skills and cities `search_filters`). The two taxonomy
  pages stay separate components -- departments carry a type and an
  industry priority, education carries ranks and course links -- but read
  alike: plain level names, the hierarchy in one line, plain columns.
- **Insights is Settings → Candidate insights.** Plain names for every
  key, each step's weight shown as its share of profile strength (the
  backend's rule: suggestions-only steps count only when nothing else is
  on), order moved by arrows.
- Old paths (`/admin/search-filters`, `/admin/job-taxonomy`,
  `/admin/education-taxonomy`, `/admin/insights`) redirect.

## 2026-11-30 — Resume downloads are named First_Last_BharatPath

Client request. Every resume a candidate downloads -- the uploaded file,
the rendered review PDF and the builder's PDF, on the app and the website --
is saved as `FirstName_LastName_BharatPath.<ext>` (`Priya_Sharma_BharatPath.pdf`),
never the name the file was uploaded under. One rule on the server,
`resume.domain.download_filename`: first and last word of the version's
name, capitalised, ASCII only, `Resume_BharatPath` without one. It reaches
clients as `download_filename` on `GET …/versions/{id}/document` and in the
`Content-Disposition` of `…/render` and the builder download; CORS now
exposes that header, so the website no longer falls back to `Resume.pdf`.
A builder push stores the same name as the file's label.

## 2026-11-30 — Jobs open to the candidate come first, everywhere

Client-approved (via Rishabh, 2026-11-30), reversing the rule written
2026-10-09 that eligibility never orders a list (R11). The cards already
said which jobs were open; now the order does too, never the threshold.

- `jobs.domain.eligibility_rank`: ELIGIBLE 0, SCORE_PENDING 1,
  BELOW_THRESHOLD 2. A candidate with no score sees one group.
- `search_board` (main Jobs tab, web and mobile) sorts by
  `(eligibility_rank, -rerank_board_score)`. Its first page is now always
  ranked over the 300-job pool, so candidates with no profile terms get it
  too (newest first within a group, by the recency bonus). A keyset cursor
  from an older client still pages newest-first.
- `recommend` (both home sections) and `search_ranked` (Saathi) regroup the
  relevance ranking with a stable sort, `_eligible_first`.
- Test: `test_jobs_open_to_the_candidate_come_first` (section and board).

## 2026-11-30 — Saathi lists only jobs open to you, and only close matches

Client request. Branch `Rishabh/BugResolution27`.

- **Ineligible jobs never appear in a chat list.** `assistant.service._listing`
  passes `eligible_only=True` to search, profile matches and similar-to-applied,
  whatever `only_jobs_open_to_me` the model set. A candidate with no score yet
  sees no jobs (SCORE_PENDING is not ELIGIBLE). Filtering, not ordering, so R11
  is unchanged; the board already offers the same filter.
- **A similarity floor.** `min_relevance` threads through `jobs.service`
  (`_ranked`, `recommend`, `search_ranked`, `similar_to_applied`) and
  `career_service.jobs_matching_profile`, default 0 so the home screen is
  untouched. The chat reads it from new config key `assistant.match_threshold`
  (`{"min_relevance": 20}`, strict, seeded by `seed_config.py`). 20 is ours:
  a title-only role match rates ~25, all skills but no role ~42, one of four
  skills ~10. Not applied to place-only searches, which have no terms.
- **Nothing to show** is the planner's `reply_if_no_results`, now prompted to
  be warm and to invite them back as new jobs are posted (prompt v4). If the
  model leaves it empty the fallback is `NO_JOBS_REPLY`, no longer the
  "here are jobs" reply.
- Tests: `test_assistant.py` (15 pass), `test_assistant_domain.py`,
  `test_config_seed.py`. `test_job_recommendations.py::test_jobs_that_fit_the_profile_best_first`
  fails on uat without this change too. Not checked against the live model.

## 2026-11-30 — City dropdowns that open, inputs above the keyboard, days left

Frontend and mobile only; no backend change. Branch `fix/uat-city-keyboard-days-left`, off `uat`.

- **The web city `<datalist>` never opened.** Its options came from
  `GET /reference/cities`, answered *after* the keystroke, so the browser had
  nothing to show when it decided and the list stayed shut; phones barely show
  a datalist at all. Replaced by `components/ui/city-combobox.tsx`, a real
  dropdown on the same endpoint (signup both steps, profile current city and
  preferred locations, job preferences), and added where there was nothing:
  admin invite, employer KYB city, job posting location and extra locations,
  the job feed filter, the resume builder. `city-datalist.tsx` is gone.
  **Still suggestions only**: any town can be typed, as `normalise_city`
  allows. Picking a city fills the state where the form has one.
- **Mobile `CitySuggestions` is a vertical list**, not the sideways chip row,
  which did not read as something to pick from. Same endpoint and API; also
  under the review screen's basics city. `IndianCityDropdown` is unchanged.
- **Inputs stay above the keyboard on Android.** Expo SDK 54 draws
  edge-to-edge, so the window no longer resizes for the keyboard, and every
  `KeyboardAvoidingView` passed `undefined` (or `height`) on Android. All now
  use `"padding"` on both platforms, as the assistant's (keyboard-controller)
  already did; college, subscribe and subscription screens got one. **Not yet
  tried on a device.**
- **Days left on the plan** on the student subscription page, web and mobile.
- **Languages read "English · Fluent"** on the web resume view, and the review
  editor labels the field "Language", not "Name". Mobile already said Language.
- To try the web app locally against UAT, run it on **port 3000**: UAT's CORS
  admits `localhost:3000` and not other ports.

---

## 2026-11-27 — Support becomes tickets; why it "did not work" on mobile

**Why mobile support failed.** Not the app: production
(`bharatpath-api.duckdns.org`) has no support routes. Everything from
2026-11-26 (module, migration 0029, screens) was still uncommitted, so the
release build's `GET /candidate/support/threads` answered a framework 404
(`{"detail":"Not Found"}`), which the screen showed as "We could not load
your messages". Locally (`.env.local` → :8099) it worked. It needs 0029,
0030 and 0031 deployed. The screen now says "Support is not available on
this server yet" for that 404 rather than a generic failure.

**Tickets** (migration `0031_support_tickets`, `backend-guide/19`):
- `support_threads` gains `ticket_number` (identity, unique; printed
  `BP-000042`), `priority` (LOW/NORMAL/HIGH/URGENT, staff only) and
  `assigned_to`. Existing rows are numbered by age.
- `support_thread_events`: append-only history (opened, each message by
  kind, closed, reopened, priority, assignment, internal notes). App role
  has no UPDATE/DELETE. Existing threads got their CREATED row. ERASE;
  `erase_candidate` replaced on 0029's.
- Candidate: `POST .../threads/{id}/close` ("my issue is solved"; 409 if
  already closed). The thread carries `reference` and a `history` limited to
  CREATED/CLOSED/REOPENED by `CANDIDATE_VISIBLE_EVENTS` (allow-list, in the
  query). Never priority, assignee or notes; an integration test checks the
  response text.
- Staff: queue filters `priority` and `assignee` (`me`/`none`/id), search by
  ticket number, counts `unassigned`/`mine`/`urgent`, `GET /agents`,
  `PATCH /threads/{id}` (triage, audited `support_thread_updated`, no-op
  writes nothing, assignee must hold `support`), `POST /threads/{id}/notes`
  (audited `support_note_added`, never the words). Replying to an unowned
  ticket takes it. The detail adds `history` and `other_tickets`.
  `support.domain.SUPPORT_STAFF_ROLES` is held equal to
  `CONSOLE_ROLES["support"]` by `tests/unit/test_support_domain.py`.
- Mobile: ticket list with Active/Closed/All, ticket number on every row,
  conversation shows history lines in line with messages, refreshes every
  10 s while focused and in the foreground (list every 30 s), "My issue is
  solved". No new native dependency (the number is selectable text, not a
  clipboard button: `expo-clipboard` is not installed).
- Web console `/admin/support`: owner and priority filters, ticket number and
  owner on each row, priority and owner selectors, a History & notes pane
  with internal notes and the candidate's other tickets.

**Verified.** `test_support.py` (8) and `test_support_domain.py` pass
against a fresh database built to 0031 (`bharatpath_support_test` on :5433,
a scratch database), and the backfill was exercised by downgrading to 0030
over 8 threads and upgrading again. Mobile and web type-check and lint
clean. **Not verified in a browser or on a device** (the console needs a
real Cognito sign-in). Local dev database `bharatpath_uat_local_20261127_app`
is now at 0031.

**Found failing and left alone** (not support): `test_erasure_plan`,
`test_schema_guards` and `test_admin_console` fail on the
`education_taxonomy` / `taxonomy` / `profile_insight_*` tables and routes,
which have no disposition, baseline entry or `ROUTE_CAPABILITY`; and
`lint-imports` reports `resume.document → scoring.domain`. Separately,
`.test-env.sh` points at :5432 while the compose Postgres is on :5433, and
the `bharatpath` test database is at `0028_public_job_summaries`, a revision
from another branch.

---

## 2026-11-27 — Hidden-text detector revision 3: judged by rendering

Asked for: a detector that checks *all* hidden text, not only white -- the
case in hand was blue keywords on a blue sidebar, which revision 2 never
looked at. No migration.

- **The PDF pass renders the page** (`resume/hidden_text_render.py`).
  pdfium draws it, every text object is set to invisible render mode in
  memory (nested in forms too), it is drawn again, and each character's
  glyph box is compared. A change of at most `MIN_VISIBLE_DIFFERENCE` (24 of
  255 in any channel) is invisible. Reasons for a reviewer: `NEAR_WHITE_FILL`,
  new `MATCHES_BACKGROUND` (blue on blue), `COVERED` (painted over),
  `TRANSPARENT_FILL` (`/ca 0`), plus `INVISIBLE_RENDER_MODE`; `TINY_FONT`
  and `OFF_PAGE` stay structural. Judged per character, so a line that runs
  off a band onto bare page reports only the bare part.
- **Still built to miss**: a character with no silenceable text object, no
  glyph area, or a box off the bitmap but within the inch margin is visible;
  clip-mode text (4-7) with anything varying in its box is visible (pdfium
  keeps the clip on later objects, so silencing it changes nothing); the OCR
  discriminator now drops both invisible-mode and `COVERED` findings when
  over 90% of characters are hidden that way. Colour findings are never
  dropped.
- **Clip-mode headings are no longer reported**: text in mode 7 with an
  image or colour painted through it is visible, and revisions 1-2 called it
  invisible.
- **The operator pass is the fallback** when pdfium cannot open or draw a
  file; the stored analysis gains `method` (`render`, `operators`,
  `structure` for .docx).
- **.docx** compares a run's colour with what is behind it -- highlight, run,
  paragraph, cell, table shading, page background, else white -- with the
  same 24 (a test holds them equal). Shading from a style, a pattern or an
  unresolved theme colour is never judged.
- **`PDFIUM_LOCK`** (`resume/pdfium_lock.py`): pdfium is not thread-safe and
  the parser and preview both run in the API's thread pool.
- Checked against reality: the builder's four templates (a test now) and the
  78 pages of PDF under `docs/` produce no finding; 55-100 ms a page.
- `DETECTOR_REVISION` is "3". As with revision 2, **nothing analysed before
  is re-checked**, and the pypdf 6.4 failure noted below is gone with it --
  off-page is now read from pdfium's glyph boxes.

---

## 2026-11-26 — "Profile under review" on apply, and support conversations

**Why.** A UAT candidate could not apply: a revision-1 HIDDEN_TEXT false
positive (white text on a coloured template band) held them back, the API
answered 409 `application_unavailable`, and the mobile app read that as
"this job is no longer open" and went back. Nobody told them anything, and
there was nowhere to ask. The detector fix is the entry below; this one is
what the candidate sees, and a way to reach us.

**Applying while held** (`applications.service._require_visible`):
- 409 `profile_under_review` when a HIGH signal waits on a person;
  `application_unavailable` now means only "the check has not run yet".
  This reverses the old "say nothing about why" (client decision, this
  session): still never the rule or what was found.
- An in-app notice, `IN_APP_PROFILE_UNDER_REVIEW`, written on its own
  transaction (the apply rolls back), once per candidate per IST day via
  the new `Planned.once_per` dedupe.
- Web (job page, Saathi batch) and mobile (job detail, Saathi batch) show a
  toast with a **Contact support** action; both toasts gained an optional
  action. Mobile `isJobGoneError` is now 404 only. The batch outcome
  `under_review` is in both copies of `apply-batch` (held identical by the
  test).

**Support conversations** (`app/modules/support`, migration
`0029_support_conversations`, `backend-guide/19`):
- Candidate: `/candidate/support/threads` (list, start, open, reply). Not
  paywalled; rate limit `support.message` 40/hour.
- Staff: `/admin/support/*`, capability `support` (PLATFORM_ADMIN,
  SUPPORT_AGENT = `candidate_contact`; `notifications.SUPPORT_ROLES` held
  equal by a test). Queue pages and opens audited; replies, close and
  reopen audited. The thread view shows live integrity signals.
- Candidates never see which staff member wrote. Email on a reply says only
  that there is one. Notification destination `SUPPORT` (thread id).
- Not under RLS; ERASE in the privacy plan, `erase_candidate` replaced in
  0029 (on 0027's), and in the export as `support`.
- Web: `/student/support` (sidebar "Support") and `/admin/support`. Mobile:
  `/support` route, "Contact support" row on You (not a fifth bottom tab:
  the bar is two tabs either side of Saathi).
- The console's own page gate (`frontend/lib/auth/route-access.ts`
  `ADMIN_SECTIONS`) needs every new section: without `support` there, a
  SUPPORT_AGENT was bounced to the dashboard and saw no nav entry, while the
  API let them in. Hold it equal to `CONSOLE_ROLES["support"]`. The thread's
  integrity warning links to the queue only for roles that can open it.
- Browser-checked locally (2026-11-26): held apply shows the toast and
  inline notice, Contact support opens a prefilled message, the agent sees
  and answers it, the candidate's thread turns ANSWERED and unread.

**Clean-up.** `scripts/recheck_hidden_text.py` re-runs the current detector
over each OPEN HIDDEN_TEXT signal's file; dry run lists, `--apply
--reviewer-email` clears the ones now below the threshold through
`integrity.resolve_signal` (audited, noted). Local: 0 signals. **UAT and
production not yet run**: SSH to UAT timed out, and production waits on the
UAT list being reviewed.

**Pre-existing, not from this work:** taxonomy tables missing from the
erasure plan and taxonomy admin routes missing from `ROUTE_CAPABILITY`
(three invariant tests); `interview -> resume.document -> scoring.domain`
breaks the add-ons import contract; banned words in
`data/job_taxonomy.json`; six mobile onboarding/resume-builder node tests.

## 2026-11-26 — Screening questions at apply time, and Saathi batch apply

No commit, push or deployment. **Migration `0028_application_screening`**
must run on every shared database before the new API is deployed.

- **Backend.** A job's screening questions now carry a stable server `id`
  (random on write, `legacy-<n>` when read from a pre-id document) and a new
  `LONG_ANSWER` type. `GET /candidate/jobs/{id}` carries `screening`
  (version hash + candidate-safe questions, no knockout data). `POST
  /candidate/applications` takes `screening`; `applications.domain.
  check_screening` validates required, type, options and length on the
  server; a stale version is 409 `screening_questions_changed`, a bad answer
  422 `screening_answers_invalid` with a problem per question. The snapshot
  goes into the new immutable `applications.screening` JSONB in the same
  INSERT, and is in the data export. The opened employer application shows
  `screening_answers` only when `candidate` is shown. Retries stay safe: the
  duplicate check still runs before the answers. Knockouts are recorded
  (`meets_knockout`), never enforced -- unchanged policy, now visible.
- `test_an_apply_request_is_a_job_id_and_nothing_else` widened to
  `{job_id, screening}` on purpose (the `ScreeningQuestion` docstring had
  said this change would be needed).
- **Employer web.** The question editor reorders questions and options, adds
  Long text, and the section heading has an ⓘ listing what an application
  already carries (`ApplicantProfile`, contact/CV for owners and
  recruiters). The application drawer shows the answers as asked.
- **Candidate web and app.** Job pages ask the questions on Apply and send
  them with the application; jobs without questions are unchanged. Saathi
  job cards that are eligible and not applied get a checkbox; "Apply to
  selected jobs" runs `apply-batch.ts` / `applyBatch.ts` (one file, two
  copies, held equal by a test) one job at a time, asking each job's
  questions one by one in chat. Only job ids and outcomes are stored locally
  for recovery, never answers. The model is never shown questions or answers.
- Verified: 7 new integration and 19 unit backend tests, 163 existing
  job/marketplace/pipeline tests, 21 shared-logic tests (both copies), web
  and app typecheck and lint on touched files.
- **Walked through in a browser** (web portal against a scratch database):
  the employer editor and its ⓘ list; applying on the job page, with the
  employer editing the questions mid-answer (409, compatible answers kept,
  the new question flagged); a four-job Saathi batch (skip, direct apply,
  closed job, a job whose questions changed before Submit); recovery after a
  reload mid-batch; the employer drawer showing the wording the candidate
  saw after a later edit, and the knockout flag. Fixed on the way: a new
  option or question now takes the cursor; "Change" on Saathi's review
  returns straight to the review; a required question with no answer reads
  "Not answered yet", not "Skipped". **The mobile app was not run.**
- **Two files on `uat` (and this branch) did not build**: `student/jobs/job-feed.tsx` and
  `student/board/application-board.tsx` held a Windows-1252 `…` byte (0x85)
  from commit 9e54974, so `next dev` refused the job page and the board.
  Replaced with a UTF-8 `…`.

---

## 2026-11-26 — Hidden-text detector: white on a dark band is visible

Asked for: stop the hidden-text pass flagging designed CVs. On UAT a real
candidate's two-column template (white summary, job titles and headings on
a navy sidebar) raised a HIGH `HIDDEN_TEXT` signal on 38 of 429 chunks, so
they vanished from search and every apply answered 409
`application_unavailable` until staff cleared it. No migration.

- **Revision 1 read only the text's fill colour.** `NEAR_WHITE_FILL` now
  also asks what is painted under the chunk (`hidden_text._Backdrop`):
  filled paths (`re` exactly, `m`/`l`/`c` shapes by bounding box) with their
  fill colour and CTM, images, inline images and `sh`, in paint order.
  Near-white text is reported only when the topmost paint under its start is
  near-white too, or nothing is painted there. White on a bare or white page
  is still reported; invisible mode, tiny type and off-page are unchanged.
- **Undecidable counts as dark** -- pattern/ICC fills, images, a shading
  (it fills an untracked clip, so the whole page), curved shapes, too many
  paints. A white paint restores a white background only when it is an
  exact axis-aligned rectangle. A chunk is judged at its start, so one that
  starts on a band and runs off it is not reported. All misses, by design.
- **.docx**: a white run counts as visible on a dark `w:shd` (cell,
  paragraph, run, table, or anywhere in the paragraph/table style chain), a
  non-white `w:highlight`, or a dark `w:background`. Pattern shadings and
  unresolved theme fills count as dark.
- **`DETECTOR_REVISION` is "2".** Versions analysed under "1" are **not
  re-checked**: their stored analysis and any signal it raised stay as they
  are, and staff clear those by hand in the console as before. Re-running the
  pass over live candidates is a decision, not a migration.
- Which rules may reach HIGH is unchanged, and `raw_text` is untouched: the
  pass still identifies and never subtracts.
- **Found in passing, not fixed:** `test_hidden_text_is_found_and_says_why
  [parked far to the right]` fails on HEAD with pypdf 6.4, which delivers a
  second chunk on the same line with an identity text matrix, losing its
  origin. CI was last green on 2026-10-26, with an older pypdf.

---
## 2026-11-26 — /test01 layout experiment; IIT/IIM and corporate photography

- **`/test01`** (`frontend/app/test01/`): a standalone, unlinked, `noindex` page
  that reproduces a consultancy home page's layout and type scale (Montserrat,
  teal/lime, measured at 1568px and scaled with `cqw`). All words, photos, icons
  and shapes are ours; the reference site's photos, client/certification logos
  and product logos were deliberately not copied.
- **Seven main-site placements swapped** for premium campuses and corporate
  India, through `scripts/collect-indian-marketing-images.mjs` (same names, so no
  page code changed): `collegeHero` IIM Ahmedabad, `collegeCollaboration` IIT
  Kharagpur, `collegeEngineering` IIT Roorkee, `homeCollege` and `aboutLearning`
  IIM Bangalore, `homeBusiness` a Nehru Place office meeting, `employerRetail` a
  Hyderabad tech park. Three `test01*` entries (office, skyline, campus) serve
  `/test01` only; its hero rotates IIT Kharagpur students and two photos the
  BharatPath team supplied (`public/images/marketing/test01/`, no stock licence
  record -- they are ours to vouch for, not the registry's).
- `/test01` follow-ups: CTA text white like the reference, wordmark in brand
  colours (`#05255C` / `#FF8A26`), lucide icons instead of the repeated logo
  in "Our Solutions".
  `check-marketing-photography.mjs`: PASS, 28 placements, 28 unique.
- **Campus photos show public architecture only.** Nothing claims a partnership
  with any IIT or IIM; keep captions that way. The superseded `.webp` files are
  still in `public/images/marketing/india/` (that folder is untracked).
- One Unsplash image is served from `/flagged/photo-…`, not `/photo-…`; the
  generator's URL says so.

---

## 2026-11-25 — Marketing site: industry index and premium photography

- **"Explore by industry" has no photographs now.** Twelve photo tiles read as
  a photo album; it is a typographic index (icon, industry, sample roles) in
  `home-sections.tsx`, styled by `.bp-industry-*` in `globals.css`. The twelve
  `industry*` photos left the registry.
- **Nine weak photos replaced** with premium, India-sourced Pexels images: the
  dim Ahmedabad event series (home hero "Room to grow", employers hero), the
  thumbs-up group, the CRT computer lab, a dark phone shot, a rural portrait,
  a duplicate factory frame, schoolchildren on the home "colleges" door.
  `docs/marketing-photography.md` records what to reject.
- Placements are 39 (was 51); `check-marketing-photography.mjs` passes against
  a running site. Unused older downloads still sit in `public/images/marketing/`.
- **"Built for..." on Employers and Colleges is one photo and a general
  introduction** (`audience-intro.tsx`), like Students, not five sector or
  institution flip cards: no list of types is ever complete. The flip-card
  components and CSS are gone; placements are 28 and the audit expects 28.
- **Sections load as you scroll** (`reveal-on-scroll.tsx`): every top-level
  section and its cards fade and rise in on first view. State is the
  `data-in` attribute (React rewrites `className`), what is on screen at load
  shows at once, anything scrolled past is shown, reduced motion turns it off.
  The cleanup un-marks pending blocks: without it React's second effect run
  in development skipped them all and they stayed hidden.
- Employers "Why hiring teams switch" is one comparison table with short
  lines, replacing four cards of 14px grey text in tinted boxes.
- **Five dark photos swapped for bright ones** (India-located Pexels):
  the About glass tower and dim library (`aboutCraft`, `aboutLearning`), the
  near-black laptop shot (`studentInterview`, now Pexels, not Unsplash), the
  dim reading shot (`collegeCollaboration`) and a hotel lobby passed off as
  `technology`. Audit still 28/28.
- **Buttons sweep to the logo's saffron (#ff8a26) on hover and keyboard
  focus** (`.bp-btn` in `globals.css`, added by `buttonClass`). Text turns
  ink, not white: white on that orange is 2.3:1 and fails WCAG, ink is 7.5:1.
  Big link cards (sign-up chooser, contact) keep their own hover on purpose.

---

## 2026-11-23 — Web parity and verification follow-up

Implementation and verification: [round report, section H](bugfix-round-2026-11-23.md#h-web-parity-follow-up-2026-11-23).
No commit, push or deployment.

- Web notifications use server destinations with business/old-row fallbacks.
  Jobs retain and dim results during search; obsolete responses cannot append
  to the new list. Both API slices refresh on focus/reconnect and stale mounts;
  accumulated jobs, board and invitations refresh explicitly.
- Skill courses has Refresh and the purchase-gated +30 list banner. Course
  opening starts the server clock, progress writes are serialized, and Complete
  advances only after the server agrees. No watched or score rule changed.
- Build resume warns about uploaded templates like Edit resume. Sign-up locks
  and skeletons CV fields, preserves typed values, rejects obsolete responses,
  offers retry and a different-name warning, and keeps a password-free draft.
- Logout clears both API caches, student state/storage and onboarding drafts.
  Browser restores recheck identity; delayed auth refresh cannot restore a
  logged-out account. Original resume viewers reset when the file changes.
- Included original viewers, read-only resume tiles/Edit resume, Add-ons,
  profile labels, application job description, preview-500 fallback and the
  local demo-job seeder in the report. Nine new web regression tests pass.
- Browser QA: the available account redirects to incomplete onboarding.
  Authenticated viewers/Edit resume/Add-ons/application pages remain visually
  unverified; no account data was changed to bypass onboarding.
- Final verification: backend **3,612 pass / 22 inherited failures / 3
  deselected**, using the temporary Windows selector runner after an IOCP
  teardown stall. Both client TypeScript checks pass. Web has **72 pass / 2
  inherited failures** (all 9 new tests pass) and no lint errors; mobile has
  **25 passing scripts / 5 inherited failures**. The report lists remaining
  static-check failures and clean-HEAD reproductions; no assertions weakened.
- Restored **600 local published jobs from 27 roles** after integration tests.
  Fixed the demo seeder's direct-script import path; its real run, ruff and
  formatting checks pass. No app code changed after the full-suite run.
- Exact verification commands, 5433 database fix and final results are in the
  round report. Open decisions remain: leaderboard, share-card image saving,
  mobile course-detail +30 wording, provider keys and UAT/production deploy.

## 2026-11-23 — Job preferences missing fields investigation

- Follow-up: switched mobile `.env.local` to
  `http://192.168.1.10:8099/api/v1` for testing over the host's Wi-Fi network.
  Started the local API on `0.0.0.0:8099`; its LAN health endpoint returns
  200 and OpenAPI includes preferences GET/PUT and GET options. The phone
  must share the host's network; restart Expo to pick up the environment.
- At investigation start, mobile `.env.local` selected UAT. Live UAT and production OpenAPI schemas
  both omit `/api/v1/candidate/profile/preferences` (GET/PUT) and its
  `/options` route; both GETs return 404, while the existing profile details
  route returns 401 without authentication. The routes already exist in the
  working tree: the running backend needs the preferences implementation
  deployed. Web uses these same routes; its local configuration points to
  localhost:8099, where no API was listening during this check.
- Removed the mobile header subtitle “What you want from your next job”.
  A missing preferences route now offers retry instead of claiming the feature
  is coming in an app update. No fake defaults or unsaved local form added.
- Mobile TypeScript check, all nine preferences unit tests, and all four
  preferences integration tests against local Postgres pass (load, options,
  save/persistence, completion gate, and recommendation ranking).
- UAT SSH access timed out; no backend deployment performed.

## 2026-11-23 — 31-item bug-fix round and the job engine

Full table, root causes and deploy steps: [`bugfix-round-2026-11-23.md`](bugfix-round-2026-11-23.md).
Nothing committed or deployed.

- **Job engine**: `jobs.domain.score_job`, nine weighted dimensions over
  what both sides fill; weights in config `jobs.match_weights`; reason codes
  out, never a number. `MatchTerms` gained preference fields (preferred
  salary, industry, education, fresher) -- never gender, age or current pay.
- **Search** reads employer, place and skills; **skill filter** options at
  `/candidate/jobs/skills`; **cities** at public `/reference/cities`.
- **Notifications** carry a server-decided `destination`; the push bridge
  no longer replays stale taps (the "opens on Notifications" bug).
  **End-of-day reminder** on Beat, 20:00-22:30 IST.
- **Taxonomies were never seeded on UAT**: data not shipped, seeders manual.
  Now in the deploy's `migrate` step with `--seed-only`.
- **Mock interview**: the app was inventing a report while evaluation was
  PENDING; removed. Hosts still need the providers set.
- **Course completion**: client now honours the server's watched rule
  instead of pretending; the rule itself is unchanged.
- Pre-existing red, unchanged here: 11 invariant tests, 5 unit, 1
  integration, 5 mobile `.cjs`, and the `interview -> scoring` import path.
- **Job preferences screen** (opened from the web and mobile profile): roles, industries, work
  mode, job type, locations, relocation, salary. `career.preferences`, kept
  across onboarding saves; read by the engine. See the report's section G.
- **Local tests**: a native Postgres holds 5432; the compose DB is on
  5433, so `.test-env.sh` URLs need the port swapped.

---

## 2026-11-19 — Admin RBAC: staff roles, permissions and access management

Asked for: a configurable Admin Role and Access Management module in place of
the four hardcoded staff roles. Branch `feat/admin-rbac` (from `main`).
Decisions taken with the user: staff are invited through a route; permissions
for features that do not exist (refunds, job moderation, export) are left out
until those are built; login sessions are not built. Reference:
`docs/backend-guide/20-access-management-apis.md`.

- **Permissions, not roles, guard every console route.** 35 permissions in
  `app/core/staff_permissions.py`; all 57 `/admin` routes moved from
  `CONSOLE_ROLES` capabilities to `require_permission`. 17 new routes at
  `/admin/access` (staff, roles, permissions, impact preview, history, me).
- **Nine system roles** (permissions in code) and custom roles (rows);
  multiple roles per person, union of permissions. `PLATFORM_ADMIN` →
  `SUPER_ADMIN`; KYB/Integrity/Support keep their names and exactly their
  old access. Migration `0036_staff_access` moves every staff membership to
  `PLATFORM_STAFF` plus an assignment. **Verified on a database at 0021 with
  legacy staff**, a suspended one included: downgrade, seed, upgrade.
- **SUPER_ADMIN alone** manages roles, invites and manages staff, reads the
  audit log and flips the KYB switch. The last active one cannot be revoked or
  suspended: the service says 409, and two triggers hold it for every writer.
- **Scope**: organisation-scoped grants count only on the seven routes
  addressed by an organisation id, and grant nothing elsewhere (fail closed).
  Expiry is checked per request. Region scope and "assigned records only"
  are not built, because neither a region field nor queue assignment exists.
- **Step-up on HIGH/CRITICAL**: `X-Access-Reason`, an enrolled Cognito
  authenticator, and (CRITICAL) a sign-in within 15 minutes. Each use writes
  `staff_sensitive_access` with the reason, IP and user agent. Every
  access-management change is audited with before/after.
- **`/auth/me` keeps `role`** as the old name for the current portal, which
  still routes on it (`frontend/lib/auth/route-access.ts`); the new `staff`
  object is the real answer.
- **Not built:** Access Requests (two-person approval) and Login Sessions.
- **Before deploying:** (1) `terraform apply` for
  `cognito-idp:AdminUserGlobalSignOut` (`iam.tf`); (2) every staff member who
  uses a HIGH permission (support: contacts, CVs, recordings, leads) enrols
  an authenticator app; (3) the admin portal sends `X-Access-Reason` and
  handles `access_reason_required`, `mfa_required` and
  `reauthentication_required`. Without (2) and (3), those actions return 403
  in production.

## 2026-11-19 — Production and UAT

Asked for: the one AWS environment labelled production, and a UAT that is a
full mirror of it. Branch `infra/uat-environment`. `aws-deployment.md` §0.5.

- **Checked first: exactly one environment existed** (`bharatpath-*-dev`:
  one EC2, one RDS, two Cognito pools, seven buckets, two queues; nothing in
  other regions).
- **Production is relabelled, not renamed.** New variable `stage` drives the
  `Environment` and `Name` tags and `force_destroy` (now off for prod's
  buckets); `environment` stays `dev` as the physical suffix because Cognito
  pools, buckets and queues cannot be renamed. Applied: 0 added, 27
  changed, 0 destroyed; API 200 afterwards. The app's `ENVIRONMENT=dev` is
  untouched (the payments stub needs it).
- **UAT is the `uat` workspace** with `uat.tfvars` (gitignored) over the
  shared `deploy.auto.tfvars`. A validation on `environment` refuses a plan
  whose value does not match the workspace -- tested: `uat` without the
  var-file fails. Applied: 59 added, 0 changed, 0 destroyed. Elastic IP
  `13.235.1.169`, RDS `bharatpath-uat`, separate Cognito pools.
- **SES sender identity is account-wide**, so prod's state owns it and UAT
  references it (`manage_email_sender_identity = false`). The budget is
  account-wide too: prod's raised to $90, UAT creates none.
- **Cost doubles to ~$86/month.** $73.89 of Free-plan credit left on
  2026-11-19: upgrade to the Paid plan before mid-December or the account
  closes with production in it.
- **UAT is running production's commit `d171792`** at
  `https://bharatpath-uat.duckdns.org/api/v1` (DuckDNS name made by the user,
  Let's Encrypt certificate). `.env` from the `uat` workspace's
  `host_env_file`, model/speech keys copied from production, its own webhook
  secret; `init_rds.sh` (app role `bypassrls=false`); migrate wrote the
  catalogue, 9 config keys and 156 filter options. Health 200, 230 paths as
  production, `/auth/me` 401, worker ready, beat sending.
- The home IP had changed again; the SSH rule was updated and applied in both workspaces.
- **Still open:** no staff account on UAT yet.

---

## 2026-11-03 (later) — Website restyled to the student portal; government jobs bulletin

- `website/` now uses the student portal's look (purple `#5F4DB2`, ink
  `#0A1931`, cream grounds, tinted cards, pill buttons) and a modular
  listing-site layout: search hero, categories, featured roles, cities,
  per-role detail pages (`/jobs/<id>/`). Reviewed with impeccable's detector
  against the running site at 390/820/1024/1440/1920px.
- **Government jobs bulletin** at `/government-jobs/`, linked from the
  footer. `scripts/fetch-gov-jobs.mjs` runs before every build and reads
  `content/gov-sources.json`, which is **empty until the client sends the
  source links**. Keeps title, link and dates only; descriptions (which carry
  age limits) are dropped. Needs a scheduled rebuild to stay current.

---

## 2026-11-03 — Public website (`website/`), and one sign-in per audience

A separate Next.js static export at `website/` (branch `Rishabh/WebsiteWork`):
home, jobs with filters, students, employers, colleges, about, FAQ, contact,
privacy/terms drafts, and sign-in / sign-up pages per audience. Sitemap and
placeholders are in `website/README.md`.

- **No admin route on the website.** Only student/employer/college auth
  pages are generated. They hand over to the portal.
- **Portal `LoginForm` reads `?as=student|employer|college`**, preselects
  that account type and hides the selector (and with it the Admin tab).
  Bare `/login` is unchanged, so staff sign-in still works.
- **The listed jobs are examples**, labelled on the page: the API has no
  public jobs endpoint.
- App Store URL is empty until the iOS listing exists
  (`NEXT_PUBLIC_APP_STORE_URL`); the badge says "Coming soon".

---

## 2026-10-26 — Unlimited uploads, one scoring per 15 days

Asked for: a candidate may upload as many resumes as they like, but only
one may be scored every 15 days. Branch `feat/resume-scoring-interval`, no migration.
Guide 04 §9 and §9b.

- **The limit sits on the confirm, not on upload or on the score task.**
  `resume.version_confirmed` is the only event that reaches scoring, so
  `resume.service.confirm_version` refuses a second confirmation inside
  the interval with 409 `resume_scoring_cooldown` (`params.next_scoring_at`,
  `params.interval_days`). Nothing is latched, nothing emitted, and the last
  confirmed version stays the one scored. Uploads, pastes, edits and builder
  pushes are untouched.
- **Measured from the last `confirmed_at`**, not the last score: a score
  still computing (or retrying a failed extraction) has already been asked
  for. The first confirmation is always allowed. A retry of a confirmation
  already made still answers `already_confirmed` (that check runs first).
- **Per-candidate advisory lock** (`repository.lock_confirmations`), taken
  before anything is read, so two confirms of different versions cannot both
  pass, and a concurrent confirm of the same version still reads as a retry.
- **Config, not code:** `resume.scoring_interval`, `{"days": n}`, 0 (off)
  to 365, strict reader (`domain.scoring_interval_from_config`), seeded at
  15 by `seed_config.py`, so the next deploy writes the row. The 15 is the
  backend lead's number; change it by inserting version 2.
- **`GET /candidate/resume/scoring-window`**, not paywalled: `interval_days`,
  `last_confirmed_at`, `next_scoring_at`, `can_confirm_now`, so the app can
  show the date before the tap fails.
- Add-on re-scores (course, interview) are not confirmations and are not
  limited.
- Tests: `tests/unit/test_resume_scoring_interval.py`,
  `tests/integration/test_resume_scoring_interval.py`. Four existing tests
  confirmed twice for one candidate; they now call
  `age_resume_confirmations` (conftest) in between, which moves earlier
  confirmations a year back as the migrator.
- **For the app teams:** the review screen needs to read the window and
  handle the new 409. Not done here (backend only).

---

## 2026-10-22 — One search box (`q`) for every admin list

The user asked for one `q` instead of the separate `name`, `email` and
`phone` added the day before (deployed 2026-10-22 as `15a23af`). Branch
`feat/admin-single-q`.

- **`q` is tried against the name, the email and the phone at once**; a row
  matching any is in (`admin.repository._person_where` now ORs them, and so
  do the tenant and redemption searches). `name`, `email`, `phone` and
  KYB's `organisation` are gone from every route. The frontend already sent
  one `q` from its search box, so its box now also finds by contact.
- **Text is a phone only when it is shaped like one** (digits with spaces,
  `+`, `-`, `.` or brackets). `listing.phone_digits` returns None for
  anything else instead of refusing it: in one box, the digits of
  `ravi 2024` would match every number holding a 2024.
  `phone_search_invalid` no longer exists.
- **The contact rule is unchanged**: part of an email or phone only for
  `candidate_contact` roles. For the Integrity Reviewer, `q` still finds by
  part of a name (shown on the row) and by a whole address or number only.
- Audit metadata: `by_name` / `by_email` / `by_phone` became one `searched`
  beside `partial_contact`.
- `tests/invariants/test_admin_console.py` calls `list_candidates` with
  `query=None` instead of `name_contains=None, email=None`: the keyword
  changed, the assertion did not.

---

## 2026-10-22 — Resume sync: the builder says when it is behind; a file history

The frontend team reported two screens disagreeing: the builder
(`/student/profile/resume/edit`) showed one name and headline, the review
screen (`/student/profile/resume`) another. They also asked for "versioning"
of uploaded resumes. Branch `feat/resume-sync`, migration
`0021_resume_sync`. Guide 04 §2, §6, §6b and guide 18 §3b.

- **Cause: two stores, joined only at refill and push.** The draft
  (`resume_builder_drafts`) is filled in from the CV once, at first open,
  and after that nothing that happens to versions reaches it. The review
  screen reads versions. An unpushed draft (`pushed_is_current: false`) and
  a CV uploaded after the draft were both invisible from the other screen.
- **Decided: say so rather than sync silently.** `GET /draft` reports
  `out_of_date` (+ `newer_resume_version_id`, `newer_resume_at`) when a CV
  read from text is newer than `synced_at`. Moved by first save, refill,
  push and the new `POST /draft/keep`; never by autosave. Overwriting the
  draft would destroy the candidate's own edits. Writing builder edits into
  the upload's chain would replace the CV's prose with rendered fields and
  lower scores (CLAUDE.md, review-screen sections).
- **Only text-read versions count**, which is what a refill reads.
  Built versions are the draft itself. Form-built ones (profile completion)
  hold only the answers. Known false prompt, accepted: a completed-profile
  save that appends reviewed facts to an uploaded CV is a text EDIT, so it
  offers a refill that would pull those same facts.
- **`current` on `/versions`**: the newest confirmed version, the scoring
  rule's answer. The web app guessed with `confirmed && !superseded`, which
  holds for two versions once a builder push (a new chain) is confirmed.
- **`GET /candidate/resume/files`**: one row per document (uploads and
  builder PDFs, `origin`), with its newest version, `current`, and
  failed/blocked uploads listed with their parse state.
- **`resume_files.original_filename`**: optional `{"filename"}` body on
  `…/uploads/{id}/complete`, `file.filename` on `/intake`, the builder's
  `Name-Resume.pdf` on push. A label only (`domain.clean_filename`); NULL
  for older uploads. Added to the export as section `resume_files`.
- **Not built, deliberately:** "restore an older resume". It would be a new
  version and a re-score: a product decision. Today the candidate
  re-uploads.
- Frontend handoff (not done here, backend-only): send `filename` on
  complete; pick the shown version by `current`; banner on `out_of_date`
  with Refill / Keep; a history screen from `/files`.

---

## 2026-10-21 — Searching and sorting every admin list

Asked for in a backend session: "all admin APIs add filtering, sorting;
searching name, email, phone". Branch `feat/admin-list-search`. Guide 13
§0.6 has the table of every list's new parameters.

- **`app/core/listing.py`, a keyset that follows the sort.** A cursor now
  carries the sort, the order and the last row's value of every key; one
  from another sort or order is 422 `invalid_cursor`. Nullable keys sort
  last whichever the order (a NULL flag, then the value coalesced). One
  direction compiles to a row comparison an index serves; mixed directions
  expand to the OR form. The SQL is constants plus bound values.
- **Ten lists** take `sort` + `order`; the people lists take `name`, `email`
  and `phone` as separate parameters (the user's choice over one box), plus
  IST date ranges and a few filters each. `/courses` and the per-person
  drill-down sub-lists were left alone: short lists with nothing to page.
- **Part of an email or phone only for the roles that read whole contacts**
  (`admin.domain.partial_contact_search` = `candidate_contact`: admin and
  support). Anyone else matches the whole address or number. The Integrity
  Reviewer lists candidates masked, and a partial match would let them spell
  out a hidden address one character at a time. Decided with the user.
- **The candidate list's phone is now the account's, else the onboarding
  one** -- the same expression the leads already used. Sign-up is by email,
  so for most candidates `users.phone` is empty; searching only it would
  find almost nobody. `phone_masked` follows.
- **Audited lists record how they were searched, never what for**
  (`PersonSearch.audit()`: `by_name`, `by_email`, `by_phone`,
  `partial_contact`, plus `sort`/`order`).
- **Discount status is filterable**: `billing.repository.DISCOUNT_STATUS_SQL`
  is `domain.discount_status` in SQL, held equal by an integration test at
  three instants that move codes between statuses.
- **Migration `0020_admin_list_search`**: trigram GIN indexes on
  `users.email` and `candidate_profiles.full_name`, idempotent (also in the
  models, so the baseline builds them). `test_index_review.py` plans both,
  and `candidate_profiles` joined its `GROWING` set so the name index is
  really held. Phone search reads a `COALESCE` across two tables and no
  index serves it; it scans the candidates the other filters left.
- **Breaking for anyone holding an old cursor**: every list's cursor shape
  changed, so a cursor issued before this deploy is `invalid_cursor`. The
  console only keeps cursors while paging, so a reload is the whole cost.
- `GET /admin/candidates?q=` still works (deprecated alias of `name`); the
  frontend sends it.

---

## 2026-10-16 — Interview questions read aloud by the server

Until now the backend sent questions as text only, and anything spoken was
up to the device. Requested in a backend session the same day.

`GET /candidate/interview/sessions/{id}/questions/{index}/audio` returns a
presigned GET for the question spoken in the account's locale (guide 09
§10b). Sarvam `bulbul:v3`, voice `shubh`, MP3 (`interview/speech.py`,
`sarvam.SarvamSpeechProvider`); it reads all nine locales and processes in
India. Checked live: 25–60 KB per question, about a second.

- **Spoken on first request, then kept** in the interview-audio bucket at
  `interview-audio/{user}/{session}/questions/{index}`, so a question is paid
  for once however often it is played (six per bought session at most).
  Never at question-write time: that runs inside the transaction that can
  roll back, and a kept clip for a question that was never committed would
  later be served for a different question at the same index.
- **No row records the key.** A question row is insert-only, so its words
  never change and the key follows from it. `erasable_object_keys` rebuilds
  it in SQL for every MODEL question, spoken or not (S3 deletes a missing
  key without complaint), and an integration test holds the SQL equal to
  `domain.question_audio_key`. No migration and no new table.
- **The text stays the question.** No voice configured, or Sarvam failing,
  is 503 `interview_question_audio_unavailable` and stores nothing; the
  session is untouched. Only the words and the language go to Sarvam.
- Bank questions (sessions before 2026-09-29) are not spoken (409
  `interview_question_audio_not_offered`): the app translates them by key,
  and the stored English prompt would be the wrong language.
- `INTERVIEW_QUESTION_SPEECH_PROVIDER` is `none` by default, `sarvam` (needs
  `SARVAM_API_KEY`) or `stub` (half a second of WAV silence; refused in
  staging and prod). **The EC2 host needs `INTERVIEW_QUESTION_SPEECH_PROVIDER=sarvam`
  in its `.env` before candidates hear anything.** `storage.head_object` now
  also returns `content_type`.

---

## 2026-10-15 — Integrity signals say what was found and what to do next

Asked for by the frontend team (Rishabh): an admin opening a flag saw the
rule's name and a raw `evidence` dump, and nothing about what to do.

`GET /admin/integrity/signals/{id}` (and the resolve response) gained
`finding`, one sentence built from the stored evidence (*"Full-time roles
held at the same time: Infosys and TCS for 1 year 5 months."*), and
`next_steps`, the reviewer's checks per rule from
`integrity.domain.RULE_GUIDANCE`. **The last step of every list says what the
decision does**: Clear/Confirm on the six MEDIUM and LOW rules hide nobody,
and the reviewer needs to know that before deciding. The finding is computed
at read time and never stored (`Signal`'s evidence stays structured), and is
`null` rather than a 500 for evidence it cannot read -- a signal can be from
an older rule version. Detail only: it can name employers from the CV, like
the evidence it is built from. Guide 13 §2 now shows the real queue row
(upper-case `rule_id`s, `rule_title`, `hides_candidate`, the `candidate`
block); it showed `hidden_text` and none of those.

**Not built, by decision pending:** telling the candidate, or a "send back
to the candidate" outcome. Hiding is candidate-wide on purpose
(`discovery/repository.py`), so a clean re-upload must never clear a flag on
its own; a send-back would be a new signal state, reviewed again by a human,
on the KYB send-back pattern, and its candidate-facing words are the
client's.

---

## 2026-10-15 — Assistant 503s; resume builder starts from the read CV

Both reported by the frontend developer.

**The chat's occasional 503 was the model, not OpenAI being down.** The live
logs showed every 503 as two `assistant_plan_refused` / `reply was empty` in a
row. Reproduced against `gpt-5.4-mini`: "show more" and "next" returned
`MORE_RESULTS` with `reply: ""` every time -- the prompt said "do not list job
details, the cards show them", and the model took that as "say nothing", and
did so again on the retry. The prompt now says `reply` is never empty
(`PROMPT_VERSION` v2) and the refusal reason fed back says what to write.
18 sample messages × 2 runs after the change: all 36 accepted. The two
`no_output` answers in the same logs were each rescued by the retry.

**The builder's first draft ignored the CV.** It copied only the onboarding
answers (one job, one qualification), so a candidate who had uploaded a CV
saw most of it missing. `domain.prefill` now takes the newest text-read
version's `structured_resume` and fills its gaps from the answers; rules in
guide 18 §4 and CLAUDE.md. Still no model call: a CV read before 2026-10-06
has no structured view and gets the answers-only draft. **A draft already
saved is not refilled** -- the frontend's "Fill in from my profile" (reset)
rebuilds it.

---

## 2026-10-15 — Admin users and organisations are separate pages

`/admin/users` now shows only candidates, without a category tab strip.
`/admin/organisations` shows Employers and Institutions tabs with their existing
lists and account actions. Both pages have separate sidebar links and headings;
the dashboard's Active employers card opens the Organisation page. Legacy
`/admin/users?segment=employers|institutions` links redirect to the new page.

---

## 2026-10-15 — Dashboard throughput dates clarified

The intake/cleared chart now labels its x axis as calendar dates and shows the
full date plus intake and cleared counts when a day is hovered. Date formatting
uses the API's calendar day without shifting it for the viewer's time zone.
The heading and totals now describe the full 14-day period.

---

## 2026-10-15 — Oldest items show names and issue details only

Removed the avatar and short item ID from each dashboard oldest-item row. The
subject now shows the name and human-readable issue detail, and the row still
opens the selected review drawer.

---

## 2026-10-15 — Dashboard oldest items open their review drawers

Each "Oldest items waiting" row now links to its KYB, integrity, or dispute
page with the selected item in the URL. The destination opens its detail
drawer, including when that item is outside the queue's current page; closing
the drawer removes the selected item from the URL.

---

## 2026-10-15 — Admin dashboard oldest items display current response fields

The frontend now shows `candidate_name` on integrity rows in "Oldest items
waiting", falling back to the candidate ID when no name is available. It also
uses `organisation_logo_url` for KYB and dispute rows. The dashboard continues
to read these values from `GET /admin/dashboard`.

---

## 2026-10-15 — Admin dashboard: integrity items name the candidate

`GET /admin/dashboard` → `oldest_waiting` gained `candidate_name` on
INTEGRITY items: `candidate_profiles.full_name`, null until the person gives
one (asked for from the console, where a row read only as a uuid).

- **This reverses "ids, never a person's name"** from the dashboard's first
  version, on purpose. The integrity section is shown only to roles that can
  open the integrity queue, and that queue already shows them `full_name`, so
  nobody sees anything new. The load is still one audit row.
- **Still no contact** on any item, and KYB and dispute items name an
  organisation, never a person (`candidate_name` null). The dispute queue
  shows no raiser's name, so the dashboard does not either.
- Test `test_oldest_waiting_is_oldest_first_and_names_no_person` renamed
  `…_carries_no_contact` (same assertions); new
  `test_an_integrity_item_names_its_candidate_from_the_profile` checks each
  name against the profile row. Guide 13 §0 updated. **The console UI must
  render the field** -- frontend's change, not made here.

---

## 2026-10-14 — Resume builder, and the sales follow-up list

The lead's spec: after the onboarding questions and before payment, the
candidate chooses "upload a CV" or "generate one". Generating means picking
one of four templates, editing a draft filled in from their answers (form on
the left, preview on the right), then downloading it or using it as their
resume. No AI. Staff get a list of who downloaded but did not pay, and who
signed up but did not download, for sales to call. Backend only; the app
teams have `backend-guide/18`.

- **New module `resume_builder`**, 7 routes under `/candidate/resume-builder`
  (templates, draft get/save/reset, preview, download, push). None is
  paywalled. Table `resume_builder_drafts` (migration `0019`): one draft per
  candidate, the template, download counts, and the version it last became.
- **The draft is `StructuredResume`**, the document the review screens
  already draw, so the editor, the templates and an employer's view share one
  shape. `domain.prefill` copies the career profile field by field and never
  copies gender, salary, notice period or preferred locations. A "Personal
  details" block (date of birth, marital status, ...) is refused with 422.
- **Typst instead of LaTeX.** TeX Live is 0.5–2 GB on a host already
  running the API, worker and Redis, and escaping LaTeX is a
  security problem in its own right. Typst is one pip package, renders in
  about 50 ms, and its embedded New Computer Modern gives `classic` the
  LaTeX look. The draft reaches a template only as pre-formatted JSON
  strings, so nothing typed is compiled. Bundled Noto fonts (4.7 MB, OFL)
  cover Latin and seven Indian scripts. With system fonts off, renders are
  byte-identical everywhere. Pinned `typst>=0.13.2,<0.14`.
- **Push = an unconfirmed `BUILDER` resume version with the PDF as its
  file**, linked from the career profile. Scoring still waits for the paid
  confirm. The scored text comes from `domain.scoring_fields` through
  `render_structured_resume`, which gained summary, projects, certifications,
  languages and achievements, each printed only when present: manual-form
  text, and its extraction cache, is unchanged (pinned by a test). No name,
  contact, link, location or completion year is in the scored text.
- **Editing a built version on the review screen is now `409
  resume_version_built`.** An edit carries the file forward, so the PDF
  would stop matching. `save_details` skips its reviewed-facts revision for
  `BUILDER` for the same reason.
- **Kept on purpose:** completing the profile still auto-creates a MANUAL
  version. Both apps' current onboarding relies on it. Remove it once they
  ship the upload-or-generate step.
- **`GET /admin/leads` and `/admin/leads/summary`**, capability
  `sales_leads` = admin + support, held equal to `candidate_contact` by a
  test because the list shows **unmasked** phone and email. Stages are
  PAID > COLLEGE_SEAT > RESUME_DOWNLOADED > PROFILE_COMPLETE > SIGNED_UP,
  computed in SQL on read, with `admin.domain.lead_stage` as the Python
  mirror held equal by an integration test. Every page is audited.
  `contact_suppressed` flags people staff already stopped contacting.
- Erasure: the draft is ERASE, `erase_candidate` replaced again (0019), a
  pushed PDF goes with its `resume_files` row, and the draft is in the export.
- Checks: 63 new tests. Full suite green (integration and invariants 1561,
  unit 1828). Ruff, mypy, lint-imports (12 contracts, one new), the age and
  vocabulary scans and `gen_modules --check` all pass. 0019 round-trips on
  the local database, and a fresh baseline build in a scratch database
  reaches 0019 cleanly.
- **Open:** the four designs are placeholders (`TEMPLATES_VERSION`). Sales
  calling people who did not buy was confirmed by the client through the
  lead. Whether the sign-up terms cover it under DPDP/TRAI is theirs to
  confirm. Deploying needs `pip install` on the host (the image picks up
  `typst` from pyproject) and `alembic upgrade head`.

---

## 2026-10-13 — Career profile: 409 on every save after completing it

Reported from the web profile: changing a student's city answered `409
resume_version_superseded`, every time, after fresh reloads.

- **Cause.** A completed save writes the reviewed facts as a new version of
  the CV (A -> B) and links B. The web form sends
  `selectedVersionId ?? resumeVersionId ?? saved.resume_version_id` --
  the id it was handed first -- so it kept sending A, and
  `get_version_for_profile(current_only=True)` refused A for having a
  successor. A correction on the review screen did the same to the stored id.
- **Fix.** `resume.service.latest_version_for_profile` follows the
  candidate's own chain (it cannot fork) to its newest version; save and
  prefill use it. Another candidate's version is still 404. `current_only`
  had no other caller and is gone.
- **And** a completed save whose CV text would not change (city,
  preferences, salary, gender) writes no new version: each city edit used
  to mint an identical unconfirmed version.
- `tests/integration/test_career_profile_versions.py` reproduces the 409
  (checked against the old code) and holds both behaviours.
- Worth telling the web team: the form should prefer the id the server
  returned (`saved.resume_version_id`) over the one it was given.

---

## 2026-10-13 — Backend guide audited against the route table

Every one of the 247 operations a local build serves was checked against
`docs/backend-guide`. **33 had no documented contract anywhere in the
guide**, and the checklist claimed 209 operations (with older tallies of 160
and 208 still in it) when the app served 247.

- **New sections, written from the code:** `POST /auth/resume-preview` (03);
  `POST /candidate/resume/intake`, the CV `/preview` and `/document`, and
  `GET /candidate/score/scale` (04 §3b, §7b, §10b); the career profile
  (`/candidate/profile/form`, `/details`, `/prefill`) and the employer filter
  panel (05 §10b, §8b); the shortlist, both sides (06 §9); the course
  builder's read and edit routes (08 §7); the streak calendar (12 §4b);
  `/admin/accounts/forms` and `/admin/search-filters` (13 §7, §3b); push
  device registration (14 §6).
- **Shorthand paths spelled out** (`/{...}/subscription`, `…/onboarding`,
  "the same four routes", `GET .../sessions/{id}`), so every route is named
  in full somewhere a reader can search for it.
- **The checklist is generated.** `backend/scripts/check_api_guide.py`
  rewrites its tables from the app's own route table, links each route to
  the document describing it, and exits 1 on a route no document describes.
  **Not in CI** -- run it after adding a route.
- **Found, not fixed:** `POST /candidate/profile/prefill/{id}` lets a model
  failure escape as a 500, where `/auth/resume-preview` answers 503
  `resume_prefill_unavailable`. Documented as it behaves.

---

## 2026-10-13 — Job-search assistant (candidate chat)

Request from the lead: a Naukri-style chatbot that finds jobs and can apply.
Backend only; app-team contract in `backend-guide/17`. New module
`assistant`, one endpoint, `POST /candidate/assistant/messages`.

- **Design: the model plans, code acts.** One OpenAI call per message
  (`openai_planner.py`, low reasoning effort, strict JSON schema) returns
  one of eight actions (search, more, match my profile, similar to applied,
  show job, apply, my applications, reply) and the words to say. The server
  runs the action through `jobs`, `candidate` and `applications` services
  with their own RLS bindings and rules.
- **Applying is a proposal, never an act.** The reply carries `apply`; the
  candidate's Confirm calls the existing `POST /candidate/applications`.
  Offered only when the job is ELIGIBLE. A prompt injection in a job
  description can at most show a button.
- **The model never sees the score or a threshold**, only `open_to_you`
  (the board's eligibility, renamed, no number). It is told never to explain
  why a job is closed to someone (R11), and never to filter by age, gender
  and the like (invariant 5). Links and emails are stripped from its replies.
  New import-linter contract `assistant-never-imports-scoring`.
- **Stateless by decision.** The client carries `history` and an opaque
  `state`. Storing chat transcripts would be a new personal-data table
  (retention, erasure cascade, RLS) and is left as a client decision.
- `jobs`: `search_pool` / `search_ranked` (recommendation ranking plus the
  board's filters, hard; applied jobs left out; offset-paged) and
  `board_jobs` (several `BoardJobDetail` in one go). `recommend` now shares
  `_ranked` / `_recommended` with them; its behaviour is unchanged.
  `identity.service.locale_of` added.
- Settings `ASSISTANT_PROVIDER` (`openai` default | `stub`, refused in
  staging/prod) and `ASSISTANT_MODEL_ID`. The deploy needs nothing new: the
  OpenAI key is already required. CI, `.test-env.sh`, conftest and
  `.env.local-demo` use the stub. Rate limit `assistant.message`, 120/h per
  user.
- **No migration.** No table was added.
- Tests: `tests/unit/test_assistant_domain.py`,
  `tests/integration/test_assistant.py`; module count in `test_app_wiring`
  is now 23.
- **Not done:** the chat screen itself (mobile team). No real-model run yet:
  only the stub and a mocked transport were exercised. Try a few Hindi and
  Hinglish conversations on dev before the client sees it.

---

## 2026-10-12 — Push notifications (PR #68), made mergeable

PR #68 (mobile app) added phone push: `push_devices`, `push_deliveries`,
`POST`/`DELETE /notifications/devices`, `notifications/push.py` (Expo), and
beat entry `push-pending` every 30s. CI was red on two counts; the backend
review fixed both and four things CI could not see.

- **Red tests:** the two tables were never in the baseline's
  `_create_from_metadata`, so `test_schema_guards` failed twice. **Red
  lint:** one file unformatted, three mypy errors in the push code.
- **The migration collided with main.** It was `0014_push_devices`, beside
  main's `0014_complimentary_discounts`: two heads. Now
  `0018_push_devices`, after 0017, and written the house way: tables only
  when missing, and `erase_candidate` replaced whole from 0015's
  `erase_with_photos()` with an anchor that raises if absent. It patched
  the live function by string replace, which did nothing if the line had
  moved, and the next whole replacement would have dropped it.
- **The baseline's `erase_candidate` edit is gone.** 0005 replaces that
  function with its own copy, so the edit reached no database.
- **Every notification dispatch ran the whole push sweep inline**: up to
  100 sequential Expo calls inside `notifications.dispatch`, racing beat's
  sweep. Removed; beat alone sends.
- **An unreachable Expo now stops the sweep** (`RETRY`) rather than
  waiting out a 10s timeout on each of 100 rows. The row stays PENDING
  until its third attempt.
- **Receipts are asked for only within a day of sending.** Expo keeps
  them about that long; an unanswered ticket used to be asked about
  forever, and the oldest hundred would have starved the rest.

Not changed, worth knowing: the Expo call runs inside the transaction that
holds the delivery's row lock (`skip_locked`), so a crash after the send
can repeat one push. The push body never carries message text.

---

## 2026-10-10 — Logos wherever an organisation is named; photos stay narrow

Client request via the lead: "return the profile photo/logo wherever we send
a student, employer or college". Backend only. App-team contract:
`backend-guide/16` §4.

- **Logos: everywhere an employer or college is named.** Candidate side:
  applications (list, detail, apply, withdraw, hire answers), messages,
  shortlist invitations, who viewed my profile, college links and
  invitations. College side: where a visible student applied and was
  hired. The organisation's own `/employer/organisation` and
  `/college/organisation`, and `/auth/me` (`organisation_logo_url`).
  Console: tenants, both organisation drill-downs, KYB queue, redemptions,
  dashboard oldest items, a candidate's college links and applications.
- **Photos: decided by the lead, 2026-10-10 -- the 2026-10-09 rule stands.**
  Own photo on `/auth/me` and `/candidate/profile`; staff get it on the
  candidate list, drill-down and integrity queue. **No employer- or
  college-facing response carries one** (masked cards, reveal, applicants,
  shortlist, college roster and student pages). Team lists carry none
  either.
- **The reach test had a hole, now closed.** It walked only modules in
  `FACING_OTHERS` and only models defined there, so `RevealedCandidate`
  (in `candidate`) and anything nested from `resume` were never checked; a
  photo on the reveal would have passed. It now walks nested models from
  any module, names `RevealedCandidate`, covers `photo_urls`, and holds
  `own_photo_url` to taking no id. Checked by adding a photo field to
  `SharedResumeView`: two tests failed, as they should.
- **Migration `0017_college_reads_employer_logo`:** `college_student_hires`
  and `college_student_applications` recreated with an `employer_tenant_id`
  column, each with its own consent CTE copied verbatim. Both now
  EXECUTE-to-app-role only (the baseline had left hires at the PUBLIC
  default). Up, down, up tested locally. The deploy's migrate step
  (`docker-compose.prod.yml`) applies it; until it has, the new code's
  college student pages would 500, so ship code and migration together.
- `test_profile_views.VIEW_FIELDS` widened by `employer_logo_url`, on
  purpose (it is the organisation's face, not who looked).
- **Web uploads of photos and logos failed with a "CORS error"** (front-end
  report). S3, not the API: the `profile_images` bucket had no CORS
  configuration, so the browser's preflight got 403. `course_media` (lesson
  uploads from the console) had the same gap. Both added to
  `aws_s3_bucket_cors_configuration.uploads` in `s3.tf`; plan was 2 to add,
  0 change, 0 destroy; **applied 2026-10-10**. Preflight from the Vercel
  origin now 200. Rule: every `presign_put` bucket belongs in that set.

---

## 2026-10-10 — KYB: send back, correct, resubmit; notifications both ways

Client request via the lead (answers-log 14.1). **Employers only**; colleges
have no review step and keep none. Branch `feat/kyb-review-flow`. Backend
only. App-team contract: `backend-guide/07` §7 and `13` §1.

- **Two decisions with a remark.** *Send back* (`MORE_INFO_REQUIRED`) reopens
  the same submission: the owner edits answers, re-uploads documents and
  submits again. *Reject* is final; the next save starts a new submission
  filled in with the old answers and documents (`previous_submission_id`).
- **Flags:** a decision may name form fields and document types to correct
  (`review_flags`, with optional notes); unknown or duplicate fields, or
  flags on an approval, are 422.
- **History:** every decision is a `kyb_reviews` row (tenant RLS,
  append-only) with the answers and document ids it was made on, so a
  resubmission carries `changed_since_last_review`. The queue row says
  `review_count` (resubmitted when above zero) and `after_rejection`.
- **Reviewers can open the files:** each document now has a presigned `url`.
  Until now the console had no way to see an uploaded document.
- **Notifications:** `kyb.submitted` → admins and KYB reviewers, **in-app
  only** (new audience `KYB_REVIEWERS`); a send-back and a rejection → the
  owners, email and in-app, **with the reviewer's reason** (new variable
  `reason`, read at dispatch). A rejection previously told nobody, and
  `test_a_glance_is_not_news` said so; that line now covers `UNDER_REVIEW`.
  New strings in the six priority bundles, still flagged for a
  native-speaker pass.
- **Migration `0016_kyb_review_flow`:** two `kyb_submissions` columns and the
  `kyb_reviews` table with its policy. Up, down and up again tested locally.
- **Unchanged:** with the KYB switch on automatic, a submission is approved
  at once and none of this applies.
- **Frontend handoff:** a *Send back* button beside Approve/Reject; per-field
  and per-document flags in the decision; the "changed since last review"
  highlight and a "Resubmitted" badge from `review_count`; the eye icon from
  `documents[].url`. On the employer side: show `decision_reason` and
  highlight `review_flags`, and after a rejection a "Start again" action that
  calls `PUT /employer/kyb/answers` with `{}`.
- Tests: `tests/unit/test_kyb_review_rules.py`,
  `tests/integration/test_kyb_review_flow.py`, and new cases in
  `test_notifications_domain.py`.

---

## 2026-10-10 — PR #69 deployed: bucket, env and migrations 0014–0015

PR #69 (KYB switch, 100% codes, profile images) merged with every CI check
green, and shipped to the EC2 host as `8b7b770`.

- **Bucket created** by `terraform apply` in 335345888157:
  `bharatpath-profile-images-dev-335345888157`, ap-south-1, public access
  fully blocked, encrypted, versioned. The plan was 4 to add, 2 to change
  (the two app IAM policies, to cover the new bucket), 0 to destroy.
- **Host `.env`:** `S3_BUCKET_PROFILE_IMAGES` appended to
  `/opt/bharatpath/.env` (still 600). The file was not regenerated, because
  that would drop its hand-filled secrets. The previous file is kept on the
  host as `.env.bak-20261010`.
- **Migrations** ran on `up` through the `migrate` service: 0013 → 0014 →
  0015, no errors. The host was on `c04d02f` (PR #63), which `main`
  already contained.
- **Checked live:** `/health` 200; every new route is in `openapi.json` and
  answers 401 without a token. **Not yet checked:** a real photo or logo
  upload on the live site, which needs a signed-in account; do one round
  trip (upload → PUT → confirm → GET) when the apps wire it up.

---

## 2026-10-09 — profile photos for everyone, logos for employers and colleges

Asked for by the backend lead. Same branch as the KYB switch and 100%
codes (`feat/kyb-toggle-and-full-discount`). Backend only. The contract for
the app teams is `backend-guide/16`.

- **New module `profile_images`**, two tables (migration
  `0015_profile_images`): `user_photos`, one per person (student, employer
  or college member, staff), and `organisation_logos`, one per employer or
  college. Upload is ticket → PUT → confirm, like KYB documents and lessons.
- **Decided with the lead:** both kinds (person photo *and* organisation
  logo); **a student's photo is seen by the student and staff only**, never
  by an employer or a college, on any surface. An invariant test holds it.
  Logos are shown to candidates beside jobs (`employer_logo_url` on the
  board, job detail and both recommended lists).
- **Every stored image is re-encoded by the server** (Pillow, already a
  dependency): rotation applied, ≤512px, JPEG or PNG-with-alpha, no
  metadata (so no GPS), and anything that does not decode is refused. The
  raw upload is always deleted; a replaced image's object is deleted.
- **Privacy:** `user_photos` is ERASE, its object collected before the
  cascade; `erase_candidate` replaced again in 0015; the export has a
  `photo` section (metadata, not the image). `organisation_logos` is
  NOT_PERSONAL and RLS-exempt (with its reason in the baseline).
- **Admin:** `photo_url` on `/admin/candidates/{id}/onboarding`, inside the
  page's existing audited reveal.
- **New bucket** `profile_images`: `app/settings.py`, `infra/terraform/s3.tf`
  and `outputs.tf`, `scripts/init_localstack.sh`. Applied and deployed
  2026-10-10 (entry above).
- **Not done (handoff, frontend/mobile):** the upload flow and showing the
  images; the apps still draw initials. College logos are not yet shown to
  students anywhere (`/candidate/colleges` could carry them); employer and
  college drill-downs in the console do not show logos.
- Tests: `tests/unit/test_profile_image_rules.py`,
  `tests/integration/test_profile_images.py`,
  `tests/invariants/test_profile_photo_reach.py`.

---

## 2026-10-09 — KYB switch in the console, and 100% discount codes

Two client decisions, relayed by the backend lead (answers-log Round 13).
Branch `feat/kyb-toggle-and-full-discount`. Backend only.

- **KYB manual/automatic from the console.** `GET`/`PUT
  /admin/settings/kyb-approval` (`{review_required}`). The admin settings
  page in `frontend/` already called the `PUT` and got a 404; it now
  works. Flipping is PLATFORM_ADMIN only (new capability `kyb_policy`);
  reviewers can read it. Each flip appends a `kyb.require_approval`
  version under an advisory lock and writes a `kyb_approval_mode_changed`
  audit row. A flip never approves a submission already waiting.
- **100% discount codes.** `MAX_PERCENT_OFF` is 100, and a fixed amount may
  make the price exactly zero (between 1 and 99 paise is still refused).
  A zero checkout has no gateway and no callback, so
  `billing.service._settle_complimentary` inserts it PENDING with provider
  `complimentary` and settles it at once through `_settle`, now shared
  with the verified-callback path. The checkout response is already
  `SUCCEEDED` with `redirect_url: null`. It works with
  `PAYMENTS_PROVIDER=none`.
- **Migration `0014_complimentary_discounts`:** percent bound 1–100, a
  redemption may be for 0, and `ck_payments_complimentary` (a zero payment
  is always `complimentary` and carries a code; added `NOT VALID` on
  existing databases, valid on fresh ones). Tested upgrade, downgrade and a
  fresh build.
- **Handoff to the frontend team, not done here:** the discount form still
  caps a percentage at 99 (`create-code-drawer.tsx`), and the KYB settings
  hook only ever sends "auto" (`setKybMode` returns early for "manual").
  Apps should treat a checkout with `status: SUCCEEDED` and no
  `redirect_url` as done (backend-guide/08).
- Tests: `test_discount_domain.py`, `test_discount_codes.py` (free
  checkout, no-gateway, usage limit, the CHECK), and three in
  `test_admin_console.py` for the switch.

---

## 2026-10-09 — recommended jobs on the candidate home screen

Asked for by the user, after Naukri's home page: two sections, **jobs like
the ones you applied for** and **jobs that fit your profile**. Backend only.
The app teams get the contract in `backend-guide/05` §7.

- `GET /candidate/recommended-jobs/similar-to-applied`: matched on the
  skills, title words and places of the last 20 applications, ignoring
  withdrawn ones.
- `GET /candidate/recommended-jobs/matching-profile`: matched on the career
  profile's key skills, desired role, current title, role category,
  preferred locations, city and experience.
- Both are paywalled like the board. Both show only board jobs (published,
  PUBLIC) and never one already applied to. Both carry `eligibility` and
  `matched_skills`, and no threshold or relevance number. `has_basis: false`
  tells the app to prompt rather than show an empty list.
- **Deliberately not used:** gender and salary from the profile (salary's
  unit is not fixed by the form), and the job's threshold in the ordering.
- **Weights are ours** (skill 3, title word 4, place 2, experience fit 1, in
  `jobs/domain.py`). No client decision behind them. Tune them by changing
  that file; no schema or migration is involved.
- Tests: `tests/unit/test_job_recommendations.py`,
  `tests/integration/test_job_recommendations.py`.

---

## 2026-10-09 — backend review: comments, dead code, stale claims

Asked for by the manager: make the backend read as production code. Branch
`chore/backend-production-review`. **No behaviour change**; the suite and
every CI check pass on a freshly rebuilt database.

- **Comments say why, not when.** About 330 "Day N", "Week N gate", "Round
  7.x" and closed-blocker references across `app/`, `scripts/`, `tests/` and
  `.importlinter` were rewritten into the rule and its reason. Client
  decisions keep their date where the date is the reason; open blocker ids
  stay. Migration SQL was left alone: it is the record of what ran.
- **About twenty comments were false, not merely dated**, and were
  corrected: five periodic tasks claiming EventBridge and "not provisioned"
  (all on beat); the masked card "cannot hold a name" (it carries
  `full_name`); the employer subscription gate "lands on Day 15" (it is on
  every employer route); hidden text "never populated"; interview question
  sets presented as what candidates are asked; the course described as
  seeded and assessment-based; employer types "validated against
  `config_values`" (they are checked against `employer/reference.py`);
  "deployments use SQS" (Redis, E44).
- **Dead code removed.** Nine placeholder files from the module scaffold,
  an empty `integrity/router.py`, an empty `tests/contract/` package, the
  unused `ASSESSMENT_*` constants, and `app/core/idempotency.py` with its
  two error classes -- no route ever used it. The six operations it claimed
  are idempotent through their own state (commit `e945198` lists how).
  `gen_modules.py --check` now checks registration, not that eight files
  exist in every module.
- **`backend/README.md` rewritten**: port 8099, `dev_all.sh` and beat,
  incremental migrations, RFC 9457 and the second error shape, and an
  invariant table naming the proving test. `CLAUDE.md` corrected where it
  had gone stale (E4, E6, E15, E32 closed; `allocate_seats` routed).

**Left for a decision:** the `idempotency_keys` table is unused and kept
(documented on its model); dropping it is a migration on every shared
database. The `celery_broker_url` default is still `sqs://`, which fails
loudly at worker boot if the variable is ever missing.

---

## 2026-10-07 — business MFA is optional, off by default (closes E37)

The client asked for business users (employers, colleges, staff) to turn
authenticator-app MFA on or off themselves, off by default.

- **Terraform only.** Business pool `mfa_configuration` `"ON"` → `"OPTIONAL"`,
  software token still enabled (it is the only factor -- no SMS). Under `ON`
  a user cannot turn it off; with `OFF` they cannot turn it on. The API
  never checked MFA, so no code changed -- docstrings and docs that said
  "mandatory" were corrected.
- **Not yet applied.** `terraform plan -out` must show an **in-place update**
  of `aws_cognito_user_pool.business`; a replace would delete every business
  user.
- Users enrolled while it was mandatory keep MFA until they turn it off. A
  lost device is a staff reset (`admin-set-user-mfa-preference`); there is no
  console route.
- Frontend: sign-in already handles both cases. The settings toggle is new
  and calls Cognito directly -- `docs/signup-and-accounts.md` → _MFA for
  business accounts_.

---

## 2026-10-07 — two seeded test accounts renamed on the deployed stack

The client-facing demo showed a developer's name in two sign-in emails, so the
seeded employer and institute accounts were moved to neutral addresses
(requested by Rishabh). Done on the deployed stack (account `335345888157`),
not locally:

- `vanshadiyora@gmail.com` → `testingemployer@gmail.com`
- `diyoravansh@gmail.com` → `testinginstitute@gmail.com`

**Both stores had to change.** Sign-in matches the Cognito email, while our
`users.email` is what the app shows; the rows join on `cognito_sub`, so
`users.id` and all seeded data were untouched. Cognito: business pool
`ap-south-1_YlPonHUV6`, `admin-update-user-attributes` with
`email_verified=true`, run by hand in CloudShell (the host's instance role has
no `AdminUpdateUserAttributes`, deliberately). Database: one transaction as the
migrator, one row each.

**These two addresses are not real mailboxes.** An email code sent to them goes
nowhere; any flow that needs one cannot be completed by the client. Passwords
are unchanged and are not recorded here.

---

## 2026-10-06 — company settings save to the server (PR #56)

From the backend review of PR #56. The new company tab saved trade name,
website, about, headcount **and PAN/GSTIN/CIN/TAN** to `localStorage` under
keys shared by every account on the browser, sent only `industry` to the API
(errors swallowed, "saved" shown regardless), "locked" identifiers in the
browser only, and drew all three KYB undertakings as accepted whatever was
stored.

- **Backend:** `employers` gains `trade_name`, `employee_count_band`,
  `website` (https only, like a job's external URL) and `about` (1,000
  chars); `PATCH /employer/organisation` edits them, blank or null clears.
  Migration `0013_employer_profile` (idempotent, after `0012_job_details`, so
  **PR #54 merges first**). `EMPLOYEE_COUNT_BANDS` moved to
  `app.core.reference`.
- **Frontend:** the four fields load from the organisation (from the KYB
  answers until the profile is first saved) and save through the PATCH,
  changed fields only; a failure is shown and nothing claims success.
  Statutory details are read-only from KYB with a link back to verification
  while it is still editable. The undertakings show what was ticked. The
  correspondence address is dropped (decision: nowhere to keep it). The old
  `localStorage` keys are removed on load.
- `resume-showcase.tsx` read the clock during render (a lint error the PR
  added); it now reads it once at mount.

---

## 2026-10-06 — review fixes on the job posting (PR #54)

From the backend review of PR #54. Decisions by the backend lead.

- **The external apply route is withheld from anyone `apply` would refuse.**
  The student page drew "Apply on company site" with no eligibility check
  and the API sent `external_url` to every candidate, so an EXTERNAL job with
  `min_score` took anyone and a HIGH integrity signal stopped nothing. Now
  `for_candidate(..., may_apply=)` drops the link and the email unless the
  candidate is ELIGIBLE and visible; `BoardJobDetail.can_apply_externally`
  tells the client. The method/URL validator moved to the employer's
  `Application` so the candidate's copy may hold EXTERNAL without its link.
- **Screening questions may not ask about age or gender** -- English,
  romanised Hindi and Devanagari, question and options. Deliberately narrow
  ("man-hours" and "stage" pass) so it refuses the person, never the work.
- **Salary "not disclosed" stays display-only** (option a). The range is still
  sent, as PRD 5.2 requires; the composer now says so. Hiding it from the API
  is the client's call and would make the salary fields nullable for mobile.
- **"Invite only" relabelled "Unlisted (link or invitation)"**: nothing
  enforces an invitation. Referrals, applicant access and scheduled
  publication are hidden from the composer and the job view; their stored
  values round-trip untouched.

## 2026-10-06 — the frontend builds again (7 type errors)

`cd frontend && npm run build` failed on the branch `Rishabh/CreateJobUpdate`.
`tsc --noEmit` named exactly seven errors, both from commits that touched one
side of a shared component and not the other.

- **`store/shortlist/shortlist.api.ts`** typed `EmployerInvitation.candidate`
  as `{ full_name, city, band }` while the invitation drawer read
  `state_code`, `experience_years` and `skills` too. The block is the
  backend's `ApplicantCard`, which returns all of those plus `badges`, so the
  type was stale rather than the UI wrong. It now mirrors `ApplicantCard`
  exactly (`ShortlistedCandidate`, reusing `CandidateBand`/`CandidateBadge`).
  **No contact and no score** — widening it to `ApplicantProfile` would put a
  reveal's fields on a list row.
- **`ParsingStep` gained a required `onCancel`** (commit `9f6a4c1`, "Update the
  student flow") with the button *Cancel and return to previous resume*.
  `resume-details.tsx` was wired; the sign-up flow was not, so its call site
  failed. The prop is now optional and the button renders only when a caller
  passes one: sign-up has no previous resume, so the label would be a lie
  there.
- Both `tsc --noEmit` and `npm run build` exit 0 afterwards. The four
  remaining `npm run lint` errors are pre-existing, in files not touched.

---

## 2026-10-06 — the resume prefill no longer fails on one bad field

`POST /auth/resume-preview` answered 503 `resume_prefill_unavailable` for some
CVs while OpenAI answered 200 each time, and the same file usually worked on
retry. Reproduced on the host, one run in eight: the model wrote the city as
"Bengaluru, Karnataka", `normalise_city` refuses the comma, and that one
`ValidationError` discarded the whole draft. The strict schema cannot carry
`CareerDetails`' rules (lengths, phone and date formats, the city's
characters, the cross-field checks), so any of them could do the same.
`/candidate/profile/prefill` did not catch it at all and answered 500.

- **`candidate.extraction.draft_from`** validates the model's answer and
  leaves each refused field blank (one bad list item, not the list), for the
  person to fill. A cross-field error names no field; the first of
  `_CROSS_FIELD` whose removal clears it is dropped. The rules are unchanged:
  nothing they refuse is kept, so a city still never carries a PIN or digits.
- The prompt now asks for the city name alone.
- Logs `career_prefill_fields_dropped` (field names only) and, on the 503 that
  remains (OpenAI unreachable or a truncated answer),
  `resume_prefill_unavailable` with the reason. Neither logs a value.
- Tests: `tests/unit/test_career_prefill_draft.py`.

---

## 2026-10-06 — the structured CV on the employer, admin and college views

Asked for by the portal team. Earlier the same day the structured document
was kept to the candidate's own screens; it now also rides on every surface
that already shows the whole CV, and nowhere else.

- **Where:** `SharedResumeView` (the reveal, `GET /employer/discovery/
  candidates/{id}`, and the opened application, `GET /employer/applications/
  {id}`), the admin `ResumeVersionView` (`GET /admin/candidates/{id}/resume`)
  and `GET /college/students/{id}/resume`. Each gains `structured_resume` and
  `structured_status`, filled by `structuring.structured_view`. Additive.
- **Why it is safe there:** each of these already returns `raw_text` and the
  original file, so the structured document holds nothing new -- the same
  contacts, in fields. The confirm gate is unchanged (employer and college
  read confirmed versions only; admin `latest` already showed drafts).
- **Not on `GET /college/students`.** That is a list under one
  `college_students_listed` audit row; the CV is its own endpoint, its own
  audit row and its own consent-version check. The portal reads `/resume`.
- **No back-fill** (decided by the backend owner): versions from before today
  read `UNAVAILABLE` and the apps draw `sections`/`text`. A back-fill would
  need its own table, since a version is immutable.
- **`resume.service.shared_fields`** now builds `fields` for all three
  surfaces. Admin and college used `dict(parsed)`, which sent a form-built
  CV's `extractor` provenance block; it is stripped, as `shared_resume`
  already did.
- Tests: `test_resume_structured_view.py` (shared, admin, `shared_fields`),
  `test_college_student_details.py` (READY and UNAVAILABLE on `/resume`).

---

## 2026-10-06 — the full job posting, and one job page for every portal

Branch `Rishabh/CreateJobUpdate`. The client asked for a Naukri-style job page
and a twelve-section job composer.

- **`jobs.details`** (migration `0012_job_details`, JSONB, `{}` default),
  validated by `jobs/details.py` `JobDetails`: basics, extra locations,
  experience max and salary period/type/disclosure, responsibilities and
  qualifications, preferred skills and tools, education, languages and notice
  period, application method, screening questions, hiring process, visibility.
  Strict shape, optional presence -- an old client sending no `details` still
  works. The composer decides what is required.
- **Refused, deliberately: minimum/maximum age and gender.** Invariant 5 and
  the discrimination rule (`blockers.md` C3). `extra="forbid"` makes either a
  422; `test_a_job_cannot_ask_for_age_or_gender` holds it. The composer says so
  in section 7.
- **Candidates read `CandidateJobDetails`**: no hiring manager, no screening
  questions or knockout answers, no internal settings (featured only).
- **Enforced**: visibility -- only PUBLIC jobs are listed on the board;
  PRIVATE/INVITE_ONLY are published but unlisted (open by link). External
  application URLs must be https.
- **Recorded, not yet acted on**: screening questions are not asked at apply
  (the apply request is held to `job_id` alone by a test); cover letter and
  portfolio are shown, not collected; `featured` is a badge, not a ranking;
  referrals and applicant access change no permission; `publish_on` is a
  planned date, publishing stays manual. Salary "not disclosed" hides the
  range on screen (`salary_disclosed` on board rows) but the range is still
  mandatory and still in the API (PRD 5.2).
- **Frontend**: `features/jobs/` holds the shared types and
  `JobDescriptionView` (tone `student` / `employer`), used by the student job
  page, the new employer page `/employer/jobs/[id]` and the composer preview.
  Colleges have no job surface to put it on. The mobile app is unchanged.

---

## 2026-10-06 — the CV as structured JSON, for review and preview

Backend only, asked for by the backend owner: give the apps the CV as fields
(contacts and profile links, each job, each qualification, projects,
certifications, languages, the rest) rather than the parser's text.

- **`resume/structuring.py`**: one OpenAI call per created version, schema
  `StructuredResume` (facts only -- no rating, nothing on age, gender, marital
  status or family; the prompt forbids them and `_without_personal_details`
  drops what slips into the catch-all sections). Links become full https URLs.
- **Written beside `raw_text` at creation**, under `parsed.structured_resume`
  with status, model id, prompt and schema versions -- in the parse task,
  `/intake`, paste and text/section edits. A version is immutable, so it is
  never added later. Form-built versions are mapped on read, with no model.
- **Never scored.** `raw_text` is still Layer 1's input (`sections.py` says
  why) and no scoring code reads the new key. Employer, college and admin
  views show `fields` only for text-less versions, so they never see it.
- **Best effort.** No key, switched off (`RESUME_STRUCTURING_ENABLED`) or a
  failed call stores `UNAVAILABLE`/`FAILED` and the version is still created;
  the sections view remains. CI has no key, so CI never calls it.
- **Responses:** `GET /resume/versions/{id}` gains `structured_resume` and
  `structured_status` (the stored copy is left out of its `parsed` echo);
  `GET /resume/versions/{id}/preview` gains the same two keys. Additive:
  `parsed.raw_text` and `sections` are unchanged for the apps until they switch.
- **Cost and latency:** the model call sits inside `/intake`, paste and edit
  requests (seconds), and in the parse task. Versions made before today read
  `UNAVAILABLE` and are not back-filled.
- Tests: `tests/unit/test_resume_structuring.py`,
  `tests/integration/test_resume_structured_view.py`.

---

## 2026-10-06 — filters on the employer's jobs and applications lists

Asked for by the portal team; the filter set is ours (no UI spec existed).
All filters AND together; dates are IST days, both ends inclusive, through
`app.core.pagination.ist_day_range` (422 `invalid_date_range` when inverted).

- **`GET /employer/jobs`**: `status` now repeatable, plus `work_mode`, `skill`
  (whole, any case -- the board's `_has_skill`), `created_from`/`created_to`.
- **`GET /employer/applications`**: `stage` now repeatable, plus `status`
  (ACTIVE/CLOSED, `STATUS_STAGES`), `q` (applicant's profile name),
  `applied_from`/`applied_to`, `order=oldest|newest` (default unchanged).
- **The name search is discovery's** (`applicants_named`, on the CTE). Searching
  `candidate_profiles` from `applications` would find a hidden candidate by
  name and their `candidate: null` row would confirm who it is. Ids only, not
  audited; the page drawn from it is, through `applicant_cards`.
- Both changes are additive: a single `?status=`/`?stage=` still works.
- Tests: `tests/integration/test_employer_list_filters.py`.

REJECTED / WITHDRAWN / EXPIRED may be re-invited -- confirmed by the backend
owner the same day.

## 2026-10-06 — no invitation to a candidate already hired for the job

Portal team found an invitation going to a candidate who was already HIRED for
that job. `shortlist_candidate` refused only `repository.active_for`, which
excludes `TERMINAL_STAGES`, and HIRED is terminal -- so a candidate who applied
directly and was hired had no shortlist row and nothing stopped the invite.
Now 409 `already_hired` (`params.application_id`), `repository.hired_for`,
test `test_a_candidate_already_hired_for_the_job_is_not_invited`. REJECTED,
WITHDRAWN and EXPIRED still allow a fresh invitation, by decision.

**Not changed:** an invitation sent *before* the hire stays INVITED, and
`insert_if_absent` lets a hired candidate apply to the same job again.

---

## 2026-10-05 — applicants named, CVs to employers, the shortlist, passwords

Backend only. Six requests from the portal teams, agreed with the backend owner.

### Built

- **Password minimums** (`infra/terraform/cognito.tf`): candidate pool 12 → **8**,
  business pool 14 → **12**. **Applied 2026-10-05** (`2 changed`, in place;
  confirmed with `describe-user-pool`, and a re-plan shows no drift). Web and
  app forms still enforce their own length until their teams change it.
- **`GET /candidate/applications?status=ACTIVE|CLOSED`** -- ACTIVE is the
  pipeline stages, CLOSED the terminal ones (`applications.domain.STATUS_STAGES`).
- **The pipeline names who applied.** List rows carry `candidate`
  (`ApplicantCard`: name, band, experience, skills, badges, city -- no
  contact, no score). The opened application carries `candidate`
  (`ApplicantProfile`: plus phone, email, display score and the CV). Both go
  through `discovery.applicant_cards` / `open_applicant`, built on
  `VISIBLE_CANDIDATES_CTE` and joined to the tenant's own application, so a
  candidate a HIGH signal hides is an application with `candidate: null`.
  **Audited**: one `applicants_listed` row per list page, one
  `applicant_profile_viewed` per response that carries the profile (the moves
  included). No view caps and no view event: they applied.
- **The CV on the reveal and the opened application** --
  `resume.service.shared_resume`, confirmed versions only, `SharedResumeView`
  (text, sections from `resume/sections.py`, form fields, presigned file
  link with `file_url_expires_at`).
- **The shortlist** (`employer_shortlists`, migration `0010`). From an opened
  profile an employer **saves** a candidate (private) or **invites** them to
  a published job. The candidate sees invitations at
  `/candidate/shortlist-invitations` and is emailed; **accepting files the
  application and lands it at SHORTLISTED** (SUBMITTED by the candidate,
  VIEWED and SHORTLISTED as the inviting employer's), through the SECURITY
  DEFINER `accept_shortlist_invitation`. A decline stands for that job; an
  employer may cancel and re-invite before an answer. The reveal carries
  `shortlist` (button state). Guard trigger, RLS (tenant + two candidate
  policies; a SAVED row is never the candidate's to see), erasure plan,
  `erase_candidate` replaced, export section `shortlists`.
- **Integrity queue** carries rule title and description
  (`integrity.domain.RULE_TEXT`), `hides_candidate`, the candidate's name and
  masked contact, other open signals, resolver and note. The detail adds the
  resume version's dates, display score and band, `visible_to_employers` and
  the candidate's other signals. Never the CV text (its own endpoint).

### Decisions taken inside that work

- **`test_the_pipeline_is_not_a_candidate_profile` was narrowed, not
  dropped**: the application's own fields still name nobody, and identity
  rides only in the audited `candidate` block. `REVEALED_FIELDS` gained
  `resume` and `shortlist`.
- **Shortlisting needs a prior reveal by the same organisation**
  (`discovery.require_shortlistable`). Otherwise the shortlist list would show
  names of people picked off masked cards, a reveal that skipped the caps.
- **A VIEWER sees who applied and the score, never contact or the CV**
  (`applications.service.CONTACT_ROLES`): the reveal already refuses viewers,
  and the pipeline must not be a way round that.
- **Accepting is not paywalled and skips the job's minimum score**: the
  employer chose the person. The discovery rule still applies.
- **No stage-changed events on accept**, only `application_submitted` (when the
  application is new) and `shortlist_answered`: the candidate just said yes, and
  a "you were shortlisted" email a second later is noise.
- Invitations are rate-limited at 60 an hour per organisation
  (`applications.shortlist_invite`). Ours.

### Found while building

- **The data export reads RLS-protected sections on an unbound session**
  (`app/tasks/privacy_requests.run_export`): `applications`, `messages`,
  `colleges` and now `shortlists` will read empty under the app role. No test
  looks at those sections' contents. Not fixed here.
- Non-English strings for the new notification carry the bundles'
  `needs_native_speaker_pass`.

---

## 2026-10-05 — resume loading follows the backend parse state

The resume-reading checklist no longer advances through contact, education,
experience, skills, and certificates on a client-side timer. The backend
exposes the parse as one authoritative `QUEUED` → terminal operation, not five
section-level jobs, so the UI now keeps the loader on the first pending row
until polling reports that parsing really finished. Only then does it show the
section results returned by the completed resume version; failures stop the
loader and retain the existing recovery actions.

---

## 2026-10-05 — sidebar identities never display internal IDs

All four portal sidebars now use the server-authoritative identity returned by
`GET /auth/me`: a candidate's profile name first, then the account email, then
a readable role/account label. The frontend previously ignored `email` and
`full_name` from that response and could display Cognito's opaque username
claim (often a UUID). UUIDs, user IDs, and tenant IDs are now explicitly
rejected as display-label fallbacks in both the shared portal sidebar and the
student sidebar.

---

## 2026-10-05 — admin email-only user invitations verified end to end

The admin Users page has a separate Invite action for candidates, employers,
and institutions. Its drawer asks only for the recipient's email; the active
tab supplies the backend's required account kind so Cognito selects the
candidate or business user pool. This path does not create a local user,
profile, or organisation. Integration coverage now holds all three mappings,
email normalization, the no-local-account invariant, and the required kind.
Invite failures also use invitation-specific wording in the frontend.

---

## 2026-10-03 — Terraform records the mobile app's Cognito sign-in flow

A plan for an unrelated change wanted to remove `ALLOW_USER_PASSWORD_AUTH`
from the candidate pool's app client. Someone had enabled it in the console,
and the mobile app signs in with `InitiateAuth` `USER_PASSWORD_AUTH`
(`mobile-app/services/api/auth.ts`), so applying the plan would have broken
mobile sign-in. `cognito.tf` now lists it; a full plan shows no resource
changes.

Also: SSH to the host is pinned to the user's home IP, which changed to
38.183.13.187. `ssh_allowed_cidrs` in the gitignored `deploy.auto.tfvars` was
updated and applied with a plan targeted at `aws_security_group.app[0]` only.

---

## 2026-10-03 — staff fill the onboarding in when they invite

Asked for: an admin inviting an employer, college or student can fill in the
onboarding details at the same time. The person gets the usual email with a
temporary password, verifies, and finds everything already filled in.

**Saved as a draft, never submitted.** Undertakings, documents and pressing
submit stay with the person. A box our staff tick is not an employer
promising not to resell candidate data, and with `kyb.require_approval` off,
submitting a KYB *is* approval.

- Backend: `kyb_answers` / `onboarding_answers` on the employer and college
  invites, `full_name` / `city` / `state_code` on the candidate invite.
  `GET /admin/accounts/forms` serves both forms minus CHECKBOX and FILE
  fields (`app.core.forms.staff_fillable_sections`). Validated in the same
  transaction, before the Cognito invitation, so a refusal emails nobody.
- The organisation's name, type and industry now start the KYB draft and the
  college form even without extra answers. The owner used to type them twice.
- Audit metadata `prefilled` names the codes staff gave, never the values.
- `identity.service.provision_candidate` became `create_candidate_account`
  (no email). The admin service writes the profile and then invites last, as
  the business invites already did.
- **Backend only.** No console screen calls it yet: the admin portal's invite
  form is the frontend team's (render `GET /admin/accounts/forms` the way the
  employer KYB wizard renders `/employer/kyb/form`).
- A test holds every CHECKBOX on both forms inside an `undertakings` section,
  because "staff may fill anything but a checkbox" depends on it.

Validated: CI's static checks, `test_admin_accounts.py` and
`test_form_validation.py` (52 passed), the full backend suite (2945 passed).

---

## 2026-10-03 — `/auth/me` returns the caller's email and name

`GET /auth/me` carried only `user_id, role, pool, tenant_id`; a web client
wanted to show who is signed in.

- Added `email` (the caller's own `users.email`) and `full_name` to
  `MeResponse`. Both nullable, so existing clients are unaffected.
- **`full_name` exists only for a candidate** (`candidate_profiles.full_name`,
  via `candidate.service.get_profile`). **A business account has no stored
  name anywhere**, so it is null rather than guessed from the address. Giving
  staff and employers a name means a new column on `users`, its entry in
  `erase_candidate`, and a way to set it -- not done; a product decision.
- Tests added in `test_auth_chain.py` (a candidate's email, then name after
  `PUT /candidate/profile/name`; a business account's email and null name).

---

## 2026-10-03 — the Vercel web app may call the API (CORS)

PR #33 moved the web frontend's sign-in to Cognito in the browser and removed
its Next.js proxy routes, so the browser now calls the API directly from
`https://bharatpath-chi.vercel.app`, and the API answered for localhost only.

- **Live:** `CORS_ALLOWED_ORIGINS` added to the host's `/opt/bharatpath/.env`
  (backup beside it, `.env.bak-20261003-025043`), the Vercel origin plus the
  four localhost origins that were the default; only `api` recreated.
  Verified from outside: preflight 200 with
  `Access-Control-Allow-Origin` for Vercel, an unknown origin still 400.
- **Durable:** `var.cors_allowed_origins` in Terraform, written into
  `host_env_file`, validated to scheme and host with no path or wildcard. A
  rebuilt host gets the same list. No `terraform apply` is needed for the
  running host.
- The frontend signs in with Amplify's `signIn`, not the hosted UI, so no
  Cognito callback URL was needed.

---

## 2026-10-02 — a document too long for a CV is refused, not scored

A tester uploaded a whole book. It was cut to its first 40 pages, sent to the
model (20,292 input tokens, the 60,000-character cap), found to hold no roles,
skills or education, and scored **700**. Then it sat in employer search as an
ENTRY-band candidate.

- **A PDF over 10 pages is refused** with `parse_error_code`
  `resume_too_long` (`params.max_pages`), counted before any text is read.
  No version, no model call, no score. `resume.parser.MAX_PAGES` 40 → 10, and
  it now refuses rather than truncates.
- **Any document over 30,000 characters is refused the same way**
  (`MAX_TEXT_CHARS`). A .docx has no page count, so a book saved as .docx
  would otherwise still pass.
- **A too-long document is never sent to Textract.** The fallback used to
  catch every parse error and OCR the file, billed per page.
  `resume_textract_max_pages` 20 → 10, a test holds it equal to `MAX_PAGES`,
  and Textract answers with the same code.
- **Nothing already stored changes.** Every document within the limit was
  always read in full, so its text is identical; no re-score, and
  `EXTRACTOR_REVISION` is unchanged. Versions parsed from longer documents
  before today keep their scores; re-checking them is a decision.
- Not changed: the paste-text path still takes up to `resume_max_text_chars`
  (60,000), the same setting that caps what scoring sends to the model.
  Lowering it also changes the text of any re-extraction, so it was left.

**Cost per score, measured** from the 8 extractions on the live database
(`gpt-5.4-mini`, $0.75 / $4.50 per 1M tokens): a real CV is ~1,300–2,200
input tokens but 2,000–9,300 output tokens, 80–90% of them reasoning
(`REASONING_EFFORT = "medium"`). **About $0.022 a CV on average ($0.010–0.044),
so roughly 45 CVs per dollar.** Output is ~93% of the cost.

---

## 2026-10-02 — three merged backend APIs reach the frontend

Frontend-only session: the brief was to touch nothing outside `frontend/`.
Every route in `docs/APIs.md` was audited against every call the web app
actually makes, and the three that recent backend PRs added which no screen
called were wired up.

- **`GET /candidate/profile/views`** (PR #30) — `getStudentProfileViews` in
  `store/student/student.api.ts`, and a **Profile views** card on
  `/student/profile`: the organisation's name and its last open, latest
  first, first ten, with loading, error-retry and empty states. Only the two
  fields the API holds — never the recruiter, never a count of opens. The
  card sits outside the page's blocking skeleton, so a slow view log does
  not hold up the profile.
- **`GET /candidate/streak/me/calendar`** (PR #27) — the activity strip on
  `/student/streak` now reads the server's days instead of deriving them.
  `streak-utils.ts` said *"The API does not return a day-by-day calendar"*:
  true when written, false since PR #27. The comment is fixed, and
  `activeDateKeys` is now only the fallback used while the request is in
  flight or has failed — still exactly right for the current run, and it
  never guesses older activity.
  - **Week and month pass `period` anchored on the server's IST `today`; the
    year view passes `from`/`to` for 1 January – 31 December.** `period=year`
    is the *rolling* 366 days ending today, not the calendar year the
    heatmap draws. A whole calendar year is at most 366 days
    (`domain.MAX_CALENDAR_DAYS`), so a leap year still fits in one call.
  - The header now shows `opened · missed · best run`, and day labels say
    "opened" rather than "current streak", because the set is no longer only
    the current run.
- **`GET /college/analytics/applications`** (PR #23) — a **"Where
  applications stand"** panel on `/college/analytics`: current stage and
  ever-reached milestones side by side, the total in the panel's meta. Stage
  order lives in `use-analytics.ts` rather than being read off the response,
  so the panel never depends on JSON key order. A withheld cell is an em
  dash over a zero-width bar, **never `0`** — a zero would let the total
  give back exactly what the floors withhold — and under the cohort floor
  the whole panel is one note.

**Audited and still not integrated** (left out deliberately: the scope was
the recent PRs): `/disputes` raise and list; the seven unused
`/candidate/colleges/*` routes (link, consent-terms, invitations, accept,
decline, individual-visibility, revoke — only the list is called);
`GET /candidate/questionnaire/report`; `POST /notifications/unsubscribe`; all
six `/candidate/subscription/*` routes, because the student portal has no
billing screen at all; `checkout/discount-preview` for employer and college;
`/admin/accounts/*` with tenant members and resend-invitation; the five
`/admin/discount-codes/*` routes; and the eight `/admin/courses/*`
course-builder routes. None of them has a screen waiting, so they are
features rather than wiring.

**Verified:** `npx tsc --noEmit`, `npx eslint` clean on all ten touched files
(the repo's four lint errors are pre-existing, in `student-app-shell.tsx`
and `features/college/settings/*`), `npx next build` green.

---

## 2026-10-02 — who viewed my profile (candidate)

`GET /candidate/profile/views`. The privacy screen's "Who has seen me" had no
API (screen-flows §2.1).

- **One entry per organisation**, `employer_name` and `last_viewed_at`, last
  **90 days**, latest first, cursor-paged, no total. Built from the
  `candidate_view_events` row every reveal already writes; nothing new is
  recorded.
- **Never the recruiter (`actor_id`) and no count of opens.** A test holds
  `ProfileView`'s field list.
- **Through a SECURITY DEFINER function, not a policy**
  (`candidate_profile_views`, migration `0009_candidate_profile_views`). A
  candidate cannot read the view log under RLS (tenant policy only,
  partitions revoked), and the `employers` candidate policy only names
  organisations with a job on the board. The function reads
  `current_candidate_id()` and takes no candidate id; bound to a tenant or to
  nobody it returns nothing. It clamps its own lookback and row count.
- **Not paywalled**, like the rest of the profile.
- **Ours, not the client's:** the 90-day lookback
  (`discovery.domain.PROFILE_VIEWS_LOOKBACK_DAYS`, frozen in 0009 and held
  equal by a test), showing the organisation's name at all rather than only a
  count, and not paywalling it. Employers are not yet told that a candidate
  can see they opened the profile. That belongs in their terms.
- No table changed, so `erase_candidate` and the erasure plan are untouched;
  the view log stays RETAIN.

---

## 2026-10-01 — deployed to a new AWS account: EC2 + RDS

The old account (`592033927084`) expired. Everything was built fresh in
`335345888157`, with Postgres moved to RDS so the database has backups —
option B of the costing (~$43/month against $100 of Free-plan credit). The API
is live at `https://bharatpath-api.duckdns.org/api/v1`; `aws-deployment.md` §0
is the as-built record and the rebuild sequence.

**Verified on the live stack:** `/health` over a real Let's Encrypt
certificate; every migration to `0008` and all four seeds on RDS as the
migrator; `bharatpath_app` is `bypassrls=false` and owns nothing; beat sends
the relay every 30s and the worker runs it against RDS; a real Cognito access
token from the candidate pool gets 200 on `/auth/me` (an ID token gets 401).
The smoke user was deleted from Cognito; its `users` row
(`b28ad9eb-4f25-43b7-b6b6-f3e8bb461d0d`) remains as test data.

**New:** `rds.tf` (`deploy_rds`; private, TLS forced, deletion-protected,
`prevent_destroy`), `network.tf` (the picture and why there is no NAT),
`budgets.tf` (gross spend — a budget that nets credits off never fires),
remote state in S3 (`backend.tf`), `deploy/init_rds.sh` (the three roles on
RDS) and `deploy/ship.sh` (ship the tree, build on the host, restart). The
app verifies the RDS certificate against Amazon's bundle, which the image
downloads (`DATABASE_SSL_ROOT_CERT`; `connect_args_for` refuses an RDS host
without it). Postgres in compose is now the `local-db` profile. 2 GiB swap and
`standard` CPU credits on the host.

**Seven things that had never run anywhere, and broke on first contact:**

1. Cognito pools could not be created on a fresh account: the provider sends
   an empty SMS invite, and the API wants six characters. A placeholder is set;
   nothing is sent by SMS.
2. The app's inline IAM user policy outgrew the 2,048-byte cap; it is a
   managed policy now.
3. The Free plan caps RDS backup retention at **1 day** (`FreeTierRestrictionError`).
4. `seed_config.py` died with `No module named 'app'` in the image — scripts
   put `scripts/` on the path, not `/srv`. `PYTHONPATH=/srv` in the Dockerfile.
   `create_platform_staff.py` had the same bug.
5. The prod compose never ran `seed_catalogue.py`, so no plan could be bought.
   It runs now, and refuses its placeholder prices outside dev, which fails the
   deploy rather than selling them.
6. Beat could not write its state file: `/mnt/data/celerybeat` belonged to
   ec2-user, the image runs as uid 10001.
7. **The SQS broker never worked** (E44): nothing reads `SQS_QUEUE_URL`, so
   kombu wanted a queue named `celery` and ListQueues/CreateQueue. The host's
   broker is Redis now.

Also: the RDS master user does **not** hold BYPASSRLS, yet RDS let it create
the two roles that do. The worker and beat no longer inherit the image's
HTTP healthcheck, which reported them unhealthy.

**Open:** upgrade to the Paid plan before the credit or 2027-04-01 runs out
(E45), then set `rds_backup_retention_days = 7`; SES production access
(notifications go through SES from `bharatpath63@gmail.com` since later on
2026-10-01, sandboxed; **Cognito stays on its own sender** --
`cognito_email_via_ses` -- because a sandboxed SES would deliver sign-up codes
to nobody but us); the first platform admin exists (bharatpath63@gmail.com, PLATFORM_ADMIN,
invited by Cognito) but **cannot sign in from any client yet: the web and
mobile apps sign in through `/auth/dev/token`**, which the deployed API does not
register and must not;
SSH is limited to one home IP, which will change.

---

## 2026-09-30 — college analytics show exact numbers (client decision)

A college dashboard showed "—" for September: one platform hire, under the
cell floor of 5, withheld with October beside it. The client (Rishabh, relayed
by the backend lead) asked for exact numbers, because they are what a college
pays for on its students' behalf, and accepted the consent residual
(answers-log Round 12).

- `analytics.domain.DEFAULT_FLOORS.min_cell_size` is **1**, which withholds
  nothing: bands, placement months, the application funnel and job locations
  are exact above the cohort floor. `LOWEST_CELL_FLOOR` is 1.
- **Existing databases** hold `analytics.privacy` version 1 with 5, and the
  seed never updates a key, so `0008_exact_college_analytics` inserts
  **version 2** copying the row in effect and changing only `min_cell_size`.
  Nothing when there is no row or it is already 1. Checked on a database
  seeded by `main`: v1 kept, v2 written, the app reads cell 1.
- **Unchanged:** the cohort floor (10; the code refuses below 5) and the median
  rounded to 10 -- neither was asked about. A withheld figure is still
  `null`, never `0`.
- The suppression code and its tests stay: a config row raising
  `min_cell_size` switches it back on, and
  `test_a_raised_cell_floor_withholds_small_cells_again` holds that. Invariant
  9's revocation test is sharper for it: the one STRONG student is counted as
  1 and gone on the next read after revoking.
- E28 (a before/after read can show one student's band) is wider now and was
  accepted by the client; counsel has not been asked. E27's cell-floor half is
  answered.

---

## 2026-09-29 — streak activity calendar (week, month, year)

For the mobile "This week's activity" strip and a LeetCode-style calendar.
`GET /candidate/streak/me/calendar`, `docs/streaks.md` §4.1.

**Client decisions (2026-09-29):** opened or not, with no count of opens; kept for one
year.

- **Before this, no day was stored.** `user_streaks` held only the current
  run, so a past week could not be drawn. `streak_activity_days` is now one
  row per counted day: the date, nothing else. The check-in that counts the
  day writes it.
- **Every day comes back with a status** (`ACTIVE`, `MISSED`,
  `TODAY_PENDING`, `UPCOMING`, `BEFORE_START`, `NOT_RETAINED`), so clients
  never work out IST days. A day before the first open, or today before the
  app is opened, is never `MISSED`. `user_streaks.first_active_on` (new, set
  once) is what tells those apart, because the days table forgets anything a
  year old.
- **Retention is a SECURITY DEFINER purge**, `purge_streak_activity_days`:
  the app role has no DELETE, and the function clamps the cut-off to the
  database's IST day, so a wrong clock can only delete less. Scheduled daily
  at 00:10 IST (`streak-activity-retention`). Its 365 is frozen in `0007`,
  and a test holds it equal to `domain.ACTIVITY_RETENTION_DAYS`.
- **Migration `0007_streak_calendar`** creates the table and column only
  when missing, backfills from the ledger, adds the purge and replaces
  `erase_candidate` whole. The backfill works because a run is consecutive
  days and each penalty and milestone row names its run's start and length.
  A run with no ledger row (a break under a 0 penalty) is not recovered.
- ERASE in the deletion policy, `streak_days.json` in the export, the new
  queries in the index review.

**Checked:**
- a local database at `0006` upgraded with a seeded broken run and current
  run, and the backfill rebuilt exactly those days;
- downgrade and upgrade again;
- a fresh build from the baseline in a scratch database, with the grants,
  purge EXECUTE and erase cascade confirmed;
- the CI lint set.

---

## 2026-09-29 — the score scale is served, not hardcoded

The candidate home card was drawing the score as "832 / 999": the app had
guessed the ceiling. `GET /candidate/score/scale` returns `lowest` (700),
`highest` (990) and the four bands with inclusive ranges, read from
`scoring.domain` (`BASE_SCORE`, `MAX_SCORE`, `BANDS`), so a change there
reaches every client. Candidate role only; **not paywalled**, because it is
the same for everyone and says nothing about this candidate's number.

- The schemas live in `scoring/schemas.py`, so the never-explained scan
  covers them. Field names are `lowest`/`highest`, kept well away from a
  job's `min_score`, which must never reach a candidate.
- `tests/integration/test_score_scale.py` compares the response with the
  domain constants rather than literals, and checks that every value from 700
  to 990 falls in exactly one band, the one `band_for` gives.
- **What the frontend was told not to build from it:** "33 more to next
  band" (screen-flows §2 already forbids it, R11) and the "+26" change badge,
  which is the score history the client declined to show (see
  `CandidateScoreResponse`). Neither is in any response.

---

## 2026-09-30 — admin candidate detail layout

The candidate detail page keeps Resume and Practice interviews in the right
column, opposite Onboarding details and Score timeline. The details use stacked
flex columns rather than a row-based grid; at desktop widths, Practice
interviews stretches to the same bottom edge as the Score timeline.

## 2026-09-30 — student interview checkout

The student interview page follows the portal's purple, cream and navy palette.
Its checkout uses the existing offer, device-check, interview checkout and
session APIs, including the required network and storage measurements. In local
stub-payment mode, the page settles its checkout through the development-only
simulation endpoint rather than sending candidates to the stub gateway's
unavailable redirect URL; successful settlement refreshes the interview offer.

## 2026-09-30 — student portal page headers

Removed redundant in-page "Your board" and detail-page top bars from the
student board, interview, and course screens. The shell header remains the
single page heading; course routes now show "Courses" there. Course and
interview content remains on its existing page without a redundant back arrow.

## 2026-09-30 — session expiry prompt

Protected routing still sends a request with no session token to login without
a session-expired notice. When a token is present but expired, routing sends
the user to login with a brief session-expired toast. An expiry detected while
the page is open uses the same redirect and toast flow.

## 2026-09-30 — frontend session timeout and route guard

Protected frontend routes now require the HTTP-only session cookie to contain
a parseable, unexpired token. Missing or expired sessions are cleared and
redirected to the login page with a session-timeout dialog; login, signup and
admin login remain public. A client guard also detects token expiry while a
page is open. A backend 401 clears the browser token and follows the same
logout-to-login path. The backend build plan remains unchanged: its scope is
the backend, while this is a frontend auth correction.

## 2026-09-29 — `main` made correct again after PRs 21, 22 and 23

PR 21 (college APIs) was merged with red CI; the mobile branch (PR 22) and
several fixes reached `main` by direct push, also red. Everything below lands
through PR 23.

**Put right**

- **A fresh database would not build on `main`** (0002/0003 created indexes
  the baseline already had). Fixed in PR 23's first commit.
- **Migration heads.** The mobile branch's `0002_interviews_in_subscription`
  revised the baseline beside `0004`; `main` then merged the two with
  `0005_merge_migration_heads`. `0005_portal_dashboards` follows that, and
  `0006_interviews_are_bought` is the single head. Checked: a fresh build, a
  database at `0004`, and one at `main`'s head.
- **Interviews are bought again.** The mobile branch had made sessions free
  for any subscriber (`purchase_id` NULL, a guard accepting a live
  subscription): unlimited sessions and the whole +60 unpaid, past the
  "will not increase your score" acknowledgement. The client never decided
  that. Code and tests are back to one purchase per session; `0006` restores
  the baseline guard and NOT NULL, and **stops if a database already holds an
  unpaid session** rather than deleting or backfilling it.
- **College analytics floors restored** (PR 21 had removed them and edited
  `test_invariant_09_consent.py` and `test_analytics_domain.py` to match): a
  withheld band is `null` again, not `0`; below the cohort floor only the two
  counts show, not a `median_score` of 0; small months in the placement trend
  are withheld with their complement. The college frontend already rendered
  `null` as "—"; its API types now say so, and a withheld month is labelled
  "—" on the chart instead of drawn as 0.
- **CI.** Lint was red because a fresh install picked up SQLAlchemy 2.1
  (pinned `<2.1`, three annotations); "publish openapi.json" failed because
  Settings needs an OpenAI key unless `INTERVIEW_QUESTION_PROVIDER=stub`, now
  set for that job.
- Removed `E501` from the `scripts/**` ignores: it was added for
  `seed_test_jobs.py`, which is not in the repository, and nothing that is
  needs it.
- Kept from the mobile branch, and correct: `resume.file_uploaded` now routes
  to the parse task (before it nothing parsed an uploaded CV), one event loop
  per Celery worker, and presigned URLs a phone can reach in local dev.

**Left for others**

- The mobile app starts a session without buying one, so it now gets
  `409 interview_purchase_required`. It needs the checkout step back:
  `GET …/offer` → device check → `POST …/checkout` (with
  `acknowledge_no_score_increase` when asked) → payment → `POST …/sessions`.
- `frontend/package-lock.json` is out of sync with `package.json`
  (`npm ci` refuses), and `features/college/students/student-roster.tsx` has
  four ESLint errors. Neither is backend's, and no CI job here checks the
  frontend.

## 2026-09-29 — the portal dashboards: admin, college, employer and student

The client's requests for all four portals (answers-log Round 11), backend
only; the frontend is its own work. One migration, `0005_portal_dashboards`,
on top of `0004`.

**Fixed on the way in: `main` could not build a fresh database.** The
baseline creates tables from the current models, which already declare the
indexes `0002_college_student_search` then created again, and the constraint
`0003_roster_reupload` dropped never existed on a fresh build.
`reset_local_db.sh` and CI failed at `alembic upgrade`. Both revisions are now
idempotent; a shared database that already ran them is unaffected. Also on
`main` and fixed here: `test_the_list_filters_every_link_stage` expected 201
from accepting an invitation, which has always answered 200
(`test_roster_import.py`); and two files failed `ruff format --check`.

**Verified:** 2829 tests pass on a fresh build; a database built by `main`
(at `0004`) upgrades to `0005` with the five tables, the three college reads,
the new cascade and the intended grants (insert-only tables have no UPDATE,
none has DELETE).

**Admin — the full candidate page** (`/admin/candidates/{id}/…`): onboarding
(contact unmasked), CV (text + presigned file), score timeline (display value,
band, change, cause -- never the stored number), interviews, recordings,
courses, applications with stage analytics. Three new capabilities --
`candidate_contact` and `candidate_recordings` (admin, support) and
`candidate_resume` (+ integrity reviewer) -- and every part writes its own
audit row. The drill-down itself is unchanged.

**College — the widened student view** (`/college/students/{id}/details`,
`/resume`): contact, questionnaire (not the accessibility answer), CV,
practice interviews completed, course %, every application with its stage,
and analytics. **Only under INDIVIDUAL consent version 2**, whose placeholder
words name all of it; three consent-joined SECURITY DEFINER reads in 0005.
Version-1 students get 409 `college_student_details_not_shared` and keep the
old view; re-granting replaces their row.

**Employer — messages to applicants** (`/employer/applications/{id}/messages`):
INTERVIEW (time required), ASSESSMENT (https link required) or GENERAL, sent
by email and in-app through the ordinary notification relay, seven new
templates in all six priority bundles (still `needs_native_speaker_pass`).
Applicants only, open stages only, 10 per application per day and 300/hour
per organisation. The candidate reads them at
`/candidate/applications/{id}/messages`, without the sender.

**Student — courses and interviews.**

- The course is built by staff (`/admin/courses`, modules and lessons, a
  YouTube link or an upload to `bharatpath-course-media`) and published
  explicitly. Candidates see it locked until bought, then embed URLs or
  four-hour presigned links, and report progress. **C1 closed**: completion
  is every published lesson watched, recorded as the system.
- **Every interview question is written by AI** (client, same day: "only ai
  and not fixed questions"): the first from the CV and onboarding answers,
  each next one after hearing the previous answer (`POST …/next-question`),
  never an earlier session's question. Six per session, still
  `QUESTIONS_PER_SESSION`. **No fixed-question fallback**: a refused draft is
  sent back with the reason (up to 3 tries), then a 503 the app retries; a
  failed start spends no purchase. OpenAI is the default provider; tests and
  CI use the stub.
- `/candidate/interview/history` and `…/sessions/{id}/recordings` for going
  back through sessions and hearing them.

**Decisions worth knowing:**

- **Unlisted YouTube is not behind the paywall** -- anyone with the link can
  watch. The client asked for it; uploads are the option that is.
- **The widened college view reverses the version-1 words**, which promised
  no contact and no CV. Hence a new version rather than a wider old one.
- Transcribing in-session means Sarvam is billed per answer during the
  interview rather than after; the evaluation reuses those transcripts, so
  nothing is paid twice.
- The course's `sync_catalogue` no longer decides `active`: re-running the
  seed never takes a published course off sale or puts an empty one on.

**Also added:** the data export gains `interview_questions`, `courses` and
`messages` (never the sender); colleges get
`GET /college/analytics/applications`, the cohort's application funnel,
floored and suppressed like every aggregate (`college_cohort_applications`).

**Tested live, 2026-09-29, with the real keys.** `scripts/smoke_interview_live.py`
(OpenAI writes → OpenAI TTS speaks an answer → Sarvam hears it → OpenAI
writes the follow-up, six times; the evaluator rates it; a second session
repeats nothing) passed, questions in Hindi from a Hindi locale. A full run
through the API on :8099 against LocalStack S3 -- sign-in, CV, questionnaire,
subscription, device check, purchase, six real audio uploads, completion,
evaluation, report, history, playback -- passed. Timing: first question
~3 s, each next ~9 s (≈6 s Sarvam + ≈3 s OpenAI); the app needs a
"thinking" state. Sarvam once heard "साठ" (60) as "सात" (7).

**To deploy:** run migration 0005 (`alembic upgrade head`). **The API now
refuses to boot without `OPENAI_API_KEY`** (the question writer defaults to
`openai`, model `gpt-5.4-mini-2026-03-17`); set
`INTERVIEW_TRANSCRIPTION_PROVIDER=sarvam` + `SARVAM_API_KEY` too, or
questions cannot follow up answers. `infra/terraform/outputs.tf` now writes
both question variables into the EC2 env file.

---

## 2026-09-28 — product logo replaces panel monograms

The supplied BharatPath logo now replaces the square `B` / `BP` monograms in
the shared employer, college and admin sidebar and in both desktop and mobile
student sidebars. The root Next.js metadata also points the browser-tab icon at
the same bundled PNG, so every frontend surface uses one brand asset.

Targeted ESLint and the Next.js production build pass. Browser validation
confirmed the rendered logo in both sidebar implementations and the generated
`rel="icon"` link.

---

## 2026-09-28 — student header shows the daily engagement streak

The student shell now calls the idempotent
`POST /candidate/streak/me/check-in` endpoint when it opens and maps the full
response into typed frontend models. The student header alone renders the
current streak as a compact amber flame-and-count pill, following the familiar
LeetCode treatment without presenting engagement points as the BharatPath
score. Loading and retry states stay within the same header footprint, and
successful automatic check-ins do not trigger a global success popup. No
backend code changed.

Targeted ESLint, the Next.js production build and TypeScript all pass. A
browser pass with a mocked 12-day response verified the loaded desktop header
and the 390px mobile header with no horizontal overflow. The repository-wide
frontend lint still reports six unrelated pre-existing errors in college
settings/roster and existing student animation/shell effects.

---

## 2026-09-28 — email sign-in bundles its account directory

Deployed sign-in (`POST /api/auth/token` on Vercel) answered 500 "The account
directory is unavailable on this server." The route read
`../backend/scripts/seed_output/accounts.json` from disk, a file outside the
frontend that is untracked and never shipped with the deployment.

The directory now lives at `frontend/lib/auth/accounts.json` and is imported
statically, so Next bundles it into the server chunks (verified absent from
`.next/static`). `DEV_ACCOUNTS_FILE` still overrides it. `seed_demo.py` writes
the manifest to both places, so a re-seed keeps them in step; the frontend copy
must be committed and redeployed after one. `credentials.json` was not moved:
the frontend never reads it, and it holds bearer tokens. `tsc` and `next build`
pass.

---

## 2026-09-28 — restored frontend success-feedback type safety

The success-feedback middleware now narrows fulfilled actions to the RTK Query
mutation metadata shape before reading the endpoint name or original arguments.
This resolves the TypeScript errors introduced by Redux Toolkit's stricter
`unknown` metadata typing while preserving suppression flags, mapped success
messages, and development warnings for unmapped mutations. VS Code reports no
diagnostics in the middleware.

---

## 2026-09-26 — college Students API accepts the deployed stage casing

The deployed Students page called
`GET /college/students?stage=All&limit=10`, while the backend contract names
the enum value `ALL`. The current frontend already maps its "All link states"
label to `ALL`, but an older deployed frontend can remain cached or live during
a rolling deployment. The route now normalizes known stage values
case-insensitively before validating the same closed enum. `All`, `linked`,
`Invited` and `consent_pending` therefore work; an unknown value still returns
422, and OpenAPI still advertises only `ALL`, `LINKED`, `INVITED` and
`CONSENT_PENDING`.

The original screenshot's 500 preceded the migration-lineage repair below.
After that repair, all three queries used by the `ALL` view were executed
against the configured shared database: linked, invited and consent-pending
reads all completed. Pylance reports no diagnostics, Ruff passes, the focused
normalization and migration tests pass (7 tests), and the database-backed
integration regression collects successfully. It still cannot execute locally
without Docker Desktop and its Postgres/Redis services.

---

## 2026-09-26 — restored the deployed Alembic migration lineage

The configured shared database was stamped at
`0002_search_filter_options`, but that revision no longer existed in the
repository. Alembic therefore could not resolve the database's current state
and refused every `current` or `upgrade` command before it could apply the
college-search and roster re-upload migrations.

The deployed catalog confirmed that the lost revision had created the
`search_filter_options` table with the same columns, constraints, indexes and
app-role privileges now present in the baseline. The revision has been
restored as a compatibility migration: it uses `IF NOT EXISTS` DDL so an old
baseline receives the table while a database built from the current baseline
keeps its existing table. The already-merged college and roster revisions were
not rewritten. `0004_merge_migration_heads` joins their branch to the restored
search-filter branch, preserving every revision that a shared database may
already hold.

`python -m alembic upgrade head` completed against the configured Neon
database. It is now at the single head `0004_merge_migration_heads`; the four
college pagination indexes exist, `college_visible_students` accepts its
fourth `p_query` argument, `uq_roster_import_source` is gone, and
`uq_roster_import_source_retained` is present. Full offline SQL generation
from `base` to `head`, Ruff, and 49 focused unit tests pass. A migration-history
unit test now requires one head and keeps the deployed search-filter revision
resolvable. The database-backed roster re-upload test could not run locally
because Docker Desktop is unavailable, so neither local Postgres nor Redis
could be started.

---

## 2026-09-26 — college Students frontend split into feature modules

The college Students frontend is no longer one flat feature backed by one
monolithic API file. The page is now a thin composition layer over four
sections: visible-student roster and detail, roster imports and previews,
referral codes, and link-state summaries. Each section owns its components,
hook and public barrel; the infinite-scroll viewport is the only
Students-shared component.

The RTK Query layer now follows the same boundaries. Visible students,
roster imports and referral codes have separate API and type modules, while
college-wide settings, analytics and billing remain outside the Students
feature. The college dashboard was moved to the referral-code API rather than
depending on the visible-students API. Unused student slice, schema, action,
status-badge and duplicate roster-preview files were removed.

The latest-upload pinning remains in the roster-import hook, so the
successfully uploaded PREVIEW row stays visible even against a stale empty
list response. Workspace diagnostics report no frontend errors. Browser
validation covered the student list and audited detail drawer, referral-code
invite modal, all four Students sections, a valid CSV upload with Preview,
Commit and Discard actions, and the nested roster-preview route rendering its
uploaded row.

---

## 2026-09-26 — deployed college student listing migration

Fixed the deployed `GET /college/students` 500 introduced by name search. The
application called `college_visible_students` with a fourth search argument,
but the change had been edited into the already-applied baseline migration, so
an existing database still exposed only the original three-argument function.

The baseline is restored to its historical definition. Migration
`0002_college_student_search` now replaces the function with its searchable
four-argument form and creates the referral-code, roster-import, and
roster-stage pagination indexes added with the same feature. The production
migrate service applies it through the existing `alembic upgrade head` step.

Static workspace diagnostics pass. Runtime migration and integration tests
could not run because the sandbox denied shell access to the workspace.

---

## 2026-09-26 — roster upload restores its preview row immediately

A valid college roster CSV now inserts the successful upload response into the
RTK Query roster-import cache and keeps a deduplicated collection of recent
uploads above the server results. Each new PREVIEW therefore appears
immediately with Preview, Commit and Discard actions, remains visible when the
paginated list response is stale or unavailable, and survives opening its
preview route and returning to Students. Re-uploading a retained PREVIEW or
COMMITTED file remains idempotent and cannot create a duplicate import.

Upload does not invalidate and immediately refetch the list: a lagging list
response could overwrite the successful POST response and make the new preview
disappear. Later commit, discard and send actions still invalidate the
server-backed list. The file input is reset after each attempt so the same file
can be deliberately selected again, and a new PREVIEW scrolls the Roster
imports card into view.

Discard is different because it permanently deletes the staged rows. Migration
`0003_roster_reupload` replaces the all-state fingerprint constraint with a
partial unique index over PREVIEW and COMMITTED imports. Uploading identical
content after discard now creates a fresh PREVIEW and fresh rows; uploading
content already in PREVIEW or COMMITTED still returns that retained import.

Workspace TypeScript diagnostics pass for every changed frontend file. A fresh
browser context started with an empty imports response, uploaded a valid
one-row CSV, deliberately kept the imports response stale and empty, and still
observed the upload as one PREVIEW row with its Preview, Commit and Discard
actions. The row remained after opening its preview and navigating back. At
the 1024px layout, import details now stack above a single compact action row
instead of competing for the narrow half-width card; 768px, 1024px and 1440px
browser checks all have no row or page overflow. Discarding an import deletes
its staged rows in the backend, so a DISCARDED entry no longer offers Preview;
the successful discard response updates the local list immediately and cannot
be overwritten by a stale PREVIEW list response.

The exact upload, discard, same-file upload sequence was browser-tested at
1024px with a stale empty list response: the discarded history row remained
without actions and a second, new PREVIEW row appeared above it with Preview,
Commit and Discard. The focused backend regression was added, but the editor
test runner did not discover the Python test; shell-based pytest remains
blocked by the workspace sandbox policy.

The downloadable roster CSV now writes sample phones as `91 98765 43210`.
The embedded spaces make spreadsheet applications retain the field as text,
while the roster parser accepts it and stores `+919876543210`. The upload card
also states that plain 10-digit and `+91` forms are accepted. A focused runtime
check parsed both template rows as VALID with normalized `+91` values.

The first container deployment exposed that migration `0003_roster_reupload`
had not been applied: the new service tried to insert the second import while
PostgreSQL still enforced `uq_roster_import_source`, and raised
`UniqueViolationError`. Container startup remains Uvicorn-only by deployment
decision. Apply `python -m alembic upgrade head` separately with
`DATABASE_URL_MIGRATOR` before deploying the application image; the official
Compose deployment already does this through its dedicated migrator service.

---

## 2026-09-26 — candidate loading skeleton matches result cards

The employer Candidates screen now uses one shared candidate-card skeleton for
both route transitions and API loading/refetches. Its avatar, candidate
metadata, band/add-on pills, skills and profile action preserve the loaded
card's footprint instead of showing a compact divided-list placeholder. The
route fallback also preserves the fixed pagination footer and filter rail, so
the page does not resize when it becomes interactive.

Workspace TypeScript diagnostics pass for every changed frontend file. The
loading state was checked in the browser at 1440x900 with the candidate request
held open; the card stack, footer and filter rail remain aligned. The live API
returned 401 after the request was released because the local browser session
was expired, unrelated to this loading-state change.

---

## 2026-09-26 — frontend diagnostics cleanup

Resolved the frontend errors introduced around the college roster updates:
removed the duplicate roster-preview route export, repaired the student drawer
header markup, made reported component props read-only, moved table column
renderers outside their parent components, and adopted the canonical Tailwind
utilities reported by the editor. The employer Jobs table now displays only
the job title without its generated initials tile.

Workspace diagnostics pass for every changed frontend file. The sandbox denied
shell access to the frontend path, so ESLint and the TypeScript CLI could not
be run.

---

## 2026-09-25 — attribute modal no longer asks for sort order

The Admin Attributes add/edit modal no longer exposes `sort_order` for skills
or cities. New options use the backend's default order, while editing an
existing option leaves its stored order unchanged because the PATCH omits the
field. Label, state code, aliases and the featured control are now laid out in
one vertical column.

Validated with workspace TypeScript diagnostics. Browser checks were omitted.

---

## 2026-09-25 — job edit actions follow the lifecycle

The employer job edit page now shows actions that match the job's current
state. Draft and paused jobs can be updated, published or closed; live jobs
can be paused or closed. Live and closed job fields are read-only, matching the
backend rule that a live job must be paused before its terms change and that a
closed job is terminal. Closing asks for confirmation.

A closed job now offers "Duplicate job". It opens the create route with the
closed job as its source, loads the previous details into an editable form, and
creates a separate job that the employer can save as a draft or publish. The
source id stays in the URL so refreshing the duplicate form preserves the
prefill.

Validated with workspace TypeScript diagnostics for every changed frontend
file. Browser checks were omitted.

---

## 2026-09-25 — jobs table controls are left-aligned

The employer Jobs table toolbar no longer shows the current-page job and live
job counts. Search and the status filter now start at the left edge of the
toolbar, and the route loading skeleton matches the revised layout.

Reviewed in source. Automated lint and TypeScript validation were blocked by
the sandbox policy for the frontend workspace path.

---

## 2026-09-25 — Disputes and Audit trail are separate admin tabs

The admin "Disputes & Audit" page was split into two sidebar items:
- **Disputes** (`/admin/disputes`, `Gavel`): the Open / Resolved / Rejected
  tabs, drawer and pagination, now full width instead of sharing space with a
  305px audit column. The header reads "Disputes".
- **Audit trail** (`/admin/audit`, `ScrollText`, new): the whole audit log,
  newest first, loading 20 events at a time as the page scrolls. It has its
  own `loading.tsx` timeline skeleton.

`AuditTrail` gained `variant: "panel" | "page"`:
- `panel` is the old fixed 480px scroll box with its own observer root.
- `page` grows with the page, observes the viewport, and drops its duplicate
  heading.

The audit query moved out of `useDisputes` into
`features/admin/audit/hooks/use-audit-trail.ts`. `AdminShell` and the
Disputes loading skeleton were updated to match. No backend change: both pages
call the same endpoints as before (`/admin/disputes`,
`/admin/audit-events`).

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — admin "Search Filters" renamed to "Attributes"

The admin page for curating the skills and cities employers pick from is now
called **Attributes** everywhere it is visible:
- the sidebar label (and the legacy `AdminShell` link)
- the page header
- every popup, e.g. "Attribute created." and "3 attributes imported."
- error and empty states, and the switch-off / reactivate dialog titles
- the CSV template file names (`attributes-skills-template.csv`,
  `attributes-cities-template.csv`)

Icons: the sidebar item uses `Tags` instead of `ListFilter`, and the page's
search box uses `Search` instead of the filter funnel.

Unchanged on purpose: the route `/admin/search-filters`, the nav key, the file
and component names, the API endpoints and the backend capability
`search_filters`. Bookmarks and links keep working and no backend change was
needed.

---

## 2026-09-25 — opening an application shows no popup

Opening an application on employer Applications no longer shows "Application
opened successfully." Opening something to read it is not an action worth
announcing, and the drawer appearing is the feedback. This matches the
candidate profile, whose popup was removed earlier. No "opened successfully"
popups remain anywhere; stage moves, hires and interviews still announce
themselves.

---

## 2026-09-25 — Applications breadcrumb loads without a placeholder title

Opening Applications for one job (e.g. from the employer dashboard's top-jobs
card, `?jobId=`) showed the breadcrumb as "Jobs › Job 1a2b3c4d ›
Applications" until data arrived. The title came only from loaded
applications or the job dropdown, which loads on open. Otherwise the hook
used the id's first eight characters. `useApplicationsPage` now fetches the
focused job itself (`GET /employer/jobs/{id}`, cached) and exposes
`isSelectedJobTitleLoading`. While that is true, the middle crumb is a
skeleton. `Breadcrumb` gained `isLoading`, rendered by `PortalHeader` as a
skeleton with a screen-reader label, so any page can use it. If the job cannot
be loaded, the filter shows "Selected job" rather than an id fragment.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — college analytics shows a skeleton while loading

Analytics & Outcomes used to render at once with placeholder values ("—"
metrics, empty charts and table) while its three queries loaded. The route's
`loading.tsx` covered only the page-code load. Both now render one shared
`AnalyticsSkeleton` (`features/college/analytics/components/`), which has
four metric cards, the two placement panels and the table, so route load and
data load look the same with no jump. The header seat counter shows its
loading state, and Export report is disabled until the data has arrived,
since it would otherwise download an empty CSV. The `#hires` deep link still
lands correctly because `useScrollToHash` waits for `!isLoading`.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — employer candidate list has bottom padding

On employer Candidates, the last card sat against the pagination bar. The
scroll area's inner column was `h-full`, fixed to the viewport height, so the
cards overflowed it and scrolled past the container's bottom padding. The
column is now `min-h-full`, which grows with its content, and the scroll area
uses `pt-3 pb-4`: 16px below the last card, the portal's standard gutter. An
empty or short list still fills the area as before.

---

## 2026-09-25 — live-job update reverted

Reverted at the client's request: the "a live job can be updated" change below
is undone. A published job's edit form is read-only again, with "This job is
live. Pause it before changing its details." and only Pause and Close.
Drafts and paused jobs keep Update job, Publish and Close. The pause →
save → republish flow, its KYB guard and messages are gone.
`pauseEmployerJob` is back to "Job paused." in `SUCCESS_MESSAGES`. The job form
now matches its state before that change exactly.

---

## 2026-09-25 — no native dropdowns left in the frontend

The last four browser-native `<select>`s now use the shared custom
`Dropdown`, so every dropdown looks and behaves alike:

| Where | Field |
|---|---|
| `ConfigurableForm` (employer create/edit job) | Employment type |
| College Settings → Users → Add user | Role |
| College Settings → Onboarding | SELECT-type questions |
| College Students filter bar | Link-state filter |

Form dropdowns match their neighbouring inputs (46px, `rounded-[10px]`, the
same focus colour) and turn red with the field's validation error.
`ConfigurableForm` keeps its blur-to-touch validation by wrapping the dropdown
in a `div` that receives the bubbling `onBlur`. Onboarding's select row is a
`div` rather than a `label`, so label clicks are not forwarded to the trigger.
`SelectDropdown` is now a thin wrapper around `Dropdown` at the filter-bar size
(40px, `rounded-xl`). Its `onChange` now receives the value rather than a
change event; its only caller was updated. No `<select>` or `<option>`
elements remain under `app`, `components` or `features`.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — profile drawers open from the right

Correction to the two left-drawer entries below: the employer candidate
profile and the college student details drawers now slide in from the
**right** edge, matching the Applications and admin drawers. The shared
animation is renamed `bp-drawer-right` (`bpSlideInRight`), and its shadow
now falls to the left. The width, backdrop, content and closing behaviour are
unchanged. No `bp-drawer-left` usages remain.

---

## 2026-09-25 — a live job can be updated from its edit page

A published job's edit form was read-only, offering only Pause and Close. The
backend refuses `PATCH` on a published job (`EDITABLE_STATES = {DRAFT,
PAUSED}`) as a bait-and-switch guard: nobody may apply on terms that then
change. The backend is unchanged. Instead the form is now editable for every
status except CLOSED, and "Update job" on a live job runs pause → save →
publish, so the job is off the board only while it changes. Each failure is
handled:
- Pause fails: nothing changed; an error is shown.
- Save fails: the job is republished unchanged, and the error says so.
- Republish fails (e.g. KYB no longer approved): the changes are kept, the job
  stays PAUSED, and the message says to publish again.

The update is disabled with an explanation when KYB is not approved, because
it would otherwise leave the job paused. Success reads "Job updated and
republished." `pauseEmployerJob` is now silent in `SUCCESS_MESSAGES`, so the
intermediate pause shows no popup; the standalone Pause button says "Job
paused." itself. Draft and paused updates are unchanged.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — college student details open as a left drawer

Opening a student on college Students showed a centred modal. It now uses
the same left drawer as the employer candidate profile: 520px, full height,
the `bp-drawer-left` slide and `bp-drawer-backdrop` fade, and a fixed header
and footer around a scrolling body. The content is unchanged: name, visible
since, score and band, application and interview counts, hires, the loading
skeleton, and the "no longer visible" state. The drawer also gained Escape to
close, a footer Close button and initial focus on the close control, none of
which the modal had.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — roster import rows open on their own page

"View rows" on a college roster import used to open a centred modal with a
55vh scroll box. It now navigates to
`/college/students/roster-imports/[importId]` (`RosterImportRowsPage`, with
its own `loading.tsx`). The table is the same shared `DataTable`: the same
columns (row, name, phone/email, student ref, state with issues), the same
All/Valid/Invalid/Duplicate filters, and the same server-side row-state filter
and 10-row cursor pagination with page-size choice.

The page adds:
- the header breadcrumb Students › file name › Rows, and a back link;
- the import's state and upload date;
- per-filter counts from `GET /college/roster-imports/{id}`;
- retryable errors for both the import and its rows.

The table now uses the full page width rather than a nested scroll. Students
stays highlighted in the sidebar on the new page.

`roster-rows-modal.tsx` is no longer imported or exported. The sandbox blocked
deleting it, so it (and `store/success-feedback-middleware.ts.new`) need
removing by hand.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — employer candidate profile opens as a left drawer

Opening a candidate on employer Candidates showed a centred modal and a
"Candidate profile opened successfully." popup. It now opens as a
full-height drawer that slides in from the left edge (520px, like the admin
drawers), over a lighter backdrop, and the popup is gone. The content is
unchanged: the header, profile summary, score, contact information, skills,
completed add-ons, and the loading, error and retry states. Escape, the
backdrop and both close buttons still close it. The drawer is 520px wide on
every screen size, so the summary and score stay side by side.

The slide and backdrop fade are shared classes in `globals.css`
(`bp-drawer-left`, `bp-drawer-backdrop`), turned off under
`prefers-reduced-motion`.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — search filter bulk import takes a CSV file

Admin → Search filters → Bulk import now accepts a `.csv` file instead of
pasted `Label | aliases` text. The dialog offers a downloadable template per
tab (`search-filter-skills-template.csv`, `search-filter-cities-template.csv`),
each with the header and three worked examples.

| Tab | Columns (label required; state_code required for cities) |
|---|---|
| Skills | `label, aliases, featured, sort_order` |
| Cities | `label, state_code, aliases, featured, sort_order` |

Aliases share one cell separated by `;`, since the comma is the CSV delimiter.
`featured` takes true/false/yes/no/1/0 and defaults to false. `sort_order`
defaults to 0. Headers are case-insensitive and may come in any order;
missing or unknown columns are named.

`features/admin/search-filters/csv.ts` parses in the browser. It follows
RFC 4180 (quoted commas, doubled quotes, embedded line breaks, CRLF, Excel's
BOM) and validates every row against the backend's rules: label 1–100
characters, at most 10 aliases, two-letter state code, the city-name
character rule, `sort_order` 0–10,000, no duplicate labels in the file, and
1–500 rows. Every problem is listed with its spreadsheet row number, and blank
rows are counted so the numbers match Excel. A clean file shows a preview and
an "Import N rows" button. The request body is unchanged: the parsed items are
sent as JSON to `POST /admin/search-filters/import`, which still validates and
accepts all rows or none. The backend is unchanged.

Validated with workspace TypeScript diagnostics. The sandbox would not run
Node, so the parser's edge cases were traced by hand. A check script for them
is kept in the session files (`csv-check.mjs`, run with
`node --experimental-strip-types`).

---

## 2026-09-25 — job threshold slider runs 0–990

The create and edit job forms' minimum-score slider now runs from 0 to 990 in
steps of 10 (it was 700–990 in steps of 1). The backend still requires
`min_score` to be null or 700–990 (request schema, `ck_jobs_min_score_range`,
preview query). Candidate scores start at 700, so any threshold below it
filters nobody. The form therefore sends such a value as `min_score: null`
(no threshold), and the backend is unchanged. Below 700 the form shows "No
minimum" and skips the threshold-preview request.

The rule lives in `features/employer/jobs/create/threshold.ts`, shared by the
slider, validation, request body and edit mapping. Two bugs fixed on the way:
- Validation still used the pre-v5 scale ("between 680 and 999").
- The slider's step of 1 let it request previews the endpoint rejects, since
  it accepts only multiples of 10.

Editing a job saved with no threshold now shows 0 rather than an invented 750.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — sidebar account section shows the signed-in person

The admin, employer and college sidebar footer showed an organisation name
read from the tenant slice, which sign-in never fills. So it always fell back
to hardcoded text: "BharatPath Employer", or "Sinhgad Institute of Technology"
for **both** college and admin. Admin was also labelled "Placement cell". No
portal showed who was actually signed in, and the logout button disappeared
when the sidebar was collapsed.

The footer now shows the signed-in email, then role and organisation: "Owner ·
<legal name>" from `GET /employer/organisation`, "College admin · <name>" from
`GET /college/organisation`, or "Platform admin · BharatPath operations" for
staff. Initials come from the email. A skeleton shows while the identity loads,
and logout stays available in the collapsed rail. The student sidebar keeps the
profile name and shows the email beneath it, falling back to the email when no
name has been entered yet.

`lib/auth/use-session-identity.ts` supplies the person. Sign-in already stores
them in the auth slice, now with `backendRole`. After a reload the slice is
empty, so the hook fills it once from `/api/auth/me`. The backend's `/auth/me`
returns no email, so that route used to answer with an empty one. It now reads
the `email` claim from the session token, but only after the backend has
accepted that same token; both the local and Cognito providers issue the
claim. `cognito_sub` is not read or exposed.

Validated with workspace TypeScript diagnostics. Browser checks omitted for
manual testing.

---

## 2026-09-25 — student portal hover states

Student dashboard cards, and most other clickable student surfaces, had only
a press effect (`active:scale`) and no hover. `features/student/components/
primitives.tsx` now exports `interactiveCardClass` (lift, warmer border,
shadow, keyboard focus ring), applied to job, application and notification
cards, profile stat tiles and the profile-visibility row. The purple score card
and the lilac add-on cards on the dashboard get the same lift in their own
tones.

The shared `PillButton` and `IconCircleButton` now have hover colours
matching the onboarding flow's existing palette (primary `#4A3E8F`, secondary
`#F7F4EC`). Pill hovers use `enabled:`, so disabled buttons do not react.
Because every non-onboarding student page uses these two primitives, this
covers the Jobs, Job detail, Board, Application detail, Score, Profile and
add-on pages at once. Job-feed and board filter chips, questionnaire choices,
the push-notification switch, the header avatar, the "All jobs" link and text
links also gained hover states. The only button left without one is the
mobile menu backdrop.

Validated with workspace TypeScript diagnostics and a script re-count of
clickable elements per file. Browser checks omitted for manual testing.

---

## 2026-09-25 — every success popup says what happened; sign-in shows none

The global popup no longer says "Action completed successfully." Each RTK
Query mutation has its own message in `store/success-messages.ts`, and a few
build it from the request ("Candidate shortlisted.", "Push notifications
turned off.", "Role changed to Admin."). All 64 mutation endpoints have an
entry. An entry of `null` stays silent for one of two reasons: the mutation is
one step of a larger action whose caller announces the whole thing (resume
upload ticket, job create-then-publish, name-then-location), or its page
already reports a more specific result (admin decisions, the import count).
An endpoint left out of the map shows nothing and logs a development warning.

Sign-in no longer shows a popup: the auth service announced every request,
login included. Sign-up now says "Your account is ready." explicitly, and
sign-out and session checks stay silent. The unused method-based
`showRequestSuccessFeedback` helper was removed.

Intermediate saves inside one action are marked `__suppressSuccessFeedback`
(the final KYB save before submit, the resume edit before confirm), so only
the final result is announced. The admin queue drawer now names the decision
(approved, rejected, more information requested, cleared, confirmed). Job
draft/publish success moved to the global popup; that page's local dark toast
now carries only errors. "Mark all as read" and dismissing a notification
also announce themselves.

Validated with workspace TypeScript diagnostics and a script check that every
`builder.mutation` has a map entry. Browser checks omitted for manual testing.

---

## 2026-09-25 — dashboard links land on the right section or tab

College dashboard quick actions now deep-link to their section rather than the
top of the Students page: "Issue a referral code" opens
`/college/students#referral-codes` and "Bulk upload a roster" opens
`#bulk-upload`. "Hired via platform" opens `/college/analytics#hires`.
`lib/hooks/use-scroll-to-hash.ts` scrolls to the hash only once the target
page's data has loaded; Next's own hash scroll runs before the skeletons above
the target are replaced, so it lands in the wrong place.

The admin dashboard's "Integrity flags" card opened the Queue on its default
KYB tab, because the tab lived only in Redux. The Queue page now honours
`?tab=kyb|integrity` and the Users page `?segment=candidates|employers|institutions`;
the dashboard links "KYB awaiting review", "Integrity flags" and "Active
employers" to the matching tab.

Validated with workspace TypeScript diagnostics. Browser checks were omitted
for manual testing.

---

## 2026-09-25 — consistent bottom padding on every table page

Admin Users, Queue and Settings tables ran flush to the bottom of the page:
`PortalShell` gave tabbed pages (settings, queue, users, disputes) `py-0` so
their tab bars could sit against the header, which also removed the bottom
gutter. Those pages now get `pb-4`, matching the `p-4` every other portal page
and every student page already has.

The per-page workarounds that would have stacked on top of it were removed:
Disputes' `pb-6`, the employer settings `py-4` (now `pt-4`), the college
settings `py-5` (now `pt-5`), and `pb-10` in the college Users and Billing
tabs. Candidates keeps its fixed pagination footer and Applications its own
`p-4`, as both already had a bottom gutter.

Validated with workspace TypeScript diagnostics. Browser checks were omitted
for manual testing.

---

## 2026-09-25 — employer and college dashboard cards are interactive

Employer and college dashboard cards now use the shared lift, border and shadow
hover treatment. Employer metric cards link to Jobs or Applications, and each
top-job row opens Applications filtered to that job. College metric cards link
to Students or Analytics, while the score-distribution and cohort-activity
cards open Analytics. Quick-action cards retain their existing destinations
and now use the same hover and keyboard-focus treatment.

Non-navigating dashboard panels also receive the visual hover treatment for
consistency. Copying the college dashboard referral code now uses the global
success popup.

Validated with workspace TypeScript diagnostics and focused source review.
Browser and Playwright checks were omitted for manual testing.

---

## 2026-09-25 — successful frontend actions use one global popup

The web frontend now mounts one accessible success popup at the application
root, using the existing green bottom-right presentation across the admin,
employer, college and candidate surfaces. Successful RTK Query mutations,
direct API-client mutations and authentication actions all feed that popup.
Existing admin and employer-specific success messages are bridged into the
same component instead of rendering separate notification styles.

Local successful actions that do not call a mutation are also covered:
save/unsave job, audited candidate and application opens, referral-code copies
and the roster-template download. Internal resume-upload steps and intermediate
saves inside compound submissions are suppressed so a partial operation cannot
produce a misleading success message.

Validated with workspace TypeScript diagnostics and focused source review.
Browser and Playwright checks were intentionally omitted at the request of the
manual tester.

---

## 2026-09-24 — admin filter tabs reset search

Switching between the Skills and Cities tabs in Admin Search Filters now clears
the search field and immediately restores the unfiltered query for the selected
tab. The internal catalogue-version placeholder beneath both table headings was
also removed.

Validated with targeted ESLint, `npx tsc --noEmit`, and `git diff --check`.

---

## 2026-09-24 — admin filter search uses readable entered text

The Admin Search Filters search field now applies the intended dark foreground
color to entered text while retaining the lighter placeholder treatment.

Validated with targeted ESLint, `npx tsc --noEmit`, and `git diff --check`.

---

## 2026-09-24 — admin filter search uses descriptive placeholders

The Admin Search Filters search field now uses explicit, tab-specific copy:
`Search by skill name or alias` for Skills and `Search by city name or alias`
for Cities. The same text is also the input's accessible label.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, and
browser checks of both tab states.

---

## 2026-09-24 — search-filter tables support selectable page sizes

The Skills and Cities tables in Admin Search Filters now expose the shared
rows-per-page dropdown with 10, 25, 50 and 100 options. Ten remains the initial
page size; changing it resets cursor navigation to page one and sends the
selected value as the API limit.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, a
production `npm run build` covering all 39 app routes, and a browser check that
all four options render and selecting 25 requests `limit=25`.

---

## 2026-09-24 — search-filter dialogs include field placeholders

The admin Search Filters Add/Edit dialog now gives every editable field an
example placeholder: label, city state code, aliases and sort order. Skill and
city examples are contextual, and a new option leaves sort order visually empty
with `0` as its placeholder while preserving zero as the default submitted
value. The Bulk Import dialog retains its existing format-specific placeholder.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, and a
production `npm run build` covering all 39 app routes.

---

## 2026-09-24 — cohort distribution displays proven zero counts

The college dashboard now displays `0` instead of a dash for a score band when
the scored-student total proves that all otherwise-null distribution cells are
zero. A null that could still represent a privacy-suppressed small cell remains
hidden, so the display improvement does not weaken the college analytics
privacy floor.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, and a
production `npm run build` covering all 39 app routes.

---

## 2026-09-24 — rejected disputes have a separate admin tab

The admin Disputes page now shows Open, Resolved and Rejected as three distinct
tabs. Resolved and Rejected each request their exact backend state with an
independent ten-row cursor paginator, loading/count state, retry path and empty
message; rejected cases are no longer grouped under the Resolved label.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, a
production `npm run build` covering all 39 app routes, and a browser check that
the Rejected tab renders and becomes active when selected.

---

## 2026-09-24 — audit trail uses animated loading indicators

The admin Disputes audit trail now shows the shared animated spinner instead of
list skeletons during both its initial request and cursor-based continuation
requests. Initial loading remains centred in the audit panel, while continuation
loading appears beneath the retained timeline entries.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, and a
browser check confirming the animated `Loading audit events...` status appears
without audit skeleton rows.

---

## 2026-09-24 — admin search filters use cursor pages and action dialogs

The admin Search Filters page now uses the shared `DataTable` and requests a
fixed ten options on its first page and every subsequent cursor page.
Previous/Next navigation retains the server cursor history and resets to page
one when the option kind, search text or inactive filter changes. Loading a
page renders ten structural table skeletons, and the table no longer displays
the internal sort-order column.

Add, edit and bulk-import forms now open in a reusable accessible modal instead
of expanding inside the page. Switching an option off or reactivating it uses
the existing confirmation dialog, and validation or request failures remain
visible in the active dialog without closing it. The reusable confirmation
dialog now also accepts in-dialog content and prevents Escape from closing it
while its action is running.

Validated with targeted ESLint, `npx tsc --noEmit`, `git diff --check`, and a
production `npm run build` covering all 39 app routes. Browser checks confirmed
the initial `limit=10` request, ten-row loading skeleton, shared table headers
without Order, and separate Add, Bulk Import and status-confirmation dialogs.

---

## 2026-09-24 — applications job filter loads options on open

Opening the employer Applications job filter now immediately requests the first
ten jobs without requiring search text. The custom select keeps those options
visible, requests the next cursor page when its menu reaches the bottom, and
appends the new jobs without replacing those already shown. Searching remains
server-backed: each debounced term starts a fresh ten-job cursor sequence.

The shared cursor accumulator now supports deferred first loads and invalidates
an in-flight continuation when its query changes. The shared searchable select
also exposes optional open-state and end-of-menu callbacks plus a separate
loading-more row, so other select users retain their current behavior.

Validated with targeted ESLint, `npx tsc --noEmit`, and a production
`npm run build` covering all 39 app routes. Browser network output confirmed
that opening the menu requests `/employer/jobs?limit=10`; the hosted API's CORS
response prevented completing the mocked continuation check in that session.

---

## 2026-09-24 — college institution type uses the shared dropdown

The Institution type field in College Settings now uses the shared custom
dropdown instead of the browser-native select. It preserves the empty
"Select a type" choice, the existing institution codes and profile save
behavior, while matching the height and full-width layout of the adjacent
institution-name field.

Validated with targeted ESLint, `npx tsc --noEmit`, and a production
`npm run build` covering all 39 app routes.

---

## 2026-09-24 — admin disputes and audit use cursor navigation

The admin disputes page now requests both active (`OPEN` + `IN_REVIEW`) and
closed (`RESOLVED` + `REJECTED`) queues as server-ordered cursor pages of ten.
The backend dispute endpoint accepts an explicit `state_group=ACTIVE|CLOSED`,
so the closed tab no longer merges two unrelated 100-row cursor streams in the
browser. Both tabs now use Previous/Next cursor navigation with a fixed
`limit=10`, and each tab has its own loading and error state.

The tab counters render compact skeletons while their current page is loading
instead of briefly displaying zero. The audit trail requests ten rows initially
and now observes a sentinel inside its own scroll container, appending
`cursor=...&limit=10` pages as the user approaches the bottom. Initial and
continuation failures are visible and retryable.

Validated with targeted frontend ESLint, `npx tsc --noEmit`, a production
`npm run build` covering all 39 routes, backend Ruff and mypy, and both legal
vocabulary checks. The focused database-backed admin tests were selected but
could not start because Docker Desktop (and therefore local Redis) was not
running; the new grouped-state cursor coverage remains in the integration
suite for CI.

---

## 2026-09-24 — candidate filter APIs use structural skeletons

The employer candidate filter sidebar no longer shows loading prose followed by
empty option groups while its catalogue request is in flight. Score bands,
skills, the state selector, locations, experience and add-on filters now render
row, pill and field skeletons in the same spaces as their loaded controls. A
background catalogue refresh keeps the current controls visible and shows a
small shimmer in the filter header.

Skill and city suggestion requests also render pill/row skeletons beneath their
search fields while preserving already selected values. This avoids flashing an
empty suggestion area during the search debounce/request transition.

The location state picker now uses the shared custom dropdown instead of the
browser-native select. Its compact trigger, constrained scrolling menu, selected
option check and accessible name are consistent with the other portal filters.

Validated with targeted ESLint, `npx tsc --noEmit`, and a production
`npm run build` covering all 39 app routes.

---

## 2026-09-24 — employer applications load ten at a time

Opening `/employer/applications` now immediately requests
`GET /employer/applications?limit=10`. Each pipeline column keeps its own
vertical scroll, and reaching the end requests the next organisation-wide
cursor with the same limit and appends the returned applications. A scroll
gesture also works when a column is not tall enough to overflow; if a fetched
page adds cards only to other stages, the interacted column continues through
the cursor until it moves away from the end or no page remains. The explicit
load-more button remains as a keyboard and sparse-column fallback.

Validated with targeted ESLint, `npx tsc --noEmit`, and a production
`npm run build` covering all 39 app routes. A browser test against mocked cursor
responses observed the initial `?limit=10` request and then
`?cursor=...&limit=10` after a downward wheel gesture; the board count changed
from one loaded application to two without replacing the first card.

---

## 2026-09-24 — route skeletons keep the final page position

Frontend route loading states now use the same left edge, width, tab height and
content grid as the pages they replace. This removes the visible jump where the
employer settings skeleton first appeared in a centred 720 px column and then
moved left when the page loaded. The same loading-only centring was removed
from college/admin settings, the admin queue/users/disputes pages, the employer
jobs list and the create/edit job forms.

The college dashboard and employer jobs list now live in pathless overview/list
route groups. Their parent loading boundaries previously covered every nested
route, so a dashboard or jobs-table skeleton could flash before a college
subpage or job form displayed its own fallback. Job create/edit also share one
form skeleton, including the edit page's client-side data wait, instead of
switching through a centred text loader.

Validated with targeted ESLint, regenerated Next route types,
`npx tsc --noEmit`, and a production `npm run build` covering all 39 app routes.
Browser verification at 1366 px showed the employer settings form skeleton at
the final content edge (`x=248`, previously `x=439`) and confirmed that job
create and college settings now paint their form skeleton first. Full frontend
lint remains blocked by five unrelated existing errors in college billing and
settings plus the student score ring and shell.

---

## 2026-09-24 — employer job and skill selectors search on demand

The Applications job filter no longer fills its dropdown from the currently
loaded application page. The menu now has a search field and requests matching
job names from `GET /employer/jobs?q=...`; without a search it keeps only
`All jobs` and the currently selected job. Requests use the shared debounce,
and loading, empty and API-error states are explicit.

The create/edit job form no longer carries a hard-coded skill list. Its
required-skills field searches
`GET /employer/discovery/filters/skills?q=...`, keeps chosen skills as
removable chips, and still permits a valid skill outside the curated catalogue,
as the backend contract requires.

Validated with targeted ESLint and an isolated `tsc --noEmit` program covering
the changed dependency graph. The full frontend type-check remains blocked by
the pre-existing `achievements`/`ResumeSectionKind` error in
`features/student/onboarding/components/review-step.tsx`. The shared browser
session could not complete an authenticated interaction check because its
employer API requests returned 401.

---

## 2026-09-24 — college students list uses a 10-row cursor

The college portal now sends `limit=10` and the current `cursor` to
`GET /college/students`. The student table renders the returned page directly
and provides Previous/Next controls backed by the API's `next_cursor`; it no
longer requests 100 students and paginates that partial result in the browser.
The page size is intentionally fixed at 10, so this table does not show a
rows-per-page selector.

Validated with `tsc --noEmit`, targeted ESLint, and an authenticated request
against the configured backend, which returned 200 for
`/college/students?limit=10`.

---

## 2026-09-24 — college roster rows use backend pagination and filters

The roster preview in the college portal now uses the cursor contract from
`GET /college/roster-imports/{import_id}/rows` instead of requesting the first
100 rows and paginating that partial result in the browser. The API adapter
preserves `next_cursor` and sends the selected `row_state`, current `cursor`
and chosen `limit`. The modal uses the shared cursor-pagination controls,
offers 10/25/50/100 rows per page, and resets to page 1 when the import or row
state changes.

Validated with `tsc --noEmit`, targeted ESLint, and the running college portal:
a 15-row import showed rows 1–10 and 11–15 on separate server-backed pages,
and selecting the empty INVALID state reset the table to page 1.

---

## 2026-09-24 — candidate sign-up on the web, from the app design

`/signup/student` is the candidate app's first-run flow (the design's "Try it",
"The score" and "Keep it" screens), rebuilt as a website that works on a
laptop. The step sits on the left and a sticky context panel on the right;
below `lg` it collapses to one column. The login page links to it. No backend
change.

Welcome → language → how it works → **account** → about you → resume
(upload, paste or form) → reading → check and correct → confirm → scoring →
the existing `/student/score` screen.

- **The account comes before the resume**, unlike the design. Every
  `/candidate/resume/*` route needs a candidate (the client reversed guest
  parsing on 2026-08-27), so "try it without an account" cannot exist.
- **Email, not phone OTP.** The design's phone screen predates the 2026-09-18
  decision. `app/api/auth/signup` now takes `pool: CANDIDATE`, with its own
  deterministic dev subject, so the same email resumes the same account. A
  signed-up candidate is not in `accounts.json`, so `/login` cannot sign them
  back in. They return through the sign-up page, and the login error says so.
- **Language** is saved as the notification locale (`PATCH
  /notifications/preferences`). The web UI itself is still English only.
- **Name and city** use `PUT /candidate/profile/name` and `/location`, with the
  backend's alphabet (letters, marks, `. ' -`). The 36 state codes are copied
  from `app/core/reference.py`.
- **Review** renders `sections` as cards. Unclear skills, languages and
  certificates open the "Fix this skill" sheet. Fixes replace the item inside
  the section's own text, matched between separators so "Java" never edits
  "JavaScript", so layout is kept. Any change is sent once as a `sections`
  edit (a new version), then that version is confirmed. A retry after a
  failed confirm reuses the version the edit already created. Structured
  (form) versions are corrected through the form, as a `structured` edit.
- **Scoring** polls `GET /candidate/score/me` and only counts a score computed
  after this confirmation. **Seeing the score is pay-first (R13)**: a new
  candidate with no subscription or college seat gets 402, and the screen then
  says the resume is saved and needs a subscription. By decision, no checkout
  was built into this flow.
- The design's images are not in the repo. The hero and step art are built
  from shapes and icons, and none of them is a dial or gauge.
- The screens up to the email step were checked in a browser at 1366×768.
  Everything after it needs a real account and was not run against a backend.

---

## 2026-09-24 — search boxes wait for the user to stop typing

Every search box that calls the API now waits until typing has stopped for
**2 seconds** (`SEARCH_DEBOUNCE_MS`, `frontend/lib/hooks/use-debounced-value.ts`)
before sending a request. Before this, `useDeferredValue` sent roughly one
request per keystroke. It covers the student job feed, employer jobs,
employer candidate search and its skill and city suggestions, admin users,
and admin search filters. Clearing a box applies at once.

- While a suggestion box is waiting, the list already on screen is narrowed
  locally and the "add this skill/city" option follows the typed text, so the
  panel still reacts to every keystroke without a request.
- Candidate search keeps the box's text locally and commits it to the store
  only once it settles. The store resets the cursor, so committing on every
  keystroke would refetch the old search's first page.
- `useCursorPagination` now resets during render instead of in an effect. The
  effect let one request go out with the new filters and the old page's
  cursor before the reset landed.
- Team and college roster search filter in the browser and call nothing, so
  they are unchanged.

---

## 2026-09-24 — employer sign-up with step-by-step KYB (frontend)

`/signup/employer` takes a new employer from nothing to a KYB submission, one
step at a time: account, organisation, then **one step per section of the
published KYB form** (`GET /employer/kyb/form`), a review, and submit. The
login page links to it. No backend change.

- **The form is rendered from the definition, not hard-coded.** Labels,
  types, required flags, patterns, max lengths, help text and option lists
  all come from the API, so a new `FORM_VERSION` renders unchanged. Fields
  marked `public` are badged "Shown to candidates".
- **Every step saves** (`PUT /employer/kyb/answers`, that section's fields
  only; blanks are sent as `null` to clear). Submit saves every section once
  more and then calls `POST /employer/kyb/submit`, because a section edited and
  then left through the step list was never saved on its own. Client checks
  mirror `app/core/forms.py`; the server stays the authority, and a
  `kyb_answers_invalid` refusal marks every listed field and jumps to the
  first failing step.
- **Documents** go ticket → raw PUT to the presigned URL → `complete`. Uploads
  are serialised and block navigation until they finish; a
  `kyb_document_rejected` reason becomes its own message.
- **Resuming.** A signed-in owner lands on the first incomplete step. A
  non-editable submission (SUBMITTED, UNDER_REVIEW, APPROVED) shows its status
  instead; MORE_INFO_REQUIRED shows the reviewer's note above the form;
  REJECTED offers a new submission with the old answers prefilled (documents
  must be uploaded again, because the next save starts a fresh draft).
- **Sign-up is local-dev only, like sign-in.** `app/api/auth/signup` mints a
  BUSINESS-pool token through `/auth/dev/token`, with a subject derived from
  the email, so signing up again with the same address resumes the same
  account. The deployed path is Cognito `SignUp` → code → MFA, which the web
  app does not implement yet; with local tokens off the route answers 503.
  A signed-up employer is not in `accounts.json`, so they return through
  `/signup/employer`, not `/login`.
- Not runtime-tested against a backend in this session; `tsc` and `eslint`
  pass.

---

## 2026-09-24 — frontend search filters use the curated catalogue

The employer Candidates screen no longer carries its own skill, city, band,
badge or experience lists. It reads `GET /employer/discovery/filters`, uses
the skill and location suggestion endpoints while the employer types, and
still offers the backend-supported free-text option when a spelling is not in
the catalogue. State, multi-city selection and the limits returned by the API
are enforced in the panel. Candidate pages now default to 10 rows.

The admin portal now has `/admin/search-filters`, visible in its navigation.
PLATFORM_ADMIN and SUPPORT_AGENT can list active or inactive skills and
cities, search them, create one, bulk-import up to 500, edit aliases/state/
featured/order, and switch an option off or reactivate it. The page calls the
existing `/admin/search-filters` APIs; it never deletes an option. Successful
mutations invalidate the employer filter catalogue cache.

The candidate list treats every in-flight search as loading, not just the
first request: changing a filter, page or page size replaces the cards with a
skeleton and announces "Updating candidates..." until the response arrives.
Unsupported stale page sizes are normalised to the 10-row default, and the API
adapter also defaults an omitted limit to 10.

Opening a candidate now shows a responsive profile dialog built from the
reveal response: name, display score and band, experience, location, contact
details, skills and completed add-ons. The dialog opens immediately with a
layout-matched skeleton, has an explicit retry state, closes from the backdrop,
button or Escape key, and keeps the score as text rather than a gauge.

---

## 2026-09-24 — employer dashboard uses its aggregate APIs

The "Top jobs by applicants" rows are summary metrics, not navigation. They
now render as non-interactive content instead of buttons and no longer open a
job when selected.

The frontend now reads `GET /employer/dashboard` for its job and pipeline
counts and top jobs, plus `GET /employer/dashboard/activity` for the recent
activity feed. It no longer loads or reconstructs dashboard data from
`GET /employer/jobs`. Subscription status remains a separate request because
the aggregate endpoints are paywalled and do not return the access-window end.
Unpaid employers do not call either paywalled dashboard endpoint.

Recent activity uses the endpoint's cursor as an infinite query. The first 10
events render immediately; scrolling within the feed fetches and appends each
next page, with an in-feed loading indicator and no duplicate jobs request.

---

## 2026-09-24 — the candidate search filters get a catalogue staff curate

Asked for by the frontend against the Candidates screen: the filter panel
(band, skills, location, experience) had nothing to load its options from,
and skills and locations needed a typeahead with "add your own".

**Employer side** (owner/recruiter, subscription, own rate limit
`discovery.filters` — 120/min per person, deliberately *not* the
organisation's `discovery:search` pages, which the panel used to burn):

- `GET /employer/discovery/filters` — bands, badges, experience steps
  (1/3/5/10), the 36 states, featured skills and cities, and the limits the
  search enforces. **No counts, anywhere** — a test walks every key.
- `GET /employer/discovery/filters/skills?q=` and `/filters/locations?q=&state=`
  — exact, then starts-with (label, then alias), then contains.
- `GET /employer/discovery/candidates` now takes **up to 5 `city` values**,
  any of which may match (skills are still all-of). A city filter is checked
  with the candidate's own city rule, so `Pune 411001` is 422
  `discovery_city_invalid` instead of silently matching nobody.

**Why aliases, not just a list.** Skills are whatever Layer 1 wrote and
match by exact key; cities are whatever the candidate typed. "Forklift
certified" never met "forklift operation", nor "Bengaluru" "Bangalore". A
value that names an option (label, key or alias) now searches every spelling
of it — per skill `skill_keys && group`, the same GIN index; for cities an OR
of trigram contains-matches. **Anything else searches exactly as before**,
including the trigger's un-collapsed inner spaces, so the catalogue only adds
reach.

**Staff side** — capability `search_filters`, PLATFORM_ADMIN **and
SUPPORT_AGENT** (client, 2026-09-24): list, create, import (`/import`, ≤500, all
or none), get, PATCH. Every change is an audit row
(`search_filter_option_created` / `_updated`); a no-op PATCH writes none.

**Decisions worth knowing:**

- **A table, `search_filter_options`, not a `config_values` row.** Per-item
  edits by two staff would clobber whole-document versions, and the list will
  grow. Owned by `discovery`; the admin service adds the audit row.
- **Switched off, never deleted** (the app role has no DELETE). An inactive
  option leaves the panel and typeahead and stops expanding, but its label
  still searches as plain text, and it keeps its spellings.
- **One spelling, one option per kind**, active or not: unique `(kind, key)`
  plus an alias check under a per-kind advisory lock. 409
  `search_filter_option_conflict` names the spelling.
- **Suggestions come from the catalogue, never from candidates' skills.** A
  rare skill in a dropdown tells an employer someone has it.
- **A city must name its state; a skill cannot.** CHECK-held.
- Starter lists (89 skills, 67 cities) are **ours** —
  `discovery/catalogue.py`, `FILTER_CATALOGUE_VERSION = placeholder-…`, a
  test holds the prefix. `scripts/seed_filter_options.py` writes only options
  none of whose spellings exist, so it never undoes console edits; it now
  runs in `reset_local_db.sh` and the prod `migrate` step. **The baseline
  gained the table, so the EC2 database needs a reset** (agreed).

Known limit: two same-named cities in different states (Aurangabad MH/BR)
cannot both be options, because the search filters by city name. Filter by
`state` alongside.

---

## 2026-09-23 — the pipeline list no longer needs a job

Raised by the frontend against the Applications board: "All jobs" was a
`GET /employer/applications?job_id=…` per job, merged on the client, about
fifteen requests for one screen. `job_id` is now **optional**. Without it the
list spans every job the organisation has, in one oldest-first order, and the
stage filter and cursor behave as before. The response item is now
`EmployerApplicationListItem`, which is the summary plus `job_title` and
`job_location`, so the cards need no second lookup. The change is additive:
existing callers passing `job_id` see two new fields and nothing else.

The frontend now uses that contract. It always makes one organisation-wide,
paginated applications request without `job_id`; selecting a job filters the
loaded rows locally and does not start another applications request. It no
longer walks the jobs list or merges a separate cursor per job, and each card
gets its job title/location from its own application row.

The Applications tab also no longer loads the jobs catalogue or automatically
reveals every candidate on the page. Its filter options are derived from the
application rows, and cards remain honestly masked because this response does
not contain a name or score. Opening an application still uses the
applications detail endpoint; no jobs or candidate-profile request is made on
page load.

Large application pipelines now follow the backend's single organisation-wide
keyset cursor in pages of 50. Reaching the end of any stage column or using the
visible "Load next 50" control sends the returned `next_cursor`, fetches
exactly one next page and re-buckets those rows into their stages; it does not
start a cursor per job or stage. The loaded count and remaining-page state are
visible. DECISION, WITHDRAWN and EXPIRED are represented explicitly so every
backend application stage remains visible rather than disappearing from, or
being mislabeled in, the board.

The application card no longer renders a "Masked" status pill when its list
row has no score. The header keeps its normal spacing and only shows a band
badge when genuine band data is present.

The employer sidebar's Applications badge now reads
`/employer/dashboard`'s authoritative `applications.open` aggregate instead of
counting whichever cursor pages happen to be loaded in Redux. It therefore
matches the full open pipeline across jobs and stages, and application
mutations refresh it through the shared `Application/EMPLOYER_LIST` tag.

The employer Subscription tab now uses a layout-matched loading skeleton for
the current-subscription panel and its three plan cards instead of collapsing
to a small spinner while the subscription and plan queries resolve.

The employer dashboard's fourth metric now shows the backend's live
`applications.new_last_7_days` value instead of repeating the subscription
expiry already shown in the portal header. The card is labelled "New
applications" with a "Last 7 days" qualifier.

The admin dashboard frontend contract now matches the backend `AdminDashboard`
schema. `oldest_waiting` uses `type` plus its organisation/candidate/party
identifiers instead of nonexistent `queue` and `label` fields; throughput uses
`intake`; platform totals use `jobs_published` and `hires`; and capability-
hidden queue sections are nullable. This fixes the `initialsOf(...).split`
runtime crash and the totals/chart values that were previously becoming
undefined or `NaN`.

The Admin Users drawer now opens candidates through
`GET /admin/candidates/{user_id}` instead of returning `null` for the entire
candidate segment. It presents the audited candidate drill-down's profile,
masked contacts, display score and band, resume counts, employer visibility,
application stages, integrity signals, college links and disputes. Tenant-only
suspension and seat-allocation controls remain limited to employer and college
drawers.

The admin dashboard now shows layout-matched skeletons for Platform totals and
Intake vs cleared during both route streaming and the client dashboard query.
The totals placeholder contains all six rows, and the throughput placeholder
preserves the chart header, fourteen paired bars and footer instead of briefly
showing empty-state production panels while data is loading.

The college dashboard header seat widget now receives the seat query's loading
and refetching state. Until `GET /college/seats` responds it renders a compact,
non-clickable skeleton matching the final widget instead of displaying
temporary `0 / 0` usage.

The College Students tab now applies the same request-aware loading treatment
to every API-backed section. The header seat widget, student table, link-state
counts, roster imports and referral codes show layout-matched skeletons during
initial requests and refetches; static filters, invitations and CSV upload
remain available without waiting for unrelated reads. Its route-level fallback
also covers the roster-import and referral-code panels.

The Link states loading treatment now replaces each complete state card rather
than only swapping its number for a small block beside a live icon and copy.
Three equal-height, colour-matched placeholders preserve the final card layout
and avoid the visually broken mixed loaded/loading state.

Every student portal route now shares one responsive, 1280px-capped content
container instead of narrowing selected detail, score, notification and add-on
pages to 768px or 1024px. At ordinary laptop widths, the job and application
detail screens now use the same 16px content gutter as the board and the rest
of the portal, without horizontal overflow on mobile.

The student board, application detail, job detail and profile now use
layout-matched skeletons while their client queries resolve. Application
detail, job detail and profile also have route-level loading fallbacks. The
board keeps its skeleton at the query boundary rather than a parent
`loading.tsx`, because a parent fallback would incorrectly replace the nested
application-detail skeleton on direct loads.

The student header now uses the same notification centre as the admin,
employer and college portals. The bell opens the shared paginated dropdown
with unread state, mark-all-read and dismissal behavior instead of navigating
to a duplicate full-page implementation. The old `/student/notifications`
URL redirects to the student home screen for existing bookmarks.

The student dashboard now uses layout-matched skeletons for every asynchronous
area: the greeting, resume-score card, both add-on cards and the eligible-jobs
grid. Loading no longer exposes temporary labels such as "Loading score",
"Loading jobs", "Unavailable" or zero sessions while those requests are still
in flight, and the skeleton layout has no horizontal overflow.

The student Jobs feed now requests cursor pages of 10 and automatically loads
the next page as its end sentinel approaches the viewport. The manual
"Load more" control is gone; next-page requests append to the existing cards
and show card-shaped skeletons. A failed next page keeps the jobs already
loaded and offers an explicit retry instead of replacing the feed with a
full-page error.

College Settings now fetches data on demand by active surface instead of
subscribing every mounted component to every settings query. The shared header
requests seat usage, College profile requests only the organisation, Users
requests only the team, Seats & payment requests seats, subscription and plans,
and the Onboarding form remains mounted and fetched only on its own tab.

The Admin Users college drawer now presents the complete audited college
drill-down in compact sections: institution and verification dates, subscription
period, connected and individually visible students, seat utilisation and plan
allowance, team roles, referral activity, roster imports, invitations, disputes
and suspension state. The seat editor is initialised from the returned
allocation instead of `0`, validates the live used-seat floor and plan ceiling,
and disables updates until the value is both valid and changed.

- **New index `ix_applications_tenant_created (tenant_id, created_at, id)`**,
  in the model and therefore in the baseline. `ix_applications_job_stage`
  starts with `job_id` and cannot serve a list across jobs. It is a hot path in
  `test_index_review.py`. **Existing databases (Render, EC2) need a rebuild or
  a hand-run `CREATE INDEX CONCURRENTLY`**, because there are no incremental
  migrations.
- The cross-tenant invariant now also lists without a job and asserts none of
  the other organisation's applications or jobs come back.
- **The 429 that prompted this was not a rate limit.** The Render deploy had
  no reachable Redis (`/api/v1/health/ready` → `redis: down`). The fail-closed
  limits (search, reveal, threshold preview, discount codes, analytics,
  privacy) answer `429 rate_limit_unavailable` in that state, and the global
  tier fails open, so nothing else looked broken. Fixing it means setting
  `REDIS_URL` on the service. No code change is needed.

## 2026-09-23 — `GET /employer/jobs` is paginated

Reported by the frontend: `?limit=10` returned every job. The route never
declared `limit`, so FastAPI dropped it, and the service always read up to a
fixed 100 (`MAX_JOB_LIST`, now gone). It was the only list in the API without
a cursor.

It now takes `limit` (1–100, default 50) and `cursor`, keyset on
`(created_at, id)`, and returns `Page[JobListItem]`. **That is a breaking
change to the response** — a bare array became `{ items, next_cursor, total }`
— made in the backend only, by decision; the frontend in `frontend/` still
reads an array (`store/employer/jobs/jobs.api.ts`) and is the frontend
developer's to move. The dashboard and applications screens that want every
job must follow `next_cursor`. The cursor's timestamp key is `c`, not the
board's `p`, so a `/candidate/jobs` cursor is refused here rather than
silently misread. No new index: jobs per tenant are few and
`ix_jobs_tenant_status` bounds the scan.

`main` paginated the same route independently, with the same shape and cursor
key, and added `q`, a server-side search over title and location. The merge
takes `main`'s implementation. This branch contributes the tests in
`test_jobs.py`, which pass against it.

## 2026-09-23 — the admin console can list candidates

Reported: `GET /admin/tenants?type=CANDIDATE` answers 422. That is correct,
since a candidate is not a tenant. The real gap was that the console had
no way to *find* a candidate at all: `GET /admin/candidates/{user_id}` needed
an id nobody could look up.

**`GET /admin/candidates`**: candidate accounts, newest first, filtered by
`status`, `q` (part of the full name) and `email` (the exact address).
Rows carry id, status, name, city, state, masked phone and email, created_at.
Documented in `backend-guide/13` §4.

### Decisions worth knowing

- **Same capability as the drill-down (`candidate_drilldown`)**: whoever
  may open a candidate may find one. Not a new capability, so the two cannot
  drift apart.
- **Audited, where `/admin/tenants` is not**: every row names a person. One
  `admin_bypass_session_opened` row per page, `view: candidates`. **The search
  terms are not in the metadata**, only `by_name` / `by_email` flags; a
  name or an address is personal data, and the audit log holds ids.
- **The row is for picking, not reading**: no score, band, CV, subscription
  or application counts. All of that stays behind the drill-down, which
  audits the one person opened.
- **`email` is exact, not partial**, so it cannot enumerate a domain. `q`
  escapes `%` and `_`, like `/admin/tenants`.
- **Index `ix_users_pool_created (pool, created_at, id)`** on `users`, and the
  query is in `test_index_review.py` `HOT_PATHS`. **It is on the model, so
  only a rebuilt database has it.** Locally it was created by hand
  (`CREATE INDEX IF NOT EXISTS ...`). The EC2 database was built from the
  baseline before this change and will not get it from `alembic upgrade`. It
  needs the same statement run once, or the list scans `users` there.

---

## 2026-09-23 — the admin console gets a dashboard endpoint

Asked by the frontend team: KYB awaiting review, integrity flags, open
disputes, active employers, oldest items waiting, platform totals. The page
was built from the queue endpoints: a hundred rows of each, counted, shown
as "100+" past that, with two audited bypass sessions per load, "Candidates"
hard-coded to "Unavailable" and the intake/cleared chart given `[]`.

**`GET /admin/dashboard`**, one request, one audit row. Sections: `kyb`
(the R15 switch, awaiting review, awaiting the employer, oldest), `integrity`
(open by severity, **candidates held back** — people with an OPEN HIGH signal,
already out of search before anyone looked), `disputes` (open, in review,
unassigned, by kind), `organisations` (employers and colleges by status),
`platform_totals` (candidates, employers, colleges, published jobs,
applications, confirmed hires), `oldest_waiting` (five, across the queues),
and `throughput` (14 IST days of intake vs cleared). Documented in
`backend-guide/13` §0.5.

### Decisions worth knowing

- **A new capability, `dashboard`, for every staff role, and each queue
  section is null unless the caller holds that queue's own capability**
  (`domain.dashboard_sections`, read from `CONSOLE_ROLES`). A KYB reviewer's
  landing page does not count integrity signals they cannot open. Platform
  totals are for everyone: counts, naming nobody. `oldest_waiting` and
  `throughput` are drawn only from the sections shown.
- **Audited, through `_reveal`, once per load**: `oldest_waiting` names
  organisations and candidate ids. Added to `test_no_audit_row_means_no_reveal`
  and to `ROUTE_CAPABILITY`.
- **Auto-approved KYB is neither intake nor cleared** on the chart: it never
  waited on anyone. While `review_required` is false the KYB tiles read zero,
  which is true.
- Tests assert **deltas around one action**, never absolute numbers: the
  console counts the whole shared test database.

### A cost to watch

`throughput` filters `integrity_signals` and `disputes` on `created_at` and
`resolved_at`, which no index leads with, so it scans both tables per load.
Both are small now (one row per flagged CV, one per complaint). If either
grows, an index on `(resolved_at)` and `(created_at)` is the fix, and the
query shapes belong in `test_index_review.py` `HOT_PATHS` then.

---

## 2026-09-23 — the employer dashboard gets its own endpoint

Asked by the frontend team: active jobs, total applicants, top-k jobs by
applicants, and "recent activity — to be discussed", with more metrics to
come. The dashboard page was assembling these itself: the jobs list, then
**every job's applications paged through in full just to count them** —
one request per job per hundred applications, on every load. Two cards
("Candidates unlocked", "Credit balance") were hard-coded to 0.

**`GET /employer/dashboard`** answers it in one request, every tile counted
from one snapshot: jobs by state, applications (total, open, distinct
candidates, new in 7 and 30 days, by stage), what needs attention (unreviewed,
interviews to schedule and coming up, hires awaiting the candidate or
disputed, applications that will expire within a week), candidates revealed,
the top k jobs (1–20, default 5), the next five interviews, and 30 IST days
of applications per day. **`GET /employer/dashboard/activity`** is the pipeline
history across every job, newest first, cursor-paged, filterable by who acted.
Both: any employer role, behind the subscription like the pipeline.
Documented for app teams in `backend-guide/06` §8.

### Decisions worth knowing

- **It lives in `applications`**, mounted by `get_extra_routers()`. That is
  where the data is, and `applications.service` already calls `jobs.service`
  and `discovery.service`. In `employer` it would have closed an import cycle
  (`jobs.service` imports `employer.service`).
- **`expiring_within_7_days` is the sweep's own rule moved forward**
  (`domain.expiry_horizon`), read against the live `applications.expiry` row,
  so the tile and the sweep cannot disagree. A unit test holds the boundary
  to `expires()` itself. A bad config row is a 500 here as in the sweep.
- **The activity feed reads `application_events`, which has no RLS**, only
  through a join to `applications` under the tenant policy. A test shows
  another organisation's events never appear. No `note` and no candidate id:
  a feed is read at a glance by the whole team.
- **`candidates_revealed` counts distinct people** from the organisation's
  own `candidate_view_events` (`discovery.repository.revealed_counts`, added
  to `READS_NO_CANDIDATE`), as the caps do. Re-opening is not counted twice.
- **`applications_per_day` counts in `Asia/Kolkata`**, not `+05:30`: Postgres
  reads a POSIX offset with the sign reversed.
- Two new query shapes in `test_index_review.py` `HOT_PATHS`.

### Not built, deliberately

- **"Credit balance"** has no backend counterpart. There are subscriptions,
  not credits, and "credit" beside a score is close to the framing invariant
  6 exists to keep out. The card needs a product decision, not an endpoint.
- **Job-posted, reveal, KYB and purchase events are not in the feed.** The
  mock-up shows them; the ask said the feed is still to be discussed. Each is
  a different table with its own visibility rules, so it is a union to agree
  first rather than guess at.

---

## 2026-09-23 — the review screen reads a CV as sections, and edits it that way

Raised by the frontend team against the review design (cards for education,
skills, experience, a pencil on each, skill chips flagged "unclear"). An
uploaded or pasted CV reached the client as one `raw_text` string, so none of
those cards could be filled.

**`GET /candidate/resume/versions/{id}` now carries `sections`**: the text split
at recognised headings (`CAREER OBJECTIVE`, `Academic Qualifications:`,
`Skills: a, b`, ...) into eleven kinds, with skills, languages and
certifications also broken into `items`. A near miss of a known spelling is
`unclear` with a `suggestion` (`MS-Ofice` → `MS Office`); **an unknown skill is
not unclear**. Null for a structured version, whose `parsed` already has fields.

**`POST .../edit` takes `sections`** as a third shape beside `text` and
`structured`: every section in order, edited or not (one left out is deleted).
It is assembled into text, normalised like a text edit, and stored as
`raw_text`. Same version chain, same unconfirmed-until-confirmed gate.

### Why the text stays the scored thing

The obvious build — parse the upload into `ManualResumeRequest` and let the
client edit fields — is lossy. The form has nowhere for most of a CV's prose,
and that prose is what Layer 1 reads for achievement specificity, progression
and scope. A candidate fixing a typo on the review screen would quietly lose
points. So sections are a **view computed on every read, never stored**, and an
edit goes back to text. `sections.py` is pure and holds two properties in tests:
no line is lost by splitting, and splitting what was assembled gives the same
sections back. A heading we do not recognise stays a line in the previous
section's body — visible and editable, not lost.

A heading sent back must name its kind, and `header` can only come first;
otherwise the section would merge into its neighbour on the next read. Both are
422s.

### No model call, deliberately

A pre-confirm LLM extraction would give fielded entries (institution, marks) but
doubles model spend per upload while E17 is open, and there is no model wired by
default. The splitter is deterministic and free. Entries inside a section are
the client's to split on blank lines; percentages and colleges stay in the text.

**`resume/vocabulary.py` is ours** (`VOCABULARY_VERSION = placeholder-…`, held
by a test). It only decides whether to *ask*; nothing in it reaches scoring.

Not changed: a text edit of an upload (either shape) still drops the hidden-text
analysis, as `text` edits always have.

---

## 2026-09-23 — frontend production type-check restored

The frontend production build had three stale wiring errors after the broader
student contract fixes landed: the shared recent-activity component imported a
type from the college dashboard even though only the employer dashboard defines
that data, the job create/edit page called the shared API error formatter without
importing it, and the completed college billing slice was never mounted in the
root Redux store.

The shared activity component now owns its small rendering contract instead of
depending on either portal, job mutations use the existing centralized API error
formatter, and `collegeBilling` is registered alongside the other portal state.
The missing student formatter and RTK Query API modules were also restored from
their backend-aligned contracts, reconnecting the existing student components
and store barrel exports.
The root request interceptor was migrated from Next.js's deprecated
`middleware.ts` convention to `proxy.ts`; only the file and exported handler
name changed, so the host-based portal routing and matcher remain identical.
`npm run build` completes successfully, including TypeScript checking and static
page generation.

---

## 2026-09-23 — the employer's jobs list carries its own funnel

Raised by the frontend team against the jobs screen: the table draws a column
per pipeline stage, and there was no way to fill any of them but
`GET /employer/applications?job_id=…` once per row. Thirteen jobs, thirteen
requests, and nothing on screen until the last returns — so the columns were
rendering as zeros instead.

`GET /employer/jobs` now answers `JobListItem`: `JobResponse` plus
`application_counts` (`total`, and `by_stage` with every stage present).
**One aggregate across the page, not one query per job** — that is the whole
point of the change, and a `stage_counts` call per row would have satisfied
the frontend's ask while leaving the cost exactly where it was.

`by_stage` is **where applications are now, not where they have been**, so it
sums to `total`. The funnel reading — "reached this stage at some point" —
needs `application_events` and does not sum to anything; if the client ever
wants it, that is a different endpoint and a much heavier query. Said plainly
in the response docstring and in `backend-guide/05`, because the two readings
differ only on rows that have moved, which is to say not at all on a fresh
test fixture.

**The counts are on the list and nowhere else.** Adding them to `JobResponse`
would put them on `create`, `publish`, `pause` and `close` as well, where they
are either a guaranteed zero or an extra query nobody asked for.

### The direction of the dependency, which is the only interesting part

`applications.service` already imports `jobs.service`. Reaching back the other
way — `jobs` calling `applications` for the counts — makes the two modules
mutually dependent, and that mutual import is exactly what `module-privacy`
exists to prevent: it is what would make either one unextractable later.

So `jobs.repository` reads the `applications` table as a `table()` construct
rather than through its ORM model, and takes the stage names from
`applications.domain`, which is pure and imports nothing. Same shape as
`discovery` reading `scores` because it may not import `scoring`. Nothing new
in the graph: `lint-imports` keeps all ten contracts.

---

---

## 2026-09-22 — Mock interviews follow the candidate subscription

Removed the second, one-off interview payment from the mobile flow. The
backend already treats interviews as subscription-included
(`0002_interviews_in_subscription`): an active candidate subscription plus a
fresh passed device check starts a session with `purchase_id = NULL`; the
legacy `/candidate/interview/checkout` route remains deprecated for old
clients and historical payment records only.

The mobile flow is now:

1. Interview intro (no price) → **Test before interview**.
2. Device check passes → `POST /candidate/interview/sessions` immediately.
3. The returned session opens directly; an existing open session is resumed.

The obsolete interview payment sheet and briefing route were removed. The
intro says the tool is included in the active subscription and never opens a
second payment. The live local database was upgraded from `0001_baseline` to
`0002_interviews_in_subscription`; without that migration the new
`purchase_id = NULL` insert hits the old guard.

The network check had been requesting `/openapi.json`, but this API mounts its
schema at `/api/v1/openapi.json`; the 404 body was small enough to be
misclassified as a slow transfer. It now requests the correct URL and rejects
non-2xx responses before calculating throughput. Verified over the LAN:
`200`, 268,443 bytes, well above the server's 16 kbps floor.

Backend interview and evaluation integration tests: **18 passed**. Mobile
TypeScript passes; lint has no errors (12 pre-existing unrelated warnings).
The live verification call created subscription-included session
`d72ac98a-e075-4c36-a02e-4dff6e39293b` (session 2, `CREATED`) for the local
candidate; the app should resume it rather than create another.

---

## 2026-09-22 — Interview audio upload failed: LocalStack had no buckets

A recorded answer uploaded from the phone was refused `404`. The presign call
succeeded — S3 signing happens without touching the bucket — so the failure
only appeared at the `PUT`. LocalStack held **no buckets at all**: its state
had been lost while the container stayed up, so `init_localstack.sh`
(mounted at `/etc/localstack/init/ready.d/init.sh`, run at container start)
never ran again.

Recovery, and the thing to try first when any presigned upload answers 404:

```bash
cd backend && docker compose exec -T localstack bash /etc/localstack/init/ready.d/init.sh
docker compose exec -T localstack awslocal s3 ls   # expect six buckets
```

The script is idempotent. Verified afterwards that a presigned PUT succeeds
both as signed (`localhost:4566`) and through the LAN host the phone uses —
LocalStack does not reject the rewritten `Host`, so
`reachableStorageUrl` remains correct.

The mobile client now reads the storage refusal body and names the code, so
`NoSuchBucket` says so instead of showing a bare HTTP 404.

**The native audio player has no nullable source.** `AudioPlayer.replace(null)`
is rejected on Android ("Cannot assign null to not nullable type"), and the
rejection surfaced inside the send path, where it read as a failed upload.
Clearing a finished answer is now a pause and a rewind; only a new recording
replaces the source. Every player call is wrapped: reviewing an answer is a
convenience, and it must never fail the recording or the upload around it.
The three answer rules the server enforces on the stored object
(`answer_too_small`, `answer_too_large`, `answer_not_audio`,
`answer_duration_out_of_range`) now have candidate-facing messages, and the
app refuses to send a recording under a second rather than have the server
delete it.

---

## 2026-09-22 — Interview API probed (mobile UI not changed)

Live-tested `/candidate/interview` on the subscribed candidate
(`onlyritik10@gmail.com`). Offer, failed and passed device checks, checkout
without a check (`409 interview_device_check_required`), start without a
purchase (`409 interview_purchase_required`), stub payment settle, session
start, upload ticket, complete-without-bytes (`409 interview_answer_not_uploaded`),
finish-early (`409 interview_answers_missing`), and report-on-open
(`409 interview_session_not_completed`) all matched the documented contract.

Residue on that local account: one SUCCEEDED `INTERVIEW_SESSION` payment
(₹349) and an **open** session `e1e167bd-b0c6-47f0-a12d-d269537827fc`
(`SET_1_FOUNDATIONS`, `IN_PROGRESS`, all six answers still `PENDING`). There
is no abandon route; the next interview integration must resume it via
`open_session_id`. Mobile mock interview screens were not wired.

---

## 2026-09-22 — Mobile questionnaire integrated

Replaced the mobile "Attribute check" personality mock-up with the backend
questionnaire at `/candidate/questionnaire`. The app now loads the versioned
bank and saved answers, renders the four sections and all five API question
types, merge-saves with `PUT .../answers`, submits with `POST .../submit`, and
reads the section report from `GET .../report`.

The UI is driven by the response rather than a local question bank:

- SINGLE and MULTI use the option codes returned by the API.
- BOOLEAN stores a real boolean; NUMBER follows the backend's 0–100,000
  bounds; TEXT follows its 1,000-character bound.
- `PREFERRED_LOCATIONS` has no API options, so the UI accepts up to five
  comma-separated place names using the same no-digit/no-`@` validation.
- Every question remains optional; clearing sends `null`, which is the
  backend's documented delete operation.
- The report is only a read-back of shared answers. The invented personality
  type, dimension meters, role recommendations, 24 Likert questions and local
  scoring engine were deleted. The questionnaire remains worth zero points.

The Home card no longer says `FREE` or "24 questions"; it says "About 12
questions", then "View your answers" after submission. The bank still reports
`placeholder-1-2026-09-11`, so its wording remains client-placeholder content.

Live API validation covered load, merge-save, report label rendering (`true`
became "Yes"), and clearing with `null`. The temporary empty submission was
removed afterwards, restoring the candidate's original not-started state.
Mobile TypeScript and IDE diagnostics pass; the web route renders the new
intro and correctly shows `Authentication required` when opened without a
session.

## 2026-09-22 — Home greeting uses the candidate's name

Home no longer greets "Priya" with initials "PD". The greeting first name and
avatar initials come from `GET /candidate/profile` (`full_name` asked at
sign-up). Sign-up and login write that name into `AuthContext` so the header
is not empty while the request is in flight. The header date is today's IST
date.

**`candidate_profiles` was empty for every account**, which is why the header
still read "Hi" with the name wired up: the sign-up `PUT
/candidate/profile/name` was best-effort inside a `catch` that only logged,
so a single failure left the account with no name anywhere and nothing
retried it. That call now retries once and, if it still fails, hands the name
to `services/profile/pendingName.ts`.

`services/profile/name.ts` resolves and repairs: stored profile name, else
this session's sign-up name, else the structured resume form's name — then
writes it back, so an account created before this fix gets a name on the next
Home visit. The form fallback is the one the backend already uses for an
employer reveal (`resume.service.declared_name`), and it is safe for the same
reason: only the structured form carries a name, so nothing guesses one from
an uploaded or pasted CV. With nothing to resolve, the header reads "Hi" and
the avatar `?`, never a stand-in person.

The jobs list, score-gain chip and add-on prices on Home are still design
placeholders.

Validation: mobile TypeScript.

## 2026-09-22 — Local ATS scoring enabled end to end

The gitignored `backend/.env` now enables OpenAI Layer 1 extraction with the
chosen pinned snapshot `gpt-5.4-mini-2026-03-17`. The supplied OpenAI and
Sarvam credentials are local-only; Sarvam's provider remains disabled because
it transcribes mock-interview audio and is not part of resume scoring. A live
OpenAI request returned schema-valid resume facts without exposing the key.

`backend/scripts/dev_workers.sh` now runs the local Celery worker and enqueues
the outbox relay every two seconds (production uses EventBridge Scheduler). It
uses Celery's solo pool on macOS to avoid prefork initialization failures.

The first real worker run exposed a backend lifecycle defect: every synchronous
task wrapper used `asyncio.run`, creating a new event loop while retaining
SQLAlchemy's async pool from the previous delivery. The next task failed with
`Future attached to a different loop`. All task wrappers now use
`app/tasks/async_runner.py`, which keeps one event loop per worker process,
matching the lifetime of its database pool. A regression test holds that loop
reuse.

The API and worker were restarted, an existing pending confirmation was
retried successfully, and the next resume confirmed through the app completed
normally with current score **795**. Both runs relayed
`scoring.score_computed` and completed integrity; each value came from stored
OpenAI extraction plus deterministic scoring code, not a frontend constant.
The mobile poll now allows one minute because observed model calls took
8–16 seconds, while retaining an immediate "Continue without score" action.

Validation: live OpenAI extraction; API health; 121 focused task, relay and
scoring tests; Ruff and mypy over all task modules; mobile TypeScript.

## 2026-09-22 — Mobile notification permission

The onboarding notification screen now requests the real iOS/Android system
permission through `expo-notifications`, creates Android's high-importance
default channel, opts foreground notifications into the banner and notification
list, and synchronises the result with `PATCH /notifications/preferences`
(`push_enabled`). A permanent denial links to device settings; web explains
that notification-bar permission must be tested in the native app.

**`expo-notifications` is required lazily, inside a try/catch, never imported
at module scope.** Expo Go dropped push support in SDK 53 and the module throws
at import time there — and because presentation is configured from
`app/_layout.tsx`, that import took down the whole app before any screen
rendered. `services/notifications/device.ts` now loads it on first use,
exports `isExpoGo` / `supportsRemotePush`, and the screen shows a note in Expo
Go saying permission works but a server-sent notification needs a development
build.

This is permission and presentation, not remote push delivery. The backend
currently has no device-token registration endpoint, PUSH templates, or
Expo/APNs/FCM provider (`notifications.service._provider_configured` permits
only EMAIL and IN_APP). Those three backend pieces plus EAS project credentials
are required before a server event can enter a phone's notification bar.

Validation: mobile TypeScript and focused IDE diagnostics pass.

---

## 2026-09-22 (later still) — E32, E35, E30, and a fuzzer that earned its keep

Four items asked for: schemathesis, E32, E30, E31/E35.

### E32 — the erasure destroys the sign-in

`AdminDeleteUser`, plus the IAM grant. **Called before the database cascade,
and that ordering is the whole design.** `erase_candidate` replaces
`cognito_sub` with its SHA-256, so once it has run there is no identifier
left to delete by — only a hash that addresses nothing in the pool. Putting
the call first means every step before the cascade is retryable, so a Cognito
outage releases the request back to RECEIVED with the person's data intact
and still erasable. The other order destroys the data and leaves a sign-in
nothing can ever name.

Idempotent on `UserNotFoundException`, because the sweep retries and a second
attempt must not fail on work the first one finished. An account nobody ever
signed in to has no Cognito user, and none is asked for.

### E35 — the college is told before it commits, not after

A phone-only roster row is valid, is committed, is invited, and is then
recorded SKIPPED `NO_CONTACT`. The college had no way of knowing that a third
of their students would hear nothing.

The preview now reports `unreachable_rows`. **The count is derived, not
hardcoded**: `notifications.domain.roster_invitation_contact_fields()` reads
`plan_for` and DLT readiness, so the day SMS returns it answers
`{email, phone}` by itself and the warning disappears without anyone
remembering to remove it. A constant would have to be remembered by whoever
turns SMS back on, which is exactly the sort of thing nobody remembers.
Recomputed on every read, because which channels work is a fact about the
deployment and not about the file.

Whether email should be *required* at import is left alone: it refuses data a
college has, so it is their decision.

### E31 — closed, and narrower than it read

No code. The sweep is scheduled and the numbers are rows now, and the
remaining clause — "the nudge SMS is SERVICE_EXPLICIT and needs recorded DND
consent" — is **moot**: `NUDGE_TEMPLATES` is IN_APP and EMAIL only and a test
holds it that way, so no nudge goes near a DND number. Recorded as closed
with the condition that it returns with SMS, rather than inventing work to
fill the item.

### E30 — two of three

**Orphaned PENDING rows**, swept hourly. A worker that dies between the
decision transaction and the send leaves committed PENDING rows nobody owns.
An event-sourced message gets another chance when the outbox redelivers it;
**a nudge never does**, because its sequence number is already claimed — so
those rows sat for ever, with no error anywhere saying so. The sweep
re-resolves the contact rather than reading it back, because nothing stores
it; that is also a correctness win, since a message for somebody since
deleted now resolves to nothing and is dropped rather than sent to a
stranger.

**Unsubscribe**, RFC 8058. Two decisions worth recording:

- *Headers, not a link in the body.* The body is a translated template, so a
  visible link would mean a new variable in nine locale bundles and a
  `TEMPLATES_VERSION` bump. `List-Unsubscribe` is what Gmail and Outlook
  actually read to draw their own button anyway.
- *POST, not GET.* Mail clients and scanners prefetch links in email. A GET
  would unsubscribe people who never clicked, and we would never know.

The endpoint is unauthenticated and is in the `PUBLIC` allowlist with the
argument for it: requiring a sign-in to stop reminders is what makes people
press the spam button instead, which costs the sending domain's reputation
and takes every other message with it. The token turns nudges *off* and can
do nothing else.

PyJWT *warned* that the signing key was under 32 bytes; `Settings` now
refuses to boot on one. A short HMAC key is a forgeable token, and the
damage being small is not a reason to ship it.

**Not done: bounce and complaint feedback.** `BOUNCED` and `COMPLAINED` exist
as reasons and nothing writes them. The safe transport is SES → SNS → SQS,
IAM-authenticated, rather than a public webhook needing SNS signature
verification that cannot be tested against real SNS here — and none of it can
be exercised until SES leaves the sandbox with a real domain (**E38**). It
belongs with that work, and pretending otherwise would put an untestable
pipeline in front of a service that is not sending.

### schemathesis — the gate that was never met, and what it found

The dependency had been declared since Day 15 with **no test using it**. 157
operations are now fuzzed with hostile input, authenticated as a real
candidate so the input reaches handlers rather than bouncing off
`current_user`.

Three real findings on the first runs:

1. **Every operation documented only its success code and 422.** Not one
   documented 401, 403, 404, 409 or 429, all of which this API returns
   constantly — the suite asserts them by the hundred. The four client teams
   generate their code from that document, and a generated client that treats
   an undocumented status as a transport error retries a 409 or shows a crash
   for a 403. Fixed in one place, over the finished schema.
2. **Fixing that surfaced a second thing.** Mutating `app.openapi_schema`
   once did nothing: FastAPI 0.141 regenerates the schema when the route set
   has changed since it last built one, so post-processing before the final
   route was registered is silently discarded and the served document is the
   unmodified one. It has to wrap `app.openapi`.
3. **A 500 on a pasted CV containing a NUL byte.** Postgres cannot store
   `\x00` in text or JSONB at all, so it passed validation, passed the
   service, and died in the asyncpg driver — on input any candidate can send,
   and trivially reachable by pasting out of a corrupted PDF, which is the
   exact population that endpoint serves. `normalise_pasted_text` now strips
   C0 controls and DEL, keeping tab, newline and carriage return. Three
   regression tests, including one holding normalisation idempotent, because
   invariant 1 means the stored text is what is scored.

**It also found something that is not a bug**, and the check is excluded with
the reason: `positive_data_acceptance` fails an operation that refuses
schema-compliant input, and this API refuses plenty, correctly. `city: ""` and
`state_code: "00"` satisfy everything JSON Schema can express and are still
not a city and not a state. Including that check would mean either permanent
failures or watering down the validators to satisfy a test.

**The suite is not green on the fuzzer yet** and it is marked `contract`
rather than reported as passing (**E43**). A full run is about fifteen
minutes.

## 2026-09-22 (later) — E5: the CV reads text the employer cannot see

`HIDDEN_TEXT` is one of only **two** rules allowed to reach HIGH, and HIGH is
what removes a candidate from employer search before anyone has looked at
them. It could not fire at any input: `ResumeClaims.hidden_text` defaulted to
`""` and nothing ever populated it. So white-on-white keyword stuffing — the
most widely documented way of gaming a CV screen — produced **no signal at
all**, and the candidate reached employers with it.

### What was actually broken, which was narrower than the blocker said

Worth writing down, because the register overstated it and the correction
changes how the risk reads.

`INJECTED_INSTRUCTIONS` **always fired.** pypdf's `extract_text()` returns
hidden and visible text in one string — it has no notion of the difference —
so an injection buried in white text was already in `raw_text` and the
pattern already matched. What was missing was *which*: the rule's
`in_hidden_text` evidence was hardcoded False by the empty default, so a
reviewer could not tell a deliberate injection from a candidate quoting the
phrase in a line about prompt engineering. **That distinction is the entire
basis for rating the rule HIGH**, so it mattered — but detection was not
absent, and E5 said it was.

What was genuinely absent is hidden text that is *not* an injection: a block
of invented seniority and keywords in white-on-white, which matches no
pattern and now raises `HIDDEN_TEXT` on length alone.

### How it reads the page

`app/modules/resume/hidden_text.py`. pypdf gives two callbacks on one pass:
`visitor_operand_before` sees every operator, so a small graphics state
tracks fill colour, text render mode and a `q`/`Q` stack; `visitor_text` then
delivers each chunk and the state is read as it stands.

**That ordering was verified, not assumed**, and it is the thing the design
rests on. pypdf flushes an accumulated chunk when the text position jumps,
*before* applying what comes next — so in `rg white / Tj / Tm / rg black /
Tj / ET` the first chunk arrives while the state is still white. The one case
it merges is two `Tj` with a colour change and no reposition between, which
is attributed to the later colour: a miss, never a false positive. For a rule
that hides people that is the right way round.

Four reasons are reported: invisible render mode (`3 Tr`, `7 Tr`), near-white
fill (`rg`/`g`/`k`/`scn`, luminance ≥ 0.92), sub-point type *after* the text
and current transformation matrices, and off-page beyond an inch outside the
MediaBox. .docx gets Word's own `w:vanish` and white runs.

### The scored text does not move

`raw_text` is still produced by the same plain `extract_text()` call, and the
hidden analysis is a **separate second pass**. Byte-identical output, so no
score changes and nothing needs re-scoring — which matters, because CLAUDE.md
is explicit that changing the parser is a re-score rather than an upgrade.
A test asserts it against pypdf's own output rather than a literal.

That the model still reads the hidden keywords is deliberate, not an
oversight: integrity signals never move a score (SRS 1.4.5). The remedy for a
gamed CV is a HIGH signal and a human, not a quietly different number.

`EXTRACTOR_REVISION` goes to 2 anyway. The text is unchanged, so this is not
a re-score; the bump records that the extractor now produces a field older
extractions do not have.

### Built to miss rather than to guess

A false positive here costs a real candidate real work, so two cases are
refused on purpose and are tested as carefully as the true positives:

- **An OCR text layer over a scan.** A candidate who scanned their CV and ran
  it through Acrobat has an invisible text layer over the page image — every
  character is mode 3. That is what a searchable scan *is*. Invisible-mode
  text is therefore reported only when it is a *minority* of the document.
  The discriminator is scoped to render mode alone: no scanner produces
  white-on-white, so a wholly white document is still reported.
- **Light-grey body text**, and white text on a coloured banner. The
  luminance floor is 0.92, and the rule's own 80-character threshold does the
  rest — a name and job title reversed out of a header are nowhere near it.

### Three things found while building

- **`analysed=False` is not "nothing found".** A stored `""` from a
  successful pass means the CV is clean; a failed pass means nobody knows.
  `HiddenTextReport` keeps them apart and `hidden_text_of` collapses them
  only when handing text to the rules — a rule firing on our own missing data
  would suppress candidates for a reason that has nothing to do with them.
  The same distinction `scanner.py` insists on with PENDING and CLEAN.
- **The detector never raises.** It is called outside the parser's `try`, so
  a bug in it cannot surface to a candidate as an unreadable CV.
- **The test payload was 79 characters** against a threshold of 80. Every
  detector test passed while the rule they exist for fired at nothing. There
  is now a test asserting the fixture clears the threshold.

### Owed

**CVs parsed before today carry no analysis** and are not re-checked.
`was_analysed` returns False for them, so nothing reads them as clean. A
re-run over existing versions is a decision, not a migration — it would raise
HIGH signals against candidates who are already live.

Not covered, and recorded rather than implied: text hidden by an `ExtGState`
fill alpha (`/ca 0`), which needs the named resource resolved; and white text
over a dark filled rectangle, which needs the rectangles tracked to rule out.

## 2026-09-22 — The scheduler, the AWS deployment, config as rows, six languages

A day of closing gaps that an audit surfaced rather than building features.
Four of them were the same shape: **something that looked done and drove
nothing.**

### The scheduler (blockers E4) — the one that mattered

`app/worker.py` said periodic work ran "via EventBridge Scheduler hitting a
trigger endpoint - NOT Celery Beat", because "SQS has no native ETA/countdown".
The premise is true and the conclusion does not follow. SQS cannot hold a
delayed message, so `apply_async(countdown=...)` and `eta=` are unusable on
this broker — but **Beat never asks the broker to delay anything**. It is a
clock in its own process that publishes a task when it is due, as an ordinary
immediate send.

The trigger endpoint that docstring described was never built. There is no such
path among the 141. So from Day 12 until today **nothing ran any of the seven
sweeps**: no payment settled, no notification was dispatched, no re-score fired,
and no accepted deletion request was ever carried out — the last of which is a
promise to a user, not a missing feature.

Built: `app/tasks/schedule.py`, one table like `routing.py`. Relay every 30s
(it is the latency between paying and being subscribed); five hourly sweeps
staggered across the hour because three take a lock; partitions daily at 00:00
IST. Every entry carries `expires`, so a worker that was down comes back to one
useful tick rather than sixty pointless ones.

`tests/unit/test_beat_schedule.py` — 29 tests. The failure it exists for is the
one that produced E4: a misspelt task name in a schedule is not an error at
import, at boot, or when beat publishes it. It is a message a worker discards in
silence, forever.

**Run exactly one beat process.** It is a clock, not a worker; two run every
sweep twice. The sweeps are idempotent, so that wastes work rather than
corrupting anything — but it is still a misconfiguration.

### Configuration is rows now, not invisible defaults

Eight documents steer things a customer feels — how many candidates an employer
may open in an hour, how long an application survives silence, when a college
cohort is too small to report. **None of them had a row anywhere**: not in the
baseline migration, not in `reset_local_db.sh`, not in any deploy step. Every
reader fell back to a default in code, so production ran on numbers invisible
unless you read the source, all of them ours rather than the client's.

`scripts/seed_config.py` writes all eight. Two properties worth keeping:

- **The values are not retyped.** Each document is built from the module's own
  default object and then parsed back through that module's own strict reader
  before anything is written. A default that changes in code changes here too.
- **Version 1 only, never an update.** A key that already has a row is left
  alone. A seed script that overwrites a deliberate number on every deploy is
  worse than no seed script.

**Running the script found three broken tests, which is the point.** Seeding
is not a no-op even when every value equals the code default:

- Two inserted their config row at a hardcoded `version = 1`, which the seed
  now occupies (`UniqueViolationError`). The rest of the suite already used
  `coalesce(max(version), 0) + 1`; `test_pipeline.py` was the outlier.
- The third asserted `expiry_rules=code-v1` on the expiry event. `code-v1` is
  the in-code default, stamped **only when no row exists** -- so that test was
  really asserting *"the platform runs on numbers that live only in source"*,
  which is the condition this work exists to end. It now reads the live row
  with independent raw SQL and compares, which is a stronger assertion than
  the literal was: it proves the sweep stamped the version of the row it
  actually used. Verified in **both** states -- 19 passed with the row present
  (`config-v1`) and 19 with it absent (`code-v1`), the latter being what CI
  sees, since CI runs migrations and never seeds.

`tests/unit/test_config_seed.py` runs every document through the real reader.
The dangerous failure is not a missing row but a bad one: the readers are
strict on purpose, so one misspelt key is a 500 on the college dashboard —
found in production, by a customer. The key-discovery test initially found
seven of eight (integrity declares its key without `: Final`), which is why it
now carries a guard against passing vacuously.

### The AWS deployment

One EC2 host, docker compose, default VPC. Deliberately not production — the
trade is written out in `aws-deployment.md` §1.3, and the one that matters is
**no database backups**. Roughly $20-25/month against $90-140 for the real
shape, and §7 is the migration to ECS Fargate + ALB + RDS + ElastiCache with a
note of what carries over unchanged (the Dockerfile, the IAM policy document,
the beat schedule, every setting).

Three things worth recording:

- **An instance role, not an access key.** The same policy document the IAM
  user gets, attached to a role the instance assumes. No `AWS_ACCESS_KEY_ID`
  anywhere on the box — and the `host_env_file` output says why, because adding
  one would *override* the role with a long-lived secret on a public host.
- **Remote state, at last.** `infra/bootstrap/` makes the S3 bucket and the
  DynamoDB lock table; the main module migrates into them. The old local state
  held the app IAM secret in plaintext on one laptop, and made drift invisible
  — the Cognito changes of 2026-09-18 were written, never applied, and nothing
  said so for four days (E7 looked closed and was not).
- **The prod compose file mounts `init_db_roles.sql`.** Missed on the first
  draft and caught before it shipped: without it Postgres starts with only the
  superuser, and the tempting fix — pointing `DATABASE_URL` at it — makes every
  RLS policy decoration while `\d+` still lists them.

### Six languages (E39)

The client named English, Hindi, Bengali, Kannada, Marathi and Punjabi.

**Punjabi had no bundle and was not in `SUPPORTED_LOCALES`**, so `load_bundle`
returned `{}` and every string fell back to English silently — a
supported-looking language that translated nothing.

Worse, and not specific to Punjabi: of 159 keys the product renders, **127 were
in no bundle at all**. Every form label, interview question, questionnaire
prompt and notification body carried a translation key and had no translation
anywhere, in any language, including English. `translate` falls back to the key
itself, so those render as `interview.q.about_you`.

Now: English carries all 159 as the source; the five other priority locales
carry all 159 translated; Gujarati, Tamil and Telugu keep their 32 and fall back
per key (they predate the client's list, and removing a language somebody may
have chosen is a product decision, not a tidy-up).

`tests/unit/test_locales.py` holds key parity, placeholder parity — a Hindi
pre-debit notice that lost `{amount}` tells somebody money will leave their
account without saying how much — and the `needs_native_speaker_pass` flag,
which is asserted so it cannot be dropped quietly. **We wrote these. They need
a speaker of each to read them.**

Two things the work turned up: `notifications/schemas.py` carries a hardcoded
`LocaleCode` literal with an assertion against `LOCALE_CODES`, and it caught
the missing `pa` immediately — a good pattern. And the pre-existing translation
tests in `test_content_placeholders.py` duplicated the new ones, so they were
moved into `test_locales.py`, with an `UNTRANSLATABLE` allowlist for GSTIN, TAN,
CIN and AISHE — statutory identifiers that must stay unrecognisable-free on an
Indian form.

### Also

- **`require_kyb_approved` deleted** from `app/core/deps.py`. A stub that
  raised unconditionally from Day 4, exported and called by nothing. It could
  never have been implemented there: deciding it means reading
  `employers.kyb_status`, and `app.core` may not import `app.modules`. The real
  gate was built in the services on Day 10, where it can read the row.
- **S3 lifecycle on export archives** (E34 closed). Seven days, plus
  non-current versions after one — versioning is on, so without the second line
  the archive is still one API call away. The rule is the backstop; the 48h
  sweep is the promise, and is now scheduled.
- **Interview audio has no rule, on purpose** (E22). The retention period is
  counsel's answer, not a number we pick because it looks reasonable. The
  resource is written and commented out rather than left as a decision somebody
  later mistakes for one.
- **SES can verify a single mailbox** while the client has no domain (E38
  narrowed). The catch that matters is not DKIM, it is the **sandbox**: until
  production access is granted you can send only to verified addresses, so no
  real candidate receives anything.
- **`blockers.md` E24 was stale** — it said no speech model or evaluator was
  chosen, four days after Sarvam and OpenAI were chosen and live-tested.

### Owed, and not started

- `terraform apply` — **the AWS access key in `~/.aws` is dead**
  (`InvalidClientTokenId`), so nothing in this entry has been applied. All of
  it is authored and statically validated only.
- The frontend and mobile app are another team's (see the audit above): the
  mobile app talks to **Supabase**, not this backend, and calls zero of the 53
  `/candidate` endpoints.

## 2026-09-22 — Dashboard empty-data fallbacks

Employer, college and admin dashboards now keep their full dashboard layouts
visible when one or more API requests fail, using the existing zero, empty-list
and unavailable values instead of replacing the page with an error panel. The
employer dashboard also stops loading correctly when there are no jobs or the
jobs request fails, and clears application counts when those requests fail.

Validation: focused ESLint passes for all changed dashboard files. Browser checks
against live 500 responses confirm that employer, college and admin each retain
their full dashboard UI with empty values and no blocking error panel.

---

## 2026-09-21 — Mobile score poll after confirm

The candidate scoring screen now polls `GET /candidate/score/me` after resume
confirm and the reveal shows that `value` and `band`, not a canned 680. PENDING
is treated as waiting, with a retry if it never flips. Locally the number still
needs `backend/scripts/dev_workers.sh` (outbox relay + Celery worker) and Layer
1 switched on (`SCORING_EXTRACTION_ENABLED=true` plus `OPENAI_API_KEY`); there
is no heuristic extractor.

**No stand-in number is drawn anywhere.** With no score, the reveal, the home
card and the share card show a dash and "not scored yet" rather than 706 or
680, and the defaults were removed from `HomeScreen` and `ShareResultScreen`
so a caller cannot get one by omission. Each of those files carries a comment
naming exactly what has to run to produce a real score.

Recorded in the same comments: the breakdown, suggestions and "recalculated"
screens are design mock-ups that **cannot** be integrated. Score explanation
was removed by the client (2026-08-27, re-confirmed 2026-09-11), so no
endpoint returns a category, a delta or an improvement list, and
`test_score_never_explained.py` fails the build on a schema that adds one.
They should be dropped from the flow rather than wired.

Measured state of the local stack while diagnosing this: 7 confirmed resume
versions, 7 unpublished `resume.version_confirmed` outbox rows, 0 rows in
`scores`, no worker process, and no `SCORING_*` or `OPENAI_API_KEY` in
`backend/.env`. Note `confirmed_at` is a latch — publishing those events with
no worker running consumes them for nothing, so start the worker first.

## 2026-09-21 — Frontend table page sizes

Added a shared rows-per-page selector to every frontend data table with 10 as
the default and 25, 50 and 100 as options. Page-size changes return to the first
page, filtered result sets clamp invalid page numbers, and tables with fewer
than ten records retain accurate counts and controls. The selector now uses the
reusable custom `AppSelect` menu and opens upward from table footers to avoid
clipping. College table queries request the backend's 100-row maximum so the
larger selections have data.

Validation: the changed pagination files pass TypeScript checking. Full
`npx tsc --noEmit` remains blocked by 19 pre-existing errors in recent activity,
job creation and college billing selector files.

## 2026-09-18 — Admin Portal API integration

Replaced the Admin Portal's operational fixtures with typed RTK Query calls to
the existing `/api/v1/admin` routes. Dashboard counts, KYB and integrity queues,
disputes and audit events, employer and college search/drill-down, suspension,
reinstatement and college seat allocation now use backend data. Mutations expose
loading, error and shared success feedback states.

Admin tabs currently open without a frontend login gate. For local integration,
the shared API client sends only `NEXT_PUBLIC_API_BEARER_TOKEN` from the frontend
environment; the Admin login route and Cognito session override were removed by
request. The backend still validates the token and resolves its staff membership.
Candidate listing, historical dashboard metrics and settings mutations are shown
as unavailable because the backend deliberately exposes no such APIs.

Validation: focused Admin TypeScript and ESLint checks pass. Browser checks verify
live loading/error/unsupported states and removal of mock records and demo header
controls. Full `tsc`/build are
still blocked by 17 pre-existing errors in `recent-activity.tsx` and college
billing selectors; repository-wide ESLint has four pre-existing portal/college
errors. The running backend is healthy, but the configured local bearer returns
`invalid_token` and Docker is unavailable, so authenticated success responses
were not exercised against the live backend.

## 2026-09-17 — Applicant API Redux integration

Connected the existing employer applications pipeline to the backend employer
application resource. The page now loads published jobs and their applications,
opens application details, moves stages, and proposes hires through RTK Query;
the API adapter lives under `fontend/store/employer/applications` and hydrates
the existing Redux slice. The separate applicant store module was removed.

Validation: `npx tsc --noEmit` and focused ESLint both pass.

## State at a glance

|               |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Branch**    | `feat/mobile-app`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **`main`**    | green on all five CI jobs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Tests**     | 2419 on 2026-09-18 (sign-up, accounts, discount codes), not yet pushed. 2324 on 2026-09-17 (Day 20). 2247 (Day 19). 2079 (Day 18), **all five CI jobs green on PR #11** (`e1f3a97`), first push. 2018 (Day 17), **all five CI jobs green on PR #11** (`f65fa3d`) — the first push failed one test that relied on the catalogue seed, which CI never runs. Day 16: 1898. Day 15: 1820. Day 14: 1714. Day 13: 1663 — first push failed CI on a flaky test of ours, fixed (see Day 13). Day 12 (`65ba18e`): 1591, **all five CI jobs green on PR #8**. |
| **Coverage**  | 84%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Days done** | 1, 2, 5, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20 complete · 3, 4, 6, 8, 9 partial                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Next**      | **The twenty days are done.** 2026-09-22 closed the scheduler gap (E4), seeded configuration as rows, added the six-language set and wrote the single-host AWS deployment. **Nothing is applied to AWS**: the access key in `~/.aws` is dead, so the immediate next step is a new admin key and `terraform plan`. Then: SES production access (E38), a payment gateway (D3), a native-speaker pass on eight bundles (E39, C5), AWS service activation for Textract and GuardDuty (E2), and the decisions in `blockers.md`. The mobile app is actively integrated against the backend APIs (auth, onboarding, scoring, questionnaire, interviews, applications). |

> **Run the suite as CI does**, and `source .test-env.sh` first. Without it the
> four RLS tests fail for an environmental reason that looks exactly like a
> regression: the app connects as a role that is not subject to RLS, so
> `test_scores_are_insert_only` reports `DID NOT RAISE` rather than a
> permissions error. Same family as the `.env`-masking bug below.

### Deferred by decision — revisit before launch

| Item | Decided | Why deferred | What it takes to land |
| ---- | ------- | ------------ | --------------------- |

> ⚠️ **Switching parser is not a drop-in.** Invariant 1 requires a score to be
> reproducible from the stored extraction chain. A different parser yields
> different text, so it yields a different score. `parser` and `parser_version`
> are stored per extraction precisely so a replay can tell which engine produced
> a score, and so a change is a **re-score**, not a silent drift.

**Full register: [`blockers.md`](blockers.md)** — 45 items by category.

### Blocked, and not on us

| Blocker                               | Blocks                                       | Lead time                                                                                                                                                                                                                                               |
| ------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Textract account activation**       | OCR fallback for scanned CVs                 | `SubscriptionRequiredException` on a brand-new AWS account, with `AdministratorAccess` — so it is account activation, not IAM. Usually clears within hours. **Code is written and wired; run `backend/scripts/verify_ocr_fallback.py` once it clears.** |
| ~~TRAI DLT registration~~             | Every SMS                                    | ✅ **Started 2026-09-11.** Still 2–4 weeks to clear; SMS to Indian numbers fails silently until it does. **The bodies to register are now drafted** — `notifications/templates.py`, `sms_templates()`.                                                  |
| **Twilio account**                    | Phone OTP, the 3 Cognito custom-auth Lambdas | Days                                                                                                                                                                                                                                                    |
| **Google OAuth client**               | Google federation on the candidate pool      | Hours                                                                                                                                                                                                                                                   |
| **N7 — who makes the course?**        | **Launch, not the build**                    | Build unblocked 2026-09-11 with a placeholder course and a provisional, versioned completion rule. The product question is untouched: a completion still moves a real score by up to 30 points on criteria nobody has agreed. See `blockers.md` C1.     |
| ~~**N2 — can CV text leave India?**~~ | ~~Day 8~~                                    | ✅ **Closed 2026-09-11** (Round 7.2, _"can be"_) — this table was stale. Processing stays in `ap-south-1` anyway: it costs nothing and is the answer that stays right if the position changes.                                                          |

---

## 2026-09-18 (evening) — Sign-up, admin-created accounts, email only, discount codes

From the client's note `docs/Signup_Login_Discussion_Updates .pdf`, confirmed
in conversation: anyone signs up (candidate, employer, college) by email and
password; staff can create any of the three; no phone OTP and **no SMS of any
kind** until the organisation's registration exists; Cognito sends every code
by email through SES; discount codes applied at payment; scoring unchanged.
Reference for app teams: **`docs/signup-and-accounts.md`**.

### Built

- **Self-registration for businesses** (closes E7): `allow_admin_create_user_only
= false` in Terraform. No API change was needed — a business account with no
  organisation already got 403 `no_active_membership` and could create one.
- **Phone OTP off**: `/auth/otp/start` registered only behind
  `AUTH_PHONE_OTP_ENABLED` (default off); the throttle is kept and tested at
  the service. `ALLOW_CUSTOM_AUTH` and the Twilio secret removed from Terraform.
- **Email instead of SMS**: seven new EMAIL templates; `plan_for` routes every
  former SMS to email, and the UPI pre-debit notice is `EMAIL_MANDATE_PRE_DEBIT`
  (mandatory). The SMS nudge is dropped. `test_nothing_is_sent_by_sms` holds it.
- **Staff-created accounts**: `/admin/accounts/{candidates,employers,colleges}`,
  `/admin/tenants/{id}/members`, `/admin/accounts/{id}/resend-invitation`.
  `app/core/auth/directory.py` is the one Cognito write (`AdminCreateUser`,
  which emails a temporary password), with a local implementation that tests
  read. Employer and college team adds send the same email to anyone who has
  never signed in. New capabilities `accounts`, `resend_invitation`.
- **Discount codes**, in `billing`: `discount_codes` and `discount_redemptions`
  tables; `payments.discount_code_id` and `list_amount_minor`; checkout and a
  preview route per audience; the console routes for create, list, read,
  disable and the usage log. Guards: `guard_discount_redemption` (a use needs
  this code's verified payment), `guard_discount_code_write` (terms immutable,
  switch-off a latch); column grants; erasure plan (codes NOT_PERSONAL,
  redemptions RETAINED). Rate limit `billing.discount_code` (40/h per person).
  The policy is a placeholder (`DISCOUNT_POLICY_VERSION`, E36).
- **SES in Terraform** (`ses.tf`): domain identity, DKIM, MAIL FROM, DMARC,
  optional Route 53 records, `email_dns_records` output; Cognito
  `email_configuration` switches to SES when `email_domain` is set; invite and
  verification email templates; temporary passwords valid 7 days; IAM gains
  `AdminCreateUser` and (with a domain) `ses:SendEmail`.

### Decisions taken inside that work, worth knowing

- **A code is used when money moves, not at checkout.** A redemption row is
  written in the same transaction as the grant. A fresh PENDING checkout holds
  a use for 30 minutes, and checkouts against one code serialise on its row
  lock, so the last use cannot be sold twice.
- **No 100% code** until the client says otherwise: a zero payment has no
  gateway callback, and a verified callback is the only thing that grants.
- **Adoption at first sign-in now matches the pool too.** Staff can make
  candidate rows, and a business sign-in claiming one by email would carry a
  candidate into the wrong authentication model. A contact held by the other
  pool is now 403 `account_contact_in_use` — **it was a 500 before** (the
  INSERT hit the unique email index), found while writing these tests.
- **`phone_number` stays a candidate-pool username attribute**, because
  changing `username_attributes` replaces the pool.
- **Staff never link a student to a college**: the link is the student's
  consent (invariant 9), so they do it after signing in.

### Not done

- **`terraform apply`** — the plan is 4 in-place changes (both pools, the
  candidate client, the IAM policy) and 1 destroy (the unused Twilio secret);
  nothing is replaced. Not applied: it changes live AWS.
- **SES** waits on the client's domain and production access (E38).
- Roster contacts with a phone number only hear nothing while SMS is off (E35).

## 2026-09-18 — AI providers: OpenAI (CV reading, interview feedback) + Sarvam (speech)

Decision: **no Bedrock for AI**. `bedrock.py` stays selectable
(`SCORING_EXTRACTION_PROVIDER`) but the default is `openai`.

### Built

- `app/core/openai_responses.py` — one Responses API call, strict JSON schema
  built from our own types, `store: false`, no sampling params, plain `httpx`
  (no SDK dependency). Strict mode refuses `maxLength`/`default`, so they are
  stripped for the request and enforced by `model_validate` afterwards.
- `scoring/openai_extractor.py` — `ResumeExtractor` on OpenAI. Same prompt,
  schema, cache key and failure semantics as Bedrock. Reasoning effort
  `medium`; changing it is a `PROMPT_VERSION` bump (a re-score).
- `interview/sarvam.py` — Sarvam `saaras:v3`, mode `codemix`, language
  auto-detect. **Batch job API, not REST**: REST takes < 30 s of audio and an
  answer runs to 120 s. Our key never goes to the signed blob URLs.
- `interview/openai_evaluator.py` — rubric feedback; per-call strict schema
  (question codes as enum, every dimension required 0–4); instructions forbid
  judging accent, fluency, vocabulary, pace, filler words, and forbid numbers in
  comments.
- Settings: `OPENAI_API_KEY`, `SARVAM_API_KEY`, `INTERVIEW_TRANSCRIPTION_PROVIDER`,
  `INTERVIEW_EVALUATION_MODEL_ID`; boot refuses a selected provider without its
  key/model. `tests/conftest.py` now _forces_ every provider off, so a
  developer's `.env` can never make the suite call a model.
- `scripts/verify_ai_providers.py` — live check (costs a few rupees).
- 23 unit tests on a mock transport (`test_openai_sarvam_providers.py`).

### Model choice

`gpt-5.4-mini-2026-03-17` for both. $0.75 / $4.50 per 1M tokens; a CV is read
once ever (extraction cache), roughly ₹1–2 each. `gpt-5.4` is ~3× the price;
run the verify script with `--compare gpt-5.4` on real CVs before switching.

### Live-tested (same day, real keys)

- **The live run caught a bug the mocked tests could not**: stripping the
  `title` _keyword_ from the schema also deleted the role's `title` _field_,
  so the model was never asked for a job title and every real CV came back
  `schema_validation`. Fixed; regression test holds every model field in the
  strict schema.
- Sample CV: mini 13 s, ~₹0.78; `gpt-5.4` 22 s, ~₹2.55. Roles, dates,
  education, skills agree. Differences: mini put `total_experience_months` =
  the CV's own "7+ years" (84) where `gpt-5.4` computed 100 — **harmless for
  the score**, which sums the dated roles' months (`scoring/domain.py`).
- Sarvam batch (Hinglish, generated with `bulbul:v3` TTS): 4.9 s, `hi-IN`,
  accurate, rendered in Devanagari. OpenAI feedback fit the rubric exactly.
- Suite: 2348 passed. All CI checks green.

### Open

- **N2**: OpenAI processes in the US, so CV text and transcripts leave India.
  **Client approved this on 2026-09-18.** Sarvam stays in India.
- Evaluator must still be tested on real recordings in each supported
  language before launch (`interview/evaluation.py`).

---

## 2026-09-17 (night) — Day 20: privacy, rate limits, index review, handover · **Week 4 gate**

**2247 -> 2324 tests**, all passing locally as CI runs them. Local CI chain
green: age, vocabulary, ruff, format, mypy, 10 import contracts, modules. **Rebuild with
`reset_local_db.sh`** — `erase_candidate`, `guard_dsr_request_write`, a
relaxed `ck_users_has_identifier`, a new column on `scores`, and eight new
indexes.

### What landed

|                                       |                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The deletion policy, written down** | `privacy.domain.ERASURE_PLAN` classifies **every table in the schema**: ERASE, RETAIN under the carve-out, NOT_PERSONAL, or SELF_EXPIRING, each with the sentence justifying it. `tests/invariants/test_erasure_plan.py` reads the **live database**, so a table added next month without a decision fails the build rather than quietly surviving erasures. |
| **The cascade**                       | `erase_candidate(uuid, text)` — one SECURITY DEFINER function, one transaction, returning a manifest of rows destroyed per table, recorded on the request and in the audit row.                                                                                                                                                                              |
| **Export**                            | `POST /privacy/requests/export` → outbox → `privacy.build_export` → a zip of JSON per section in S3 (server-side encrypted), behind a 10-minute presigned link minted and **audited per call**. Expires after 48h, and an erasure destroys it at once whatever the sweep is doing.                                                                           |
| **Deletion**                          | `POST /privacy/requests/deletion`, a 24h cooling-off period, withdrawable, then `privacy.erase_due`. Objects first, rows second.                                                                                                                                                                                                                             |
| **Rate limits**                       | One table (`app/core/ratelimit.py`), three scopes, two tiers: global per IP / user / tenant (fail open), specific per route (fail closed). 429 now carries `Retry-After`. Includes the analytics limit Day 18 left owed.                                                                                                                                     |
| **Index review**                      | `tests/integration/test_index_review.py` — 39 hot query shapes planned with `enable_seqscan = off`, plus every foreign key on a growing table indexed or exempted in writing.                                                                                                                                                                                |
| **Invariant suite**                   | `test_all_ten_invariants_are_covered.py` names the file proving each of the ten and fails if one is renamed away or emptied.                                                                                                                                                                                                                                 |
| **Handover**                          | `openapi.json` (141 paths), a generated Postman collection (157 requests, 10 folders), [`integration-notes.md`](integration-notes.md), and a README that matches how the stack actually starts.                                                                                                                                                              |

### Decisions worth knowing

**The cascade is SQL because the app role must stay unable to delete a score.**
Invariant 3 is proved by `test_scores_are_insert_only` reading the grant, not
by trusting the code. An erasure task running as the app role would have needed
DELETE on `scores`, `course_completions`, `device_checks` and
`application_events` — trading one legal requirement for another. It runs as
its owner instead, and it is the only thing on the platform that may destroy a
score.

**`users` is emptied, not deleted, and `cognito_sub` is hashed rather than
cleared.** The row anchors every retained payment and audit row; emptied, its
id identifies nobody, which is the pseudonymisation of answers-log 7.4 done
once instead of rewritten across an append-only trail we are forbidden to
touch. The hash is the half that was nearly wrong: **the test asserting a 401
after erasure got a 200.** With `cognito_sub` NULL, a token issued before the
erasure matches no row, so sign-in treats it as a first sign-in and **creates a
fresh account from the erased person's credential**. Storing the subject's
SHA-256 lets `_by_subject` recognise it and return the DELETED row, which
`_authenticate` refuses. Deleting the Cognito user is still owed (**E32**), and
until it is, an erased person signing in again with the same phone is refused
rather than starting fresh.

**Deletion waits, and the account stays usable while it waits.** Erasure has no
undo, so there is a 24h window and a withdraw route. Locking the account during
the window was the first design and it was wrong — it would have locked the
person out of withdrawing. Nothing escapes by being written late: the cascade
runs in one transaction over whatever exists when it runs.

**The extraction cache needed a link to a person, and had none.**
`resume_extractions` is content-addressed on CV text and holds the model's
account of a career, with no user column by design. Without a handle, the
model's reading of an erased candidate's CV would survive them. `scores` now
stores `extraction_cache_key`, and the erasure deletes a cache row **only when
no other candidate's score still names it** — two people with identical CV text
share the entry, and one leaving must not take the other's with them.

**The seat is released, then deleted.** `seats_used` only ever moves through
`guard_college_seat_assignment`; deleting an assignment row directly would
leave a college one seat short forever. The erasure releases it the ordinary
way, so the college gets its seat back — which is also the fair answer.

**Two judgment calls flagged for counsel rather than taken quietly.** An
erasure deletes the candidate's `applications` and their stage history, which
removes something from an employer's workspace, and it deletes `disputes` they
raised, which is also our record of how a case was handled. Neither is a
financial record nor an audit row, so the carve-out does not reach them.
**`roster_entries` are not reached at all**: a college's own record of a
contact it supplied carries no link to an account — deliberately, because a
college must never learn who has one — so finding it would require exactly the
match the design forbids. All three are recorded in **B3**.

**The global rate limits fail open; the specific ones fail closed.** A Redis
blip that took the whole API down would be a worse outage than the runaway
client the global tier guards against. An unenforced throttle in front of a
paid SMS gateway is somebody else's bill. `test_rate_limit_policies.py` also
holds OTP and the threshold preview as the tightest limits on the platform —
which immediately caught the DSR route being set tighter than either, on no
reasoning at all. The real guard there is one open request of each kind per
person, held by a partial unique index.

**An export a person already took is destroyed by their erasure.** Found while
re-reading the cascade rather than by a test: the archive is that person's
whole record in one object, and it was being left to the 48-hour expiry sweep
— which has no schedule (**E4**), so in practice it would have been left
indefinitely, a complete copy of somebody we had just erased. The erasure now
collects those keys beside the CV and the interview audio, and clears the
pointers on the retained request rows afterwards. Done in Python rather than in
`erase_candidate` because `dsr_requests` is a retained table and the cascade
may not touch one — which the invariant test enforces.

### Found on the way

- **Four unindexed foreign keys the erasure would have scanned**:
  `integrity_signals.candidate_id`, `integrity_checks.candidate_id`,
  `college_seat_assignments.candidate_id` and `entitlements.user_id`. Each had
  only a _partial_ index — HIGH-and-open signals, the live seat, unconsumed
  entitlements — which an erasure's predicate cannot use. Four more were added
  where the erasure now deletes a parent (`resume_files`, `scores`,
  `device_checks`, `student_consents`, `roster_entries`).
- **One false alarm worth recording.** The review first flagged `subscriptions`
  as unindexed for `require_active_subscription`, the hottest read on the
  platform. It is not: `ix_subscription_active_window` is partial on
  `state IN ('ACTIVE','GRACE')`, and the test's query had omitted the state
  predicate the real query carries. The test was wrong, not the schema.
- **The blocker register's E count had been stale since Day 6** — it said 4
  while the section held 33 items. It is counted from the section now.

### Owed

|                                               |                                                                                                                                                                                                                                     |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The retention period**                      | B3. Counsel's, never arrived. `RETENTION_POLICY_VERSION` starts `placeholder-`, a test asserts the prefix, and retained rows are kept indefinitely rather than on a guess.                                                          |
| **Both sweeps are unscheduled**               | E4. `privacy.erase_due` and `privacy.expire_exports` exist and nothing runs them. A deletion is accepted, tracked and shown with its due date, and **nothing is destroyed** — safe, but a promise not being kept. Hourly is enough. |
| **Cognito user deletion**                     | E32.                                                                                                                                                                                                                                |
| **Business accounts cannot erase themselves** | E33 — refused in the route _and_ in the function; what happens to an organisation whose last owner leaves is nobody's decision yet.                                                                                                 |
| **No S3 lifecycle rule on exports**           | E34, same family as E22.                                                                                                                                                                                                            |
| **Week 4 gate: schemathesis fuzzing**         | Still ☐, carried from the Week 3 gate.                                                                                                                                                                                              |

---

## 2026-09-17 (evening) — Day 19: admin console, suspension, disputes, notifications, nudges

**2079 -> 2247 tests**, all passing locally as CI runs them. Local CI chain
green: age, vocabulary, ruff, format, mypy, **10** import contracts, modules.
Not yet pushed. **Rebuild with `reset_local_db.sh`** — five new tables, four
triggers, three policies on `disputes`, `platform_tenant_bound()`, and a changed
job-board policy and `job_accepts_applications`.

### What landed

|                                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Staff tenancy (E10 closed)** | One PLATFORM tenant (`uq_tenants_one_platform`). `guard_membership_tenant_type`, generated from `identity.domain.ROLE_TENANT_TYPE`, keeps staff roles in it and customer roles out of it, for every writer. `scripts/create_platform_staff.py`; no route.                                                                                                                                                                                                               |
| **Console** (`/admin`)         | KYB submissions (a record while approval is automatic; open with answers, decide), integrity queue (open with evidence, clear or confirm), organisations, suspend / reinstate / history, college seats (E23 closed), candidate / employer / college drill-downs, notification suppression, dispute queue (open, assign, resolve), audit search by actor, action, target, tenant and time. Permission table `admin.domain.CONSOLE_ROLES`.                                |
| **Every look recorded**        | `admin.service._reveal`: the audit row is written on the request's transaction, then the **read-only** bypass session is opened. A failed audit write opens nothing (tested). Drill-downs show the display score and band, masked contacts, and counts — never a CV.                                                                                                                                                                                                    |
| **Suspension**                 | A `tenant_suspensions` row, one open per tenant, lifted by latch, never deleted. `guard_tenant_suspension_write` mirrors it onto `tenants.status`; `guard_tenant_status` refuses the reverse. **Bites on the next request** despite the 60s membership cache (`membership.mark_tenant_changed`), answered 403 `tenant_suspended`. Jobs leave the board and refuse applications; a college's seats stop (E29). PLATFORM cannot be suspended.                             |
| **Disputes**                   | `POST/GET /disputes` for candidates, employers and colleges (HIRE needs a visible application; colleges cannot dispute a hire; 5/day). Staff work them in `/admin/disputes`, cross-linked to the application's two sides and the candidate's live integrity signals. `guard_dispute_write`: what was raised never changes, and only a PLATFORM-bound transaction moves state. A candidate's hire dispute is filed automatically (E12 now has a queue, still no remedy). |
| **Relay (E15, in code)**       | `_publish` enqueues every subscribed task with `routing.TASK_ARGUMENTS`, raising on a broker failure.                                                                                                                                                                                                                                                                                                                                                                   |
| **Notifications**              | `plan_for` (15 events), `delivery_decision` (account, opt-out, suppression, contact, DLT, provider — in that order), one row per message **including every skipped one**, deduplicated, decide-then-send in separate transactions. Inbox, read, preferences (language and channels). SMS via Twilio Messaging, email via SES, both `none` by default with a stub for tests. 17 new templates (13 in-app).                                                               |
| **Nudges (R9)**                | `notifications.nudge_incomplete_profiles`: candidates older than 24h with no upload, paste or form; every 72h, three at most, 09:00–21:00 IST; `nudges_enabled` stops them; config `notifications.nudges` (strict, cannot go daily or past six). The nudge number is the cap and the concurrency guard.                                                                                                                                                                 |

### One failure seen once and not reproduced

`test_with_approval_on_a_reviewer_opens_and_decides_a_submission` failed once,
in a full run that took 68 minutes instead of the usual 8 (the machine was
very likely asleep partway through), and the traceback was lost to a `tail`.
It passed in isolation, after `test_kyb.py`, twice alone, and in the next full
run. A likely cause is a one-hour local token expiring during the pause, but
that is a guess. **If it recurs in CI, capture the traceback before changing
anything.**

### Found and fixed on the way

- **The worker registered no tasks.** `include=["app.tasks"]` imports the
  package, whose `__init__` imports nothing, so a real worker would have
  received every event the relay sends and known none of them. Invisible until
  today because `_publish` only logged. The worker now includes
  `routing.TASK_MODULES`, and a test checks every routed task is registered and
  takes exactly the arguments it is sent.
- **KYB built its event names in an f-string expression**
  (`f"{MODULE}.{'approved' if approved else 'submitted'}"`), so no search for
  `kyb.approved` found the emitter. The new drift test (every notifying event
  must be emitted somewhere) caught it; KYB now has named constants.
- **FastAPI nests included routers in `app.routes`**, so enumerating console
  endpoints from it finds none. The console invariant reads operation ids from
  the schema instead.

### Decisions worth knowing

- **`/admin` left `TENANT_SURFACES`** in `test_cross_tenant_routes.py`, with the
  reason beside it. A console route crosses tenants by design; the replacement
  (`tests/invariants/test_admin_console.py`) asserts no candidate, employer or
  college reaches any console route and each staff role reaches exactly its
  capabilities.
- **Staff writes go through the owning module.** The bypass role stays
  SELECT-only, as `init_db_roles.sql` asked Day 19 to confirm.
- **A resolved dispute changes nothing else.** Confirming or voiding a hire,
  or refunding, is a rule in another module and a client decision (E12, E18).
- **The college revocation notice names nobody** (E28), and says only which
  scope ended.
- **The nudge SMS is registered as SERVICE_EXPLICIT**, which needs recorded
  consent at sign-up (E31).
- **VIEWED does not notify.** A message for every glance at an application
  teaches people to ignore the ones that matter.

### Owed

- Schedules for the relay and the nudge sweep (E4); an orphaned-PENDING sweep,
  bounce feeds, email unsubscribe links, translations of the new keys (E30).
- Client: seats during a college's suspension (E29); what a resolved hire
  dispute may do (E12).
- REVOKED state on roster rows (Day 18, still owed).
- DLT registration of the two new SMS bodies (D1).

---

## 2026-09-17 (later) — Day 18: consent scopes, cohort analytics, invariant 9

**2018 -> 2079 tests**, all passing locally as CI runs them. Local CI chain
green: age, vocabulary, ruff, format, mypy, 9 import contracts, modules.
Pushed to PR #11 as `e1f3a97`: **all five CI jobs green on the first push**.
**Rebuild with `reset_local_db.sh`** — a new CHECK on
`student_consents`, five policies, two triggers and seven functions.

### What landed

|                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **INDIVIDUAL consent**  | `POST /candidate/colleges/{college_id}/individual-visibility` with the INDIVIDUAL terms' version (`GET .../consent-terms?scope=INDIVIDUAL`, versioned apart from the roster words). Needs a live link (404 `college_link_not_found`); idempotent; audited; `college.individual_visibility_granted`. `granted_via = DIRECT`.                                                                                                                               |
| **Revocation**          | `POST /candidate/colleges/{college_id}/revoke {scope}`. INDIVIDUAL keeps the link and the seat. **ROSTER disconnects**: the seat is released and INDIVIDUAL revoked by trigger, in the same UPDATE, at the same instant. Never paywalled; idempotent; 404 for a college never linked. One audit row per scope ended and one `college.consent_revoked` event (consent id, tenant, scopes — no student id).                                                 |
| **The database's copy** | `ck_student_consents_scope_via` (INDIVIDUAL ⇔ DIRECT); `guard_student_consent_insert` (INDIVIDUAL needs a live ROSTER link, locked FOR SHARE against a racing disconnect; a consent starts live); `revoke_individual_with_roster`; a candidate UPDATE policy for revoking their own live rows; and **two RESTRICTIVE policies** so only the student a consent names can insert or revoke it.                                                              |
| **Analytics**           | `GET /college/analytics/overview`: connected and individually visible counts, score distribution by band, median, applicants, applications, interviews, platform hires. `GET /college/analytics/placements`: confirmed platform hires by IST month (12) and by job location, `source: PLATFORM`. Both for admin and staff, behind payment, never cached.                                                                                                  |
| **Floors**              | `analytics.domain`, config `analytics.privacy` (strict; bad row = 500 `analytics_floors_invalid`). Under 10 connected students only the counts show. A band or month under 5 is `null`, with a complementary cell withheld beside it. Median rounded to 10. Locations under 5 hires pooled as `OTHER`. A row may raise a floor, never set one below 5 / 3.                                                                                                |
| **Reads**               | Six SECURITY DEFINER functions (`COLLEGE_STUDENT_READS`) over two consent CTEs, keyed on `bound_college_tenant()` — the tenant bound from the membership, which must be an ACTIVE COLLEGE. No tenant parameter. The three aggregate functions return no identifier.                                                                                                                                                                                       |
| **Individual view**     | `GET /college/students` (keyset page) and `GET /college/students/{candidate_id}`: name (sign-up, else structured form), display score and band, application and interview counts, confirmed platform hires with job title and employer. **404 unless the INDIVIDUAL consent is live now.** Every page and every open writes an audit row in the transaction (`college_students_listed` with the ids shown; `college_student_viewed` with the consent id). |
| **Invariant 9**         | `tests/invariants/test_invariant_09_consent.py` — see _Guarantees_ below. Plus a cross-tenant case for `/college/students/{candidate_id}`.                                                                                                                                                                                                                                                                                                                |

### Guarantees and where they live

- **Analytics inner-joins consent in the query**: `pg_proc` is read back, and
  every `college_*` function must be listed with the consent CTE it joins,
  be SECURITY DEFINER, take no tenant and read the bound college. The college
  and analytics repositories are scanned for any student table.
- **Removing consent makes rows disappear on the next read** — from the
  overview (10 connected → 9, below the floor), from `college_cohort_scores()`,
  and from the individual view.
- **ROSTER never implies INDIVIDUAL**; a college cannot write or revoke a
  consent, one student cannot revoke another's, INDIVIDUAL cannot exist
  without a live link — for the migrator too.
- **Every reveal audited**; a failed audit write returns nothing.
- **Shapes**: `CollegeStudentResponse`'s field list is fixed, and the
  INDIVIDUAL words must name what it shows (content-placeholder test); no
  analytics schema has a field that could name a person.

### Decisions worth knowing

- **One Day 17 test was narrowed, by name.** `test_no_college_facing_schema_names_a_score`
  said no college schema may carry a score, which was true while ROSTER was the
  only scope. `CollegeStudentResponse` now does, deliberately, behind INDIVIDUAL
  consent; it alone is exempted, and invariant 9 fixes its field list.

- **Found and closed: a college could write a student's consent.** Permissive
  RLS policies OR together, so the tenant policy on `student_consents` let a
  college-bound transaction INSERT a consent naming any student (with the
  college's own code) or revoke one. Only the service stood in the way. SRS
  1.15.3 prohibits institution-side bypass, so it is now RESTRICTIVE policy.
- **Disconnecting ends individual visibility.** A college cannot see as a
  person someone it may not even count. Revoking only INDIVIDUAL keeps the link
  and the seat — the student's access is not the price of their privacy.
- **Cross-tenant reads by function, not by widened policy.** Applications live
  under each employer's tenant. Rather than teach the application policies
  about colleges, the college reads six narrow functions, each joining consent.
- **Aggregates are not audited; the individual view is, list included.** A
  masked card was not a reveal on Day 13 and an aggregate over the floor is
  not one now. A list of names is.
- **Suppression found its own bug.** The exhaustive test over every
  four-cell combination of 0–7 caught the case the first version missed: one
  small cell and every other cell zero, which had no partner to withhold. The
  partner is now a zero cell when nothing else is available. This remains the
  score-band rule; monthly placement suppression was removed on 2026-09-26.
- **Interviews** means applications that reached INTERVIEW (from
  `application_events`), not mock interviews. **Hires** means HIRED, both
  confirmations; a disputed hire counts as none (E12).
- **What the college sees of a named student is ours** (E27): no contact
  details — the college has the roster it uploaded, and contacts collected by
  us are not ours to pass on — no CV, no integrity signal, no employer notes.
- **Residual risk, recorded rather than hidden** (E28): reading the overview
  before and after one named student links shows their band unless the cell
  is suppressed. A daily snapshot for additions would close it at the cost of
  freshness; not built.

### Owed

- **Cohort filters** (course, branch, graduation year) — no data holds them,
  and each is a new subtraction surface (E26).
- **Counsel's INDIVIDUAL words; the client's field list and floors** (E27).
- **REVOKED state on roster rows** (SRS 2.10.3): an accepted invitation whose
  consent was later revoked still reads ACCEPTED.
- **The college-facing notice of a revocation** (Day 19) — without the
  student's name for ROSTER (E28).
- ~~A rate limit on analytics reads~~ ✅ **done Day 20** — `analytics.read`, 120/hour per organisation. Not a leak control (the aggregates are already floored and suppressed) but a cost one: an overview is several joins over every consenting student, and a dashboard left open in a tab should not run them continuously.

---

## 2026-09-17 — Day 17: interview evaluation, colleges, seats, referral codes, rosters

**1898 -> 2018 tests**, all passing locally as CI runs them. Local CI
chain green: age, vocabulary, ruff, format, mypy, 9 import contracts, modules.
Pushed as PR #11. The first CI run failed
`test_a_college_pays_as_its_organisation_and_only_its_admin_buys`: **CI never
runs `seed_catalogue.py`**, and the only thing syncing plans was
`test_payments.py`'s autouse fixture, which runs after `test_college.py`. A
test that reads catalogue plans must call `sync_plans` itself. **Rebuild with `reset_local_db.sh`** — new tables, four
candidate policies, nine functions and four triggers.

Both decisions this day needed were already in hand: the seat model (Round 7.7,
_"yes"_) and the typed referral code as consent (Round 7.9, _"do it"_). The
plan's §14 still listed Q10 and N6 as open; it no longer does.

### What landed

|                           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Evaluation interfaces** | `interview/evaluation.py`: `TranscriptionProvider` and `EvaluationProvider`, each with an **unconfigured default that raises** and a stub (`INTERVIEW_EVALUATION_PROVIDER=stub`, refused in staging/prod). The module docstring is the contract a real implementation must meet.                                                                                                                                                                                          |
| **Evaluation**            | `interview.evaluate_session` task on `interview.session_completed`, beside the re-score. Transcribes each stored answer once (`interview_transcripts`, idempotent by answer, own transaction because it is paid per minute), then rates spoken answers against the rubric (`interview_evaluations`: ratings, raw response, provider, model, prompt and rubric versions). Session → EVALUATED, or FAILED with `no_speech` / `evaluation_invalid`. Both tables insert-only. |
| **Report**                | `GET /candidate/interview/sessions/{id}/report`: PENDING / READY / FAILED. Per dimension a **level in words** (STRONG, DEVELOPING, FOCUS_AREA) and what good looks like; per question the transcript, `looking_for` and the evaluator's comment. Assembled from stored rows on every read.                                                                                                                                                                                |
| **College tenant**        | `POST /college/organisation` (business identity), `GET/PATCH` it, team under `/college/team` with COLLEGE_ADMIN / COLLEGE_STAFF (identity's team functions now take the role set). Onboarding against the versioned form: `GET /college/onboarding`, `PUT .../answers`, `POST .../submit`.                                                                                                                                                                                |
| **College subscription**  | `/college/subscription` (plans, current, checkout, cancel, mandate) — the same five routes as employers; the admin buys, staff read.                                                                                                                                                                                                                                                                                                                                      |
| **Seats**                 | `college_seat_assignments`, one live seat per student platform-wide. `guard_college_seat_assignment` holds the cap and **moves `seats_used` itself** (the app role cannot write it). `allocate_seats` (PLATFORM_ADMIN / SYSTEM, audited, **no route** — E10): never below seats in use, never above the live plan's allowance, and growing it seats waiting students, longest-linked first. `GET /college/seats` shows counts only.                                       |
| **The seat limb**         | `require_active_subscription` for a candidate is now **personal subscription OR `candidate_has_college_seat`**: a live seat, live ROSTER consent, ACTIVE college, college subscription in period — read live.                                                                                                                                                                                                                                                             |
| **Referral codes**        | `POST/GET /college/referral-codes`, `POST .../{id}/revoke`. 12 characters of Crockford base32 (60 bits, CSPRNG), always expiring (default 90 days, max 365), optional use cap, printed `ABCD-EFGH-JKMN`. The code never enters the audit log.                                                                                                                                                                                                                             |
| **Linking**               | `/candidate/colleges`: `GET /consent-terms`, `POST /link`, `GET` (links), invitations. **Entering the code is the consent, ROSTER scope only** (`student_consents`, `granted_via = REFERRAL_CODE`, the code named). Every bad code is one `referral_code_invalid`; 10 attempts an hour per student and 30 per address; a stale `consent_version` is refused. A free seat is taken at once.                                                                                |
| **Roster import**         | `POST /college/roster-imports` (CSV in the body, ≤1 MB / 5,000 rows) previews every row with its issues — malformed phone or email, no contact, duplicate in the file, already on the roster — and invites nobody. Same file again returns the same import. `GET .../{id}`, `.../rows` (keyset), `.../commit` (duplicates re-checked under a roster lock; rows that will never be invited are deleted), `.../discard` (rows deleted).                                     |
| **Invitations**           | `POST .../invitations/send` marks pending rows SENT and emits one `college.invitation_sent` per row, ids only. A student sees invitations **matched on their own verified phone or email** and accepts (INVITE consent, ROSTER only, seat taken) or declines; 30 days, expiry read from the clock. Tracking counts per import.                                                                                                                                            |

### Decisions worth knowing

- **Evaluation is feedback and cannot move a score.** The +20 was frozen at
  completion and the guard refuses any change to it; the guard now also refuses
  EVALUATED or FAILED without the evaluation row that records it. The report has
  **no number about the candidate** — ratings are stored for disputes and turned
  into words before they leave the service, because a 0–4 average beside a
  three-digit score is a second, unexplained score (R11).
- **No fallback evaluator**, for the reason there is no fallback CV extractor:
  invented feedback is feedback nobody gave. Unconfigured, a session stays
  COMPLETED and the report PENDING. Evaluator output that does not fit the
  rubric exactly — including a dimension the rubric forbids, such as accent — is
  recorded FAILED, never repaired. The evaluator is given the question, what a
  good answer contains and the transcript, and nothing about the person.
- **Silence is now visible (E19), and still earns its +20.** All-silent sessions
  are FAILED `no_speech` without calling the evaluator. Whether that should cost
  the points remains the client's decision.
- **A student never binds a college's tenant.** Codes and invitations name a
  tenant, and binding it would be a tenant id from a request body (SRS 2.24.7)
  that opens every row of that college to the transaction. Instead the candidate
  binds `app.user_id`, and nine narrow SECURITY DEFINER functions each answer
  one question. The consent INSERT policy re-checks that the code or invitation
  named is live and this college's, so a direct write cannot put a student on a
  roster, confer INDIVIDUAL scope, or use a revoked code.
- **A college never learns who has an account.** No roster column says whether a
  contact matched a user; a student finds their invitation from their own
  verified contact. A college sees counts: seats used, codes' uses, invitations
  by state.
- **Seats follow consent.** Revoking ROSTER consent releases the seat in the same
  statement (trigger), so Day 18's revocation route is correct the day it lands.
  A student linked while the college was full is seated when the allowance grows,
  or on retrying the link.
- **The 501st student is linked, not seated** — blocking, as recommended, is the
  only option that cannot surprise anyone with an invoice.
- **A college that stops paying locks its students out on the next request**,
  with seats and links kept. No grace period — that is Round 8's open question 2.
  A student who already paid keeps their own subscription alongside a seat
  (Round 8 question 1, built as "no money moves"). A seat covers the subscription
  gate only; courses and interviews are still bought (Round 8 question 3).
- **Two deviations from the plan's wording, deliberately.** The roster preview is
  synchronous rather than a 202 job: bounded at 5,000 rows it takes milliseconds,
  and a job with no broker (E15) would never run in a running API. Delivery is the
  asynchronous part. And the CSV is sent in the request body and never stored in
  S3: staged rows hold exactly what is needed, rows the college discards or will
  never invite are deleted, and there is no roster bucket to provision.
- **Revoking a code and discarding a preview are not paywalled.** Stopping
  something must never wait on a payment. Issuing, importing, committing and
  sending are.
- **A student's college routes are not paywalled**: linking is how a seated
  student gets access at all.

### Owed

- **A speech model and an evaluator** — the interfaces and the contract are in
  `interview/evaluation.py`; the choice, the prompt, and testing it on each
  supported language are not. Until then no feedback exists outside tests.
- **Seat allocation has no route** (E10, Day 19's console) — so in a running API
  no college has seats yet. Neither does releasing one student's seat by hand.
- **Consent revocation** (Day 18) — the database side is built; the route is not.
- **Invitation delivery**: SMS is DLT-gated (D1), email waits on SES production
  access, and the events need the relay's broker (E15). The evaluation task needs
  the broker too.
- **Round 8 follow-ons**: grace for students when a college lapses; confirming a
  seat excludes add-ons; what happens to a student who paid before being seated.
- Counsel's consent text (`college/domain.py`, flagged placeholder).

---

## 2026-09-16 — Day 16: questionnaire and mock interview

**1820 -> 1898 tests**, all passing locally as CI runs them. Local CI chain
green: age, vocabulary, ruff, format, mypy, 9 import contracts, modules. Not
yet pushed. **Rebuild with `reset_local_db.sh`** — new tables, guards, and the
interview price in the seeded catalogue.

### What landed

|                        |                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Questionnaire**      | `GET /candidate/questionnaire` (bank + saved answers), `PUT .../answers` (merge; `null` clears; one bad answer refuses the whole request with every issue listed), `POST .../submit`, `GET .../report` (by section, labels read back, 404 until submitted). `questionnaire_responses`, one row per candidate. Paywalled.        |
| **Device check**       | `POST /candidate/interview/device-checks`: the app reports readings, `interview.domain.evaluate_device_check` decides, every failure listed, `rule_version` stored. Valid for 60 minutes. No camera, no lighting.                                                                                                               |
| **Offer and checkout** | `GET .../offer` (price, `will_increase_score`, `requires_acknowledgement`, check status, unstarted purchases, open session). `POST .../checkout` → billing, purpose `INTERVIEW_SESSION`, refused **before a payment exists** without a fresh passed check or, from the fourth session, without `acknowledge_no_score_increase`. |
| **Purchase**           | Granted by `billing._grant` after a verified callback into `interview_purchases`; `guard_interview_purchase` refuses anything else. Versioned `interview_products` seeded from `INTERVIEW_SESSION_PRODUCT` (placeholder ₹349).                                                                                                  |
| **Sessions**           | `POST .../sessions` consumes the oldest purchase behind a fresh check, or returns the open session (recovery). Set 1, 2, 3 by session number. `GET .../sessions`, `GET .../sessions/{id}` — the answer manifest, one slot per question, `looking_for` only once that answer is stored.                                          |
| **Answers**            | `POST .../answers/{i}/upload` (presigned PUT, key derived server-side; the first starts the session), `POST .../answers/{i}/complete` (size from S3, format sniffed — Ogg/WebM Opus, ADTS/MP4 AAC — duration bounded; rejected objects deleted; idempotent).                                                                    |
| **Completion**         | `POST .../sessions/{id}/complete`: all six stored → COMPLETED, +20 and `contribution_version` frozen, audit `interview_completion_recorded`, outbox `interview.session_completed` → `rescore_for_addons`. Idempotent.                                                                                                           |
| **Scoring**            | `addons_for` lists every completed session as an `interview` event; the +60 cap stays in `scoring/domain.py`. The `MOCK_INTERVIEW_COMPLETED` badge now appears.                                                                                                                                                                 |

### Decisions worth knowing

- **Sessions are bought like the course, not through `entitlements`.** The plan's
  data model has `interview_sessions.entitlement_id`; Day 15 kept courses in
  their own module with their own guard, and interviews follow that, so the
  purchase, what the candidate was told, and the session sit together. The
  `entitlements` table is now written by nothing (its docstring says so).
- **The fourth-session warning is enforced, not just shown.** Checkout refuses
  with `interview_no_score_increase_unacknowledged` until the app sends the
  acknowledgement, and a CHECK refuses a notice row that is neither
  "will increase" nor acknowledged. Sessions "held" counts completed, open and
  unstarted purchases, so buying three at once warns on the fourth.
- **A fourth completion records +20 and scoring counts none of it.** Recording
  0 in the interview module would have put the cap in two places.
- **The candidate completes their own session**, unlike a course completion.
  What earns the points is finishing, and "finished" is decided from stored,
  validated audio — in the service and again in the database trigger. The
  weakness is that silence is valid audio (**E19**).
- **Every passed or failed device check is kept**, insert-only: it is the
  evidence when a candidate says they paid and could not record.
- **An abandoned session does not use a place under the cap** for the warning,
  but nothing can abandon one yet (**E20**).
- **The questionnaire has no employer surface and no badge** (**E21**). Submit
  shares nothing further today; it marks the answers as the candidate's to
  share once filters exist.

### Owed

- **Evaluation** (Day 17): transcription and rubric feedback; EVALUATED/FAILED
  are in the machine and unreachable.
- **E19** points on completion vs. evaluation, **E20** abandon policy, **E21**
  questionnaire filters, **E22** audio retention.
- The outbox relay still has no broker (E15): a completion re-scores in tests,
  not in a running API.

---

## 2026-09-15 — Day 15: payments, subscriptions, courses

**1732 -> 1820 tests** (62 unit, 26 integration), all passing locally as CI
runs them. Local CI chain green: age, vocabulary, ruff, format, mypy, 9 import
contracts, modules. Not yet pushed. **Rebuild with `reset_local_db.sh`** — it
now seeds the price list and the course too.

### What landed

|                       |                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gateway interface** | `billing/provider.py`: `PaymentProvider` for both renewal paths (order, mandate registration, pre-debit notice, debit, revocation). **Default `none` sells nothing** (checkout 503). `stub` signs callbacks with a real HMAC; `Settings` refuses it in staging and prod.                                                                                                   |
| **Checkout**          | `POST /candidate/subscription/checkout`, `POST /employer/subscription/checkout` (owner only), `POST /candidate/courses/{id}/checkout`. PENDING payment + gateway order; a second checkout for the same item within 30 min returns the first. `GET /billing/payments/{id}` to poll (someone else's is 404).                                                                 |
| **Signed callbacks**  | `POST /billing/callbacks/{provider}`, public. Signature over the raw body checked **before** parsing or writing — a forgery is a 401 and leaves no row. Verified payload stored verbatim in `payment_callbacks`, replay refused by `(provider, event_id)`, 200 at once, outbox `billing.callback_received` → task `billing.process_callback`.                              |
| **Subscriptions**     | Purchase, early renewal (extends from the end), cancel at period end, GRACE (mandate only), LAPSED, CANCELLED; every change in `subscription_events` + outbox. `GET .../subscription`, `/plans`, `/cancel`. Sweep task `subscriptions.renewals`.                                                                                                                           |
| **UPI AutoPay**       | `POST .../subscription/mandate` → PENDING until the gateway's `mandate.activated`. Sweep: notice → wait ≥24h → debit of the notified amount → callback renews from the paid end. Retries each get a fresh notice; exhausted, over-ceiling or `MANDATE_REVOKED`-style failures fall back to manual with `subscriptions.fell_back_to_manual`. `mandate_debit_notices` table. |
| **Courses**           | Catalogue and checkout behind the subscription; purchase recorded on a verified payment; `courses.service.record_completion` (SYSTEM / PLATFORM_ADMIN only, audited, outbox). **No completion route.**                                                                                                                                                                     |
| **Add-ons re-score**  | `scoring.service.addons_for` reads completions; `rescore_for_addons` runs Layers 2–3 over the stored extraction (no model call) and appends a score that replays exactly. Routed from `courses.completion_recorded`.                                                                                                                                                       |
| **Pay-first**         | `/candidate/score/me` now needs an active subscription (the Day 8 TODO).                                                                                                                                                                                                                                                                                                   |
| **Catalogue**         | `scripts/seed_catalogue.py` replaces `seed_placeholder_course.py`: 11 plans and the course, versioned — a changed price is a new row, never an edit. The course is written inactive while lessons have no media, so nothing is on sale.                                                                                                                                    |

### Decisions worth knowing

- **The database holds the gate, not only the service.** `guard_payment_write`
  refuses a payment inserted as anything but PENDING, any change to what was
  charged, an un-latched verification, and any status move off
  `billing.domain.PAYMENT_TRANSITIONS` (generated into the trigger).
  `ck_payments_settled_only_when_verified` refuses SUCCEEDED without
  `signature_verified_at`. `guard_course_purchase` refuses a purchase without
  that user's verified payment for that course, and a completion has a foreign
  key to its purchase. So a forged callback cannot produce a score change even
  through a direct repository call.
- **Callbacks are evidence.** The app role may insert them and update only
  `processed_at` and `outcome` (column grant); payments cannot be deleted.
- **A late success counts; a late failure does not.** FAILED → SUCCEEDED is
  allowed because UPI reports late successes; SUCCEEDED → FAILED is refused.
  A signed callback for the wrong amount grants nothing (`AMOUNT_MISMATCH`).
- **Grace exists only for auto-renew.** A manual subscriber has nothing
  outstanding at the end of a period, so they lapse and repurchase restores
  them at once. Entering GRACE moves `current_period_end` (access reads it) and
  keeps the paid end in `grace_from`, so a late debit renews from the paid end.
- **A LAPSED or CANCELLED row is never revived by a purchase** — buying again
  opens a new tenure, so each row's events are one run of payments. The one
  exception is a mandate debit that settles after grace ran out: it was paid.
- **Nothing debits a payer who was not told.** Every attempt has its own notice
  and waits the full period (≥24h, refused below that in config); the debit is
  for the amount in the notice, never a price changed since.
- **The mandate ceiling is the plan price at registration**, capped at
  ₹15,000 (RBI's limit for debits without per-debit approval). A price rise past
  it falls back to manual while days remain. **Employer annual and every college
  plan are over the cap, so they cannot auto-renew** — ours to verify with the
  gateway (blockers E16).
- **An organisation's money is its owner's.** Recruiters and viewers read the
  subscription; only the owner buys, cancels or registers a mandate.
- **A completion re-scores through a new task, not `score_resume`.** The Day 8
  routing sent completions to `scoring.score_resume`, which is idempotent by
  resume version — it would have found the version scored and done nothing, so
  a course would never have moved a score. Fixed and tested.
- **No schema says what a course is worth to the score** (R11, and the
  "points for sale" reading). Copy is the client's.
- **The dev simulate route is not a bypass**: it signs the stub's callback and
  runs the ordinary receive and process path, and exists only with the stub.
- **Resume intake stays open to non-payers**, by decision: uploading and
  confirming before paying is the conversion moment. It has a cost — confirming
  triggers a model call — so it is a client question (blockers E17).

### Owed

- **A real gateway** (D3) — nothing can be sold until one is chosen and its
  adapter written behind `PaymentProvider`.
- **The outbox relay has no broker** (Day 19). In a running API a callback is
  verified and stored and then **not processed**, and a completion does not
  re-score. Tests call the task's service directly; app teams can use
  `POST /billing/dev/payments/{id}/simulate` (blockers E15).
- **The renewal sweep's schedule** (E4). Access is unaffected: it is read
  from the clock.
- **A completion route** needs the assessment bank and the recorded lessons
  (C1). The Week 3 gate's schemathesis fuzzing is not run yet.
- **Refunds** — no flow; REFUNDED exists as a status only (E18). Pre-debit and
  lapse messages wait on notifications (Day 19) and DLT (D1).

---

## 2026-09-15 — Client answers after Day 14, and two changes they asked for

Recorded in `answers-log.md` Round 10.

- **E3 — legacy `.doc` is no longer accepted.** Removed from
  `resume_allowed_mime_types`; an OLE2 upload is refused as
  `upload_legacy_doc_unsupported`. Removed from _Deferred by decision_ above.
- **E13 — the candidate's name is asked at sign-up.** `PUT
/candidate/profile/name` → `candidate_profiles.full_name`; the reveal prefers
  it over the structured form's name. Never selected by masked search.
  **Rebuild with `reset_local_db.sh`.** The app's sign-up screen must ask for
  it; the API does not block anything without one.
- **Closed or confirmed:** N4/B7 acknowledged, C11 dropped, C13 30 days
  accepted, E11 not limited, discovery limits accepted as defaults. B3's
  carve-out confirmed (retention period still owed). D4 still not started.
- **E7 left as it is** pending a clearer answer on opening employer self
  sign-up.

---

## 2026-09-15 — Day 14: access windows, the reveal audit, abuse controls

**1663 -> 1714 tests**, all passing locally as CI runs them (bare `pytest --cov=app`), coverage 85%. Local CI chain green: age,
vocabulary, ruff, format, mypy, 9 import contracts, modules. **Invariants 7
and 7′ are green.** Not yet pushed, so not yet CI-verified.

### What landed

|                    |                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The reveal**     | `GET /employer/discovery/candidates/{candidate_id}` → `RevealedCandidate`: phone, email, the display score, band, experience, skills, badges, location, and `full_name` only from the structured form. Owners and recruiters; mounted by `candidate` (it needs `display_value`), decided by `discovery.service.open_candidate`. |
| **Access window**  | `require_active_access_window` is real: the tenant's subscription, read live, `402 access_window_expired`.                                                                                                                                                                                                                      |
| **Audit (7′)**     | One `audit_events` row (`candidate_profile_viewed`, ids only) and one `candidate_view_events` row per open, same transaction, re-opens included.                                                                                                                                                                                |
| **Abuse controls** | Per-organisation caps on distinct candidates per rolling hour and day (`429 view_cap_reached`), a per-person burst limit, search pages per hour, and two alerts (`ACTOR_VELOCITY`, `DAILY_CAP_REACHED`) as audit rows plus `discovery.view_anomaly_flagged`. All in `config_values` `discovery.limits`.                         |
| **R15**            | `require_active_subscription` on every employer jobs, pipeline and search route. Organisation, team and KYB stay open.                                                                                                                                                                                                          |
| **Schema**         | `candidate_view_events` partitioned by month (key `(id, viewed_at)`), 15 partitions + DEFAULT, `ensure_candidate_view_partitions()`; task `discovery.ensure_view_partitions`. **Rebuild with `reset_local_db.sh`.**                                                                                                             |

### Decisions worth knowing

- **The partitioning the docstrings promised did not exist.** The model and
  the migration both said "partitioned by month"; the table was an ordinary
  one. It is now, and a test reads `pg_partitioned_table` rather than a
  comment.
- **Partitions are closed to the app role.** Default privileges grant it DML
  on every new table, and RLS on a partitioned parent does not apply to a
  query that names a partition. So the app goes through the parent or
  nowhere, tested by trying.
- **The DEFAULT partition is a safety net.** An unscheduled month lands there
  rather than refusing a reveal and losing its audit row. Creating that month
  later refuses while DEFAULT holds its rows, which is loud on purpose.
- **Caps count distinct candidates and a re-open costs nothing**, but every
  re-open is still audited. Charging for re-reading one profile would push
  recruiters to copy details out of the product, which is worse.
- **Caps are checked before the lookup**, so a capped organisation cannot
  probe which ids exist. **Rolling windows, not calendar days**, so a cap
  cannot be doubled across midnight. **Under an advisory lock per
  organisation**, so fifty concurrent requests cannot each read the same
  count.
- **The view event is inserted from the visibility CTE**, so it cannot name a
  candidate the reveal would not show, and a candidate suppressed between
  search and click is a 404 with no trace.
- **Alerts fire on the crossing, not the level**, once per burst, and block
  nothing; the caps block. **No limit is the client's**: 60/hour, 300/day,
  20 opens/minute per person, 40 distinct in 10 minutes flags. A malformed
  row is a 500, never the defaults.
- **The reveal route lives in `candidate`, the decisions in `discovery`.**
  `discovery` may not import `scoring` (an invariant test), and the response
  needs `display_value`. Everything that decides the reveal happens before
  anything reads the candidate.
- **`test_discovery_suppression.py` was refined, not relaxed.** The rule "every
  discovery query uses the visibility CTE" now names four functions that read
  no candidate (config, a lock, the view log's own counts, partition upkeep),
  each with a reason, and **fails if any of them mentions a candidate table**.
  Worth a second look in review.
- **No name is guessed.** Only the structured form stores one; uploaded CVs
  reveal contact details and no name (blockers E13).
- **R15 landed here, not Day 15**, because Day 14 lists it and the employer's
  subscription is the access window anyway. Existing employer test helpers
  now seed one (`subscribe_tenant`).

### Owed

- **N4 / B7** — the client's written acknowledgement of the bulk-extraction
  risk is still not in. These controls are mitigation; verification is the fix.
- **Someone to read the alerts** (E14, blocked on E10), and the partition
  schedule (E4).
- **Per-organisation overrides of the limits**: one global row today.
- **Load**: caps and the reveal query are indexed, not measured (Week 5).

---

## 2026-09-15 — Day 13: masked candidate search

**1591 -> 1663 tests.** Local CI chain green: age, vocabulary, ruff, format,
mypy, 9 import contracts, modules. Coverage 85%.

**The first push (`c10f20f`) failed CI on a flaky test of ours**:
`test_a_newer_score_replaces_what_search_knows`, about one run in ten locally
too. The product was right: the test's random skill was hex, and a hex token
sometimes holds eight digits in a row, which `CONTACT_LIKE_PATTERN` drops as a
phone number. Test tokens are now letters only. The contact filter's cost is
the same for real data: a skill containing eight or more digits in a row is
not indexed.

- `test_pipeline.py::test_a_smuggled_field_is_refused` (Day 12) failed once in
  the long local run and passes alone and with its file. It passed in CI.
- **The full local run took 1h40m; the CI tests job takes about 2.5 minutes**,
  so the slowness is this machine, not Day 13.

### What landed

|                        |                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Employer search**    | `GET /employer/discovery/candidates`: filters `band` (repeatable), `skill` (up to 5, all must match, case-insensitive), `badge`, `min_experience_years`, `state`, `city` (contains), `q` (words in a skill); keyset `cursor`, `limit`. Owners and recruiters of a **KYB-approved** employer; 300 pages/hour per organisation. |
| **The card**           | `MaskedCandidate`: `candidate_id`, `band`, `experience_years`, `skills` (≤20), `badges`, `city`, `state_code`. Nothing else, and an invariant test holds the list.                                                                                                                                                            |
| **Candidate location** | `GET /candidate/profile`, `PUT /candidate/profile/location`. Not paywalled.                                                                                                                                                                                                                                                   |
| **Schema**             | `candidate_search_documents` (trigger-written), `candidate_profiles`, trigger `project_candidate_search_document` on `scores`, index `ix_scores_user_latest`. **Rebuild with `reset_local_db.sh`.**                                                                                                                           |

### Decisions worth knowing

- **The search document is a trigger's, not a task's.** An `AFTER INSERT` on
  `scores` writes it in the transaction that wrote the score; the app role has
  no INSERT/UPDATE/DELETE on it. So it cannot miss an event, lag a re-score, or
  carry something the score does not support. An older score arriving late
  never overwrites a newer document.
- **Generated, not hand-copied.** The trigger's band CASE comes from
  `scoring.domain.BANDS`, badges from `BADGE_FOR_ADDON_KIND`, the contact
  filter from `CONTACT_LIKE_PATTERN`, as the application guard comes from
  `allowed_transitions()`. `discovery` still imports nothing from `scoring`;
  the migration and the tests do the joining.
- **Experience is summed in SQL**, and a parametrised test holds it equal to
  `features_from_extraction` over malformed roles too (strings, floats,
  booleans, negatives, non-lists).
- **Visibility is still only the Day 9 CTE.** Search joins the document on
  `(user_id, resume_version_id)`, so a suppressed or unchecked candidate keeps a
  document and never appears, and a stale document matches nothing.
- **Band, never score, and ordering by band only.** Within a band the order is
  by id, which means nothing. No total: a count over a narrow filter says
  whether one person is in the pool.
- **Skills are CV text and can carry contact details.** Anything email- or
  phone-shaped is dropped from the document, so it can't be searched for
  either, and dropped again at the card. The pattern spares "ISO 9001:2015",
  "IEC 61131-3", "Python 3.12".
- **Location did not exist anywhere**, so it is new, and it is **ours, not the
  client's**: optional, declared by the candidate, city plus state, no address
  or PIN code (with a band and skills, a PIN narrows a card to a handful of
  people). A city refuses digits and `@`. Layer 1 was not asked to extract a
  location, since that changes the prompt version and so every score.
- **Viewers cannot search.** SRS 1.14.1 names recruiter and owner. Widening it
  is one dependency.
- **No audit row for a search.** A card holds nothing PRD rule 9 calls private.
  The audit belongs to the Day 14 reveal.
- **Only the filters asked for are in the SQL.** A single statement of
  `(:x IS NULL OR ...)` terms gets a generic plan that can use none of the GIN
  indexes. Every value is still a bind parameter.
- **Indexes:** GIN on `skill_keys`, `badges`, `search_vector` (`simple`
  config: skills are proper nouns); btree `(band_rank DESC, user_id)` for the
  keyset; trigram on `candidate_profiles.city`; and `ix_scores_user_latest`
  matching the CTE's `DISTINCT ON` order, which the old index could not serve.
  **Not verified under load**; that is Week 5 (plan §9, target < 600 ms).

### Owed

- **Questionnaire badges**: no questionnaire tables until Day 16.
- **Configurable caps, the access window, anomaly detection** (Day 14). The
  hourly page limit here is a constant floor.
- **The employer subscription gate** (Day 15).
- **N5**, the unlock-criteria rescission, is still unasked (blockers B6). It
  does not block the build.

---

## 2026-09-15 — Day 12: the pipeline, interviews, the two-sided hire, expiry

**1455 -> 1591 tests**, full local CI chain green (age, vocabulary, ruff,
mypy, 9 import contracts, modules, pytest at 85%).

### What landed

|                       |                                                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Employer pipeline** | `/employer/applications`: list a job's applications (oldest first, by stage, keyset), open one, `POST /{id}/stage`, `PUT /{id}/interview`, `POST /{id}/hire`. Owners and recruiters act; viewers read.            |
| **Candidate side**    | `GET /candidate/applications/{id}` now carries the history; `POST /{id}/hire/confirm` and `/hire/dispute`. Not paywalled.                                                                                         |
| **Expiry**            | `applications.service.expire_for_tenant` and the `applications.expire` task (`app/tasks/expire_applications.py`).                                                                                                 |
| **Schema**            | `applications.expires_at` replaced by `employer_active_at`; `hire_disputed_at`; five CHECKs; `application_events.kind` and `actor_type`; trigger `guard_application_write`. **Rebuild with `reset_local_db.sh`.** |

### Decisions worth knowing

- **One stage forward, or rejected.** SRS 1.9.2's "next permitted stage".
  Acting on a SUBMITTED application records VIEWED first, and opening one
  records VIEWED once, for any role — so a candidate's board never shows a
  decision about something nobody opened. Moving to the current stage is a
  no-op, not a 409, so a retried drag is harmless.
- **HIRED is nobody's alone.** The employer proposes (`employer_confirmed_at`);
  the candidate's confirmation is the transition, written in one statement with
  the stage because a CHECK refuses either without the other. Both are latches.
  `applications.hire_confirmed` is the final hire event; **nothing is billed on
  it** (client deferred, `answers-log.md` 0.8).
- **A dispute adjudicates nothing.** It is recorded and the hire stays
  unconfirmed; it closes by the candidate confirming, the employer rejecting,
  or the candidate withdrawing. Nobody can review it yet (blockers E12, E10).
- **The database holds the pipeline too**, as the publish trigger holds
  invariant 8. `guard_application_write` enforces the transition graph (built
  from `domain.allowed_transitions()`, so the two cannot drift), the latches,
  filing at SUBMITTED, and **which party may write which columns** — a tenant
  transaction cannot withdraw, confirm or dispute; a candidate transaction can
  do nothing else. Tested on app-role sessions with the service out of the way.
- **Expiry is measured, not stamped.** `employer_active_at` moves on every
  employer action and the sweep compares it with the configured period, so
  changing the period applies to every open application at once. A booked
  interview holds an application open; a proposed hire never expires.
  **The 30-day default is ours** (blockers C13). A malformed config row stops
  the sweep rather than defaulting.
- **The sweep binds each employer tenant from `tenants`** — the one place a
  tenant id does not come from a membership. It is the system acting, with no
  caller to supply one, and binding keeps it under the same RLS as a request,
  one transaction per tenant, `SKIP LOCKED` so it never waits on an employer.
- **The employer's notes, and which recruiter acted, never reach the
  candidate.** The board shows who moved it as a party. A unit test fails if a
  candidate schema grows `note` or `actor_id`.
- **The meeting link stays off the outbox.** The candidate reads it behind
  their own authentication. Links must be `https` with a real host and no
  credentials; **which host is not restricted** (blockers E11).
- **The pipeline is not a profile.** `candidate_id` and nothing about who they
  are — that is the Day 13–14 reveal, behind the access window and its audit.
- `application_events.occurred_at` is `clock_timestamp()`: VIEWED and
  SHORTLISTED written in one transaction sort in the order they happened.

### Owed

- **The EventBridge schedule** for the sweep (E4). Until then nothing expires
  on its own — the safe direction.
- **Notifications** for stage changes, interviews and hires (Day 19; SMS
  gated on DLT). The events are emitted with ids only.
- **The employer subscription gate** on these routes (Day 15, with the rest).
- **Whether a HIGH integrity signal raised after applying should hide the
  application from the pipeline.** Today it does not: the pipeline shows no CV
  content, and the Day 14 reveal is where the visibility rule should apply.

---

## 2026-09-15 — Day 11: the job board, eligibility, apply and withdraw

**1406 -> 1455 tests.** Before starting, Days 1–10 were re-verified
against a rebuilt database: 1406 passing, with the partial days (3, 4, 6, 8, 9)
still partial for the external reasons already recorded (Twilio, AWS service
activation, E10).

### What landed

|                     |                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Job board**       | `GET /candidate/jobs` (search: words, location, work mode, skill, salary, eligible-only; keyset cursor) and `GET /candidate/jobs/{id}`. Every employer's published jobs with the employer's name.                   |
| **Applications**    | `POST /candidate/applications`, `GET` list and one, `POST /{id}/withdraw`.                                                                                                                                          |
| **Pay-first (R13)** | `require_active_subscription` stops being an unconditional 402. It reads `subscriptions` on every request, never cached, and the clock decides: a period that ended a second ago grants nothing, sweep or no sweep. |

### Decisions worth knowing

- **A candidate has no tenant, so the board needed its own RLS identity.**
  Binding `app.tenant_id` to each employer in turn would take the tenant from
  somewhere other than a membership, which SRS 2.24.7 forbids. Candidate
  services bind `app.user_id` instead, and five new policies read it through
  `current_candidate_id()`, which is NULL unless **no tenant is bound** and the
  id is an **active candidate account**. So an employer transaction can never
  see another employer's jobs through them, a business user bound as a user
  sees nothing, and a transaction that binds nothing still reads no jobs.
  17 policies, up from 12.
- **The threshold is never shown to a candidate.** Beside their own score it is
  the gap, and the gap is the explanation R11 rules out. They get
  `ELIGIBLE / BELOW_THRESHOLD / SCORE_PENDING`, judged on the stored score. A
  score in the query string is ignored, and a test says so.
- **Applying follows the discovery rule.** Applying puts a candidate in front of
  an employer, so it uses the same `is_candidate_visible` CTE as search.
  Without it a CV held back by a HIGH integrity signal reaches employers
  through the apply button: the bypass Day 9 closed for search. The refusal
  (`application_unavailable`) does not say why, because naming an integrity
  review tells someone gaming a CV that they were caught.
- **Idempotent by the index, not by a read.** `ON CONFLICT DO NOTHING` against
  `uq_application_active`; three simultaneous applies give one 201 and two 200s
  with the same id. A retry is checked first, so it gets the same answer
  whatever changed in between.
- **An application's tenant is its job's tenant, by a key.** A candidate writes
  the row and has no tenant to bind, so a single-column key on `job_id` would
  let the row claim any tenant and land in the wrong employer's pipeline.
  `fk_applications_job_tenant` on `(job_id, tenant_id)` holds it even for the
  migrator.
- **The database refuses what the service refuses.** A candidate session cannot
  apply as someone else, apply to a job that is not live, read or withdraw
  another candidate's application, or change a job. Tested on an app-role
  session with the service out of the way.
- **Reading and withdrawing are not paywalled.** A lapsed subscriber keeps their
  applications and can withdraw them; they cannot search or apply. An
  application nobody can withdraw without paying is their data held in an
  employer's pipeline for a fee.
- **A job off the board is a 404 everywhere**, for the detail and for applying:
  draft, paused, closed and nonexistent look the same.
- **The Application Board still names a job that closed.** The board policy
  also shows jobs the candidate applied to, so board queries filter on status
  themselves.
- **`published_at` is stamped by a trigger** and held by a CHECK, because the
  cursor is `(published_at, id)` and fixtures insert PUBLISHED rows directly.

### Owed

- **The seat limb of the entitlement check** (Day 17). `college_seats` is one
  allowance row per college with no per-student assignment, so there is
  nothing to ask. A seated student is refused until then; no seat has been
  sold.
- **The gate on the score, resume and employer routes** (Day 15). The
  dependency works; nobody can buy a subscription yet, so adding it to routes
  that exist today would lock every account out of them.
- **GRACE semantics** (Day 15): a GRACE row grants access only while
  `current_period_end` is in the future, so entering GRACE must move that date.
- `IDEMPOTENT_OPERATIONS` lists `application_create`; apply is idempotent by
  the unique index and does not read an `Idempotency-Key` header.

---

## 2026-09-13 (evening) — Day 10: KYB and jobs; Bedrock connected; Week 1 gate closed

**1237 -> 1406 tests.** `59e9edc` carries the Bedrock connection, integrity
thresholds as config and the cross-tenant suite; `4115c6a` is Day 10. Both are
green on CI.

### Day 10 — KYB, jobs, invariant 8

- **R15 is one switch.** `config_values` key `kyb.require_approval`,
  `{"enabled": true|false}`, off when absent. Off: a complete submission is
  approved on arrival and marked `auto_approved`. On: it waits at SUBMITTED for
  a reviewer. A malformed row refuses with `kyb_config_invalid` rather than
  guessing: guessing "off" approves organisations nobody meant to approve.
- **Answers are validated on the server** against the published form, by a new
  `app.core.forms.validate_answers`. Every problem is returned at once, by field
  and code. Until now nothing checked a submitted form; the patterns in the
  definition were hints to the browser only.
- **Documents follow the CV intake rules.** The server derives the key, the
  type is sniffed from the bytes (PDF, JPEG or PNG), size is capped at 10 MB, a
  rejected object is deleted, and completing twice is a retry.
- **Each decision is mirrored onto `employers.kyb_status`**, the column the
  publish trigger reads, through `employer.service.set_kyb_status` only. A
  profile edit cannot set it.
- **Jobs.** DRAFT -> PUBLISHED -> PAUSED -> PUBLISHED -> CLOSED. CLOSED is
  terminal. A job is editable only as a draft or while paused, so nobody applies
  on terms that are then changed. A smuggled `status` is a 422.
- **Invariant 8 is held twice**: a service check that can say what to do, and
  the trigger that nothing can route around. The trigger re-checks on
  PAUSED -> PUBLISHED, so losing verification keeps a paused job off the board.
  Tested with the switch on, and through a direct repository call.
- **Threshold preview is treated as the leak vector the plan names.** Thresholds
  in steps of ten, counts floored to the nearest ten, anything under ten
  reported only as "fewer than ten", 30 previews an hour per organisation.
- **The Week 2 path works through the API alone**: sign up, complete KYB,
  publish a job. Tested end to end, with nothing set behind the API's back.

### Found while building

- **`reference.INDIAN_STATES` did not exist.** Both the KYB and college forms
  name it as an options source, so every state an employer chose would have been
  refused. Added in `app/core/reference.py`, where both modules can use it
  without importing each other.
- **KYB submissions had nowhere to store their answers.** Added `answers`,
  `form_version`, and a partial unique index allowing one open submission per
  organisation.
- **No reviewer can exist** (E10). A membership needs a tenant, and tenants are
  only EMPLOYER or COLLEGE. KYB and integrity review actions are built and tested
  in their services, with no routes until platform-staff tenancy is decided.

### Also today

- **Manual-form CVs now go through Layer 1**, rendered to text without the name
  or the graduation year (E6 closed in code). A correction to what I told the
  client: they cannot be scored without a model. Scoring the form directly would
  give zero for the three judgments only the model makes, so the same career
  would score lower through the form than through an upload.
- **Bedrock extractor built**, off by default, with no default model. Terraform
  grants invoke-only on the four offered models; planned, not applied.
- **Integrity thresholds are config.** Every number is in
  `integrity.thresholds`; `thresholds_version` is stored on every signal and
  check; a bad row stops the check.
- **Week 1 gate closed.** The cross-tenant suite enumerates every tenant route
  with an id from the running app, and a new route without a 404 case fails the
  build. It caught all six Day 10 routes the moment they existed.

### AWS, checked live on 2026-09-13

- **Bedrock:** "account being verified" has cleared, but every model, Amazon
  Nova included, returns `Operation not allowed`. Claude shows `NOT_AUTHORIZED`
  and the Anthropic use-case form has not been submitted.
- **Textract and GuardDuty:** `SubscriptionRequiredException`, in two regions.
  The Health dashboard does not show per-account service activation. Needs a
  support case.

### Owed

- The subscription gate on jobs and KYB (Day 15; pay-first, R13).
- Reviewer routes for KYB and integrity (E10).
- Model choice, the Terraform apply, and AWS service activation. Until then the
  Week 2 gate's "20 real resumes, upload to score" cannot run.

---

## 2026-09-13 — Day 9: integrity on real CVs, suppression inside discovery, employer tenancy

**+80 tests.** Built in the same working tree, at the same time, as the streak
work in the next entry, by a second session. Neither overwrote the other, the
combined suite passes, and **both are uncommitted**.

### What landed

|                                        |                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Integrity runs on real CVs**         | `scoring.score_computed` routes to `integrity.detect`, which reads the stored Layer 1 extraction and the CV text, runs the eight rules, and persists signals. Idempotent by resume version. |
| **Suppression lives inside discovery** | One CTE, `VISIBLE_CANDIDATES_CTE`, that every discovery query is built on. `test_discovery_suppression.py` fails the build if a query skips it.                                             |
| **Employer tenancy**                   | Create an organisation, the three employer roles, and add, re-role and remove members by email. Eight endpoints; every team change audited without the address.                             |

### Four decisions worth knowing

- **Visibility fails closed.** Integrity runs asynchronously after scoring, so
  a candidate briefly has a score and no signals. Without a record that the
  check ran, _no signals_ cannot tell _clean_ from _not yet looked at_, and a CV
  carrying injected instructions would be searchable for exactly that window.
  A new `integrity_checks` row closes it: **unchecked means invisible**.
- **A confirmed dishonest CV stays hidden.** The existing partial index matched
  `state = 'OPEN'` alone, so a reviewer _confirming_ manipulation would have put
  the candidate straight back into search. OPEN and CONFIRMED now both suppress,
  and only CLEARED restores. The index and the CTE share one predicate, asserted
  character for character so the planner can use the index.
- **Suppression is candidate-wide, not per version.** Otherwise: inject, get
  flagged, upload a clean copy, and reach employers before anyone has looked.
- **Dates are dropped, never guessed.** Layer 1 captured only durations, so the
  timeline rules were unreachable from a real CV. Schema v2 adds role dates, with
  a month only where the CV states one. "2019–2021, 2021–2023" rounded to
  January starts and December ends becomes eleven months of two full-time jobs.
  The whole-career rules run only when every role is month-dated. Scoring reads
  none of the new fields — asserted.

### Employer onboarding

- **Creating an organisation was unreachable.** `current_user` refuses a
  business account with no membership, and an account cannot create its
  organisation if it must already belong to one. New `current_business_identity`
  returns a `BusinessIdentity`, deliberately not a `TenantContext`, and backs
  exactly two routes.
- **`get_db` never binds `app.tenant_id`.** The employer service binds it from
  the resolved membership before every read. Without that, RLS on `employers`
  returns nothing, which looks like a missing row rather than a bug.
- **One organisation per account, checked against raw `memberships`.**
  Authorisation hides a suspended tenant's membership, so a naive check would let
  the owner of a suspended employer start a fresh one. Tested.
- **Concurrency.** The last-owner rule holds under `FOR UPDATE`; one account,
  one organisation holds under an advisory lock.
- **No enumeration oracle.** Adding an address that belongs to a candidate or to
  another employer's member returns one identical refusal, so no employer can
  test whether a person is registered.

### Found while building

- **`module-privacy` had been wrong since Day 1.** Missing
  `allow_indirect_imports`, it forbade `employer.service -> identity.service ->
identity.repository`, the path it exists to funnel traffic into. Invisible
  until a module first called `identity.service`. The third time this exact bug
  has appeared in `.importlinter`; a direct import was re-verified to break it.
- **Manual-form resumes never score, so they never reach employers.** Day 8
  scoring refuses a version with no free text; Day 9 visibility requires a
  score. Recorded as `blockers.md` E6.
- Two test bugs, not code bugs: raw SQL used the ORM attribute
  `event_metadata` rather than the column `metadata`, and a resolve test passed
  a random reviewer id into a real foreign key.

### Owed before Day 9 is done

- **Rule thresholds in `config_values`.** Rules are versioned but the numbers
  are still named constants in `integrity/domain.py`.
- The reviewer-queue routes (Day 19). `resolve_signal` exists; no HTTP route yet.
- Hidden-text extraction (E5), so `HIDDEN_TEXT` stays inert.
- CI has not run on this tree.

---

## 2026-09-13 — Daily streaks and engagement points (client request)

**+111 tests, one new module (`engagement`, the 21st), three endpoints, two new
import-linter contracts.** Outside the twenty-day schedule. Full write-up:
[`streaks.md`](streaks.md).

### What was asked, and the contradiction in it

The client asked for LeetCode-style streaks: −10 points when a streak breaks,
and +10/+15/+20 at 30/90/365 days, all configurable. The request does not say
_which_ points. **Read as points on the candidate score, it breaks invariants
1, 2, 3 and 4′ at once:**

- a −10 takes a fresh 700 below its base, and milestones take 990 past the
  ceiling, so both writes would hit the CHECK constraints;
- "opened the app" is not an input `replay()` can reproduce;
- 700 + 200 + 30 + 60 = 990 has no room for another contributor.

**Built as a separate engagement-points balance**, and kept separate
structurally rather than by convention:

- an import-linter **independence** contract between `engagement` and
  `scoring`;
- a forbidden contract stopping employer, jobs, applications, discovery,
  college and analytics from importing `engagement`;
- `tests/invariants/test_streak_never_moves_the_score.py`, which guards both
  contracts and the task routing table (routing holds task _names_, so an
  import contract alone would not catch a subscription).

Confirming this with the client is **S1** in `streaks.md` §7, along with _what
the points are for_: nothing spends them yet.

### Decisions taken inside it (S2–S8, all cheap to reverse)

- **One deduction per break**, however many days were missed. The **balance is
  floored at 0**, and the ledger stores `requested_points` beside `points` so
  clipping stays visible.
- **Milestones once per streak run**, re-earnable after a break. Nothing past 365.
- **The day is IST, decided by the server.** A check-in carries no date,
  because one that did could keep a streak alive forever. Fixed offset, not
  `ZoneInfo`: IST has no DST, and `ZoneInfo` needs `tzdata` on Windows.
- **A break shows at once, and the deduction lands at the next check-in.**
  `GET` returns BROKEN with streak 0 immediately; no nightly sweep.
- **Candidates only, and not behind the subscription gate.** Behind the
  paywall, a lapsed subscriber would lose points for not paying rather than
  for not opening the app.

### How "configurable" is made true

- **Every number lives in `StreakRules`**, loaded from `config_values` key
  `engagement.streak_rules`: the highest version whose `effective_from` has
  passed. With no row, `DEFAULT_RULES` applies.
- **`check_in` names no number.** `test_without_a_milestone_at_thirty_nothing_is_awarded_at_thirty`
  proves it.
- **Parsing is strict.** An unknown key, a boolean, a negative value or a
  duplicate milestone raises `streak_rules_invalid`. Falling back to defaults
  would make a misspelt row look applied.
- **Every ledger row stores `rules_version`.**

### Guarantees and where they live

| Guarantee                                                  | Mechanism                                                     | Test                                                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Two devices checking in at once count once and deduct once | `SELECT … FOR UPDATE` after `INSERT … ON CONFLICT DO NOTHING` | `test_two_simultaneous_first_opens_count_once`, `test_simultaneous_opens_after_a_break_deduct_once` |
| The ledger cannot be rewritten                             | `REVOKE UPDATE, DELETE ON streak_point_events`                | `test_the_points_ledger_is_append_only` (as the app role)                                           |
| Balance never negative                                     | Domain floor + CHECK on both tables                           | 25-seed property test; `test_the_database_refuses_a_negative_balance`                               |
| A milestone once per run, a break once per day             | Partial unique indexes                                        | — (belt and braces behind the lock)                                                                 |
| Streaks never write a score                                | Independence contract                                         | `test_streak_points_never_write_a_score`                                                            |

### Found while building

- **A test simulating March 2026 cannot use a config row effective from the
  real `now()`.** The row is in the future relative to the injected clock, so
  the "config changes the numbers" test silently ran on the defaults. The
  fixture now defaults `effective_from` to 2000-01-01. Noted in `CLAUDE.md`,
  because the next time-injected test will hit the same thing.
- **Python-side `default=0` does not help a raw SQL insert.** The
  negative-balance test failed on NOT NULL before the CHECK was reached. The
  integer columns now carry server defaults too.
- **Parallel work in the same tree.** Day 9 integrity changes (`integrity/`,
  `discovery/`, `scoring/service.py`, `tasks/routing.py`, `integrity_checks`
  in the baseline) appeared uncommitted during this session. They were left
  untouched. `mypy app` currently reports 3 errors there, and `ruff` reports
  E501 in `discovery/repository.py`. **Both are outside `engagement`, and both
  will fail CI until that work is finished.**

### Schema

The baseline migration gains `user_streaks` and `streak_point_events`. As
always, **rebuild with `reset_local_db.sh`**: 43 tables and 12 RLS policies
with the Day 9 work included.

---

## 2026-09-12 — Day 8: the scoring pipeline, and invariants 1–4′

**958 -> 1046 tests.** The client accepted the calibration (35/35 "about
right"), which took the rubric from provisional to agreed, and the rest of Day
8 followed: Layer 2, the extraction cache, persistence, replay, the display
floor, the candidate route and the trigger.

### Invariants 1, 2, 3 and 4′ are green

| #      | What makes it true                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**  | `replay(score_id)` re-runs Layers 2 and 3 over the **stored** model response and never calls the model. Tested with add-on contributions, not only base scores — a replay that only reproduces base scores breaks the first time someone buys a course. A mismatch **raises**: a replay that quietly disagreed would be used to answer a dispute and would answer it wrongly. |
| **2**  | CHECK constraints hold 700–990 and `raw = base + addon`. `display_value` applies the floor at the serialization boundary **and nowhere else**, so what is stored is what was computed. Asserted across all 291 values in range.                                                                                                                                               |
| **3**  | `repository.insert_score` is the only write path; there is deliberately no update and no delete function, and the app role holds neither grant.                                                                                                                                                                                                                               |
| **4′** | Exercised end to end through the real write path: a caller asking for 500 + 500 add-on points gets 90, and the decomposition still sums.                                                                                                                                                                                                                                      |

### The design decision that carries the most weight

**The model's output is an input to scoring, captured once and stored — not a
step in the computation.** Everything else follows from that. Replay is
bit-identical in perpetuity because it re-reads a stored JSON blob rather than
re-asking a model that may have been retired, upgraded or simply moved on.

The cache key is `sha256(normalised_text + model_id + prompt_version +
schema_version)` — **not the resume id and not the user id**. So the model is
called once per distinct CV ever; two candidates with identical text get
identical extractions because it is literally the same row; and re-scoring
after a course purchase is Layer 3 only, costing nothing and unable to drift.

### Decisions taken inside that work

- **There is deliberately no heuristic fallback extractor.** With no model
  wired, `UnconfiguredResumeExtractor` raises and the score stays **PENDING**.
  A keyword-matching stand-in would produce a plausible wrong number, which
  `scoring-approach.md` §11 forbids: unfixable once the candidate has seen it,
  and a dispute we cannot win. A test asserts an unconfigured build yields
  pending rather than 700.
- **Experience is summed from the roles, not read from the model's own
  total.** The roles are checkable and the total is not; a model that
  miscounts its own arithmetic must not move a score by 55 points.
- **An unrecognised job title resolves to `unknown` and scores zero.**
  Guessing is how a scoring system starts rewarding inflated titles. Longest
  match wins, so "Senior Vice President" is an executive, not a senior.
- **Layer 2 is total, never raising.** It runs against extractions stored
  years earlier under a schema that has since moved on, and a replay that
  throws cannot answer a dispute — which is the one thing it exists to do. A
  malformed field degrades that dimension to zero.
- **Skill evidence is the mean, rounded down**, over _distinct_ skills. A CV
  with one well-evidenced skill and nine bare keywords is mostly a keyword
  list; rounding up would pay for the keywords.
- **STRONG runs to 990, not 900.** 900 is the resume-only ceiling. Stopping
  the top band there would leave every candidate who bought an add-on in no
  band at all — and the band is what an employer sees (R4).
- **`ALGORITHM_VERSION` is composed** from the taxonomy and rubric versions
  rather than being a number somebody has to remember to bump.
- **`prompt_hash` is stored beside `prompt_version`.** The version is a label
  a human maintains and can forget; the hash is computed and cannot be, so a
  replay comparing both can tell a deliberate change from a careless one.

### The Day 8 trap, closed at the place it would actually be sprung

Day 7 left a tripwire: scoring must consume `resume.version_confirmed`, never
`resume.version_created`. That test scanned `app/modules/scoring/` for the
wrong event name — which would not have caught anything, because **the
subscription does not live in that module**. It lives in the task wiring.

So `app/tasks/routing.py` now holds one table mapping event to task, and the
invariant test asserts against the table directly: the confirmed event routes
to scoring, the created event does not, and the routed task name is one a
worker actually registers. That last one was verified by renaming the task and
watching it fail — a routing table pointing at a name nobody registers is
wiring that reads as working and does nothing, and the symptom would have been
scores that never appear rather than an error anyone sees.

### Found while building

- **My own new import-linter contract was wrong.** `resume-internals-are-
private` (added yesterday) forbade the _indirect_ chain
  `scoring.service -> resume.service -> resume.repository`, which is the exact
  path the contract exists to funnel traffic into. Same failure the `layers`
  contract hit on Day 3, with the same fix (`allow_indirect_imports`). Re-
  verified that a **direct** import still breaks it.
- **The extraction cache made tests order-dependent, correctly.** Several
  tests shared one CV body, so the second to run saw zero model calls and
  failed an assertion about caching. That is the cache doing exactly what it
  promises — one call per distinct CV **ever**, across users and across time,
  with rows outliving the test that wrote them. Fixed by giving each test its
  own document, not by weakening the cache.
- **The invariant-5 checker caught my own test.** A test asserting the
  extraction schema has no date-of-birth field had to _name_ the field to do
  so, which trips `check_no_age_fields.py`. The script exempts exactly one
  file — invariant 5's own test — and diluting that for convenience would
  weaken a legal-requirement guard. Rewritten to assert on the prompt text
  instead; repo-wide field absence was already guaranteed by the existing
  test.

### Owed before Day 8 can be called done

- **The Layer 1 model client.** The seam is real, exercised and tested; the
  client lands when credentials do. Nothing else moves when it does — the
  cache, Layers 2 and 3, persistence and replay all sit behind
  `get_resume_extractor` and none of them knows which extractor produced a
  result.
- **The shareable card** (band by default, exact number on explicit opt-in,
  opaque revocable token). Not started.
- **The outbox -> broker hop** remains the pre-existing Day 19 TODO. The
  subscription table is declared and tested; `_publish` still logs rather than
  enqueuing.

---

## 2026-09-12 (later still) — C12 closed, and the college price list rebuilt

The client answered the one open question that moved a revenue number rather
than a date: **"No - Student does not pay if the college has paid for it."**

### What was wrong, and why nothing caught it

C12 had never been put to the client. Both price lists were built on the
unexamined assumption that a seat and a subscription were separate purchases —
a college deal earning its seat fee _on top of_ whatever those students paid
directly. On that reading, ₹12–17 per seat per month was a placement-cell tool
sold alongside real candidate revenue, and it looked entirely reasonable.

The answer is the opposite. The seat fee is the **entire** lifetime revenue
from that student, which put the old ladder at **13–18% of what the same
student was worth unsigned**. A thousand-seat annual deal would have displaced
roughly ₹10.2 lakh of candidate revenue to book ₹1.4 lakh — every college
signed would have made the business smaller.

**Nothing failed, and that is the part worth keeping.** Every price check in
the suite was structural: totals ascending with seat count, longer periods
never costing more per month, tax flags correct per audience. All of them
passed. A number can satisfy every structural invariant while being an order of
magnitude wrong about _what it is selling_, and the figure that would have
shown it — revenue per seat — was not computed anywhere in the codebase.

### What replaced it

A seat is now priced as what it is: a **bulk-rate candidate subscription**,
discounted for volume rather than invented independently. The discount is real
— one invoice, upfront, students at zero acquisition cost, onboarding carried
by the college — but it is a discount on a known number.

| Plan                    | Old       | New           | Per seat, ex-tax | Yield vs direct |
| ----------------------- | --------- | ------------- | ---------------- | --------------- |
| `COLLEGE_SEMESTER_250`  | ₹24,999   | **₹69,999**   | ₹279.99          | 17% → **47.3%** |
| `COLLEGE_SEMESTER_1000` | ₹79,999   | **₹2,19,999** | ₹219.99          | 13% → **37.1%** |
| `COLLEGE_ANNUAL_250`    | ₹44,999   | **₹1,19,999** | ₹479.99          | 18% → **47.2%** |
| `COLLEGE_ANNUAL_1000`   | ₹1,39,999 | **₹3,79,999** | ₹379.99          | 14% → **37.4%** |

~2.7x across the board. That is not a price rise; it is the first list being
wrong about what it was selling.

- **`PLACEHOLDER_PRICING` is still `True`.** These still need sign-off. They
  are now wrong in a direction that costs a deal rather than the business.
- **Ex-tax on both sides.** Candidate prices are inclusive, business prices
  exclusive, so the raw numbers are not comparable — comparing them directly
  flatters a seat by 18%. `GST_RATE` is now a constant in the catalogue rather
  than something applied only at the invoice, because that comparison became a
  revenue decision rather than a presentational one.
- **`MIN_SEAT_SHARE_OF_DIRECT = 0.35`** with
  `test_a_seat_never_undercuts_direct_candidate_revenue`, so this cannot drift
  back by increments. Verified against all four old prices: every one is
  caught. A companion test asserts every college period has a candidate plan of
  the same duration to price against — without it the floor silently skips.

### The engineering consequence, recorded before Day 15 builds it

A seated student pays us nothing and must still get in, so
**`require_active_subscription` is a check with two limbs**: a personal
subscription **OR** an active college seat. It is still a stub, which is why
this answer arriving now rather than on Day 15 is worth something.

`college_seats` is therefore an **entitlement row, not an allowance counter**.
Withdrawing a seat is an access change, not an administrative one, and
`seats_used` being off by one is either a student locked out of something
bought for them or a student we carry free. Both `deps.py` and
`college/models.py` now say so at the point someone will read them.

It also raises the stakes on an older open question — what happens at the 501st
student on a 500-seat plan. Over-allocating no longer over-serves a seat; it
gives away a full subscription.

### Three things the answer opens, none blocking

Consequences, not restatements. All three need answering before the first
college contract, and none of them stops the build:

1. **A student who already paid, then joins a roster.** Refund, credit, or
   their subscription simply runs alongside? We are building the third — no
   money moves without a human — but someone who paid ₹1,199 in June and is
   seated free in July will ask.
2. **Non-renewal.** Students lose access in batches of 250 or 1000, on a date
   known in advance. That wants a deliberate grace period, not a hard cutoff
   discovered live.
3. **Do add-ons ride along?** Our assumption: a seat covers the **subscription
   only**; the course (+30) and interview sessions (+60) stay the student's own
   purchase. Otherwise a 1000-seat deal silently includes ~₹8.5 lakh of add-on
   inventory. Flagged rather than assumed.

Full detail: `answers-log.md` Round 8.

---

## 2026-09-12 (later) — Day 7: versions, review, the confirm gate

**905 -> 954 tests.** Four endpoints, one new import-linter contract, and the
half of SRS 1.4.4 that had to be built before Day 8 could be trusted.

### The confirm gate is enforced three times, on purpose

SRS 1.4.4 says an unconfirmed version can never reach scoring. Scoring is Day
8, so a gate written as a service function and nothing else would be a
convention waiting to be forgotten by the first caller who did not know it
existed. So it is enforced at three levels, and each catches a different
mistake:

1. **A SQL predicate.** `latest_confirmed_version` filters
   `confirmed_at IS NOT NULL` in the query, so the unconfirmed row is never
   loaded at all. A Python check after the fetch can be skipped by the next
   caller; a row that was never selected cannot.
2. **A new import-linter contract**, `resume-internals-are-private`. This was
   a real gap: `module-privacy` only protected `identity`, so any module could
   have imported `resume.repository` and reached `list_versions`, which
   returns unconfirmed rows quite correctly for the review screen. Verified by
   adding a deliberate import to `scoring/service.py` and confirming it breaks.
3. **A build tripwire for the Day 8 mistake.**
   `test_scoring_is_not_wired_to_the_version_created_event`.

### The third one is the one worth reading

`resume.version_created` is the obvious event to recalculate a score from — it
fires whenever a resume changes, which sounds exactly right. It also fires on
every **unconfirmed** parse and every **unconfirmed** correction, so
subscribing to it bypasses the gate completely **while every other test in the
suite still passes**, because the gate function is intact and simply never
called.

Confirming therefore emits its own event, `resume.version_confirmed`, and that
is the one scoring consumes. The tripwire fails the build if anything under
`app/modules/scoring/` so much as mentions the creation event. Both tripwires
were verified by breaking them deliberately and watching them fire.

### Decisions taken inside that work

- **The chain cannot fork, and the database is what says so.** A unique index
  on `supersedes_id` (partial, `WHERE NOT NULL`, so the many chain heads are
  unaffected) means at most one version supersedes any parent. The service
  also returns a 409, but two concurrent edits would both read "not yet
  superseded" and both write — the service check is for the error message,
  the index is for the guarantee. `IntegrityError` is translated into the same
  409 so a client sees one behaviour rather than a 409 or a 500 depending on
  timing.
- **`confirmed_at` is a latch, not an assignment.** `confirmed_at IS NULL` in
  the WHERE clause of a conditional UPDATE. Confirming twice is a retry that
  returns the _original_ timestamp: when a candidate took responsibility for
  scored content is a fact about them, not about how many times their phone
  lost signal. It is also the one permitted mutation of a version — content
  stays immutable, and there is still no update path for `parsed`.
- **An edit never inherits confirmation.** This is the side door the gate
  exists to close: if a correction carried the confirmation forward, editing
  would be a way to change scored content with nobody reviewing it. A
  correction is unconfirmed and goes back through review.
- **A superseded version is closed to both editing and confirming.** One pure
  predicate, two callers, so they cannot drift. Confirming a replaced version
  would make content the candidate has moved on from scorable, because the
  gate asks whether a version is confirmed, not whether it is current.
- **The last confirmed version stays scorable while a correction is in
  progress.** A candidate who starts an edit and abandons it half way still
  has the resume they approved.
- **`EDIT` is a version source, not a flag.** "Did a human assert this
  content?" is the question integrity review and score provenance both ask,
  and as a source it is one column rather than a walk up `supersedes_id`.
- **Edit provenance keeps the origin flat.** The obvious implementation nests
  the previous extractor, so a candidate who tidies their CV thirty times
  stores thirty levels of JSON and a replay has to recurse to find which
  engine read the document. Instead `origin` holds the machine extraction the
  chain started from, copied forward unchanged, and `edit_generation` counts
  the corrections — so both questions a replay asks stay one lookup deep. A
  test runs thirty generations.
- **An edit is a whole replacement, not a patch.** The merge rule for a
  partial update — what happens to an employment row the candidate deleted, or
  one the parser invented — is exactly the thing nobody would agree on later.
  `extractor` is rebuilt rather than accepted, so a client cannot post an edit
  claiming its text came from the parser.

### Polling: the 202 now leads somewhere

`resume_files` gained `parse_status` and `parse_error_code`. Before this, the
only observable signal was whether a version existed, which **cannot tell
_waiting_ apart from _never going to work_** — a CV we cannot read left the
client polling an endpoint that would never change and never say why.

- **There is deliberately no RUNNING state**, and a test says so rather than
  leaving it to be added. A worker that claims a file and dies leaves RUNNING
  behind with nothing to sweep it, so the state that exists to reassure the
  candidate becomes the one that strands them. QUEUED means "not finished" and
  redelivery fixes it by itself.
- **BLOCKED and FAILED are different advice.** A file the scanner holds may be
  perfectly readable; telling the candidate to re-upload it sends them round a
  loop that ends the same way.
- **A missing object is a parse failure, not a scan one.** It used to be
  recorded on `scan_status`, which read later as "the scanner failed" — two
  different facts in one column, and the wrong one.
- A CHECK constraint holds `parse_status = FAILED` and `parse_error_code IS
NOT NULL` in step, so a FAILED that says nothing and a DONE still carrying
  the last attempt's error are both impossible.
- Completing an upload is idempotent, so it now reports the row's real parse
  state rather than a hardcoded QUEUED — a client retrying after the worker
  ran was being told to poll for work already finished.

### Found while building

- **A test that fed in an unreadable PDF was calling AWS.** Correct parser
  behaviour — an unreadable PDF is exactly what the OCR fallback is for — but
  it made the test depend on credentials, the network and Textract's account
  state, and it would bill per page if it ever succeeded. It "passed" only
  because this account still returns `SubscriptionRequiredException`. Pinned
  to the local parser with a fixture at the `get_resume_parser` seam. **Worth
  remembering for Day 8:** anything that feeds a deliberately bad document
  into the parse chain reaches for Textract unless it is pinned.
- **Every source still requires confirmation, including MANUAL.** The argument
  for exempting it is real — the candidate typed it themselves, so there is
  nothing extracted to review. It is not exempted anyway: one gate with no
  exceptions is testable, and the confirm step is also the moment the
  candidate accepts that a number will be attached to this.

---

## 2026-09-12 — Dishonest-CV rules, and the Round 7.10 content

Two client instructions, both of the form _"use your best knowledge"_:
Round 7.6 (integrity rules) and Round 7.10 (course, prices, question banks,
translations, SMS copy, design, form fields). **905 tests, up from 738.**

### Integrity — the rules that decide who gets hidden from search

`integrity/domain.py`, 40 tests. Eight rules, and the design is the _severity_
rather than the detection: HIGH suppresses a candidate from employer search
**before a human has looked**, so it is reserved for the two things that cannot
be an accident or a bad parse — instructions aimed at an automated reader, and
text deliberately hidden from a human one. Everything else is MEDIUM or LOW and
reaches a reviewer with the candidate still visible. A test pins that:
`test_only_the_two_deliberate_rules_can_ever_reach_high`.

**The prompt-injection patterns match imperatives, never nouns.** An AI
engineer's CV legitimately says "system prompt" and "prompt injection"; matching
those would suppress the best-qualified applicants for exactly the roles this
marketplace sells. `AI_ENGINEER_CV` in the tests is six real sentences that must
never fire.

Roughly half the tests assert a rule stays _quiet_ — notice-period overlaps, a
mistyped year, a forgotten early job, an employment gap. Deliberately no rule
for gaps, for work predating a qualification (age reasoning, invariant 5), or
for cross-candidate duplicates (dropped by the client, R6).

New contract in `.importlinter`: **integrity must not import scoring** (SRS
1.4.5). Signals never move a number.

### Content — all of it placeholder, all of it flagged as such

| Produced                                                                       | Where                                         | Marker                                           |
| ------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------ |
| Price list — 4 candidate periods, 3 employer, 4 college seat tiers, 2 one-offs | `subscriptions/catalogue.py`                  | `PLACEHOLDER_PRICING = True`                     |
| Course syllabus — 6 modules, 18 lessons, ~2h20                                 | `courses/catalogue.py`                        | `HAS_MEDIA = False`, every `asset_key` is `None` |
| Questionnaire — 12 questions, 4 sections                                       | `questionnaire/bank.py`                       | `BANK_VERSION`                                   |
| Interview — 3 sets × 6 questions, 5-dimension rubric                           | `interview/bank.py`                           | `BANK_VERSION`                                   |
| Messages — 21 templates, 17 of them SMS                                        | `notifications/templates.py`                  | every `dlt_template_id` is `None`                |
| Translations — 8 locales × 32 keys                                             | `app/core/i18n/`                              | native review still owed                         |
| KYB and college forms — 27 and 20 fields                                       | `kyb/forms.py`, `college/forms.py`            | `FORM_VERSION`                                   |
| Design system + tokens                                                         | `docs/design-system.md`, `design-tokens.json` | no logo, C7 stays open                           |

Each marker is asserted by a test, so "this is still ours, not the client's"
survives a demo rather than living in a comment nobody reads.

### Decisions taken inside that work, worth knowing

- **The score is never drawn as a red-to-green gauge** (`design-system.md` §1).
  That picture is the visual language of an Indian bureau score, and it would
  undo in one screen what `check_vocabulary.py` protects in words. Recorded as
  data in `design-tokens.json → score.forbiddenForms` so a front-end can lint it.
- **Noto Sans per script.** Eight locales span six writing systems; a
  Latin-only typeface renders tofu on a user's first screen in their own
  language.
- **SMS is budgeted against 70 characters, not 160.** One non-GSM character
  switches the whole message to UCS-2 — which every Indian-language translation
  is. A test holds the English source under 130.
- **Interview feedback carries no points.** A completed session is +20 whether
  it went well or badly. Grading it would add a second unexplained hidden
  judgment underneath the first one.
- **The course syllabus never names a weight, band or cap** — tested. A course
  that taught the rubric would inflate every score without improving anyone.
- **The rubric never assesses accent, fluency, pace or pitch** — tested. In this
  market those measure schooling and region.
- **Consumer prices tax-inclusive, business prices exclusive.** Backwards, that
  is an 18% error found at the first GST filing.

### Found while building

- **E5 — hidden text is not extracted yet.** The rule is written and inert:
  `ResumeClaims.hidden_text` defaults to empty, so it never fires on a field
  nothing fills. Populating it needs a pypdf visitor reading font colour and
  size. Until then the most-documented CV gaming technique is undetected.
- **An open commercial question nobody has asked**: when a college buys seats,
  does the student still pay their own subscription? Both are priced as if the
  answer is yes, and if it is no the college price is far too low. See
  `blockers.md` C12.

---

## 2026-09-11 (later) — Day 5, Week 1 gate

### Built

- `tests/unit/test_permission_matrix.py` — role x guard matrix over all **10**
  roles (SRS 1.2; note the plan's prose says nine). Calls the dependency
  callables directly with a constructed `TenantContext`, so 10x10 coverage costs
  no database round trips. Also asserts `require_role` rejects an unknown role at
  _import_ time, so a typo fails the build rather than silently admitting nobody.
- `tests/invariants/test_route_authorisation.py` — drives every documented route
  with no `Authorization` header and asserts 401/403 unless explicitly
  allowlisted, with the reason recorded beside each exemption.

121 -> 160 tests.

### Two judgement calls worth knowing

**The route guard asks the app, it does not read its dependency tree.** The
structural version needs FastAPI internals (`_IncludedRouter`,
`_EffectiveRouteContext`) that changed in this version and will change again —
and it only proves a guard is _declared_. Driving the route proves the request is
actually refused. Verified by adding a deliberately unguarded route and
confirming the test names it.

**Known limit, stated rather than hidden:** routes with
`include_in_schema=False` are invisible to it. Today that is only `/`, asserted
separately.

### Day 5 is partial, not done

The gate has four parts. Permission matrix, no-anonymous-access and the
audit/revocation tests are green. **Cross-tenant is proven at the database layer
only** (`test_rls_and_grants.py`), because the plan's "every tenant-scoped
endpoint" cannot be tested against five endpoints — the rest are Week 2. The
harness is in place; the HTTP-layer suite lands with the endpoints.

---

## 2026-09-11 — Day 3/4 auth chain, and AWS

### Built

The identity spine (`PR #2`, `#3`, `#4`):

- `app/core/auth/` — pluggable `IdentityProvider`. `cognito.py` verifies RS256
  against pool JWKS **with the algorithm pinned**; `local.py` is a dev-only
  provider behind `AUTH_ALLOW_LOCAL_TOKENS`.
- `membership.py` — role and tenant from our `memberships` table, cached 60s in
  Redis. Never from token claims.
- `core/cache.py`, `core/ratelimit.py` — Redis lifecycle, fixed-window limiter.
- identity module router/service/repository/schemas; `test_auth_chain.py` (18 tests).

### AWS — applied and verified

Account `592033927084`, `ap-south-1`. 38 resources via `infra/terraform`.

| Resource               | ID                                                                            |
| ---------------------- | ----------------------------------------------------------------------------- |
| Cognito candidate pool | `ap-south-1_afBHHXfyH`                                                        |
| Cognito business pool  | `ap-south-1_w1u6W6fTP` (MFA required, admin-create only)                      |
| S3                     | 6 buckets, `bharatpath-<name>-dev-592033927084`, private + AES256 + versioned |
| SQS                    | `bharatpath-tasks-dev` + DLQ                                                  |
| IAM                    | `bharatpath-app-dev`, least-privilege                                         |

Verified rather than assumed: the **production** `cognito.py` path fetched live
JWKS from both pools and correctly rejected an `alg=none` forgery. App IAM
credentials were tested in both directions — S3/SQS succeed, bucket creation and
IAM listing are denied.

Deliberately **not** provisioned: RDS, ElastiCache, VPC/NAT, ECS. Those bill at
idle and are Day 20 concerns. Postgres and Redis stay in docker/CI.

### Four bugs CI caught that local checks had hidden

Worth reading before trusting a green local run:

1. **`pool: str` + hand-rolled validator** when `Pool` Literal existed, forcing a
   **malformed** `type: ignore`. mypy had never been run.
2. **`Routers never touch repositories`** forbade `router → service → repository`
   — the exact layering it exists to enforce. It could only pass on a module whose
   service does no persistence. Fixed with `allow_indirect_imports`, then verified
   it _still_ breaks on a direct import.
3. **CI died in the migrations step**: the new `Settings` validator demands an auth
   mechanism, and CI set none. Invisible locally because `backend/.env` sets it and
   CI has no `.env`.
4. **`ModuleNotFoundError: No module named 'tests'`** — CI runs `pytest`; running
   `python -m pytest` puts cwd on `sys.path` and hid it. Fixed by making `tests` a
   real package.

**Lesson worth keeping: run the CI command, not your habitual one.**

---

## Earlier

- **Day 2** (2026-08-30) — baseline schema, RLS, append-only audit grants,
  idempotency, outbox, OpenAPI stub publish. 40 tables, 12 RLS policies.
- **Day 1** (2026-08-30) — scaffold, CI, 20 module skeletons, invariants 5 and 6.

## 2026-12-03 — external jobs pilot

Added a public listing catalogue for Greenhouse and Workday, admin source setup and moderation, and company career-site listings on student web, mobile and the public jobs page. Description links confirm before opening a website. The dedicated external Apply action opens the employer's site directly. See [External jobs](external-jobs.md) for source setup and the ingestion worker.

The External jobs admin page now reports outbound Apply clicks by day, portal surface, and listing, with selectable date ranges. Existing clicks are retained as unattributed.

Company career-site jobs now share the main jobs list on student web, mobile and the public jobs page. Imported cards show a company-site badge. The candidate feed keeps the existing marketplace ranking and tracks each source independently during pagination.

Configured the local UAT copy to refresh approved external job boards every day at 02:30 IST. The local Beat instance schedules ingestion only, using the existing dedicated ingestion queue.

## 2026-12-18 — Enhancements branch to UAT

Branch `rishabh/enhancements`, into `uat`, then the UAT host.

- **"Reset job personalization" removed** from the web and mobile job lists. The
  API still accepts the `reset` event.
- **Mobile:** long chips on the job page wrap inside their card, and a two-button
  popup stacks its buttons when a label is too long for half its width.

## 2026-12-18 — Sample employers and jobs added to the UAT database

UAT data only; no code changed.

- **Five made-up employers, 30 published jobs** (6 each): Nimbus Codeworks
  (software), Saffron Ledger (accounting and HR), GreenLeaf Health (healthcare),
  Vayu Engineering (manufacturing), Marigold Retail (retail and online). Loaded
  through the app's services; KYB marked approved with no documents; an
  EMPLOYER_ANNUAL subscription row inserted with no payment.
- Their `hiring@….example.invalid` accounts **cannot sign in**, so nobody can
  work their applications until a real address is attached.
