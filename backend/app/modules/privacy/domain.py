"""privacy - pure domain logic

Export and deletion requests, DSR tracking.

No I/O. No database, no HTTP, no clock, no randomness that is not passed in.
mypy runs in strict mode here and import-linter forbids I/O imports, because
this is the layer the invariant property tests exercise directly.

**This file is the deletion policy, written down.** The client's answer was
*"do full delete for them"*, with one carve-out we raised and they confirmed:
financial and audit records survive,
because statutory retention and PRD rule 9 both outrank a deletion request.
Every table in the schema is named in `ERASURE_PLAN` below with what happens to
it and why, and `tests/invariants/test_erasure_plan.py` fails the build when a
new table is added without that decision being taken. A table nobody classified
is a table that quietly survives an erasure, and nobody finds out until a
regulator asks.

**What is still owed** is the *period*: how long a retained financial or audit
row lives before it too is destroyed. That is counsel's, it has never landed
(blockers B3), and `RETENTION_POLICY_VERSION` says so in a string a test
asserts on. Nothing here guesses it - retained rows are retained indefinitely
until somebody with the authority to say otherwise says otherwise.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Final

# ---------------------------------------------------------------------------
# The request itself
# ---------------------------------------------------------------------------

DSR_TYPES: Final = ("EXPORT", "DELETE")
DSR_STATES: Final = ("RECEIVED", "PROCESSING", "COMPLETED", "REJECTED")

#: The state machine, generated into the database guard by the baseline
#: migration so this table and `guard_dsr_request_write` cannot disagree --
#: the same arrangement the application, payment, interview and roster
#: machines use. RECEIVED may be rejected outright (a business user asking for
#: deletion, today); PROCESSING may fail back to RECEIVED so a retried task is
#: not a dead end. COMPLETED and REJECTED are terminal, and `completed_at` is
#: a latch, so "we deleted your data" can never be un-said.
STATE_TRANSITIONS: Final[Mapping[str, tuple[str, ...]]] = {
    "RECEIVED": ("PROCESSING", "REJECTED"),
    "PROCESSING": ("COMPLETED", "REJECTED", "RECEIVED"),
    "COMPLETED": (),
    "REJECTED": (),
}

#: How long we give ourselves to answer. **Ours, not a statute**: the DPDP Act
#: leaves the period to the rules, which are not notified, so this is a
#: commitment we can keep rather than a number we read somewhere. It is
#: surfaced to the requester (SRS 2.13.2) precisely so it is a promise.
RESPONSE_DAYS: Final = 30

#: A deletion is not instant, and that is deliberate. The window is a
#: cooling-off period in which the candidate can withdraw the request --
#: erasure has no undo, and a person who taps the wrong button at midnight
#: should not lose their CV, their score and their applications by morning.
#: The account stays usable for the duration -- locking it would also lock
#: them out of withdrawing -- and nothing escapes by being written late: the
#: cascade runs in one transaction, over whatever exists when it runs.
DELETION_GRACE_HOURS: Final = 24

#: A deletion claimed this long ago and not finished was cut off: the server
#: stopped, or the database went away before it could be put back. The sweep
#: takes it up again. Every step of an erasure can be done twice.
ERASURE_CUT_OFF_AFTER: Final = timedelta(hours=1)

#: A presigned URL over an export lives minutes, not days. It is a bearer
#: token for the whole of somebody's personal data: anyone holding the link
#: has it, so the link is worth less the shorter it lives.
EXPORT_URL_TTL_SECONDS: Final = 600

#: And the archive itself is not kept. Long after the requester has downloaded
#: it, a full copy of their data would sit in a bucket earning nothing but
#: risk. The lifecycle rule that enforces this in S3 is owed with the rest of
#: the retention work (blockers B3/E22); until it exists the sweep deletes the
#: object and clears the key.
EXPORT_RETENTION_HOURS: Final = 48

#: Bumped when the dispositions below change. Stored on every completed
#: request, so "what policy was this person erased under?" has an answer years
#: later -- the same reason a score stores `algorithm_version`.
#:
#: **It starts `placeholder-` on purpose.** The dispositions are ours, read off
#: the client's answer and our own reading of the carve-out; the retention
#: *periods* are counsel's and have never arrived. A test asserts the prefix,
#: so the day this becomes the client's policy is a decision somebody takes
#: deliberately, exactly like the placeholder pricing and the consent wording.
RETENTION_POLICY_VERSION: Final = "placeholder-2026-09-17"


class DsrError(StrEnum):
    """Refusal codes. Strings the four client teams render in-language."""

    ALREADY_OPEN = "dsr_request_already_open"
    DELETION_REQUIRES_SUPPORT = "dsr_deletion_requires_support"
    NOT_WITHDRAWABLE = "dsr_request_not_withdrawable"
    NOT_READY = "dsr_export_not_ready"
    EXPIRED = "dsr_export_expired"


def due_at(*, requested_at: datetime, response_days: int = RESPONSE_DAYS) -> datetime:
    """When this request must be answered by.

    Computed from a passed-in clock, never `now()`, so the task that ages a
    request in a test and the route that creates one in production run the
    same arithmetic.
    """
    return requested_at.astimezone(UTC) + timedelta(days=response_days)


def erasable_at(*, requested_at: datetime, grace_hours: int = DELETION_GRACE_HOURS) -> datetime:
    """The first moment a deletion request may actually destroy anything."""
    return requested_at.astimezone(UTC) + timedelta(hours=grace_hours)


def may_transition(*, current: str, target: str) -> bool:
    return target in STATE_TRANSITIONS.get(current, ())


# ---------------------------------------------------------------------------
# The erasure plan
# ---------------------------------------------------------------------------


class Disposition(StrEnum):
    """What an erasure does to one table."""

    #: Rows belonging to the person are deleted outright.
    ERASE = "ERASE"
    #: The row survives with every identifying column cleared. Exactly one
    #: table is in this category -- `users` -- and that is the design: it is
    #: the anchor every retained financial and audit row points at, so
    #: emptying it once pseudonymises all of them at a stroke.
    ANONYMISE = "ANONYMISE"
    #: Kept whole, under the carve-out. Financial records, or the audit trail.
    RETAIN = "RETAIN"
    #: Holds no personal data of a candidate: reference data, an employer's or
    #: a college's own record, or a row whose payload carries ids only.
    NOT_PERSONAL = "NOT_PERSONAL"
    #: Personal, but it removes itself: a TTL column and a sweep already
    #: destroy it without anybody asking.
    SELF_EXPIRING = "SELF_EXPIRING"


@dataclass(frozen=True, slots=True)
class TablePlan:
    """One table's disposition, and the sentence justifying it.

    `link` is the column that ties a row to the person, or None when the
    disposition needs no link (nothing is deleted). It is not used to build
    SQL -- the erasure statements are written out longhand in the migration,
    because a cascade assembled from a table of column names is a cascade
    nobody can read before running it. It is here so the completeness test can
    check that a table claiming to be reachable actually has the column.
    """

    disposition: Disposition
    link: str | None
    why: str


def _erase(link: str, why: str) -> TablePlan:
    return TablePlan(Disposition.ERASE, link, why)


def _retain(why: str, link: str | None = None) -> TablePlan:
    return TablePlan(Disposition.RETAIN, link, why)


def _not_personal(why: str) -> TablePlan:
    return TablePlan(Disposition.NOT_PERSONAL, None, why)


#: **Every table in the schema, classified.** Adding a table without adding it
#: here fails `tests/invariants/test_erasure_plan.py`, which reads the live
#: database rather than this file.
ERASURE_PLAN: Final[Mapping[str, TablePlan]] = {
    "profile_insight_events": _erase(
        "candidate_id", "Personal activity receipts expire after a year and are removed on erasure."
    ),
    "profile_insight_receipts": _erase(
        "candidate_id", "Short-lived personal search receipts are removed on erasure."
    ),
    "profile_insight_days": _erase(
        "candidate_id", "Candidate-linked daily activity is removed on erasure."
    ),
    "profile_insight_rollup": _not_personal(
        "Only the global summary job timestamp; no person is named."
    ),
    "profile_insight_anonymous_totals": _not_personal(
        "Lifetime anonymous metric totals, without candidate, actor or company identifiers."
    ),
    # -- the anchor ------------------------------------------------------
    "users": TablePlan(
        Disposition.ANONYMISE,
        "id",
        "Phone and email are cleared, the Cognito subject is replaced by its "
        "SHA-256 so a still-valid token is refused rather than signed up again, "
        "and the row is marked DELETED. The row itself stays because every retained payment and "
        "audit row points at it; emptied, that id identifies nobody, which is "
        "the non-reversible pseudonymisation promised to the client, done "
        "once instead of rewritten across an append-only trail.",
    ),
    # -- the person's own content: erased --------------------------------
    "candidate_profiles": _erase("user_id", "Their name, location and career profile details."),
    "personal_codes": _erase("user_id", "Public invite code."),
    "referral_journeys": _erase("referrer_id", "Remove tracking for either participant."),
    "referral_rewards": _retain("Payment-linked reward ledger, without names or tracking."),
    "resume_files": _erase("user_id", "The uploaded CV. The S3 object goes with the row."),
    "resume_checkpoints": _erase("user_id", "Saved profile snapshots, labels and bookmarks."),
    "resume_score_usage": _erase("user_id", "Monthly scoring reservations and outcomes."),
    "resume_versions": _erase("user_id", "Parsed CV content, every version in the chain."),
    "resume_builder_drafts": _erase(
        "user_id",
        "The resume they were building, and when they downloaded it (2026-10-13). "
        "A pushed draft's PDF is a `resume_files` object and goes with that row.",
    ),
    "support_threads": _erase(
        "user_id", "Their conversations with support (2026-11-26): subjects and state."
    ),
    "support_thread_events": _erase(
        "thread_id",
        "Their tickets' history (2026-11-27): when each was opened, answered, "
        "closed, triaged, and staff's internal notes about them.",
    ),
    "support_messages": _erase(
        "thread_id",
        "Their words to support, and ours to them, in their conversations. Staff "
        "replies go too: they are part of the person's conversation.",
    ),
    "scores": _erase(
        "user_id",
        "A score is derived entirely from a CV, and carries the model's "
        "reading of that CV on the row. The app role has no DELETE here "
        "(invariant 3), which is why erasure runs as `erase_candidate`.",
    ),
    "resume_extractions": _erase(
        "cache_key",
        "Content-addressed and shared, so it is deleted only when no other "
        "candidate's score still references the key. It holds no text, but "
        "`extracted_features` is the model's account of a person's career.",
    ),
    "integrity_signals": _erase("candidate_id", "Findings about their CV, quoting it as evidence."),
    "integrity_checks": _erase("candidate_id", "The record that their CV was checked."),
    "device_checks": _erase("user_id", "Their device and network, measured before an interview."),
    "questionnaire_responses": _erase("user_id", "Their answers. Worth no points; still theirs."),
    "user_streaks": _erase("user_id", "When they opened the app."),
    "streak_point_events": _erase("user_id", "The same, itemised."),
    "streak_activity_days": _erase(
        "user_id", "Which days they opened the app, the last year of them."
    ),
    "user_photos": _erase(
        "user_id",
        "Their face (2026-10-09). The object goes first, with the CV and the "
        "recordings, because the key is on this row.",
    ),
    "organisation_logos": _not_personal(
        "An employer's or a college's logo: the organisation's, shown to "
        "candidates on purpose. `updated_by` names a member, as `created_by` "
        "does elsewhere, and is not the row's subject.",
    ),
    "candidate_search_documents": _erase(
        "user_id",
        "The employer-facing projection of them. Written only by a trigger on "
        "`scores`, so deleting the scores is not enough on its own.",
    ),
    "applications": _erase(
        "candidate_id",
        "Their applications, and with them the employer's view of them. Not a "
        "financial record and not the audit trail, so the carve-out does not "
        "reach it -- but it is the one erasure that removes something from a "
        "third party's workspace, and counsel should look at it (blockers B3).",
    ),
    "employer_shortlists": _erase(
        "candidate_id",
        "That an organisation kept them from search, or invited them to a job, and "
        "their answer (2026-10-05). About the person, in a third party's workspace, "
        "like their applications; deleted before the applications an accepted "
        "invitation points at.",
    ),
    "other_submissions": _erase(
        "user_id",
        "An industry, department, role category or job role they typed as "
        "'Other' (0023), in their own words, waiting for staff. Theirs: deleted, "
        "and in the export (BP-38). An option staff approved from it is the "
        "catalogue's and stays -- it names nobody.",
    ),
    "education_other_submissions": _erase(
        "user_id",
        "A qualification, course or specialisation they typed as 'Other' (0025). "
        "Same reasoning as other_submissions.",
    ),
    "job_exposures": _erase("candidate_id", "Job impressions, opens and private preferences."),
    "job_vectors": _not_personal("Public listing content only."),
    "saved_jobs": _erase(
        "candidate_id",
        "The jobs they bookmarked on the board (2026-12-01): what they were "
        "looking for. Theirs alone -- no employer ever reads the table.",
    ),
    "candidate_employer_blocks": _erase(
        "candidate_id",
        "The companies they asked not to hear from (2026-12-29). Theirs alone.",
    ),
    "application_events": _erase(
        "application_id",
        "The stage history of an erased application, including an employer's "
        "private notes about the person.",
    ),
    "interview_sessions": _erase("user_id", "A mock interview they sat."),
    "ai_interviews": _erase(
        "candidate_id",
        "An employer's invitation to an AI Interview (2026-12-24), what they agreed to and "
        "when. The recordings are S3 objects whose keys follow from these rows, and go first. "
        "The employer loses them that day, as it loses the application.",
    ),
    "ai_interview_answers": _erase(
        "candidate_id",
        "The questions put to them, some written from their CV, and what was heard of the "
        "answers while the interview was running.",
    ),
    "ai_interview_reviews": _erase(
        "candidate_id",
        "What they said in an employer's AI Interview, in text, and the feedback AI wrote "
        "for that employer (2026-12-30). The employer loses both that day.",
    ),
    "interview_answers": _erase(
        "session_id", "Recordings of their voice. The S3 objects go with the rows."
    ),
    "interview_transcripts": _erase("answer_id", "Their words, transcribed."),
    "interview_session_questions": _erase(
        "session_id",
        "The questions a session put to them, written from their CV and onboarding "
        "answers (2026-09-29), so they describe the person. A question read aloud "
        "(2026-10-16) is an S3 object whose key follows from the row, and goes with it.",
    ),
    "interview_evaluations": _erase("session_id", "Feedback written about them."),
    "interview_agreements": _erase("user_id", "Versioned interview checkbox submissions."),
    "interview_video_consents": _erase(
        "user_id",
        "That they agreed to the camera in one interview, to which wording, and what they "
        "asked not to be judged on (2026-12-23).",
    ),
    "interview_photo_sets": _erase(
        "session_id",
        "What was seen in the photos of one answer (2026-12-23). The photos are deleted once "
        "reviewed; any still there are S3 objects whose keys follow from the row, and go "
        "with it.",
    ),
    "interview_checkout_notices": _erase("user_id", "What they were told before paying."),
    "notification_automations": _retain(
        "Staff template configuration and approval state. Student deliveries are stored separately."
    ),
    "notification_automation_versions": _retain(
        "Staff publication history for automated copy. Contains no student recipient links."
    ),
    "notification_campaigns": _retain(
        "Staff-authored campaign revisions and approval history. Recipient links and delivery "
        "evidence are erased with notifications. No recipient lists are stored here."
    ),
    "notifications": _erase("user_id", "Messages addressed to them, with what was rendered."),
    "push_deliveries": _erase("notification_id", "Attempts to alert their registered phones."),
    "push_devices": _erase("user_id", "Their phone push tokens and installation records."),
    # 2026-11-19: access management. A candidate never holds a staff role.
    "staff_roles": _not_personal("A named set of console permissions."),
    "staff_role_permissions": _not_personal("Which permissions a custom role grants."),
    "staff_role_assignments": _retain(
        "Who on our staff could see and do what, when, and who granted it: the security "
        "record behind every audited console action. Never a candidate's."
    ),
    "application_messages": _erase(
        "application_id",
        "An employer's messages to them about an application (2026-09-29): invitations "
        "addressed to a person, erased with the application they rode on.",
    ),
    "course_lesson_progress": _erase(
        "user_id", "How far they got through each lesson, and when they watched it."
    ),
    "course_assessment_attempts": _erase(
        "user_id",
        "Each try at an assessment, and how it went (2026-12-21). The app role holds "
        "no DELETE; the erasure function removes them.",
    ),
    "course_assessment_answers": _erase(
        "attempt_id",
        "What they answered to each question of an attempt, reached through the "
        "attempt it belongs to.",
    ),
    "course_assessment_resets": _erase(
        "user_id", "That staff gave them a fresh round on an assessment."
    ),
    "course_views": _erase(
        "user_id", "Which courses they looked at without buying, as two dates (2026-12-22)."
    ),
    "course_nudges": _erase(
        "user_id",
        "Course reminders we sent them. The app role holds no DELETE; the erasure "
        "function removes them.",
    ),
    "notification_preferences": _erase("user_id", "Their choices about being contacted."),
    "notification_suppressions": _erase("user_id", "Our decision to stop contacting them."),
    "profile_nudges": _erase("user_id", "Nudges we sent them."),
    "student_consents": _erase(
        "candidate_id",
        "What they agreed to let a college see. Revoking is the student's act "
        "and erasure is the strongest form of it; the seat releases by trigger.",
    ),
    "college_seat_assignments": _erase("candidate_id", "Their seat on a college's plan."),
    "memberships": _erase("user_id", "Their CANDIDATE membership; the account is gone."),
    "entitlements": _erase(
        "user_id",
        "What they could currently use. The payment that granted it is kept; "
        "the access it granted is not a financial record.",
    ),
    "course_completions": _erase(
        "user_id",
        "That they finished the course. An achievement record about a person, "
        "not a receipt -- the purchase beside it is the receipt, and stays. "
        "Score-moving, so the app role holds no DELETE here either.",
    ),
    "disputes": _erase(
        "raised_by",
        "Their complaint, in their words. Flagged with `applications` for "
        "counsel: it is also our record of how we handled a case.",
    ),
    "dsr_requests": _retain(
        "The record that an erasure was requested and carried out, which is "
        "the evidence we complied. It holds no personal data: a user id, two "
        "dates and a policy version.",
        link="user_id",
    ),
    # -- the carve-out: financial ----------------------------------------
    "ai_interview_checkouts": _retain(
        "What an employer was shown and agreed to pay for (2026-12-24). Names the "
        "organisation's staff member who opened it, never a candidate."
    ),
    "ai_interview_packages": _retain("What a verified payment bought an employer. A receipt."),
    "payments": _retain("Statutory retention on financial records.", link="user_id"),
    "payment_callbacks": _retain("The gateway's own words about a payment. Dispute evidence."),
    "course_purchases": _retain("A receipt.", link="user_id"),
    "interview_purchases": _retain("A receipt.", link="user_id"),
    "subscriptions": _retain(
        "A tenure of paid access, and what was charged for it.", "subscriber_id"
    ),
    "subscription_events": _retain("How that tenure moved. Append-only."),
    "upi_mandates": _retain("A standing authority to debit, and its life.", "registered_by"),
    "mandate_debit_notices": _retain("Proof the payer was told before being debited."),
    "discount_redemptions": _retain(
        "That a code was used on a payment, and what it took off. Part of the "
        "record of what was charged, beside the payment it priced.",
        link="user_id",
    ),
    # -- the carve-out: audit --------------------------------------------
    "audit_events": _retain(
        "PRD rule 9 and invariant 7'. Deleting these destroys the evidence "
        "that every reveal of this person's data was lawful, which harms "
        "their position as much as ours.",
        link="actor_id",
    ),
    "candidate_view_events": _retain(
        "Which employer opened this candidate, and when. Same reason, and it "
        "is the one place that record exists.",
        link="candidate_id",
    ),
    # -- not the candidate's ---------------------------------------------
    # -- the job and education catalogues (0023, 0025) -------------------
    "industries": _not_personal("The job taxonomy: reference data. Staff columns only."),
    "departments": _not_personal("The job taxonomy: reference data. Staff columns only."),
    "role_categories": _not_personal("The job taxonomy: reference data. Staff columns only."),
    "job_roles": _not_personal("The job taxonomy: reference data. Staff columns only."),
    "government_job_sources": _not_personal("Public recruitment website directory. No user data."),
    "external_job_sources": _not_personal(
        "Approved public company career boards configured by staff. No personal data."
    ),
    "external_jobs": _not_personal(
        "Public vacancy listings imported from company career sites, with contact details stripped."
    ),
    "external_job_runs": _not_personal(
        "Per-source ingestion run outcomes and counts. Holds no personal data."
    ),
    "external_places": _not_personal(
        "Indian city names seen on public job postings, or added by staff. No personal data."
    ),
    "external_job_clicks": _not_personal(
        "Daily outbound apply-click counts per listing and portal surface, with no user identifier."
    ),
    "industry_department_priority": _not_personal("Ordering of the job taxonomy."),
    "taxonomy_revision": _not_personal("A counter the catalogue bumps on every change."),
    "qualifications": _not_personal("The education taxonomy: reference data."),
    "education_courses": _not_personal("The education taxonomy: reference data."),
    "specializations": _not_personal("The education taxonomy: reference data."),
    "course_specializations": _not_personal("Which specialisations a course offers."),
    "tenants": _not_personal("An organisation."),
    "discount_codes": _not_personal(
        "A code staff created. Names the member of staff who made it, never a payer."
    ),
    "search_filter_options": _not_personal(
        "A skill or a city name staff curate for the search filters. Names the member of "
        "staff who changed it, never a candidate."
    ),
    "tenant_suspensions": _not_personal("Our decision about an organisation, taken by staff."),
    "employer_searches": _not_personal(
        "Recruiter-owned filters. Contains no candidate records, result ids or raw prompts."
    ),
    "employers": _not_personal("An organisation's profile."),
    "colleges": _not_personal("An organisation's profile."),
    "college_seats": _not_personal("A block of seats on a college's plan; no student on the row."),
    "jobs": _not_personal("An employer's advertisement."),
    "kyb_submissions": _not_personal("An organisation's verification, submitted by its staff."),
    "kyb_documents": _not_personal("An organisation's documents."),
    "kyb_reviews": _not_personal(
        "A reviewer's decision on an organisation's verification, and the answers "
        "it was made on (2026-10-10). `reviewed_by` names our staff, not the subject."
    ),
    "roster_imports": _not_personal("A college's upload, by its staff."),
    "roster_entries": TablePlan(
        Disposition.RETAIN,
        None,
        "A contact a college supplied about its own student. **It carries no "
        "link to an account** -- deliberately, because a college must never "
        "learn who has one (SRS 1.15) -- so finding it would require "
        "exactly the match the design forbids. It is the college's record to "
        "erase, and a request against us cannot reach it. Named for counsel.",
    ),
    "referral_codes": _not_personal("A college's credential; who used it is a consent row."),
    "plans": _not_personal("The catalogue."),
    "ai_interview_products": _not_personal("The price list of AI Interview packages."),
    "ai_interview_setups": _not_personal("The language of one job's AI Interviews."),
    "ai_interview_questions": _not_personal(
        "An employer's own questions for a job, asked of every applicant alike. "
        "`created_by` is the employer's staff."
    ),
    "courses": _not_personal("The catalogue."),
    "course_modules": _not_personal(
        "The course's sections, built by staff. Names the member of staff who made one."
    ),
    "course_lessons": _not_personal(
        "The course's videos, built by staff. The uploaded file is course material, not a person's."
    ),
    "course_settings": _not_personal("How a course shares out progress, set by staff."),
    "course_assessments": _not_personal(
        "The course's assessments, built by staff. Names the member of staff who made one."
    ),
    "course_assessment_versions": _not_personal(
        "The questions and the answer key, written by staff. Course material, not a "
        "person's. Names the member of staff who saved one."
    ),
    "interview_products": _not_personal("The catalogue."),
    "config_values": _not_personal("Configuration."),
    "outbox": _not_personal("Event payloads carry identifiers only, never names or contacts."),
    "idempotency_keys": TablePlan(
        Disposition.SELF_EXPIRING,
        None,
        "Unused: nothing writes this table (see `app.core.models.IdempotencyKey`). "
        "Classified for the day it is either dropped or used: a stored "
        "response body could quote a name, so rows would have to expire.",
    ),
}

#: Buckets whose objects belong to a candidate, and the table that names each
#: key. Erasing the rows without erasing the objects leaves a CV in S3 with
#: nothing in the database pointing at it -- worse than before, because now
#: nobody knows it is there.
ERASABLE_OBJECT_SOURCES: Final = (
    ("resumes", "resume_files", "s3_key"),
    ("interview_audio", "interview_answers", "s3_key"),
)


def tables_with_disposition(disposition: Disposition) -> tuple[str, ...]:
    return tuple(
        sorted(name for name, plan in ERASURE_PLAN.items() if plan.disposition is disposition)
    )


# ---------------------------------------------------------------------------
# The export
# ---------------------------------------------------------------------------

#: What a subject-access export contains, in the order the archive lists it.
#: Narrower than "everything we hold about you" in one respect, and the
#: difference is deliberate: **the score's breakdown is not in it.** The client
#: settled that the score is never explained to the candidate (R11/Q12), and a
#: breakdown handed over in an export is the explanation, delivered by another
#: door. The value is included; the reasoning is not.
EXPORT_SECTIONS: Final = (
    "job_exposures",
    "profile_insights",
    "account",
    "profile",
    "resumes",
    "resume_files",
    "resume_builder",
    "resume_checkpoints",
    "resume_score_usage",
    "support",
    "scores",
    "applications",
    "subscriptions",
    "purchases",
    "interviews",
    "interview_questions",
    "interview_agreements",
    "interview_camera_consents",
    "interview_camera",
    "employer_interviews",
    "employer_interview_questions",
    "courses",
    "course_assessments",
    "course_interest",
    "messages",
    "shortlists",
    "saved_jobs",
    "blocked_employers",
    "taxonomy_submissions",
    "questionnaire",
    "streaks",
    "streak_days",
    "photo",
    "colleges",
    "notifications",
    "requests",
)

#: Fields never written into an export, whatever section they appear in. The
#: first is ours and would tell the holder of a leaked archive how to find the
#: account in Cognito; the rest are other people's.
EXPORT_FORBIDDEN_FIELDS: Final = (
    "cognito_sub",
    "breakdown",
    "raw_model_response",
    "actor_id",
    "notes",
    "employer_notes",
    # Which recruiter wrote a message is the employer's (2026-09-29).
    "sender_id",
    # Whether a screening answer passed the employer's own test (2026-12-30).
    "meets_knockout",
)
