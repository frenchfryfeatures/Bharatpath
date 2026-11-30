# 19 — Support conversations, and "your profile is under review"

**For the web and mobile app teams, and the console team.** Added
2026-11-26. Module: `backend/app/modules/support/`.

A candidate writes to the BharatPath team from the app or the web portal; a
member of staff reads and answers from the admin console. **It is manual:**
nothing answers on its own. Replies reach the candidate in the app, with an
in-app notification and an email that says only that there is a reply.

The same day, applying stopped telling a candidate held back by an integrity
review that "the job is closed". They are now told their profile is being
reviewed, and pointed here.

---

## 1. Applying while held for a review

`POST /candidate/applications` (and accepting a shortlist invitation) follow
the discovery rule (`VISIBLE_CANDIDATES_CTE`). When the candidate is not
visible, the 409 now says which of two things it is:

| `code` | When | What to show |
|---|---|---|
| `application_unavailable` | The integrity check on their CV has not run yet (seconds after scoring). | "Your profile is still being checked. Try again in a minute." |
| `profile_under_review` | A HIGH integrity signal waits on a person. | "Your profile is being reviewed, so you can't apply to jobs right now. Contact support and we'll help." plus a **Contact support** action. |

- **Never a job problem.** Neither code means the job closed. The mobile app
  used to treat `application_unavailable` as "this job is no longer open"
  and go back; a closed job is a 404.
- **Never which rule, nor what was found.** No `params`. Staff see the
  signals; the candidate sees "under review".
- **An in-app notice comes with it**, `IN_APP_PROFILE_UNDER_REVIEW`, at most
  once per candidate per IST day however many jobs they try
  (`notifications.domain.Planned.once_per`). It is written on its own
  transaction, because the apply's rolls back with the 409. Its
  `destination` is `{"kind": "SUPPORT"}`.

## 2. The candidate's routes

All `CANDIDATE` only. **Not behind the subscription**: a person whose payment
failed is exactly who needs to reach us. Writing (start or reply) is limited
to 40 messages an hour per person (`support.message`, 429 `rate_limited`).

| Method | Path | |
|---|---|---|
| GET | `/candidate/support/threads` | `{items: [SupportThreadSummary], unread_count}`, newest activity first |
| POST | `/candidate/support/threads` | Start one: `{topic, subject, body}`. 201 with the thread |
| GET | `/candidate/support/threads/{thread_id}` | The thread with every message; **marks it read** |
| POST | `/candidate/support/threads/{thread_id}/messages` | Reply: `{body}`. 201 with the thread. Reopens a closed one |
| POST | `/candidate/support/threads/{thread_id}/close` | Mark it solved (2026-11-27). 200 with the thread; 409 `support_thread_already_closed` if it is already closed. Writing again reopens it |

**Every conversation is a ticket** (2026-11-27). Each carries
`ticket_number` (issued by the database, never reused) and `reference`, its
printed form `BP-000042`, for the person to quote. The thread also carries
`history`: `[{kind, by, at}]` with `kind` `CREATED`, `CLOSED` or
`REOPENED` and `by` `YOU` or `SUPPORT`, so the app can show "Ticket
BP-000042 opened", "Support closed this ticket" in line with the messages,
and `closed_at`. **Priority, the assignee and internal notes are never in a
candidate response**: `support.domain.CANDIDATE_VISIBLE_EVENTS` is an
allow-list, applied in the query.

- `topic`: `PROFILE_REVIEW`, `APPLICATION`, `PAYMENT`, `ACCOUNT`, `OTHER`
  (default). Open a new message on `PROFILE_REVIEW` from the "Contact
  support" action.
- `subject` 1–120 and `body` 1–4000 characters after trimming; blank is 422.
- `state`: `OPEN` (the candidate wrote last; we owe an answer), `ANSWERED`
  (support wrote last), `CLOSED`. Whose turn it is decides the state.
- `unread`: support wrote since the candidate last opened it.
- A message's `author` is `USER` or `SUPPORT`. **A candidate never learns
  which member of staff wrote.**
- Someone else's thread is 404 `support_thread_not_found`.

## 3. The console's routes

Capability `support`: PLATFORM_ADMIN and SUPPORT_AGENT, the same roles that
read a whole contact (`candidate_contact`), because the queue shows a whole
email. Every queue page and every open is audited (ids only, never words).

| Method | Path | |
|---|---|---|
| GET | `/admin/support/threads` | Queue. `state`, `topic`, `priority`, `assignee` (`me`, `none`, or a staff user id), `q`, `cursor`, `limit`. Without `state`: OPEN and ANSWERED |
| GET | `/admin/support/counts` | `{open, unread, unassigned, mine, urgent}` for badges (`unassigned`, `mine`, `urgent` count tickets not CLOSED) |
| GET | `/admin/support/agents` | `[{user_id, email}]`: active staff holding `support`, who a ticket can be assigned to |
| GET | `/admin/support/threads/{thread_id}` | The ticket, every message with `author_id`, the person's name and email, `live_integrity_signals` (OPEN/CONFIRMED by severity), `history` (every event, staff's email, internal notes' words) and `other_tickets` (the person's other tickets). Marks it read for staff |
| PATCH | `/admin/support/threads/{thread_id}` | Triage: `{priority?, assigned_to?, unassign?}`. A change is a history row and a `support_thread_updated` audit row; a no-op writes neither. An assignee outside `support` is 422 `support_assignee_invalid` |
| POST | `/admin/support/threads/{thread_id}/notes` | `{note}` (1–2000). An internal note: staff only, audited as `support_note_added` without the words. 201 with the ticket |
| POST | `/admin/support/threads/{thread_id}/reply` | `{body, close}`. Tells the candidate in-app and by email |
| POST | `/admin/support/threads/{thread_id}/close` | Close without writing (idempotent) |
| POST | `/admin/support/threads/{thread_id}/reopen` | Reopen |

- `q` matches the subject or the name anywhere, an email **only whole**,
  so the list cannot spell an address out a letter at a time, and a ticket
  number however it is typed (`BP-000042`, `bp42`, `#42`, `42`).
- `priority` is `LOW`, `NORMAL` (default), `HIGH` or `URGENT`.
- **Replying to an unassigned ticket assigns it to whoever replied**, and
  says so in the history.
- `history[].kind`: `CREATED`, `USER_MESSAGE`, `STAFF_REPLY`, `CLOSED`,
  `REOPENED`, `PRIORITY_CHANGED`, `ASSIGNED` (`detail: {from, to}`), `NOTE`
  (`note`). Append-only: the app role holds no UPDATE or DELETE on
  `support_thread_events`.
- `live_integrity_signals` is there so whoever answers "my profile is under
  review" sees why. Resolve the signal in the integrity queue; **never tell
  the candidate which rule or what was found.**

## 4. Notifications

| Event | Who | Templates |
|---|---|---|
| `applications.apply_held_for_review` | the candidate | `IN_APP_PROFILE_UNDER_REVIEW`, once a day |
| `support.user_message` | staff holding `support` | `IN_APP_SUPPORT_MESSAGE` |
| `support.staff_replied` | the candidate | `EMAIL_SUPPORT_REPLIED`, `IN_APP_SUPPORT_REPLIED` (destination `SUPPORT` with the thread id) |

Payloads carry ids only. No template carries the words of a message.

## 5. Privacy

All three tables (`support_threads`, `support_messages`,
`support_thread_events`) are ERASE in `privacy/domain.py`, deleted by
`erase_candidate` (0029, replaced in 0031 for the history), and the threads
and messages are in the export as `support` with the ticket reference, where a
staff reply says `SUPPORT`. Internal notes are not exported. Not under
RLS: candidate reads filter on the caller's id, staff reach them only through
the console.
