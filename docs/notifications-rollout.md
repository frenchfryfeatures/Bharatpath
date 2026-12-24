# Notification delivery and campaign operations

Applies to the API, worker, Beat, four web portals and the candidate mobile app through migration `0050_merge_communications`, which joins these steps (`0046_communications` to `0049_push_library`) with the course ones (`0046_course_assessments`, `0047_course_engagement`). The production rollout is separate from local verification.

## Routing

The outbox selects recipients and channel templates in [domain.py](../backend/app/modules/notifications/domain.py). [policy.py](../backend/app/modules/notifications/policy.py) sets the earliest permitted contact and topic. [delivery.py](../backend/app/modules/notifications/delivery.py) rechecks eligibility before provider submission. A new inbox template is silent on phones unless it receives an explicit push time.

| Event | Inbox | Candidate push | Email |
| --- | --- | --- | --- |
| Applied, application expired, ordinary stage movement and rejection | Yes, selected events grouped | No | No |
| Shortlisted | Yes | After five minutes if still shortlisted | No |
| Interview booked or invited | Yes | Immediate, and once booked a reminder one hour before the start | Schedule and sign-in instructions |
| Hire proposed | Yes | Immediate | Action needed |
| Employer message or support reply | Group per conversation | Two-minute grace | After four hours if unread |
| Shortlist invitation or untimed assessment | Yes | Immediate | After twelve hours if unread |
| Timed assessment | Yes | Immediate | Immediate |
| Dispute answered | Yes | Immediate | After 24 hours if unread |
| Routine receipt, complimentary access or manual payment failure | Yes | No | No |
| Automatic renewal failure or fallback to manual | Yes | Only when access ends within 24 hours. `billing.payment_failed` carries that moment as `access_until`; an event without it stays in the inbox and email | Yes, deduplicated by subscription |
| Pre-debit notice | Yes | No | Retains the existing mandatory preference exception |
| Practice feedback | Yes | Yes | No |
| Profile incomplete | One reminder | Only with the one yes, after 24 hours if still incomplete | No |
| Ongoing streak with no activity today | No | Only with the one yes, evening IST, at most twice in seven days | No |
| Course reminders: continue, finish checking out, looked at | Yes, one a day per person | Only with the one yes, silent, sharing the daily room and spacing of promotions | No |
| Employer applicants and invitation responses | Grouped | No | Optional 10 am IST applicant summary with pending work |
| Employer withdrawal, hire confirmed or disputed | Yes | No | Disputed hire only |
| Employer verification decision | Yes | No | Decision with sensitive detail kept in portal |
| College import, seats and withdrawal of consent | Yes, no student identity in withdrawal | No | No |
| College invitation | One unambiguous verified account with a live invitation | No | Original invitation to address if available |
| Staff review, dispute and support queues | Permission-based, assignee preferred for support | No | Configurable overdue support escalation |
| Privacy export ready | Yes | No | Yes |
| Admin service update | Yes | Optional for eligible candidate devices | No |
| Automatic or staff-authored marketing | No | Only with the one yes | No |

An unreachable or opted-out phone shortens the grace period for permitted fallback emails to 15 minutes. Inbox read, dismissal, expiry and applicable underlying state checks can still suppress the send. Email opt-out remains effective. Authentication mail follows the identity service. No SMS route is enabled.

## Candidate controls

Students have **one** switch, **Job suggestions, reminders and offers** (the client, 2026-12-23). It is in the Privacy Policy, directly above **Your data**: in the You tab of the app, in Profile on the website. It takes one tap and works at once. `policy.permitted` is the one rule behind it: job suggestions, course reminders, staff offers, profile reminders and streak reminders need the yes, and everything else always goes. The owner of an employer account has one control, **Daily email summary of pending applications**, on the Notifications page, because only owners are sent it. Everyone else has none.

- **The yes is `options.marketing` with `consent_version: jobs-v2`.** It is asked with an empty box beside **Allow notifications**, at sign-up in the app and on its Notifications page while alerts are off, and it is saved only with that button. Token registration, an existing reminders flag and sign-in never constitute consent. Students who signed up before this are not asked. They can use the switch.
- **The words are the consent.** `jobs-v2` is a yes to what `mobile-app/utils/offers.ts` and the website's `policy-content.ts` say. A message those words do not cover needs new words and a new version.
- **Do not make the switch harder to find or use.** Apple's App Review Guideline 4.5.4 asks for both halves: a yes in the app's own words, and a way inside the app to take it back. Name the place in the App Review notes: You, then Privacy Policy, then the switch above Your data. Google has no such rule. From 13 May 2027 the data protection law asks that taking a yes back is as easy as giving it.
- **The switch sets the older flags both ways.** On turns `nudges_enabled` and `push_enabled` on, because an older app turned alerts off for the whole account on *Not now*. Off turns `nudges_enabled` off, so the course and profile reminders in the Notifications list stop too, and leaves `push_enabled` alone, so interviews still ring.
- Turning the switch off also stops promotions that are already queued. A push the provider has accepted cannot be recalled.
- The yes carries the device's name for its clock. Chrome and Edge in India say `Asia/Calcutta`, which Debian 13, under the server's image, does not know, so `tzdata` is a dependency. Without it every such yes is refused on the live server and on no developer's machine.
- Quiet hours are 21:00 to 09:00 in the account's time zone, Asia/Kolkata if unknown. An urgent item that would expire before morning goes out at night.
- **Removed on 2026-12-23:** a switch per topic and per email, pauses of 7 or 30 days, the choice of quiet hours and the language picker (the product is English only since 2026-12-04). The server refuses those options with 422. What an account had saved under them is ignored.

## Student marketing schedule

Every new yes is on the twice-daily schedule: at most two accepted promotions a day, course reminders and staff promotions included. The expanded schedule (`jobs-v3`) is still in the server and no screen offers it. What this page says about it holds for an account that already has it. Marketing is push-only. Eligibility requires an active candidate account, an active registered device, push enabled and explicit marketing consent. A provider ticket counts towards the daily target. It cannot establish that a student saw the message. Pauses, suppressions, holdouts, quiet hours, late registration, insufficient time or provider errors can prevent reaching the target.

| Student choice | Behavior |
| --- | --- |
| Off | No automated or staff promotions, and no course, profile or streak reminder on the phone. |
| On (`jobs-v2`) | The 11:00 and 17:00 hours, at most two accepted promotions per day including staff promotions and course reminders, four hours apart. Draws on all sixteen triggers of the library (five before 2026-12-23). Streak and profile reminders are counted apart. |
| Expanded (`jobs-v3`), no screen | Six windows with at least 90 minutes between accepted promotions across automatic and direct campaigns. No daily count limit in the send gate. |
| Late evening, no screen | The expanded schedule with `quiet_start` at 22, 23 or 24. From 21:00 onwards, require recent app activity on the receiving device. |

Beat checks every 15 minutes in the account timezone. It records at most one automated intent per account, date and window. The scheduler uses morning (11:00), lunch (14:00), afternoon (17:00), evening (19:00), night (21:00) and late night (23:00) windows. Each runs until the next window or midnight. The morning, evening and first eligible late-night opportunity can use a general tip. Other periods prefer relevant actions and can fill a missed daily target. An eligible account can receive a third or later message. A skipped slot never creates a burst. Each automatic intent expires after at most 55 minutes and never later than quiet hours or midnight. The separate streak reminder keeps its own permission, activity and frequency checks.

The app checks activity on foreground entry and at five-minute intervals while active from 20:00 device time. For late opt-ins it sends the current registered token to an authenticated endpoint. The server keeps only the latest server timestamp per device and checks the configured account timezone. A signal is usable for 15 minutes. Logout, reassignment, disabled push and stale activity prevent use of that phone for late marketing. The signal indicates recent BharatPath foreground activity only. A lit display in another app is invisible to this feature. Promotions use the optional Android channel and request no sound.

### Choosing and validating a message

- Rank saved jobs closing today or tomorrow, newly published preferred roles from the last 72 hours, saved jobs, incomplete purchased courses, unfinished mock interviews, practice, optional profile help and a return after 3, 7, 14 or 30 days. A recently passed saved deadline can introduce a different live match. Use available public company and job labels after filtering unsafe text. Exclude applied jobs, negative feedback and expired or inaccessible roles.
- Require an in-progress interview started at least two hours ago for a resume prompt. A course needs a purchase, observed lesson progress, remaining published lessons and no recorded completion. A one-lesson remainder has dedicated copy. Validate the target again before sending. Taps open the specific job, course or interview session. The course screen handles lesson selection.
- Use seven days of acceptance history to avoid repeated targets and vary the topic. A new closing deadline can override a previous job suggestion. Resolve competing choices by a stable per-student, date and window selection. Use only published templates from the library. Check up to 30 days of acceptance history for the per-template cooldown.
- Course reminders (`notifications.course_nudges`, hourly) and this library never push the same course twice in seven days. A reminder about a course since bought, finished or picked up again is not pushed.
- Turning the switch off, or a change of schedule, invalidates pending automated copy chosen under the previous consent. Recheck eligibility, activity, ownership, spacing and device selection just before sending. The separate service and hiring rules remain unchanged.

## Automated notifications

Open **Admin → Communications → Automated notifications**. Filter by trigger or status and open a code. The initial library contains **240 templates**, each with a title and body in English, Hindi, Bengali, Marathi, Punjabi, Gujarati, Tamil, Telugu and Kannada. Counts include 220 marketing templates and 20 streak reminders. These are push-only. Transactional copy and one-off campaigns remain separate.

| Code prefix | Count | Eligibility |
| --- | ---: | --- |
| new-jobs | 30 | Recent role matching preferences |
| saved-jobs | 20 | Available saved job or closing deadline |
| missed | 15 | Passed saved deadline and a different available match |
| streak | 20 | The one yes, active streak at risk, 19:00–21:00 IST |
| learning | 25 | Started course with lessons remaining |
| practice | 25 | Eligible for interview practice |
| resume-mock | 15 | Interview in progress |
| profile | 20 | Missing resume with profile nudges enabled |
| apply | 15 | General application prompts |
| return | 25 | Inactivity milestones |
| weekly | 10 | General weekly review, initially Sunday and Monday |
| discover | 20 | General job, skill, interview or profile tips |

1. **Compose** edits a draft or duplicates a template under a new code. Set the trigger, eligible weekdays and windows, priority (1–100), repeat cooldown (1–30 days) and expiry (5–55 minutes). A higher priority wins among eligible templates for the same trigger. Conditional messages get first choice. General prompts rotate when the schedule allows a fallback. Keep enough general templates eligible for every day and window. Pausing all relevant templates suppresses that opportunity.
2. Change language to review each localized preview. Only job triggers allow `{role}` and `{company}`. Reserve up to 36 characters for each. Use a generic phrase when an employer name is unavailable. Staff must verify translations and ensure the copy accurately describes the trigger. A template stays in its original consent category. To change category, create a separate template and review every translation.
3. Test saved copy only with an active internal candidate device account listed in `NOTIFICATIONS_TEST_USER_IDS`. Enable campaigns for testing. Tests use sample job labels and expire in 15 minutes. An accepted test request only queues a push. Verify it on the phone.
4. A different staff member with **Approve** reviews or rejects the draft. Edits remove approval. **Send** publishes the approved revision or pauses and resumes live selection. Publishing preserves pause state. Workers recheck the revision, schedule and eligibility before submission. Already submitted pushes cannot be recalled. Load a published version into the editor and save it as a new draft to roll back copy. Do not downgrade the database to undo an edit.
5. The library shows provider acceptances, recorded push taps and notifications with a conversion over 28 days, grouped by code across revisions. Internal tests are excluded. Missing taps do not prove a message went unseen. Streak reminders do not participate in marketing conversion attribution.

### Deployment and local startup

The versioned [seed](../backend/alembic/assets/push_v1.json) ships inside the Alembic directory. The UAT and production Compose migration job runs `alembic upgrade head` before API, worker and Beat startup. Deploy the matching admin web build to each environment. No manual catalog upload or startup reseed is needed. Each database owns its edits, approvals, pauses and version history. Editing UAT does not publish to production. Ship later baseline changes in a new migration with an explicit policy for preserving staff changes.

Local reset and CI apply the same migrations. For existing developer databases the API and full-stack launch scripts also run an upgrade for matching loopback URLs in local mode. Other setups use the normal Alembic upgrade with the migrator role. Run exactly one Beat scheduler to exercise automatic scheduling. The local worker launcher alone runs the outbox relay. Use disposable accounts and simulated providers in development.

Check `SELECT count(*) FROM notification_automation_versions WHERE revision=1 AND publisher IS NULL` for 240 seeded versions after deployment. Verify the library, a draft, the review flow and one internal-device preview. Exercise a paused template and a previously queued revision before enabling wider traffic. Take a backup first. Downgrading `0049_push_library` drops the entire library and publication history.

## Admin workflow

1. Grant the minimal staff permissions under Communications. History requires `communications.view`. Draft, preview and test require `communications.compose`. Review requires `communications.approve`. Publish, pause, resume and cancel require `communications.send`. Inspecting recipient rows requires both `communications.recipients` and `candidate_contact.view`. High-risk actions follow the staff step-up checks.
2. Open **Admin → Communications** or start from the candidate drawer. Select service or marketing. Use an exact email or account ID, selected accounts, or one of the predefined portal audiences. For a service recipient without a phone, explicitly select inbox only. Marketing is restricted to candidates. Never use a service notice to advertise.
3. Preview each platform and check the audience, exclusions, destination, timing, title, body and reason. Schedule inputs use the operator's local time. Keep personal details out of the reason and copy. Each draft freezes the selected accounts and copy. Cancel and create a new draft for revisions.
4. For bulk pushes, send a test to a registered internal candidate outside the audience and wait for provider acceptance. Review on a device before publishing. A different staff member approves free text and promotions. Only the exact pre-reviewed English single support follow-up with no custom translations can skip this review when an unread staff reply exists.
5. Publish or schedule. The worker releases at most 250 accounts per campaign per pass. Pause or cancel remaining work from history. An already submitted push cannot be recalled. A released inbox notice remains in the inbox. Reusing the same service case reference for one account blocks a second push for 24 hours. A separate service limit allows two in seven days.
6. Expand any campaign for counts, timing, first-hour and first-day opens, and a paged recipient search. Filter by activity, receipt, failure or exclusion. Report access is audited. Account erasure removes recipient records, so historical counts may decrease.

| Measurement | Interpretation |
| --- | --- |
| Accepted | Expo returned a ticket for a device. A later error is possible. |
| Positive receipt | Expo returned a successful receipt. No proof of display or reading. |
| Inbox shown | The active client reported at least half the notice visible for one second. No read marker is created. |
| Opened | Authenticated inbox action or validated tap, counted once per recipient. |
| Push tap | Authenticated tap on a submitted, unexpired push for that account. |
| Marked read | Includes bulk read and dismissed items. Separate from a confirmed open. |
| No display or open recorded | May include unsubmitted, failed, offline or older clients. Lock-screen attention cannot be measured. |
| Open rate | Unique opens divided by all selected accounts. Tap rate uses accepted accounts. |

## Deployment and verification

- On a reporting copy, run `python -m scripts.notification_baseline` from backend. The read-only 28-day report groups historical decisions, ticket and receipt counts, daily volume and proposed routes by source event. Compare like units. Projected route counts are before fan-out and eligibility checks. No recipients, text or device tokens are printed.
- Stop legacy delivery workers before migrating. Apply through 0050 before starting the new API and workers. Confirm the released app shows the sign-up box and the switch before enabling promotions. Take a backup, run `python -m alembic upgrade head`, then deploy matching API, workers, Beat, web and mobile clients. Migration `0046_communications` skips pre-cutover pending push attempts. Review any outstanding time-sensitive messages before switching. Avoid concurrent old and new scanners.
- Set `NOTIFICATIONS_CAMPAIGNS_ENABLED=false` and `NOTIFICATIONS_MARKETING_ENABLED=false` for a staged deployment. Both default to true in code. The second also keeps course reminders off phones; they still reach the inbox. To stop those, insert version 2 of the config key `notifications.course_nudges` with `{"enabled": false}`. They start with the first deployment, and the first run also reaches people who went quiet long ago. Set `NOTIFICATIONS_TEST_USER_IDS` to comma-separated internal candidate UUIDs and configure staff grants. The default audience ceiling is 10,000 accounts via `NOTIFICATIONS_AUDIENCE_LIMIT`. Keep `NOTIFICATIONS_ESCALATION_HOURS=0` until a support threshold and owners are agreed. Restart affected processes after settings changes.
- Enable staff campaigns in staging. Check candidate, employer, college and admin inbox routes with separate accounts. Verify wrong-account and withdrawn access, masked lookup, forbidden actions, independent approval and retry idempotence. Use installed Android and iOS builds for foreground, background, cold-start, quiet channel, revoked permission, account switch and device reassignment checks. Verify actual email provider delivery and suppression handling with controlled addresses.
- Enable marketing for consenting pilot accounts in an isolated environment. Confirm both local slots, withdrawal, expiry and shared manual budget before production activation. Monitor queue age, receipt errors, invalid devices, duplicate attempts, opt-outs and delayed critical alerts. Stop on cross-account exposure, missing consent, duplicate slot, or interference with critical notifications.
- To halt new campaigns, pause active sends and disable the relevant flags. Preserve the database for reconciliation. Prefer a forward repair. Downgrading to `0045_job_ranking` drops campaign, engagement and consent history, so it is only suitable with a tested restore plan.

## Language and campaign review

No screen changes the account language: the product is English only since 2026-12-04, and the pickers went with the settings page. The server still takes `locale`. New notifications use the account's language: English, Hindi, Bengali, Marathi, Punjabi, Telugu, Tamil, Gujarati or Kannada. Existing inbox entries retain the text they received. Locale files include the notification catalog, sixteen rotating tips and a job-specific promotion. Generic phone copy omits private details. The account language does not translate user-authored messages, staff tools, the rest of the app, or authentication mail.

A campaign needs a default English title and message. Enter other versions in the composer, preview each one and review the fallback count. Missing versions use English. The server validates each version, freezes the chosen language and text at draft creation, and shows the variants to reviewers. The report uses the language of the copy, including fallback. A later account language change applies to future drafts. The bulk-push gate requires an accepted internal test for the draft. It does not certify every translation. Select and test each language before approving. Never enter private case text in any language.

## Reading marketing results

Open **Admin → Communications → Marketing conversions**. Select 7, 28 or 90 days. The reporting endpoint is `GET /api/v1/admin/communications/outcomes?days=28` with `communications.view`. Expand a campaign to review results by language or use the restricted recipient view to inspect individual conversions and timestamps. Access to the aggregate alone does not reveal recipient identities.

- The report groups releases by local window or staff promotion, variant, destination and copy language. A release is an eligible intent. A provider ticket counts as accepted even if a later receipt reports an error. A repeat is an accepted promotion after the first for that account within the reporting period. Opt-outs associate the first withdrawal within 48 hours with the most recent acceptance in the window. This association cannot establish why someone opted out.
- A qualifying backend action is credited to the latest matching authenticated marketing tap in the preceding 48 hours. The action must commit. A rollback also rolls back attribution. SQL errors isolated by the analytics savepoint emit `notification_attribution_failed`. Investigate missing data before interpreting a change.
- The jobs board counts a saved job or submitted application. A single-job recommendation requires the same job ID. Practice counts new sessions and session completions separately, courses count newly completed lessons, and profile counts a confirmed resume. A targeted course or in-progress interview requires a matching target. A profile visit or an ordinary profile edit alone does not count. Each action type counts once per notification. One notification with two actions counts as one conversion. Converted people are distinct within each row and may appear in other rows. Recent sends can still convert.
- `NOTIFICATIONS_HOLDOUT_PERCENT=0` keeps all eligible windows available to every eligible account. Optionally set 1–30 for a controlled pilot. Keep the value and measurement dates fixed. The same accounts are withheld from automatic and staff marketing using a stable UUID assignment. Service notices are unaffected. Compare accounts with at least one of the six actions during the 48 hours after their first eligible automated slot in the selected period. Organic actions count in both groups. Only complete windows appear. Allow the final windows to mature before changing the flag. The percentage-point difference is descriptive. Do not claim a proven lift from taps, a small sample or a changing cohort.

## Automated delivery feedback

This path covers product emails sent through the notification SES adapter after activation. It excludes Cognito, payment-provider messages, earlier email history and providers without an SES message ID. No public webhook is required.

1. Configure the existing SES identity and sender in the matching AWS region. Enable `enable_notification_feedback` in the environment's Terraform variables. Set `notification_feedback_alarm_topic_arn` to an existing operations SNS topic with a working CloudWatch publish policy and on-call subscription. Without it alarms have no notification action. Review an environment-specific plan before applying. A missing email identity leaves the resources disabled.
2. Provision the configuration set, SNS destination, encrypted queue, dead-letter queue, scoped IAM grants and CloudWatch alarms. Verify the SES source account and configuration set restrictions, private SNS-to-SQS access and application role. Restrict administrative topic publishing and queue access. The worker must reach SES and SQS. Keep raw SNS message delivery off.
3. Read `terraform output -json notification_feedback_environment`. Supply `NOTIFICATIONS_FEEDBACK_QUEUE_URL`, `NOTIFICATIONS_FEEDBACK_TOPIC_ARN` and `NOTIFICATIONS_SES_CONFIGURATION_SET` with `NOTIFICATIONS_EMAIL_PROVIDER=ses` and `NOTIFICATIONS_EMAIL_FROM`. Generate an independent high-entropy secret of at least 32 characters and inject `NOTIFICATIONS_FEEDBACK_SECRET` from secret storage into all senders and consumers. Keep the key stable and backed up. Losing or changing it prevents matching earlier sends and suppressions. The key stays outside Terraform state and source control.
4. Start matching workers and one Beat scheduler. The task `notifications.ses_feedback` polls every minute for up to 100 events per run. Reconcile staging simulator results with the dashboard, queue logs and subsequent send decisions. Each event needs the configured topic and set, SES message ID, one recipient and matching keyed address digest. Events are acknowledged only after commit. Unknown or malformed events retry and move to the dead-letter queue after five receives. Review and reconcile them privately. Never paste raw messages, addresses or receipt handles into tickets. Confirm the queue policy before any operator replay.
5. A permanent bounce or complaint blocks future notification emails to the matching address, including roster invitations and pre-debit mail. Changing to a different address permits delivery subject to other settings and suppressions. Temporary or undetermined bounces are counted without permanent blocking. Duplicate or lower-priority events cannot clear a hard stop. The report shows one strongest outcome per send. Delivery feedback does not confirm a person read an email. Automatic blocks rely on the original notification rows. Account erasure or pruning can remove that evidence. Review retention and provider-level suppression before enabling cleanup. No retroactive reconstruction is performed.
6. Watch queue age at five minutes, any dead letters, SES acceptance versus feedback, and worker errors. Reconcile both `pre_debit_email_feedback` and `pre_debit_email_suppressed` with the billing owner using notification IDs. The dashboard counts failed and blocked pre-debit emails. Follow the approved alternate contact process for these cases. Do not bypass suppression. If ingestion fails, pause affected sends until reconciliation. Preserve the secret, ledger and queues during recovery. A downgrade below `0047_notification_outcomes` removes feedback and conversion records and translated variants.

Review [SES event structures](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html) and [SNS queue permissions](https://docs.aws.amazon.com/sns/latest/dg/subscribe-sqs-queue-to-sns-topic.html) when matching the deployed configuration.

## Local verification

- Use a disposable PostgreSQL database migrated to head, non-production Redis or a test double, an in-memory task broker and no live delivery credentials. Run `python -m pytest tests/unit tests/integration/test_automation_library.py tests/integration/test_communications.py tests/integration/test_evening_marketing.py tests/integration/test_notification_choice.py tests/integration/test_notification_outcomes.py tests/integration/test_notifications.py tests/invariants/test_admin_console.py tests/invariants/test_route_authorisation.py` from backend. Include the saved-job, application, interview, resume and course integration suites for changes to action tracking.
- In frontend run both `npm test` and `node --test tests/*.test.mjs`. The second command includes the switch in the Privacy Policy, the employer summary and dashboard rendering checks. In mobile-app run `npm test` for the sign-up box, the switch, registration and notification routes. Run `npx tsc --noEmit` in each client.
- In a disposable Terraform configuration copy, run `terraform init -backend=false` and `terraform validate`. Offline validation checks syntax and provider schemas. It does not exercise deployed AWS permissions.
- Local tests use fake provider responses. Successful simulation does not verify physical device delivery or the deployed SES event chain.

## Release gates still requiring deployment access

| Gate | Evidence required before enabling production traffic |
| --- | --- |
| Data and safety | Reviewed 28-day baseline, consent and copy approval, working pause controls, capacity and opt-out thresholds, agreed retention and staff access. |
| Database and deployment | Backup and tested restore, migration lock-time check on a sized copy, matching API and workers, one scheduler, correct feature flags and monitored queue latency. |
| Languages | Native-speaker sign-off for all eight non-English catalogs, review of regional campaign variants, fallback counts and text clipping checks. |
| Mobile and web | Staging smoke tests in each portal plus installed Android and iOS builds. Verify device ownership, permission changes, foreground, background and cold starts, correct routes, taps and successful conversions. |
| Email | Staging SES simulator delivery, bounce and complaint, duplicate events, changed address, alarm delivery, failed mandatory notice reconciliation and provider production access. |
| Marketing | Pilot with internal opt-ins across both local windows and manual promotions. Confirm opt-out and quiet-hour behavior, exposure limits, throughput and no impact on time-critical work. A real comparison needs a stable experiment and mature windows. |
