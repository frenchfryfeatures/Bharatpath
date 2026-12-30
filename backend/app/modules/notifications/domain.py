"""notifications - pure domain logic

Event to channel fan-out, templates.

No I/O. No database, no HTTP, no clock, no randomness that is not passed in.
mypy runs in strict mode here and import-linter forbids I/O imports, because
this is the layer the invariant property tests exercise directly.

Three decisions live here, each one a table or a function a test can read:

* **`plan_for`** -- which event tells whom, with which templates. Events carry
  identifiers only; the service resolves names and contacts.
* **`delivery_decision`** -- the gates a message passes in order, and the one
  that stopped it. A skipped message is still recorded with its reason: "we
  never told them" is a dispute we must be able to answer.
* **`NudgeRules`** -- the incomplete-profile reminder (R9). Capped, spaced,
  quiet at night and stoppable, because nudging the same person daily forever
  is the failure this feature exists to avoid.
* **`CourseNudgeRules`** -- the weekly course reminders (2026-12-22), under the
  same limits: who has gone quiet on a course, and which one reminder they get.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, fields
from datetime import datetime, timedelta, timezone
from typing import Final, Literal

from app.modules.notifications.templates import (
    MAX_VARIABLE_CHARS,
    MessageTemplate,
    is_dlt_ready,
    template_by_code,
)

IST: Final = timezone(timedelta(hours=5, minutes=30), "IST")

Channel = Literal["SMS", "EMAIL", "PUSH", "IN_APP"]
Category = Literal["TRANSACTIONAL", "NUDGE"]

NOTIFICATION_STATES: Final = ("PENDING", "SENT", "DELIVERED", "SKIPPED", "FAILED")
SKIP_REASONS: Final = (
    "ACCOUNT_INACTIVE",
    "OPTED_OUT",
    "SUPPRESSED",
    "NO_CONTACT",
    "DLT_UNREGISTERED",
    "PROVIDER_UNCONFIGURED",
)
CHANNELS: Final = ("SMS", "EMAIL", "PUSH", "IN_APP")
CATEGORIES: Final = ("TRANSACTIONAL", "NUDGE")
SUPPRESSION_REASONS: Final = ("BOUNCED", "COMPLAINED", "SUPPORT_REQUEST")

# ---------------------------------------------------------------------------
# Fan-out
# ---------------------------------------------------------------------------
Audience = Literal[
    #: `payload.candidate_id`
    "CANDIDATE",
    #: `payload.user_id`
    "USER",
    #: the owners of `payload.tenant_id` (employer)
    "EMPLOYER_OWNERS",
    #: the admins of `payload.tenant_id` (college)
    "COLLEGE_ADMINS",
    #: `payload.subscriber_*`: the person, or the organisation's owners/admins
    "SUBSCRIBER",
    #: the roster entry `aggregate_id` names, which may have no account
    "ROSTER_CONTACT",
    "ROSTER_ACCOUNT",
    #: `payload.raised_by`
    "DISPUTE_RAISER",
    #: whoever at `payload.tenant_id` sent the AI Interview (`invited_by`)
    #: while they still hire there, else the organisation's owners
    "AI_INTERVIEW_HOST",
    #: our staff who decide KYB: active staff holding `KYB_REVIEWER_PERMISSION`
    #: for every organisation (2026-11-19, was two hardcoded roles)
    "KYB_REVIEWERS",
    #: our staff who answer support: active staff holding `SUPPORT_PERMISSION`
    "SUPPORT_AGENTS",
    "DISPUTE_AGENTS",
    "INTEGRITY_AGENTS",
]

#: The staff a submission waiting for review is announced to. The roles
#: holding the console's `kyb` capability; a test holds the two equal.
KYB_REVIEWER_PERMISSION: Final = "employers.approve_kyb"

#: The staff a candidate's support message is announced to: whoever may answer
#: it; a test holds this equal to `support.domain.SUPPORT_PERMISSION`.
SUPPORT_PERMISSION: Final = "support.reply"

#: Variables the service resolves from identifiers in the payload.
#: `message`, `when` and `link` belong to an employer's message to an applicant
#: (2026-09-29), read at dispatch from the message the payload names.
#: `reason` is a KYB reviewer's words to the organisation (2026-10-10), read
#: at dispatch from the submission `payload.submission_id` names.
Variable = Literal[
    "employer", "college", "amount", "date", "message", "when", "link", "reason", "course"
]


@dataclass(frozen=True, slots=True)
class Planned:
    audience: Audience
    templates: tuple[str, ...]
    variables: tuple[Variable, ...] = ()
    #: Sent whatever the recipient's channel preferences say. Only for a
    #: notice the law requires: the UPI pre-debit notice. Never for a nudge.
    mandatory: bool = False
    #: Payload keys that, with the recipient and template, make a message
    #: unique instead of the event. Empty: one message per event. Set for a
    #: notice that many events may raise but a person should read once, such
    #: as "your profile is under review" once a day however many jobs they try.
    once_per: tuple[str, ...] = ()


#: Stages a candidate hears about. VIEWED is not one: it is recorded when an
#: employer merely opens an application, and a message for every glance is
#: noise that teaches people to ignore the ones that matter.
#: HIRED is the candidate's own confirmation and EXPIRED has its own event,
#: so neither is here.
NOTIFIED_STAGES: Final = frozenset({"SHORTLISTED", "INTERVIEW", "DECISION", "REJECTED"})

#: Every event notifications consumes. `app/tasks/routing.py` subscribes the
#: dispatch task to exactly these, so the list and the routing cannot drift.
NOTIFYING_EVENTS: Final = frozenset(
    {
        "subscriptions.fell_back_to_manual",
        "applications.application_withdrawn",
        "applications.shortlist_answered",
        "applications.hire_confirmed",
        "applications.hire_disputed",
        "college.roster_import_committed",
        "college.seats_allocated",
        "admin.dispute_opened",
        "integrity.version_evaluated",
        "privacy.export_ready",
        "applications.application_submitted",
        "applications.stage_changed",
        "applications.interview_scheduled",
        "applications.hire_proposed",
        "applications.application_expired",
        "applications.message_sent",
        "applications.shortlist_invited",
        "billing.payment_succeeded",
        "billing.payment_failed",
        "subscriptions.state_changed",
        "subscriptions.pre_debit_notified",
        "kyb.approved",
        "kyb.submitted",
        "kyb.reviewed",
        "college.consent_revoked",
        "college.invitation_sent",
        "interview.session_evaluated",
        "admin.dispute_closed",
        "applications.apply_held_for_review",
        "support.user_message",
        "support.staff_replied",
        "ai_interviews.invited",
        "ai_interviews.reminded",
        "ai_interviews.cancelled",
        "ai_interviews.expired",
        "ai_interviews.declined",
        "ai_interviews.submitted",
        "ai_interviews.feedback_ready",
    }
)


def _ai_interview_plan(event_type: str, payload: dict[str, object]) -> tuple[Planned, ...]:
    """The student hears about their invitation; the employer hears how it
    ended. Neither message says anything about how the student did."""
    not_taken = Planned("AI_INTERVIEW_HOST", ("IN_APP_AI_INTERVIEW_NOT_TAKEN",))
    if event_type == "ai_interviews.invited":
        return (
            Planned(
                "CANDIDATE",
                ("EMAIL_AI_INTERVIEW_INVITED", "IN_APP_AI_INTERVIEW_INVITED"),
                ("employer", "when"),
            ),
        )
    if event_type == "ai_interviews.reminded":
        return (
            Planned(
                "CANDIDATE",
                ("EMAIL_AI_INTERVIEW_REMINDER", "IN_APP_AI_INTERVIEW_REMINDER"),
                ("employer", "when"),
            ),
        )
    if event_type == "ai_interviews.cancelled":
        return (
            Planned(
                "CANDIDATE",
                ("EMAIL_AI_INTERVIEW_CANCELLED", "IN_APP_AI_INTERVIEW_CANCELLED"),
                ("employer",),
                once_per=("interview_id",),
            ),
        )
    if event_type == "ai_interviews.expired":
        return (Planned("CANDIDATE", ("IN_APP_AI_INTERVIEW_EXPIRED",), ("employer",)), not_taken)
    if event_type == "ai_interviews.declined":
        return (not_taken,)
    if event_type == "ai_interviews.feedback_ready":
        return (
            Planned(
                "AI_INTERVIEW_HOST",
                ("EMAIL_AI_INTERVIEW_FEEDBACK", "IN_APP_AI_INTERVIEW_FEEDBACK"),
                once_per=("interview_id",),
            ),
        )
    if payload.get("answered") == "0":
        return (Planned("AI_INTERVIEW_HOST", ("IN_APP_AI_INTERVIEW_UNANSWERED",)),)
    return (
        Planned("AI_INTERVIEW_HOST", ("EMAIL_AI_INTERVIEW_READY", "IN_APP_AI_INTERVIEW_READY")),
    )


def plan_for(event_type: str, payload: dict[str, object]) -> tuple[Planned, ...]:
    """Who hears about this event, and how. Empty when nobody should.

    **No template takes the score, a band or a threshold**, and nothing here
    can ask for one: `Variable` has no member for it, and `notifications`
    may not import `scoring` (import-linter).

    **Email and in-app only** (2026-09-18): no SMS is sent until the client
    has DLT and a sender, and a unit test holds that nothing here names one.
    """
    if event_type == "integrity.version_evaluated":
        return (
            (Planned("INTEGRITY_AGENTS", ("IN_APP_INTEGRITY_REVIEW",)),)
            if payload.get("suppresses")
            else ()
        )
    if event_type == "applications.application_submitted":
        return (
            Planned("CANDIDATE", ("IN_APP_APPLICATION_SENT",), ("employer",)),
            Planned("EMPLOYER_OWNERS", ("IN_APP_TEAM_APPLICANTS",)),
        )
    if event_type.startswith("ai_interviews."):
        return _ai_interview_plan(event_type, payload)
    if event_type == "applications.stage_changed":
        if payload.get("told_by") == "AI_INTERVIEW":
            # The invitation that moved it says so, and says what to do.
            return ()
        stage = str(payload.get("to_stage"))
        return (
            (Planned("CANDIDATE", ("IN_APP_STAGE_" + stage,), ("employer",)),)
            if stage in NOTIFIED_STAGES
            else ()
        )
    simple = {
        "applications.application_expired": Planned(
            "CANDIDATE", ("IN_APP_EXPIRED",), ("employer",)
        ),
        "applications.hire_proposed": Planned(
            "CANDIDATE", ("IN_APP_HIRE_PROPOSED", "EMAIL_HIRE_PROPOSED"), ("employer",)
        ),
        "applications.interview_scheduled": Planned(
            "CANDIDATE", ("IN_APP_INTERVIEW_BOOKED", "EMAIL_INTERVIEW_BOOKED"), ("employer", "when")
        ),
        "applications.application_withdrawn": Planned(
            "EMPLOYER_OWNERS", ("IN_APP_TEAM_WITHDRAWN",)
        ),
        "applications.shortlist_answered": Planned("EMPLOYER_OWNERS", ("IN_APP_TEAM_ANSWERED",)),
        "applications.hire_confirmed": Planned("EMPLOYER_OWNERS", ("IN_APP_TEAM_CONFIRMED",)),
        "applications.hire_disputed": Planned(
            "EMPLOYER_OWNERS", ("IN_APP_TEAM_DISPUTED", "EMAIL_TEAM_DISPUTED")
        ),
        "subscriptions.fell_back_to_manual": Planned(
            "SUBSCRIBER", ("IN_APP_MANUAL_RENEWAL", "EMAIL_MANUAL_RENEWAL")
        ),
        "college.roster_import_committed": Planned("USER", ("IN_APP_COLLEGE_IMPORT",)),
        "college.seats_allocated": Planned("COLLEGE_ADMINS", ("IN_APP_COLLEGE_SEATS",)),
        "admin.dispute_opened": Planned("DISPUTE_AGENTS", ("IN_APP_DISPUTE_OPENED",)),
        "privacy.export_ready": Planned("USER", ("IN_APP_EXPORT_READY", "EMAIL_EXPORT_READY")),
    }
    if event_type in simple:
        return (simple[event_type],)
    if event_type == "applications.message_sent":
        return (message_plan(payload),)
    if event_type == "applications.shortlist_invited":
        return (
            Planned(
                "CANDIDATE",
                ("EMAIL_SHORTLIST_INVITED", "IN_APP_SHORTLIST_INVITED"),
                ("employer",),
            ),
        )
    if event_type == "billing.payment_succeeded":
        return (
            Planned(
                "USER",
                (
                    "IN_APP_ACCESS_GRANTED"
                    if payload.get("complimentary")
                    else "IN_APP_PAYMENT_RECEIVED",
                ),
            ),
        )
    if event_type == "billing.payment_failed":
        return (
            Planned(
                "USER",
                ("EMAIL_PAYMENT_FAILED", "IN_APP_PAYMENT_FAILED")
                if payload.get("purpose") == "MANDATE_DEBIT"
                else ("IN_APP_PAYMENT_FAILED",),
            ),
        )
    if event_type == "subscriptions.state_changed":
        if payload.get("to_state") == "CANCELLED":
            return (Planned("SUBSCRIBER", ("IN_APP_ACCESS_ENDED",)),)
        if payload.get("to_state") != "LAPSED":
            return ()
        return (Planned("SUBSCRIBER", ("EMAIL_ACCESS_ENDED", "IN_APP_ACCESS_ENDED")),)
    if event_type == "subscriptions.pre_debit_notified":
        return (
            Planned(
                "SUBSCRIBER",
                ("EMAIL_MANDATE_PRE_DEBIT", "IN_APP_PRE_DEBIT"),
                ("amount", "date"),
                mandatory=True,
            ),
        )
    if event_type == "kyb.approved":
        return (Planned("EMPLOYER_OWNERS", ("EMAIL_KYB_APPROVED", "IN_APP_KYB_APPROVED")),)
    if event_type == "kyb.submitted":
        # Only while approval is manual: an automatic one emits kyb.approved.
        # Staff hear in their inbox, never by email (2026-10-10).
        template = (
            "IN_APP_KYB_RESUBMITTED" if payload.get("resubmission") else "IN_APP_KYB_SUBMITTED"
        )
        return (Planned("KYB_REVIEWERS", (template,), ("employer",)),)
    if event_type == "kyb.reviewed":
        decision = payload.get("decision")
        if decision == "APPROVED":
            return (Planned("EMPLOYER_OWNERS", ("EMAIL_KYB_APPROVED", "IN_APP_KYB_APPROVED")),)
        if decision == "MORE_INFO_REQUIRED":
            return (
                Planned(
                    "EMPLOYER_OWNERS",
                    ("EMAIL_KYB_NEEDS_INFO", "IN_APP_KYB_NEEDS_INFO"),
                    ("reason",),
                ),
            )
        if decision == "REJECTED":
            return (
                Planned(
                    "EMPLOYER_OWNERS", ("EMAIL_KYB_REJECTED", "IN_APP_KYB_REJECTED"), ("reason",)
                ),
            )
        return ()
    if event_type == "college.consent_revoked":
        scopes = payload.get("scopes")
        scopes = scopes if isinstance(scopes, list) else []
        template = (
            "IN_APP_COLLEGE_STUDENT_DISCONNECTED"
            if "ROSTER" in scopes
            else "IN_APP_COLLEGE_STUDENT_STOPPED_SHARING"
        )
        return (Planned("COLLEGE_ADMINS", (template,)),)
    if event_type == "college.invitation_sent":
        return (
            Planned(
                "ROSTER_CONTACT",
                ("EMAIL_COLLEGE_INVITATION",),
                ("college",),
            ),
            Planned("ROSTER_ACCOUNT", ("IN_APP_COLLEGE_INVITATION",)),
        )
    if event_type == "interview.session_evaluated":
        if payload.get("outcome") != "EVALUATED":
            return ()
        return (Planned("USER", ("IN_APP_INTERVIEW_FEEDBACK_READY",)),)
    if event_type == "admin.dispute_closed":
        return (Planned("DISPUTE_RAISER", ("IN_APP_DISPUTE_ANSWERED", "EMAIL_DISPUTE_ANSWERED")),)
    if event_type == "applications.apply_held_for_review":
        # Never names the rule, the signal or the job (2026-11-26).
        return (
            Planned(
                "CANDIDATE",
                ("IN_APP_PROFILE_UNDER_REVIEW",),
                once_per=("candidate_id", "day"),
            ),
        )
    if event_type == "support.user_message":
        return (Planned("SUPPORT_AGENTS", ("IN_APP_SUPPORT_MESSAGE",)),)
    if event_type == "support.staff_replied":
        # The words stay in the app: the email says only that there is a reply.
        return (Planned("USER", ("EMAIL_SUPPORT_REPLIED", "IN_APP_SUPPORT_REPLIED")),)
    return ()


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------
def fit_variable(value: str, *, channel: str) -> str:
    """DLT caps a substituted SMS variable at 30 characters, and the operator
    drops a message that exceeds it rather than truncating. So we truncate,
    visibly, before sending."""
    if channel != "SMS" or len(value) <= MAX_VARIABLE_CHARS:
        return value
    return value[: MAX_VARIABLE_CHARS - 3].rstrip() + "..."


def render(text: str, variables: dict[str, str], *, channel: str) -> str:
    """Substitute `{name}` placeholders. A missing variable stays visible as
    `{name}` rather than failing the send -- the same rule as `translate`."""
    fitted = {k: fit_variable(v, channel=channel) for k, v in variables.items()}
    try:
        return text.format(**fitted)
    except (KeyError, IndexError, ValueError):
        return text


def format_amount(minor: int, *, channel: str) -> str:
    """`Rs 1,499` in an SMS, `₹1,499` elsewhere. The rupee sign is outside
    GSM-7, and one such character turns a 160-character message into a
    70-character one (templates.py)."""
    rupees, paise = divmod(minor, 100)
    number = f"{rupees:,}" if paise == 0 else f"{rupees:,}.{paise:02d}"
    return f"Rs {number}" if channel == "SMS" else f"₹{number}"


def format_moment(moment: datetime) -> str:
    """A date and a time in India, for an interview: `03 Oct 2026, 10:30 AM IST`."""
    return moment.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")


def format_date(moment: datetime) -> str:
    """The date in India, which is where the reader is: a debit at 01:00 IST
    on the 3rd is on the 3rd, not on UTC's 2nd."""
    return moment.astimezone(IST).strftime("%d %b %Y")


# ---------------------------------------------------------------------------
# Delivery gates
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class Preferences:
    sms_enabled: bool = True
    email_enabled: bool = True
    push_enabled: bool = True
    nudges_enabled: bool = True


@dataclass(frozen=True, slots=True)
class Recipient:
    #: None for a roster contact who has no account.
    account_active: bool
    phone: str | None
    email: str | None


def delivery_decision(
    *,
    template: MessageTemplate,
    category: str,
    recipient: Recipient,
    preferences: Preferences,
    suppressed_channels: frozenset[str],
    provider_configured: bool,
    mandatory: bool = False,
) -> tuple[str, str | None]:
    """`(state, skip_reason)` for one message, before anything is sent.

    The order is the explanation a support agent gives, most fundamental
    first: the account, the person's choice, our suppression list, whether
    there is anywhere to send it, whether the operator will carry it, and
    whether we can send at all. An IN_APP message stops only at the first.
    """
    channel = template.channel
    if not recipient.account_active:
        return "SKIPPED", "ACCOUNT_INACTIVE"
    if channel == "IN_APP":
        return "DELIVERED", None
    if not mandatory:
        if category == "NUDGE" and not preferences.nudges_enabled:
            return "SKIPPED", "OPTED_OUT"
        enabled = {
            "SMS": preferences.sms_enabled,
            "EMAIL": preferences.email_enabled,
            "PUSH": preferences.push_enabled,
        }.get(channel, False)
        if not enabled:
            return "SKIPPED", "OPTED_OUT"
    if channel in suppressed_channels or "ALL" in suppressed_channels:
        return "SKIPPED", "SUPPRESSED"
    contact = {"SMS": recipient.phone, "EMAIL": recipient.email}.get(channel)
    if not contact:
        return "SKIPPED", "NO_CONTACT"
    if not is_dlt_ready(template):
        return "SKIPPED", "DLT_UNREGISTERED"
    if not provider_configured:
        return "SKIPPED", "PROVIDER_UNCONFIGURED"
    return "PENDING", None


# ---------------------------------------------------------------------------
# What a roster invitation can actually reach
# ---------------------------------------------------------------------------
#: Channel -> the roster column that can carry it.
_CONTACT_FIELD_FOR_CHANNEL: Final[dict[str, str]] = {"SMS": "phone", "EMAIL": "email"}

#: The event a committed roster row raises.
ROSTER_INVITATION_EVENT: Final = "college.invitation_sent"


def roster_invitation_contact_fields() -> frozenset[str]:
    """Which roster columns an invitation can actually be delivered to.

    `{"email"}` today. A roster row needs a phone *or* an email, but with SMS
    deferred (client, 2026-09-18) a phone-only row is recorded SKIPPED
    `NO_CONTACT` and the student never hears anything -- which the college
    would not otherwise know.
    `college.service` uses this to say so at preview time, before they
    commit.

    **Derived from the plan and from DLT readiness, never hardcoded.** When
    SMS returns -- a registered template id and a route in `plan_for` -- this
    answers `{"email", "phone"}` on its own and the college's preview stops
    warning about rows that are now perfectly reachable. A constant here
    would have to be remembered by whoever turns SMS back on, which is
    exactly the sort of thing nobody remembers.

    Deliberately *not* a function of whether a provider is configured. That
    is an operational state of one deployment; a roster is data, and a
    college re-uploading their CSV because our SES key was missing would be
    the wrong advice.
    """
    fields: set[str] = set()
    for planned in plan_for(ROSTER_INVITATION_EVENT, {}):
        for code in planned.templates:
            template = template_by_code(code)
            if template is None or not is_dlt_ready(template):
                continue
            field = _CONTACT_FIELD_FOR_CHANNEL.get(template.channel)
            if field is not None:
                fields.add(field)
    return frozenset(fields)


# ---------------------------------------------------------------------------
# Incomplete-profile nudges (R9)
# ---------------------------------------------------------------------------
NUDGE_TEMPLATES: Final = ("IN_APP_PROFILE_INCOMPLETE",)

#: The end-of-day reminder (2026-11-23): in-app, and so a push to every
#: device the person has opted in. One per person per IST day, by its
#: dedupe key; sent no earlier than this hour IST, whenever beat runs it.
DAILY_REMINDER_TEMPLATE: Final = "IN_APP_DAILY_REMINDER"
DAILY_REMINDER_FROM_HOUR_IST: Final = 19
DAILY_REMINDER_UNTIL_HOUR_IST: Final = 21


def daily_reminder_due(now: datetime) -> bool:
    """Inside the evening window, IST. Outside it the sweep sends nothing,
    so a late or repeated beat tick never wakes someone at 3 a.m."""
    hour = now.astimezone(IST).hour
    return DAILY_REMINDER_FROM_HOUR_IST <= hour < DAILY_REMINDER_UNTIL_HOUR_IST


#: Hard limits a config row cannot cross. A row may make nudging rarer or stop
#: it; it may not make it daily or endless.
MIN_INTERVAL_FLOOR_HOURS: Final = 24
MAX_NUDGES_CEILING: Final = 6


class NudgeRulesError(ValueError):
    """A `notifications.nudges` config row that cannot be applied."""


@dataclass(frozen=True, slots=True)
class NudgeRules:
    enabled: bool = True
    #: How long after sign-up before the first nudge. A day: sooner reads as
    #: nagging someone who is still finding their CV.
    first_after_hours: int = 24
    #: Between nudges. Three days, then three days again -- ours, not the
    #: client's.
    min_interval_hours: int = 72
    #: Then stop, for good. Three unanswered reminders is an answer.
    max_nudges: int = 3
    #: Sending hours in IST, [start, end). TRAI's window for promotional
    #: traffic is 09:00-21:00; a reminder at midnight is how an unsubscribe
    #: happens even where it is technically allowed.
    send_from_hour: int = 9
    send_until_hour: int = 21


DEFAULT_NUDGE_RULES: Final = NudgeRules()


def nudge_rules_from_config(value: object) -> NudgeRules:
    """Parse a `config_values` document. **Strict**: an unknown key is likelier
    a misspelling than a decision, and a default left live while the row looks
    applied is the failure."""
    if not isinstance(value, dict):
        raise NudgeRulesError("notifications.nudges must be a JSON object")
    names = {f.name for f in fields(NudgeRules)}
    unknown = set(value) - names
    if unknown:
        raise NudgeRulesError(f"unknown nudge keys: {sorted(unknown)}")
    parsed: dict[str, object] = {}
    for name in names:
        raw = value.get(name, getattr(DEFAULT_NUDGE_RULES, name))
        if name == "enabled":
            if not isinstance(raw, bool):
                raise NudgeRulesError("enabled must be true or false")
        elif not isinstance(raw, int) or isinstance(raw, bool):
            raise NudgeRulesError(f"{name} must be an integer")
        parsed[name] = raw
    rules = NudgeRules(**parsed)  # type: ignore[arg-type]
    if rules.first_after_hours < 1:
        raise NudgeRulesError("first_after_hours must be at least 1")
    if rules.min_interval_hours < MIN_INTERVAL_FLOOR_HOURS:
        raise NudgeRulesError(f"min_interval_hours must be at least {MIN_INTERVAL_FLOOR_HOURS}")
    if not 0 <= rules.max_nudges <= MAX_NUDGES_CEILING:
        raise NudgeRulesError(f"max_nudges must be between 0 and {MAX_NUDGES_CEILING}")
    if not 0 <= rules.send_from_hour < rules.send_until_hour <= 24:
        raise NudgeRulesError(
            "sending hours must satisfy 0 <= send_from_hour < send_until_hour <= 24"
        )
    return rules


def within_sending_hours(now: datetime, rules: NudgeRules | CourseNudgeRules) -> bool:
    hour = now.astimezone(IST).hour
    return rules.send_from_hour <= hour < rules.send_until_hour


def nudge_due(
    *, now: datetime, sent: int, last_sent_at: datetime | None, rules: NudgeRules
) -> bool:
    """Whether this person is owed their next nudge now. The caller has already
    established they signed up long enough ago and have no CV."""
    if not rules.enabled or sent >= rules.max_nudges:
        return False
    if last_sent_at is None:
        return True
    return now - last_sent_at >= timedelta(hours=rules.min_interval_hours)


# ---------------------------------------------------------------------------
# Course reminders (2026-12-22)
# ---------------------------------------------------------------------------
# Three people are worth a word about a course: one who bought it and has gone
# quiet, one who started paying and did not finish, and one who looked and never
# started. In the app only, which the push relay turns into a push.
#
# **An episode is one spell of going quiet**, known by the moment it began (its
# anchor: the last activity, the unfinished checkout, the last look). Anything
# the person does moves that moment, so the count starts again; doing nothing
# keeps it, so after `max_per_episode` reminders there is silence.

#: The periods, the cap and the words are ours, not the client's. A test
#: asserts this flag; dropping it is a client decision.
COURSE_NUDGES_PLACEHOLDER: Final = True

CourseNudgeKind = Literal["COURSE_CONTINUE", "COURSE_FINISH_CHECKOUT", "COURSE_VIEWED"]

#: One person, one course reminder a day: the first of these they are due.
COURSE_NUDGE_PRIORITY: Final[tuple[CourseNudgeKind, ...]] = (
    "COURSE_FINISH_CHECKOUT",
    "COURSE_CONTINUE",
    "COURSE_VIEWED",
)

#: The message each kind sends: in the app only, one a week at most.
COURSE_NUDGE_TEMPLATES: Final[dict[CourseNudgeKind, str]] = {
    "COURSE_FINISH_CHECKOUT": "IN_APP_COURSE_FINISH_CHECKOUT",
    "COURSE_CONTINUE": "IN_APP_COURSE_CONTINUE",
    "COURSE_VIEWED": "IN_APP_COURSE_VIEWED",
}

#: Hard limits a config row cannot cross, like the profile nudge's: it may make
#: these rarer or stop them, never daily and never endless.
_COURSE_NUDGE_FLOORS: Final[dict[str, int]] = {
    "inactive_after_days": 3,
    "checkout_after_days": 1,
    "viewed_after_days": 1,
    "interval_days": 3,
    "max_per_episode": 1,
}
MAX_COURSE_NUDGES_CEILING: Final = 6


class CourseNudgeRulesError(ValueError):
    """A `notifications.course_nudges` config row that cannot be applied."""


@dataclass(frozen=True, slots=True)
class CourseNudgeRules:
    enabled: bool = True
    #: Bought, not finished, nothing done for this long. The console calls the
    #: same person stalled, and reads this number to do it.
    inactive_after_days: int = 7
    #: After a checkout nobody finished.
    checkout_after_days: int = 1
    #: After the last look at a course they never started to buy.
    viewed_after_days: int = 2
    #: Between two reminders of one episode.
    interval_days: int = 7
    max_per_episode: int = 4
    #: Sending hours in IST, [start, end), as for the profile nudge.
    send_from_hour: int = 9
    send_until_hour: int = 21


DEFAULT_COURSE_NUDGE_RULES: Final = CourseNudgeRules()


def course_nudge_rules_from_config(value: object) -> CourseNudgeRules:
    """Parse a `config_values` document. Strict, for the reason
    `nudge_rules_from_config` is: a default left live while the row looks
    applied is the failure."""
    if not isinstance(value, dict):
        raise CourseNudgeRulesError("notifications.course_nudges must be a JSON object")
    names = {f.name for f in fields(CourseNudgeRules)}
    unknown = set(value) - names
    if unknown:
        raise CourseNudgeRulesError(f"unknown course nudge keys: {sorted(unknown)}")
    parsed: dict[str, object] = {}
    for name in names:
        raw = value.get(name, getattr(DEFAULT_COURSE_NUDGE_RULES, name))
        if name == "enabled":
            if not isinstance(raw, bool):
                raise CourseNudgeRulesError("enabled must be true or false")
        elif not isinstance(raw, int) or isinstance(raw, bool):
            raise CourseNudgeRulesError(f"{name} must be an integer")
        parsed[name] = raw
    rules = CourseNudgeRules(**parsed)  # type: ignore[arg-type]
    for name, floor in _COURSE_NUDGE_FLOORS.items():
        if getattr(rules, name) < floor:
            raise CourseNudgeRulesError(f"{name} must be at least {floor}")
    if rules.max_per_episode > MAX_COURSE_NUDGES_CEILING:
        raise CourseNudgeRulesError(f"max_per_episode must be at most {MAX_COURSE_NUDGES_CEILING}")
    if not 0 <= rules.send_from_hour < rules.send_until_hour <= 24:
        raise CourseNudgeRulesError(
            "sending hours must satisfy 0 <= send_from_hour < send_until_hour <= 24"
        )
    return rules


@dataclass(frozen=True, slots=True)
class DueCourse:
    """One reason to remind one person about one course."""

    user_id: uuid.UUID
    course_code: str
    kind: CourseNudgeKind
    #: When this episode began.
    anchor_at: datetime
    #: The course as this person's own screens know it: what the reminder opens.
    course_id: uuid.UUID
    title: str


def course_nudge_delay(kind: CourseNudgeKind, rules: CourseNudgeRules) -> timedelta:
    """How long after its anchor an episode earns its first reminder."""
    days: dict[CourseNudgeKind, int] = {
        "COURSE_CONTINUE": rules.inactive_after_days,
        "COURSE_FINISH_CHECKOUT": rules.checkout_after_days,
        "COURSE_VIEWED": rules.viewed_after_days,
    }
    return timedelta(days=days[kind])


def course_nudge_due(
    *,
    kind: CourseNudgeKind,
    anchor_at: datetime,
    now: datetime,
    sent_in_episode: int,
    last_sent_at: datetime | None,
    rules: CourseNudgeRules,
) -> bool:
    """Whether this episode is owed its next reminder now.

    `last_sent_at` is the last reminder of this kind for this course, **in any
    episode**: tapping a reminder opens the course, which is a new look and so
    a new episode, and must not earn the next one two days later."""
    if not rules.enabled or sent_in_episode >= rules.max_per_episode:
        return False
    if now - anchor_at < course_nudge_delay(kind, rules):
        return False
    return last_sent_at is None or now - last_sent_at >= timedelta(days=rules.interval_days)


def choose_course_nudge(due: Sequence[DueCourse]) -> DueCourse | None:
    """The one reminder this person gets: the kind that matters most, then
    whoever has waited longest, then the code, so two sweeps choose alike."""
    return min(
        due,
        key=lambda d: (COURSE_NUDGE_PRIORITY.index(d.kind), d.anchor_at, d.course_code),
        default=None,
    )


def same_ist_day(a: datetime, b: datetime) -> bool:
    return a.astimezone(IST).date() == b.astimezone(IST).date()


def message_plan(payload: dict[str, object]) -> Planned:
    """An employer's message to an applicant (2026-09-29), by its kind. The
    payload says only which kind and whether it has a time: the words, the
    time and the link are read at dispatch."""
    kind = payload.get("kind")
    if kind == "INTERVIEW":
        return Planned(
            "CANDIDATE",
            ("EMAIL_INTERVIEW_INVITATION", "IN_APP_INTERVIEW_INVITATION"),
            ("employer", "when", "link", "message"),
        )
    if kind == "ASSESSMENT":
        email = (
            "EMAIL_ASSESSMENT_INVITATION_DEADLINE"
            if payload.get("has_time")
            else "EMAIL_ASSESSMENT_INVITATION"
        )
        return Planned(
            "CANDIDATE",
            (email, "IN_APP_ASSESSMENT_INVITATION"),
            ("employer", "when", "link", "message"),
        )
    return Planned(
        "CANDIDATE", ("EMAIL_EMPLOYER_MESSAGE", "IN_APP_EMPLOYER_MESSAGE"), ("employer", "message")
    )


# ---------------------------------------------------------------------------
# Where a message leads (2026-11-23)
# ---------------------------------------------------------------------------
#: What a client opens when an inbox row or its push is tapped. Decided here,
#: from the template and the ids on the event that caused it -- never from
#: the rendered text, which is translated.
DestinationKind = Literal[
    "COLLEGE_INVITATIONS",
    "INVITES",
    "JOBS",
    "COURSES",
    "INTERVIEWS",
    "STAFF_SUPPORT",
    "DISPUTES",
    "VERIFICATION",
    "ROSTER",
    "HIRING",
    "PRIVACY",
    "APPLICATION",
    "APPLICATIONS",
    "JOB",
    "INTERVIEW_REPORT",
    "SUBSCRIPTION",
    "PROFILE",
    "STREAK",
    #: The candidate's support conversations, or one of them (2026-11-26).
    "SUPPORT",
    #: One course, for a course reminder (2026-12-22).
    "COURSE",
    #: The student's own AI Interview for an employer (2026-12-24).
    "AI_INTERVIEW",
    "INBOX",
]

_AI_INTERVIEW_STUDENT_TEMPLATES: Final = frozenset(
    {
        "IN_APP_AI_INTERVIEW_INVITED",
        "IN_APP_AI_INTERVIEW_REMINDER",
        "IN_APP_AI_INTERVIEW_CANCELLED",
        "IN_APP_AI_INTERVIEW_EXPIRED",
    }
)

_APPLICATION_TEMPLATES: Final = frozenset(
    {
        "IN_APP_APPLICATION_SENT",
        "IN_APP_APPLICATION_UPDATE",
        "IN_APP_INTERVIEW_INVITATION",
        "IN_APP_ASSESSMENT_INVITATION",
        "IN_APP_EMPLOYER_MESSAGE",
        # To the employer, about one of their applicants (2026-12-24).
        "IN_APP_AI_INTERVIEW_READY",
        "IN_APP_AI_INTERVIEW_FEEDBACK",
        "IN_APP_AI_INTERVIEW_NOT_TAKEN",
        "IN_APP_AI_INTERVIEW_UNANSWERED",
    }
)
_SUBSCRIPTION_TEMPLATES: Final = frozenset(
    {
        "IN_APP_PAYMENT_RECEIVED",
        "IN_APP_PAYMENT_FAILED",
        "IN_APP_ACCESS_ENDED",
        "IN_APP_PRE_DEBIT",
    }
)


@dataclass(frozen=True, slots=True)
class Destination:
    kind: DestinationKind
    #: The entity to open, when there is one. Always an id the reader may
    #: already read (their own application, a job, their own session).
    id: str | None = None


def _uuid_text(value: object) -> str | None:
    try:
        return str(uuid.UUID(str(value))) if value is not None else None
    except ValueError:
        return None


def destination_for(
    template_code: str,
    *,
    aggregate_type: str | None,
    aggregate_id: str | None,
    payload: dict[str, object] | None,
    target_id: object = None,
) -> Destination:
    """The screen a message opens. Falls back to the inbox, never guesses.

    The id comes from the source event: the application for an application
    event, the session for interview feedback, the job for a shortlist
    invitation. A message whose event is gone still gets its kind of screen.

    A course reminder has no event: `target_id` is the course stored on the
    message itself.
    """
    data = payload or {}
    if (
        template_code == "IN_APP_SHORTLIST_INVITED"
        and aggregate_type == "shortlist"
        and aggregate_id
    ):
        return Destination("INVITES", _uuid_text(aggregate_id))
    if template_code == "IN_APP_SUPPORT_MESSAGE":
        return Destination(
            "STAFF_SUPPORT", _uuid_text(data.get("thread_id")) or _uuid_text(aggregate_id)
        )
    if (
        template_code in ("IN_APP_DISPUTE_OPENED", "IN_APP_DISPUTE_ANSWERED")
        and aggregate_type == "dispute"
    ):
        return Destination("DISPUTES", _uuid_text(aggregate_id))
    if template_code == "IN_APP_COLLEGE_INVITATION":
        return Destination("COLLEGE_INVITATIONS")
    if template_code.startswith("IN_APP_COLLEGE_"):
        return Destination("ROSTER")
    if template_code.startswith("IN_APP_TEAM_"):
        return Destination("HIRING", _uuid_text(data.get("job_id")))
    if template_code == "IN_APP_EXPORT_READY":
        return Destination("PRIVACY")
    if (
        template_code in ("IN_APP_MANUAL_RENEWAL", "IN_APP_ACCESS_GRANTED")
        or template_code in _SUBSCRIPTION_TEMPLATES
    ):
        if data.get("purpose") in ("COURSE", "INTERVIEW_SESSION"):
            return Destination("COURSES" if data["purpose"] == "COURSE" else "INTERVIEWS")
        return Destination("SUBSCRIPTION")
    if (
        template_code == "PUSH_INTERVIEW_ALARM"
        or template_code in _APPLICATION_TEMPLATES
        or template_code.startswith("IN_APP_STAGE_")
        or template_code in ("IN_APP_HIRE_PROPOSED", "IN_APP_INTERVIEW_BOOKED", "IN_APP_EXPIRED")
    ):
        app_id = _uuid_text(data.get("application_id")) or (
            _uuid_text(aggregate_id) if aggregate_type == "application" else None
        )
        return Destination("APPLICATION", app_id) if app_id else Destination("APPLICATIONS")
    if template_code == "IN_APP_SHORTLIST_INVITED":
        job_id = _uuid_text(data.get("job_id"))
        return Destination("JOB", job_id) if job_id else Destination("APPLICATIONS")
    if template_code == "IN_APP_INTERVIEW_FEEDBACK_READY":
        session_id = _uuid_text(data.get("session_id")) or (
            _uuid_text(aggregate_id) if aggregate_type == "interview_session" else None
        )
        return Destination("INTERVIEW_REPORT", session_id)
    if template_code in _AI_INTERVIEW_STUDENT_TEMPLATES:
        interview_id = _uuid_text(data.get("interview_id"))
        return (
            Destination("AI_INTERVIEW", interview_id)
            if interview_id
            else Destination("APPLICATIONS")
        )
    if template_code in _SUBSCRIPTION_TEMPLATES:
        return Destination("SUBSCRIPTION")
    if template_code == "IN_APP_PROFILE_INCOMPLETE":
        return Destination("PROFILE")
    if template_code == "IN_APP_DAILY_REMINDER":
        return Destination("STREAK")
    if template_code == "IN_APP_SUPPORT_REPLIED":
        thread_id = _uuid_text(data.get("thread_id")) or (
            _uuid_text(aggregate_id) if aggregate_type == "support_thread" else None
        )
        return Destination("SUPPORT", thread_id)
    if template_code in COURSE_NUDGE_TEMPLATES.values():
        course_id = _uuid_text(target_id)
        return Destination("COURSE", course_id) if course_id else Destination("INBOX")
    if template_code == "IN_APP_PROFILE_UNDER_REVIEW":
        return Destination("SUPPORT")
    return Destination("INBOX")
