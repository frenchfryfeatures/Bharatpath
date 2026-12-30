# 21 — AI Interviews for employers

**For the web, mobile and console teams.** Added 2026-12-24. Module:
`backend/app/modules/ai_interviews/`. Design:
[`superpowers/specs/2026-12-24-employer-ai-interview-design.md`](../superpowers/specs/2026-12-24-employer-ai-interview-design.md).

An employer pays for a package of interview seats on one job, invites the
applicants they have passed, and watches or listens to six recorded answers.
It is not the student's own mock interview ([09](09-questionnaire-and-interview-apis.md)):
**nothing here is a score, and nothing says whom to hire.** The employer watches
and decides. Since 2026-12-30 they can also read AI feedback on the answers, in
words (§2b).

**Off until switched on.** Config row `ai_interviews.sale`, `{"enabled": true}`.
Off means nothing can be bought or added to. Packages already bought carry on.

---

## 1. The rules

| | |
|---|---|
| Questions | 6. The employer's Priority ones are always asked; the AI writes the rest from the job, its duties, the CV and the employer's other ideas, and never repeats one |
| Answer | up to **2 minutes** (3 until 2026-12-25), 30 seconds to read first, one recording each. Read `answer_seconds`; never type the number in |
| Package | 25 seats. ₹2,499 audio, ₹3,999 video. Placeholders (`price_is_placeholder`), and tax is not in them (`tax_inclusive: false`) |
| Kind | Audio or video, for each package. **A job can hold both** (since 2026-12-26), counted apart: an audio seat never pays for a video interview, nor the other way. A student may always answer a video one in audio, and it stays a video seat |
| Invitation | Open for 7 days. It reserves a seat; unopened, declined or cancelled, it gives the seat back |
| Once started | 24 hours to finish. The seat is used, and so it stays |
| Recordings and feedback | Deleted together, 30 days after the decision or the job closing, and never later than 180 days |

**States:** `INVITED → STARTED → SUBMITTED`, or from `INVITED` to `DECLINED`,
`CANCELLED` or `EXPIRED`. The database holds the same machine
(`guard_ai_interview_write`).

---

## 2. The employer

Owner or recruiter with an active subscription. A viewer can read everything
except recordings and feedback.

| Call | What it does |
|---|---|
| `GET /employer/ai-interviews/offers` | What can be bought, for the job form before the job is saved. Empty while it is not on sale |
| `GET /employer/ai-interviews/jobs/{job_id}` | The whole *AI Interview* panel: offers, seats, questions, `can_buy` and `cannot_buy_reason` (`JOB_CLOSED`, `APPLIES_ELSEWHERE`, `NOT_VERIFIED`) |
| `POST /employer/ai-interviews/jobs/{job_id}/checkout` | Body `{"kind": "VIDEO"}`. Opens a payment and grants nothing: poll `GET /billing/payments/{id}`. Buying again adds seats of that kind |
| `PUT /employer/ai-interviews/jobs/{job_id}/questions` | The whole list, in the order asked. `409 ai_interview_not_bought` until the payment is confirmed |
| `GET /employer/ai-interviews/applications/{application_id}` | This applicant's interview, `can_invite` and `cannot_invite_reason` |
| `POST /employer/ai-interviews/applications/{application_id}/invitation` | Body `{"kind": "AUDIO"}`, **required**: whose seat it uses. Reserves it and moves the application to INTERVIEW |
| `DELETE /employer/ai-interviews/applications/{application_id}/invitation` | Takes back an invitation that has not been opened |
| `GET /employer/ai-interviews/applications/{application_id}/recordings` | Links that play for ten minutes. **Every call is an audit row**, so call it on a press and never on a page load |
| `GET /employer/ai-interviews/applications/{application_id}/feedback` | The AI feedback. **An audit row each time it is `READY`**, so again on a press only |

Show `offers[].terms` before payment: they are what the employer agreed to and
are kept with the purchase.

**Seats:** `total`, `used` (started or submitted), `reserved` (invited, not
opened), `remaining`. They are counted from the interviews and never stored.
`seats_by_kind` has one entry for each kind that was bought; `seats` is both
together, and null before the first. **Decide from `seats_by_kind`**: `can_invite`
stays true while either kind has a seat, and `NO_SEATS` means neither has.
The questions and the language are the job's, shared by both kinds.

A question about age, gender, marriage, pregnancy or family is refused by its words
(`422 ai_interview_questions_invalid`, `params.problems`).

### 2b. AI feedback on the answers

Written by a task after the interview is submitted, usually within a few
minutes, by the same model and rubric as a student's practice feedback, for a
hiring team. An interview whose 24 hours ran out is submitted too, so it is
written for the answers that were given. The employer hears once it is ready
(`IN_APP_AI_INTERVIEW_FEEDBACK`, and an email that carries none of it).

`feedback_status` on the applicant's interview says where it is without opening
anything. Null until the interview is finished, and once it is deleted.

| Status | Say |
|---|---|
| `READY` | Offer to read it |
| `PENDING` | It is being written: ask for this route again every half minute, never the feedback itself. A model that is away is tried again for most of a day |
| `FAILED` | It could not be. `failure_reason` on the feedback itself: `no_speech`, `not_usable`, `unavailable`, `application_ended` |
| `NOT_AGREED` | The applicant started under words that did not mention it, so there never will be any |
| `OFF` | Nothing: no speech model or no writer is configured (`INTERVIEW_TRANSCRIPTION_PROVIDER`, `INTERVIEW_EVALUATION_PROVIDER`) |

When `READY`: `summary`, `areas` (five, each with a `level`), `strengths`,
`to_explore`, and `answers` with a comment, what was strong, what was missing,
what it shows for this job, a question to ask next, the story's parts where they
told one, and what was heard. `questions` are by `index`. An answer nobody could
hear has a null `comment`.

- **Say beside it that AI can be wrong and the answers should be played first.**
- **`level` is how much the answers showed, never a mark.** Do not turn it into a
  number, a percentage, a ranking or a filter, and do not list applicants by it.
- It never mentions how somebody spoke, or their private life, and never says
  whom to hire. The server refuses such notes, asks for others, and the third
  time leaves the refused sentences out (`ai_interviews/feedback.py`).
- The student is told it is written and that it goes to the employer. They are
  not shown it, and nor are colleges or our staff.

---

## 3. The student

`CANDIDATE`, and **no subscription needed**: the employer has paid.

| Call | What it does |
|---|---|
| `GET /candidate/ai-interviews` | My invitations, newest first |
| `GET /candidate/ai-interviews/{interview_id}` | One of them: what is agreed to, the questions so far, and `resume_at` |
| `POST /candidate/ai-interviews/{interview_id}/decline` | The application stays where it is; the employer is told |
| `POST /candidate/ai-interviews/{interview_id}/start` | `{"kind": "VIDEO", "consent_version": "…"}`. Test the camera and microphone **before** this: it starts the 24 hours |
| `POST /candidate/ai-interviews/{interview_id}/next-question` | Safe to repeat. `429 rate_limited` after 60 in an hour, practice interviews included. `503 interview_question_unavailable`: nothing is lost, try again |
| `GET /candidate/ai-interviews/{interview_id}/questions/{question_index}/audio` | The question read aloud. `503`: show the words and carry on |
| `POST /candidate/ai-interviews/{interview_id}/questions/{question_index}/begin` | Recording starts |
| `POST /candidate/ai-interviews/{interview_id}/questions/{question_index}/recorded` | Recording is done; the next question can be asked while it uploads |
| `POST /candidate/ai-interviews/{interview_id}/questions/{question_index}/upload` | Where to PUT the recording. `429 rate_limited` after 120 upload links of any kind in an hour |
| `PUT /candidate/ai-interviews/{interview_id}/questions/{question_index}` | It has been sent: keep it. **Final.** The sixth submits the interview |

**Losing the internet:** keep the recording on the device and carry on.
`resume_at` is the first question not safely stored; everything before it is
done. A page closed in the middle of an answer starts that question again, and
the employer sees `restarted: true`.

**Say "recorded" and never "photos".** The video is a real recording, so the
student agrees to different words from the mock interview's (`consents`).

---

## 4. Errors

| Code | When |
|---|---|
| `404 ai_interview_not_offered` | Not on sale |
| `409 ai_interview_not_for_this_job` | `params.reason`, as `cannot_buy_reason` |
| `409 ai_interview_not_bought` | The job has no seats of this kind (`params.kind`), or none at all |
| `409 ai_interview_not_passed` | Only an applicant at SHORTLISTED or INTERVIEW can be invited |
| `409 ai_interview_no_seats` | All seats of this kind used or reserved (`params.kind`) |
| `409 ai_interview_already_invited` | |
| `409 ai_interview_applicant_unavailable` | Held by a review, withdrawn, or erased |
| `409 ai_interview_not_open` | Declined, cancelled, run out or finished (`params.state`) |
| `409 ai_interview_consent_changed` | Show the new words and ask again |
| `409 ai_interview_recordings_unavailable` | `params.reason`: `NOT_SUBMITTED`, `DELETED`, `APPLICANT_UNAVAILABLE` |
| `409 ai_interview_feedback_unavailable` | `params.reason`, as for the recordings |
| `422 ai_interview_too_many_priority` | More than six |
| `422` with `answer_too_large`, `answer_too_small`, `answer_not_video`, `answer_not_audio`, `answer_duration_out_of_range` | Record the answer again |

---

## 5. Around it

- **On the job board**, `ai_interview` is `AUDIO`, `VIDEO` or null, public list
  included. Draw the "AI Interview" label from it. A job with both kinds says
  `VIDEO`, so say "on camera or in your own voice" for that one.
- **Staff:** `GET /admin/candidates/{user_id}/ai-interviews`
  (`candidates.view`) lists them, and
  `GET /admin/candidates/{user_id}/ai-interviews/{interview_id}/recordings`
  (`ai_interviews.watch`, Super Admin only as shipped) plays one, with an audit
  row. Counts and money are in `GET /admin/analytics/addons`
  (`employer_interviews`, [13](13-admin-console-and-disputes-apis.md)).
- **Messages** go out for an invitation, a reminder a day before it runs out, a
  cancellation, an expiry, a decline, a submission and feedback that is ready.
- **`ai_interviews.sweep`** runs hourly whatever the sale switch says. It ends
  what ran out and **deletes recordings on their day**, which students were
  promised. It also asks again for feedback that never came. It needs the worker
  and beat.
- **Sound only:** a video answer also keeps an audio copy, made by `ffmpeg` on
  the server (in the Docker image; on a development computer without it those
  tests are skipped).
