# 09 — Questionnaire & Mock Interview: input/output reference

Two candidate "extras" that sit next to the resume/score core, and that make
an interesting contrast: **the questionnaire is worth zero points, on
purpose and enforced**, while **the mock interview genuinely adds up to +60**
— but only the first three sessions count, and the candidate must be told
that *before* they pay for a fourth. 4 endpoints + 13 endpoints.

**Since 2026-09-29 every interview question is written by an AI model for
that one candidate** — there are no fixed questions any more (§8a).

Read [04-resume-and-scoring-apis.md](04-resume-and-scoring-apis.md) first —
both modules plug into the same score, from opposite directions.

---

## 0. The big picture

```
QUESTIONNAIRE                          MOCK INTERVIEW
──────────────                         ──────────────
Save answers (any number of times)     Device check (mic/audio/network)
        │                                       │
     Submit                              Checkout ONE session
        │                              (blocked without a fresh device
   Nothing happens to the score.        check, or — past the 3rd — without
   Ever. Structurally.                  an explicit "this won't move your
                                         score" acknowledgement)
                                                 │
                                          Start session → the AI writes
                                          question 1 from the CV + onboarding
                                                 │
                                          Answer it (upload audio)
                                                 │
                                          next-question → the AI *hears* that
                                          answer and writes question 2
                                          (…repeat until 6)
                                                 │
                                          Complete session → +20,
                                          if this is session 1-3
                                                 │
                                          (separately, later) an AI
                                          evaluator produces feedback —
                                          feedback only, never a number
```

### The questionnaire's zero is structural, not a policy nobody's tested

Every schema in `questionnaire/schemas.py` is checked by
`tests/invariants/test_questionnaire_never_scores.py`, which fails the build
if any field there looks even slightly score-shaped. The module is also
forbidden by `import-linter` from ever importing `scoring` at all — so
"the questionnaire could accidentally influence a score" isn't a runtime
risk that's mitigated, it's a category of bug that literally cannot compile.

### Why the interview *does* move the score, but with a hard ceiling

Each **completed** session (not "good," just *completed* — see §6) is worth
a flat **+20**. But only the first **three** sessions a candidate has ever
held count toward that — a 4th session is a real thing they can pay for and
record (maybe they just want the practice), but it adds nothing. The
`+60` ceiling this produces is enforced independently in two places that
mirror each other on purpose:
- `interview/domain.py`'s `purchase_earns_points()` — so the **offer/
  checkout screens can honestly tell the candidate in advance** "this one
  won't help your score."
- `scoring/domain.py`'s own cap — the actual, authoritative limit applied
  when the score is computed. The interview module's version exists purely
  to inform the candidate before they pay; it doesn't get to decide the
  real number, and if the two ever disagreed, scoring's own cap wins.

---

## 1. `GET /candidate/questionnaire` — the form and saved answers

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response** — `200 OK` (`QuestionnaireView`):
```json
{
  "bank_version": "placeholder-v1",
  "sections": [
    {
      "code": "career_goals",
      "questions": [
        {
          "code": "preferred_work_mode", "key": "questionnaire.preferred_work_mode",
          "prompt": "What kind of work setup do you prefer?", "type": "SINGLE",
          "options": [{ "code": "REMOTE", "label": "Remote" }, { "code": "HYBRID", "label": "Hybrid" }],
          "required": false, "help_text": null
        }
      ]
    }
  ],
  "answers": {},
  "submitted": false,
  "submitted_at": null,
  "updated_at": null
}
```
Same data-driven-form pattern as the KYB form
([07](07-kyb-apis.md)) — questions and options are published data, not
hardcoded per client. `key` is a translation key; `prompt` is the English
fallback shown if a translation is missing.

## 2. `PUT /candidate/questionnaire/answers` — save progress

**Auth required:** `CANDIDATE` role + active subscription.

**Request body** (`SaveAnswersRequest`):
```json
{ "answers": { "preferred_work_mode": "HYBRID", "relocate_willing": null } }
```
A `null` value **clears** that answer; a code you don't mention is left as
whatever it already was. **All-or-nothing validation**: if any answer in
this one request is invalid, *none* of the request is saved — so the app
never has to work out which half of a screen actually got kept after a
partial failure.

**Response** — `200 OK`, the updated `QuestionnaireView` (same shape as §1).

**Errors:**
| Code | When |
|---|---|
| `422 questionnaire_answers_invalid` | Lists **every** bad answer, each by its own question code and reason code |

## 3. `POST /candidate/questionnaire/submit` — share it

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response** — `200 OK`, updated `QuestionnaireView`, `submitted: true`.

**Every question is skippable, including all of them at once** — an
entirely empty questionnaire can be submitted. The only consequence of
skipping everything is appearing in fewer of an employer's *filtered*
searches later (some discovery filters read questionnaire answers) — never
a penalty, never a missed points opportunity, because there were never any
points to miss.

## 4. `GET /candidate/questionnaire/report` — what was shared

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response** — `200 OK` (`QuestionnaireReportResponse`):
```json
{
  "bank_version": "placeholder-v1",
  "submitted_at": "2026-09-17T10:00:00Z",
  "sections": [
    {
      "code": "career_goals", "answered": 2, "total": 4,
      "items": [
        { "code": "preferred_work_mode", "prompt": "What kind of work setup do you prefer?", "answered": true, "display": ["Hybrid"] }
      ]
    }
  ]
}
```
This is a **summary view for the candidate to see what they shared** — a
recap screen, not an admin tool. `404 questionnaire_not_submitted` if
nothing's been submitted yet (§3's job first) — a `NotFoundError`, not a
conflict, because there's genuinely no report resource yet to conflict
with.

---

## 5. `GET /candidate/interview/offer` — the pre-checkout screen

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response** — `200 OK` (`OfferResponse`):
```json
{
  "on_sale": true,
  "price_minor": 29900,
  "currency": "INR",
  "will_increase_score": true,
  "requires_acknowledgement": false,
  "device_check_passed": false,
  "device_check_valid_until": null,
  "sessions_available": 0,
  "open_session_id": null,
  "open_session_mode": null,
  "answers_saved": 0,
  "questions_total": 6,
  "video": { "price_minor": 49900 },
  "video_sessions_available": 0,
  "agreements": { "VIDEO_PRIVACY": "privacy-2" },
  "language": "hi"
}
```
`language` is what to select first when asking which language to be interviewed
in (2026-12-25): their last choice, else their account's if it is one of the
three, else `en`. The three are `en`, `hi` and `hi-Latn` (Hinglish, in English
letters). **No `language` here means an older server: show no choice and send
none**, because it refuses fields it does not know.

`agreements` is what this candidate has already ticked, by kind, with the
wording it was ticked for (§5a). **Do not show a box whose kind is there.** Old
wording is left out, so it is asked for again without the client comparing
anything. `open_session_mode`, `answers_saved` and `questions_total` describe
the interview still open, for the "Continue interview" row.

`video` is `null` while video interviews are switched off (§15), and then
nothing about video should be drawn. The two counts are separate:
`sessions_available` is audio interviews paid for and not used,
`video_sessions_available` the video ones.

**This single response is designed to answer every question a "buy a
session" screen needs before showing a pay button:** is it even on sale
right now, what does it cost, will paying for it actually help the score
(the exact truthful answer, computed from how many sessions this candidate
has already held), does the device check need doing (again) first, is there
an already-open session to resume instead of starting a new one.

If `will_increase_score: false`, the frontend is expected to tell the
candidate plainly *before* the payment screen — that's what makes
`requires_acknowledgement: true` matter at checkout (§7).

## 5a. `POST /candidate/interview/agreements` — remember a ticked box

**Auth required:** `CANDIDATE` role + active subscription.

A box is ticked once, not before every interview (the client, 2026-12-24). Send
this when the student **goes ahead** with the box ticked, not when they tick it.
Nothing on screen says it is saved.

```json
{ "kind": "VIDEO_PRIVACY", "version": "privacy-2", "accepted": true }
```

| `kind` | The screen | `version` |
|---|---|---|
| `AUDIO_PRIVACY`, `VIDEO_PRIVACY` | Interview privacy, for that format | `privacy-1` for audio and `privacy-2` for video, held in both clients as `AGREEMENT_WORDS` |
| `VIDEO_RECORDING` | The recording terms, the 18-or-older box included | `version` from `GET …/video-consent` |
| `SCORE_NOTICE` | "I understand this session won’t change my Bharatpath Score." | `score-1` |

Returns `204`. The server stamps the time itself and keeps the **first** one, so
it is safe to repeat. `409 interview_agreement_changed` when the wording is not
the current one: read the new words again. `404 interview_video_not_offered` for
`VIDEO_RECORDING` while video is off.

**This replaces no check.** Checkout still needs `acknowledge_no_score_increase`
and, for video, `consent_version`; so does the start. Send them from
`agreements` when the box was ticked before. Turning a failed camera off (§15)
withdraws `VIDEO_RECORDING`, so the next video interview asks for it once more.

## 6. `POST /candidate/interview/device-checks` — record a check

**Auth required:** `CANDIDATE` role + active subscription.

Generate a UUID for the browser tab or app runtime. Send it as
`X-Interview-Device` on the offer, upload probe, check, checkout and session-start requests.
Keep the UUID through checkout and start. An explicit retest can start a new scope
to clear the prior result on that client immediately.

`POST /candidate/interview/device-checks/upload` issues an `id`, presigned `url`,
and `size_bytes`. PUT exactly that many bytes of dummy data directly to the URL
within five minutes. Time the PUT in milliseconds. The backend verifies the
object's size and freshness in interview storage before it uses the timing.

**Request body** (`DeviceCheckRequest`):
```json
{
  "mic_ok": true, "audio_out_ok": true, "storage_mb": 500, "quiet_env_ok": true,
  "probe_id": "90da18a0-4d50-4e52-a12a-f5dd484fa131", "upload_elapsed_ms": 1000
}
```
Send a failed check without probe data when a required measurement fails.

**Response** — `201 Created` (`DeviceCheckResponse`):
```json
{
  "id": "9f2e...", "passed": true, "failures": [],
  "rule_version": "device-2", "checked_at": "2026-09-17T10:00:00Z",
  "valid_until": "2026-09-17T11:00:00Z"
}
```
`201` regardless of whether it passed — **a failed check is recorded too**,
not rejected as a bad request; failing a device check is a normal, expected
outcome, not a client error. A passed check stays valid for a limited
window (`valid_until`). Checkout and starting a new session require the latest
check for that client session to be a current-version pass within this window.

## 7. `POST /candidate/interview/checkout` — buy one session

**Auth required:** `CANDIDATE` role + active subscription.

**Request body** (`InterviewCheckoutRequest`):
```json
{ "acknowledge_no_score_increase": false, "mode": "AUDIO", "consent_version": null }
```
`mode` defaults to `AUDIO`, so an app that has never heard of video sends what
it always did. `VIDEO` also needs `consent_version` (§15).

Default `false`. **Must be sent `true`** if `will_increase_score` was
`false` on the offer — otherwise this call is refused before any payment
row is even created.

**Response** — `201 Created` (`CheckoutResponse`), same shape as billing
checkouts elsewhere ([08](08-billing-subscriptions-courses-apis.md)) — a
`redirect_url` to actually pay, nothing granted yet.

**What's checked, in order, *before* a payment can even be opened:**
1. Is there a device check that's both `passed` and still within its valid
   window? Else `409 interview_device_check_required`.
2. Is a session product currently on sale? Else `404 interview_not_on_sale`.
   Nothing is on sale while no model is set up to write the questions
   (`INTERVIEW_QUESTION_PROVIDER=none`); the offer then says
   `on_sale: false` (2026-12-23).
3. Would this session earn points (fewer than 3 held so far)? If not, was
   `acknowledge_no_score_increase: true` sent? Else `409
   interview_no_score_increase_unacknowledged`.

**Why refuse *before* opening a payment, rather than after:** the point is
that a candidate is never charged for a session they legally couldn't
record (no working mic) or for points they were explicitly not told they'd
get. Refusing after payment would mean either a refund process or a
candidate stuck having paid for nothing — refusing before means the payment
row never exists.

**What's recorded alongside the payment:** an insert-only
`interview_checkout_notices` row capturing exactly what the candidate was
told (`will_increase_score`, whether they acknowledged) — evidence of what
was disclosed, that can never be edited after the fact.

---

## 8. `POST /candidate/interview/sessions` — start (or resume)

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** `{ "language": "hi" }`, or no body. For a video interview, see §15.

`language` is optional: `en`, `hi` or `hi-Latn`, anything else is `422`. Left
out, the questions are in the account's own language, as before 2026-12-25. It
is what the questions are **written and spoken** in and never changes afterwards.
The candidate may answer in any of the three; the feedback is mostly in English.

**Response** — `201 Created` (`SessionResponse`):
```json
{
  "id": "3a1c...", "session_number": 1, "state": "CREATED", "language": "en",
  "question_set_code": "ADAPTIVE", "question_set_title": "Questions written for you",
  "question_set_version": "openai-questions-v2-2026-09-29",
  "created_at": "...", "started_at": null, "completed_at": null,
  "questions_total": 6,
  "questions": [
    { "index": 0, "code": "S1Q1", "key": null,
      "prompt": "You are a warehouse supervisor in Pune. Tell me about your night shift and the change you made that cut truck turnaround time.",
      "preparation_seconds": 30, "answer_seconds": 120, "looking_for": null }
  ],
  "answers": [
    { "question_index": 0, "upload_state": "PENDING", "duration_ms": null, "uploaded_at": null },
    { "question_index": 1, "upload_state": "PENDING", "duration_ms": null, "uploaded_at": null }
  ]
}
```
(`answers` always has all six entries; trimmed here.)

**Only one question comes back.** `questions` holds what has been asked *so
far*; `questions_total` says how many there will be. The next five are
written one at a time, after each answer (§10a). `key` is `null` because the
question was written in the session's `language` and there is nothing to
translate. Put `language` on the element that shows the question (`lang` on the
web), so a screen reader says it properly. Start takes about **3 seconds**, because
the model is writing question 1 while you wait.

**If the model cannot write the first question** (unreachable, or three
unusable drafts in a row), this answers **`503 interview_question_unavailable`
and nothing happens**: no session is created and the purchase is not spent.
Show "try again" and call it again.
**Two starts at the same moment** (a double tap) get the same session: the
second waits for the first, at most 25 seconds, then `503` as above.
**If a session is already open (`CREATED`/`IN_PROGRESS`), this returns that
same session rather than starting a new one.** That's the recovery path for
an interrupted attempt — a crashed app, a lost connection — not a bug: the
`GET /candidate/interview/offer` response even tells the frontend
`open_session_id` in advance so it can jump straight to resuming instead of
calling this blind. **There is currently no "abandon this session" action**
reachable through the API — a documented, tracked gap, not a hidden one.

**Notice `looking_for` is `null` for every question at the start.** This
field — "what a good answer contains" — is deliberately withheld until
*after* that specific answer has been recorded (§10 shows it appearing).
Showing the rubric before the answer would turn the exercise into reading a
script aloud instead of an actual answer.

## 8a. Where the questions come from

This is the part most likely to surprise you, so it gets its own section.

- **Who writes them:** an OpenAI model (`INTERVIEW_QUESTION_PROVIDER=openai`,
  a pinned `INTERVIEW_QUESTION_MODEL_ID`), code in `interview/questions.py`
  and `interview/openai_questioner.py`. **There is no stub** (2026-12-23):
  `INTERVIEW_QUESTION_PROVIDER=none` is for tests and work without a key, and
  then no interview is sold or started. The same holds for the voice, the
  transcription and the feedback. The tests' own are in
  `tests/fake_interview.py`.
- **What it is shown:** the candidate's confirmed CV **with phone, email,
  links and name stripped out** (`domain.redact_contacts`), their onboarding
  answers in words (never the free-text accessibility answer), the language to
  ask in, **every question they were asked in any earlier session, audio or
  video**, and this
  session's questions with what the candidate said (the transcripts). Never
  the score, never a name.
- **What it returns:** exactly `{kind, prompt, looking_for}`, and `in_english`
  when the interview is not in English. `kind` is `OPENING` for question 1, then
  `FOLLOW_UP` (digging into the last answer) or `NEW_TOPIC`.
- **In its own letters** (2026-12-25). Hindi is written in Hindi letters, with only
  names of places, companies and tools allowed in English ones, and Hinglish in
  English letters. `domain.in_the_wrong_letters` names the words that are not, and
  the draft goes back with them. After three tries it is asked as it is.
- **No repeats, enforced twice.** The model is told to set aside every project
  and theme already asked about, *and* `domain.parse_drafted_question` refuses a
  draft that asks an earlier question again, in the same words or in others
  (`domain.same_ground`: too many subject words in common, 2026-12-24). A refused
  draft is sent back to the model with the reason, up to three tries
  (`MAX_DRAFT_ATTEMPTS`). If all three were only rewordings, the last is asked, so
  a short CV never stops an interview somebody paid for; the same words never are.
  Between languages the **English meaning** is compared (`in_english`, stored as
  `prompt_in_english`), so a question asked in English does not come back in Hindi.
  What can still slip through is the same project described in entirely different
  words. The client asked for this because a second paid interview that repeats the
  first feels like money wasted.
- **No fixed fallback.** If no usable question comes back, the request is a
  `503` and the app retries. The old fixed question sets in `bank.py` are
  only read for sessions started before 2026-09-29.
- Every question is stored (`interview_session_questions`) with the model and
  prompt version that wrote it, so a report, a replay or a dispute always
  shows exactly what was asked.

## 9. `GET /candidate/interview/sessions` and `GET /candidate/interview/sessions/{session_id}`

**Auth required:** `CANDIDATE` role + active subscription, both.

**Request:** no body. List: no filters. Single: `session_id` in path.

**List response** — `200 OK`, array of `SessionSummary` (a lighter version
of `SessionResponse` — no questions/answers, just state and timestamps),
newest first. **Single response** — the full `SessionResponse` shown in §8,
current state.

---

## 10. Answering a question — two calls per answer, same upload pattern as everywhere else

### `POST /candidate/interview/sessions/{session_id}/answers/{question_index}/upload`

**Auth required:** `CANDIDATE` role + active subscription. `question_index`
must be between `0` and `QUESTIONS_PER_SESSION - 1` (6 questions per
session) — anything outside that range is a `422` before the handler even
runs. A question that has not been written yet is
`409 interview_question_not_ready`: ask for it first (§10a).

**Request:** no body.

**Response** — `201 Created` (`AnswerUploadResponse`):
```json
{ "url": "https://s3.../presigned-put-url...", "method": "PUT", "expires_in_seconds": 300, "max_bytes": 3145728, "max_duration_ms": 185000, "accepted_types": ["audio/webm", "audio/mp4"] }
```
Same presigned-upload shape as resume files and KYB documents — no `key`
field, derived server-side. **What frontend does next:** record the audio
answer, then `PUT` the bytes to `url`.

### `POST /candidate/interview/sessions/{session_id}/answers/{question_index}/complete`

**Request body** (`CompleteAnswerRequest`):
```json
{ "duration_ms": 87000 }
```

**Response** — `200 OK` (`AnswerResponse`):
```json
{ "question_index": 0, "upload_state": "STORED", "duration_ms": 87000, "uploaded_at": "...", "looking_for": "A specific project, the challenge, and what they did about it." }
```
**Now `looking_for` appears** — only after this specific answer is safely
stored, feedback about what a good answer would contain is finally shown
(useful for the candidate's own learning, harmless once they've already
answered).

### 10a. `POST /candidate/interview/sessions/{session_id}/next-question`

**Auth required:** `CANDIDATE` role + active subscription. **Request:** no body.

Call it right after an answer's `/complete` returns `STORED`. The server
transcribes that answer (Sarvam, in-session), shows the model everything in
§8a, and writes the next question.

**Response** — `200 OK`, the whole `SessionResponse` with one more entry in
`questions`; the new question is the last one:
```json
{ "question_set_code": "ADAPTIVE", "questions_total": 6,
  "questions": [
    { "index": 0, "code": "S1Q1", "prompt": "…", "looking_for": "What you were responsible for, and one thing you changed." },
    { "index": 1, "code": "S1Q2", "key": null,
      "prompt": "You said you re-sequenced the dock slots. How did you decide the new order, and what changed on a typical night?",
      "looking_for": null }
  ], "...": "..." }
```
- **It takes about 9 seconds** (≈6 s hearing the answer, ≈3 s writing).
  Show an "interviewer is thinking" state.
- **Safe to retry.** Called again before the new question's answer is
  stored, it returns the same session unchanged — a dropped response never
  produces a second question. Two calls at the same moment get the same
  question, as in §8.
- `429 rate_limited` after 60 calls in an hour, starts included.
- `409 interview_previous_answer_not_stored` only if an *earlier* answer is
  missing. `503 interview_question_unavailable` if the model could not write
  one: nothing was written, call again.
- If transcription fails, the question is still written — just without
  hearing that answer — so the candidate is never stuck mid-interview.

### 10b. `GET /candidate/interview/sessions/{session_id}/questions/{question_index}/audio` — the question, read aloud

**Auth required:** `CANDIDATE` role + active subscription. **Request:** no body.

Added 2026-10-16. The server speaks each question in the session's
language (Sarvam `bulbul:v4-flash`, always the voice **Ishita**, every one of
the nine locales) and hands back a link to play:
```json
{ "url": "https://…/interview-audio/…/questions/0?X-Amz-Signature=…", "expires_in_seconds": 900, "mime": "audio/mpeg" }
```
- Call it as soon as a question appears in `questions` (after §8 for index
  0, after §10a for the rest) and play `url` in an `<audio>` element.
- **The first call for a question speaks it** (about one to two seconds);
  after that it is only a link, so replaying costs nothing. Ask again for a
  fresh link rather than storing one. Calls at the same moment share one.
- **The text is still the question.** `prompt` is always in `questions`;
  show it whatever happens here. `503 interview_question_audio_unavailable`
  means no voice is configured (`INTERVIEW_QUESTION_SPEECH_PROVIDER=none`,
  the default) or speaking failed: carry on with the text, or call again.
  **Never read it with the device's or browser's own voice** (client,
  2026-12-24): the interviewer has one voice.
- `409 interview_question_not_ready` before the question is written.
  `409 interview_question_audio_not_offered` for a session from before
  2026-09-29, whose fixed questions the app translates itself. Someone
  else's session is a `404`. Works on finished sessions too, so history can
  play the question beside the answer (§14).
- What is sent to Sarvam is the question's words and the language. Nothing
  about the candidate.

---

## 11. `POST /candidate/interview/sessions/{session_id}/complete` — finish

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response** — `200 OK`, updated `SessionResponse`, `state: "COMPLETED"`.

**Requires every one of the 6 answers to be `STORED`** — not "good," just
present. This is exactly where the **+20** is actually recorded (if this is
one of the candidate's first three sessions), through the same
event-and-background-task pattern as scoring elsewhere
(`interview.session_completed` → a re-score task, per the routing table in
[04](04-resume-and-scoring-apis.md)). A session that stalls with unanswered
questions simply can't be completed — there's no partial-credit path.

### 11a. `POST /candidate/interview/sessions/{session_id}/finish-early` — stop before the end

Body `{"expected_saved": 3}`, the number of answers the screen says are saved.
Returns `204` and closes the interview as `ABANDONED`. **There is no report, no
score and no refund: the paid session is used up**, so ask before calling it.
Safe to repeat. `409 interview_progress_changed` when the number is out of date
or all six are saved, which is what `…/complete` is for. What a stopped
interview should cost is still the client's to decide (`blockers.md` E20).

## 12. `GET /candidate/interview/sessions/{session_id}/report` — feedback

**Auth required:** `CANDIDATE` role + active subscription.

**Request:** no body.

**Response while evaluation hasn't run yet** — `200 OK`:
```json
{ "session_id": "...", "status": "PENDING", "failure_reason": null, "evaluated_at": null }
```

**Response once ready** — `200 OK`:
```json
{
  "session_id": "...", "status": "READY", "evaluated_at": "...", "report_version": "v1",
  "dimensions": [
    { "code": "CLARITY", "key": "interview.dim.clarity", "label": "Clarity", "level": "STRONG", "what_good_looks_like": "Structured, specific answers with a clear outcome." }
  ],
  "strengths": ["CLARITY"],
  "focus_areas": ["CONCISENESS"],
  "questions": [
    {
      "index": 0, "code": "Q1", "prompt": "Tell me about a challenging project.",
      "looking_for": "A specific project, the challenge, and what they did about it.",
      "transcript": "So there was this one time when...", "spoken": true,
      "comment": "Good structure, could be more concise."
    }
  ]
}
```
**`level` is a word — `STRONG` / `DEVELOPING` / `FOCUS_AREA` — never a
number, anywhere in this response.** This is feedback, evaluated separately
from (and after) the +20 that completing the session already earned; a bad
evaluation, or none at all, never takes those points back.

`409` while the session is still being recorded (evaluation only makes
sense on a completed session — poll `GET .../sessions/{id}` for `state`
first). `status: "FAILED"` with a `failure_reason` (`no_speech`,
`evaluation_invalid`) is a real, final outcome, not a retryable error — some
recordings genuinely can't be evaluated, and that's reported as such rather
than silently retried forever.

---

## 13. `GET /candidate/interview/history` — every session, for the history screen

**Auth required:** `CANDIDATE` role + active subscription. **Request:** no body.

**Response** — `200 OK`, newest first:
```json
[
  { "id": "3a1c...", "session_number": 2, "state": "EVALUATED",
    "question_set_code": "ADAPTIVE", "question_set_title": "Questions written for you",
    "created_at": "...", "completed_at": "...",
    "questions_asked": 6, "answers_stored": 6, "report_status": "READY" }
]
```
`report_status` is `NOT_COMPLETED` (still being recorded, or abandoned),
`PENDING`, `READY` or `FAILED` — exactly what §12 would say, so the list can
show a badge without one call per session.

## 14. `GET /candidate/interview/sessions/{session_id}/recordings` — hear yourself

**Auth required:** `CANDIDATE` role + active subscription. **Request:** no body.

**Response** — `200 OK`, one entry per stored answer:
```json
[
  { "question_index": 0, "question_code": "S1Q1", "prompt": "…",
    "url": "https://…/interview-audio/…?X-Amz-Signature=…", "expires_in_seconds": 900,
    "mime": "audio/ogg", "duration_ms": 12000, "uploaded_at": "...",
    "transcript": "मैं चाकण में वेयरहाउस सुपरवाइज़र हूँ…" }
]
```
`url` is a **presigned GET that expires** — put it straight in an `<audio>`
element, and fetch the list again for fresh links rather than storing them.
`transcript` is `null` until that answer has been heard. Someone else's
session is a `404`. Staff hear the same recordings through the admin console,
audited ([13](13-admin-console-and-disputes-apis.md)).

---

## 15. Video interviews

Client decision, 2026-12-23. The same interview, with the front camera on: the
student sees their own face, a photo is taken every 5 seconds while they
answer, and the report gains a section on light, framing, posture, eye contact
and presentation. The server receives photos, not a video file, and nothing
about the camera reaches the score, an integrity signal, an employer, a college
or staff.

**On screen, say "recorded", never "photos"** (client, 2026-12-24). The camera
has no off switch: offer audio only when the camera has failed. On the website
the interview is full screen, with a warning when the student leaves it.

**Two switches, both off by default.** The config row `interview.video`
(`{"enabled": true}`) and `INTERVIEW_VISION_PROVIDER=openai`. Until both are
set the offer says `video: null` and asking for video answers
`404 interview_video_not_offered`. A video interview already bought can always
be taken as audio (`use_video_purchase` below), so switching video off never
costs anyone what they paid for.

**Its own price.** Plan `VIDEO_INTERVIEW_SESSION`, a placeholder ₹499
(`subscriptions/catalogue.py`).

| What goes wrong | Answer |
|---|---|
| Video is switched off | `404 interview_video_not_offered` |
| No `consent_version`, or an old one | `409 interview_video_consent_required`, `params.version` is the current one |
| An audio interview, or the camera was turned off | `409 interview_camera_not_in_use` |
| Too many photos, or one too large | `422 interview_photos_refused` |

### `GET /candidate/interview/video-consent` — what the student agrees to

**Response** — `200 OK`: `version`, `statements` (show every one),
and `confirmations` (one unticked box each, all required). Agreeing is sending
`version` back, with the checkout **and** with the start. **Video is for people
aged 18 or older, and that is one of the confirmations: nothing asks for, or
stores, an age** (invariant 5). Audio is open to everyone.

### Checkout and start

Checkout takes `{"mode": "VIDEO", "consent_version": "…"}`. Start takes one of:

```json
{ "mode": "VIDEO", "consent_version": "…" }
{ "mode": "AUDIO", "use_video_purchase": true }
```
An open session is returned whatever was asked for, as in §8. Every session
carries `mode`, and `camera`:

```json
"camera": { "photo_interval_seconds": 5, "max_photos": 24, "max_photo_bytes": 409600 }
```
`camera` is `null` for an audio interview **and for a video one whose camera
was turned off**, so draw the camera screen from `camera`, never from `mode`.

### `POST /candidate/interview/sessions/{session_id}/answers/{question_index}/photos/upload`

After the answer itself is stored (`409 interview_answer_not_uploaded`
before). Body `{"sizes": [48211, …]}`, one size in bytes per JPEG. Returns
`urls` in the same order and `expires_in_seconds`. PUT each photo with
`Content-Type: image/jpeg` and exactly that size. `urls` is empty when this
answer's photos are already in. Safe to call again for fresh links.

### `POST /candidate/interview/sessions/{session_id}/answers/{question_index}/photos/complete`

Body `{"camera_off_seconds": 0}`, returns `204`. **Call it for every answer,
even when some photos failed or none were taken**: it is what starts the
review. Works for 15 minutes after the interview is finished, so a slow
connection never holds up the next question. Safe to repeat.

### `GET /candidate/interview/sessions/{session_id}/camera/tips` — what to say during the next answer

Added 2026-12-25. What the review saw in the newest answer it has finished, as
at most three short tips, most useful first:

```json
{ "tips": [{ "code": "SLOUCHING", "text": "You were slouching earlier. Sit tall and let your shoulders drop." }] }
```
Ask as an answer starts and every 30 seconds of it, only while the student has
tips on. Empty while nothing is reviewed, for an audio interview, and once the
camera is off. Ignore a failure. It leaves out what the device checks for
itself (light behind, too close), so nothing is said twice. A client shows **one
tip at a time, at most one a minute**: what is wrong now, then these, then, with
nothing to put right, a line of coaching every 90 seconds.

### `DELETE /candidate/interview/sessions/{session_id}/camera` — turn the camera off

Returns `204`. For a camera that fails during the interview; no screen offers it
otherwise. Withdraws the consent: every photo and everything seen in one is
deleted, during the interview or after it. The interview carries on as audio
and the camera cannot come back on in it. Safe to repeat.

### `on_camera` in the report (§12)

`null` for an audio interview. Its own `status`, which never delays the answer
feedback: `PENDING` (poll), `READY`, `NOT_ENOUGH` (too few clear photos to be
fair), `FAILED`, or `REMOVED` (the interview carried on as audio).

```json
"on_camera": {
  "status": "READY", "photos_reviewed": 104,
  "top_fix": "Turn around so the window or lamp is in front of you.",
  "areas": [
    { "code": "SETTING", "label": "Light and background", "level": "FOCUS_AREA",
      "issues": [{ "code": "LIGHT_BEHIND", "seen": "There was a bright light or window behind you in Q1 and Q3.",
        "why": "The interviewer sees a dark outline instead of your face.",
        "fix": "Turn around so the window or lamp is in front of you.",
        "question_indexes": [0, 2], "example": "Bright window behind the chair" }] }
  ],
  "noticed": [{ "code": "ANOTHER_PERSON", "text": "…", "question_indexes": [1] }]
}
```
- **An issue is a pattern**, never one photo, and the advice is written by us
  (`interview/visual_copy.py`), not by the model. The model only says what is
  in each photo, from a fixed list with no emotion, honesty, appearance or
  religious dress in it.
- **Every answer's review is merged into this one section**, on each read. An
  issue names all the questions it was seen in.
- **Eye contact** covers eyes that cannot be seen, behind a hand for example
  (`EYES_HIDDEN`, 2026-12-25), a head turned away, eyes elsewhere (`EYES_AWAY`: "An
  interviewer may think you are cheating or reading out answers…") and reading
  notes. It says what an interviewer may think, never what the student did.
- **`noticed`** is someone else in the picture, lying down, nobody there, or
  the camera covered. Observations for the student, never a verdict.
- **Photos are deleted as soon as they are described**, usually within a minute
  or two, and always within 24 hours by a sweep.

---

## Quick reference

| | Questionnaire | Mock interview |
|---|---|---|
| Moves the score? | **Never** — structurally forbidden | **Yes**, +20/session, first 3 only |
| Needs its own purchase? | No (subscription only) | **Yes** — one purchase per session |
| Has a device check gate? | No | Yes, required and time-limited |
| Produces feedback? | A recap of what was shared | Per-dimension levels, transcript, comments |
| Where the questions come from | A fixed bank | **Written by AI per candidate**, one after each answer, never repeating an earlier session |
| Can you replay it? | — | Yes: history (§13) and recordings (§14) |
| Questions read aloud? | No | Yes, by the server, if a voice is configured (§10b) |
| Can it use the camera? | No | Yes, if switched on: a photo every 5 seconds, deleted after review (§15) |
| Auth on every endpoint | `CANDIDATE` + active subscription | `CANDIDATE` + active subscription |
