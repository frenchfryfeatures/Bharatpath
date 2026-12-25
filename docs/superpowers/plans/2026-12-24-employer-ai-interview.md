# AI Interview for employers: implementation plan

**Goal:** an employer buys an AI Interview package for a job, invites the applicants they passed,
and plays back the six recorded answers.

**Architecture:** a new module, `app/modules/ai_interviews`, that owns the package, the invitation,
the interview and its recordings. It borrows the mock interview's question writer, speech, answer
checks and transcription, and never touches a mock interview's rows or bucket. The database holds
the rules that money and privacy depend on.

**Tech stack:** FastAPI, SQLAlchemy, Postgres RLS and triggers, Celery, S3; Next.js; Expo.

**Spec:** `docs/superpowers/specs/2026-12-24-employer-ai-interview-design.md`, approved by the user
on 2026-12-24 with the suggested answers in section 11.

**How it is run:** inline, tests first, nothing committed until the user asks.

## Global constraints

- Six questions, 3 minutes each (2 since 2026-12-25), no retakes, 30 seconds to read (`READ_SECONDS`).
- 25 seats a package; prices are ours and flagged by `PLACEHOLDER_PRICING`; tax on top.
- An invitation lasts 7 days. A started interview can be finished for 24 hours.
- Recordings go 30 days after the decision or the job closing, 180 days at most, and at once when
  the student withdraws or deletes their account.
- Nothing here reaches `scoring`, `integrity` or a college. No AI score, summary or transcript is
  shown to an employer.
- Invariant 5: no age field. "I am 18 or older" is a line of the video consent.
- Off by config `ai_interviews.sale` (`{"enabled": bool}`, seeded off). Off stops selling and hides
  the label. **What was already sold keeps working.**
- Students are told they are recorded, who will watch, and when it is deleted.
- Migration `0050_ai_interviews`, after 0049. `uat` has its own 0048, so 0048 to 0050 are
  renumbered together when this branch merges.

## Decisions made while planning

| Point | Decision | Why |
|---|---|---|
| Finding the tenant when a payment settles | `ai_interview_checkouts` is exempt from row security, with a written reason | Settling a payment binds no tenant; the checkout is what names it |
| Audio or video, and language | One `ai_interview_setups` row per job | Fixed per job, however many packages |
| Ending invitations | A trigger on `applications` and one on `jobs` | Withdrawing, rejecting, expiring and closing are four different writers |
| Deletion date | `recordings_delete_after` on the interview, brought forward by those triggers | One column the clean-up task reads |
| Moving on while an answer uploads | The next question needs the last answer *recorded*, not stored | A video answer can take a minute to upload |
| Submitting | Automatic when the sixth answer is stored | Nobody loses an interview by closing the page before a last button |
| Who in the organisation can play | Owner and recruiter, not a viewer | A viewer cannot open a CV or contact details either |
| Reading an invitation's job and company | One `SECURITY DEFINER` function for the bound candidate | A candidate cannot read employers or packages |

## Tasks

1. **Money and seats (server).** `domain.py`, `models.py`, migration, `repository.py`, `service.py`
   (packages, checkout terms, purchase, questions, seats). `billing` learns
   `AI_INTERVIEW_PACKAGE`. Tests: no package without a verified payment; no question before one;
   seats never oversold with two invitations at once; another organisation gets 404; sale switch.
2. **Invitations and the interview (server).** Invite, cancel, decline, start with consent, next
   question, record, upload, store, finish by itself, expire, resume. Tests: only passed
   applicants; an expired invitation frees its seat; a stored answer is never asked again; six
   questions with Priority in order and none twice; the writer sees the job and no contact.
3. **Watching and deleting (server).** Playback with an audit row, staff playback behind
   `ai_interviews.watch`, clean-up task, erasure and export, messages in the main languages.
   Tests: no other organisation, viewer, college or student can play; withdrawal ends access;
   objects go before rows.
4. **Website, employer.** Buy, seats, questions, invite, recordings.
5. **Website, student.** Label, invitation, consent, test, interview, confirmation.
6. **Phone.** Label, invitation, consent, test, interview, confirmation.
7. **Whole flow** in a real browser with the test payment provider, then full test runs.

## Review focus

- Two recruiters invite the last seat at the same moment: one gets `ai_interview_no_seats`.
- The bank's "paid" message arrives twice, or after the owner opened a second checkout: one package.
- The student loses the page mid-answer: same question, fresh 3 minutes, marked *Restarted*.
- The student finishes the last answer and closes the page as it uploads: submitted if it landed,
  otherwise resumable for 24 hours and then submitted with what there is.
- The job closes, or the student withdraws, between the invitation and *Start*: refused, seat free.
