# AI Interview for employers: design

**Status: approved 2026-12-24, with the suggested answers to the ten questions.** Built (`docs/progress.md`).

**Changed since:** answers are up to **2 minutes**, not 3 (the client, 2026-12-25). Read every
"3 minutes" and "18 minutes" below as 2 and 12.

An employer pays for a package on one job. Applicants they pass are invited to a
six-question interview, in audio or video, which the student takes alone. The employer
plays the recordings and decides.

Everything marked **(proposed)** is our suggestion, not the client's words. The ones that
change what gets built are repeated in section 11.

## 1. What exists today

| Needed | Today | Work |
|---|---|---|
| Written screening questions | Built. Employers add them to a job, applicants answer when applying, answers show on the application | None |
| Pass or reject | Built as stages: *Shortlisted* is a pass, *Rejected* is final | New button wording only |
| Roles and responsibilities | Stored on the job as their own field | Read them |
| AI question writing | One question at a time from the CV, profile and earlier answers. Refuses repeats | Add the job and the employer's questions |
| Payments | One path: a payment grants something only after a signed confirmation | Add a new kind of purchase |
| Seats | College seats already use a "no more than were bought" guard in the database | Same pattern |
| Audio answers | Uploaded one by one, up to 3 minutes, so a dropped connection already resumes | Reuse |
| Video | **We do not keep any video.** The mock interview keeps sound, and its camera recording is deleted after review | New: record, upload, store and play |
| Student consent | The mock interview tells students that employers never see it | Needs its own consent and its own storage |

**Two things outside this feature decide when it can go live**

1. **There is no real payment provider yet** (`blockers.md` D3). Only the test one exists, and
   production refuses it. Employers cannot pay for real until one is chosen.
2. **The mock video interview was not on `uat`** when this was written. It lands together with this
   (database updates 0052 to 0055).

## 2. Ways to build it

| Approach | For | Against |
|---|---|---|
| **A. A new module that shares the interview parts (recommended)** | Employer recordings, consent, access and deletion stay separate from students' practice. Mock interviews cannot break | A few new tables |
| B. Add an "employer" kind to mock interviews | Fewer tables | Mock interviews are bought by the student, give feedback and are private from employers. Each of those rules would need an exception, and one missed exception shows practice recordings to an employer |
| C. An outside interview service | Video is ready-made | Students' faces and voices leave our systems, there is a cost per interview, and our questions and stages would have to be connected to it |

Shared with the mock interview: the question writer, repeat check, speech-to-text, recording
checks, full screen, camera and microphone tests, and the glass question card.

## 3. How it works

```
Employer                                  Student
create job (draft)
buy package -> payment confirmed
add Priority questions
add written questions, publish  ------->  sees "AI Interview" on the job
                                <-------  applies, answers written questions
review -> Pass / Reject
invite (reserves a seat)        ------->  message: "You're invited" + last date
                                          consent -> mic/camera test -> 6 questions
play recordings, decide         <-------  "Your interview has been submitted"
```

### Buying
- On a draft or published job, in the job form and on the job page. The screen shows, before
  payment: 6 questions, up to 3 minutes each, number of seats, price with tax, audio or video, and
  "You can add Priority questions after payment". We keep a record of what was shown.
- The organisation must be verified first **(proposed)**. An unverified one cannot publish, so it
  would be paying for something it cannot use.
- Not offered on jobs that send applicants to another website, because those applications never
  reach us.
- Owners and recruiters can buy. The package belongs to that job and does not move or copy.
- More seats can be bought for the same job **(proposed)**. ~~Audio or video is fixed per job.~~
  Since 2026-12-26 a job can hold both, each with its own seats (the user).

### Questions
Six, in this order **(proposed)**:
1. An opening question written by the AI, if there is room.
2. Every Priority question, in the employer's order.
3. The rest by the AI, from the job description, responsibilities, CV, profile and what the student
   has said so far.

- Up to 6 Priority questions. With 6, the AI writes none.
- Questions the employer adds *without* Priority are suggestions the AI may use.
- The server refuses Priority questions until the payment is confirmed. The screen is not the lock.
- Employer questions are refused if they ask about age, gender, marriage, children, religion,
  caste, health or disability. Written questions already refuse age and gender.
- The AI's questions are checked against every Priority question so nothing is asked twice.
- Editing questions affects students who have not started. Someone mid-interview keeps theirs.
- The employer picks the interview language, English by default **(proposed)**, because they have to
  understand the answers.

### Inviting
- Only from *Shortlisted* or *Interview*. Inviting moves the application to *Interview*.
- An invitation reserves a seat and lasts 7 days **(proposed)**, with a reminder a day before.
- Someone the employer found in search, who accepted an invitation to the job, already counts as
  shortlisted, so they can be invited too.
- The student hears by app notification and email. They can decline, which frees the seat.
- An application cannot expire from employer silence while its invitation is open.
- An expired invitation leaves the student passed. The employer can invite again or reject.
- Students pay nothing, and a lapsed student subscription does not block an invited interview
  **(proposed)**.

### The interview
- Own consent page: the recording goes to *this company* for *this job*, who can see it and when it
  is deleted. Video keeps the "I am 18 or older" line.
- Microphone test, and camera test for video.
- 30 seconds to read the question **(proposed)**, then recording starts by itself. *Start now* and
  *I'm done* skip the wait. A 3:00 countdown runs; at zero the answer is saved and the next question
  opens. No retakes **(proposed)**, or the 3-minute limit would mean little.
- No live tips and no camera notes to the employer **(proposed)**. Those are for practice. On phones
  they are also not possible here: the camera package cannot record video and take the pictures the
  tips need at the same time.
- At the end: "Your interview has been submitted to [company]."

### Reviewing
- On the application: the six questions, each with its recording, and a Priority mark.
- **No AI score, ranking or summary (proposed).** The employer watches and decides.
- Playing only, no download button. Links stop working after a few minutes. Every opening is logged.
- The BharatPath Score never changes because of this interview.

## 4. Seats

`total = seats bought`, `used = started or submitted`, `reserved = invited, not started, not
expired`, `remaining = total - used - reserved`.

Counted from the interviews themselves, never stored as a number, so it cannot drift. An expired
invitation frees its seat at that moment, with nothing to run. The database refuses an invitation
beyond the seats bought, even if two recruiters press at once. The employer sees total, used,
reserved and remaining on the job and beside the *Invite* button, which is disabled at zero with
a link to buy more.

## 5. When things go wrong

| Situation | What happens |
|---|---|
| Payment fails or is abandoned | Nothing is given, the draft job is untouched, *Try again* is offered. A late "paid" message from the bank still gives the package |
| Payment is slow | "Confirming your payment" until it is confirmed. Priority questions stay locked |
| Camera or microphone refused | Steps to allow it for that browser or phone. The interview has not started, so no seat is used |
| Camera cannot be used, or student is under 18 | Offered an audio interview instead **(proposed)**, shown to the employer as "Audio" |
| Internet lost while answering | Recording continues on the device and uploads when the connection is back. Finished questions are never asked again |
| Page or app closed while answering | Returns to the same question, with a fresh 3 minutes. The employer sees "Restarted" **(proposed)** |
| Invitation expires before starting | Seat freed, both told |
| Started, not finished | Can continue for 24 hours after starting **(proposed)**. Then what was recorded is submitted, marked "4 of 6 answered". The seat is used |
| Job closed | Unstarted invitations are cancelled and the student told. Someone already started can finish |
| Student withdraws, or is rejected | Invitation cancelled. On withdrawal the employer loses the recordings at once |
| Applicant hidden by an integrity check | Cannot be invited or played, as with their CV today |
| AI cannot write a question | Tried again, as today. If it still fails, the student can come back; no seat is lost by our fault |

## 6. Privacy

- A separate private storage bucket, so practice recordings and employer recordings never share
  access or deletion rules.
- Who can play: members of the organisation that owns the job, and staff with a new permission,
  "Watch employer interview recordings". It is held by Super Admin only until given to others, asks
  for a reason, and is logged.
- Kept until 30 days after the application is decided or the job closes, and never more than
  180 days **(proposed)**. Then the files are deleted. A deleted student account deletes them at once.
- The speech-to-text service receives the sound, and the AI receives the CV without contact details,
  the job and the transcript. Video goes to neither.
- The consent words are ours until a lawyer approves them, and marked as such.

## 7. Data and screens

**New tables** (organisation rules on each, plus "own rows only" for the student)

| Table | Holds |
|---|---|
| `ai_interview_checkouts` | Payment, job, kind, seats and price as shown. Never changed |
| `ai_interview_packages` | What a confirmed payment bought for a job |
| `ai_interview_questions` | The employer's questions, order, Priority or not |
| `ai_interviews` | One per invitation: application, seat, state, last date, consent, kind |
| `ai_interview_answers` | Question asked, who wrote it, recording, length, transcript |

States: `INVITED -> STARTED -> SUBMITTED`, or `EXPIRED`, `CANCELLED`, `DECLINED`. Held by the
database, like application stages.

**Changed:** a new payment purpose, a listed product for audio and one for video, one field on job
listings saying *audio*, *video* or none, notifications in the six main languages, and the student
data deletion and export.

**Routes**

| Who | Routes |
|---|---|
| Employer | See packages; check out for a job; job's interview status and seats; save questions; invite; cancel; play recordings |
| Student | My invitations; one invitation; decline; consent and start; next question; upload and confirm an answer; submit |
| Staff | Play one interview's recordings |

**Screens:** the job form and job page (buy, seats, questions), the application drawer (invite,
recordings), the student's invitation, consent, test, interview and confirmation, and an
"AI Interview" label on job cards and job details with "Only shortlisted applicants will be
invited". Student screens are on the website and the phone app; employers use the website only, as
they do today.

## 8. Video

- 640x480 at about 0.6 Mbit/s: about 14 MB per answer, 81 MB for a full interview.
- Website: the browser records camera and sound together. Phone: the camera package already in the
  app does the same.
- Each answer uploads behind the next question. Priority questions come early and need no AI, which
  gives slow connections time to catch up.
- Speech-to-text needs sound only, and our server has no tool to take sound out of a video. We add
  one (`ffmpeg`), run in the background. If a transcript is late, the next question is written
  without it, as today.

**Cost per completed interview (estimate, at ₹90 per dollar)**

| | Audio | Video |
|---|---|---|
| Speech-to-text, 18 minutes at ₹30 an hour | ₹9 | ₹9 |
| Writing questions | about ₹1 | about ₹1 |
| Storage for three months | under ₹0.10 | about ₹0.60 |
| Employer watching once | under ₹0.20 | about ₹0.80 |
| **Total** | **about ₹10** | **about ₹11.50** |

Storage and playback use third-party figures for Mumbai prices ($0.025 and $0.109 per GB); check
them on AWS before setting the price. Payment provider fees are extra.

## 9. Order of work

1. **Clear the way.** Land the mock video interview and renumber its database changes.
2. **Packages.** Buying with the test provider, seats, Priority questions, the job label.
3. **Audio, complete, on the website.** Invite, consent, interview, playback, expiry, plus
   deletion, access logging and staff access. Privacy ships with the first recording, not after it.
4. **Audio on the phone.**
5. **Video** on the website, then the phone.
6. **Switch on.** Off by a setting until there is a real payment provider, real prices, approved
   consent words, and the phone version is in the stores.

Tests come first in each step. The ones that matter most: no package without a confirmed payment,
no Priority question before it, never more seats than bought with two people inviting at once, no
other organisation, college or student can play a recording, a finished question is never asked
again, and no score moves.

## 10. Not included

AI scoring of applicants, live interviews with a person, downloads, sharing recordings outside the
organisation, refunds, and interviews for people who have not applied.

## 11. Questions

| # | Question | Our suggestion |
|---|---|---|
| 1 | How many seats are in a package, and what do audio and video cost? Is tax on top? | 25 seats as a stand-in; you set the prices; tax on top, like employer plans |
| 2 | Can an employer buy more seats for the same job? | Yes, another package |
| 3 | How long does an invitation last? | 7 days |
| 4 | Does a started but unfinished interview use the seat? | Yes, and the employer gets what was recorded |
| 5 | How long are recordings kept? They cannot be deleted right after processing, because the employer has to watch them | 30 days after the decision or the job closing, 180 days at most |
| 6 | The employer chose video, but the student is under 18 or has no working camera | Let them do audio |
| 7 | Are retakes allowed, and is there time to read the question? | No retakes; 30 seconds to read |
| 8 | Does the employer get recordings only, or also a transcript, AI summary or AI score? | Recordings only |
| 9 | Do unused seats get a refund when a job closes? | No; say so before payment |
| 10 | Which staff can watch recordings? | Super Admin only at first |
