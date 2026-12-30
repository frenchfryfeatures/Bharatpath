"""notifications - business rules and transaction boundaries

Event to channel fan-out, templates.

Services own the transaction. They never touch `Request`, and anything that
reveals private data writes its audit row on the same session before the
transaction closes.

**Two phases, two kinds of transaction.** `dispatch_event` and `nudge_page`
decide: they write one `notifications` row per recipient, channel and
template -- skipped rows included, with their reason -- and return what is
left to send. The task commits that, then `send` delivers each message in its
own short transaction. A provider call never runs inside the transaction that
decided to make it, so a slow SMS gateway holds no locks, and a crash between
the two leaves a PENDING row rather than a message sent twice.

**At least once, deduplicated.** The relay may deliver an event twice. Every
row is keyed (`dedupe_key`: the event or nudge, the recipient, the template),
so the second dispatch writes nothing new and returns the rows still PENDING
from the first, which `send` then claims with `SKIP LOCKED`.

**Contacts never reach the table or the outbox.** A row names the account or
the roster entry; the phone number or address is resolved in memory for the
send and dropped.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from fastapi import status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.errors import AppError, NotFoundError, ValidationError
from app.core.i18n import DEFAULT_LOCALE, load_bundle
from app.core.logging import get_logger
from app.core.pagination import clamp_limit, decode_cursor, encode_cursor
from app.core.tenant import TenantContext
from app.modules.access import service as access_service
from app.modules.applications import service as applications_service
from app.modules.college import service as college_service
from app.modules.courses import service as courses_service
from app.modules.engagement import service as engagement_service
from app.modules.identity import service as identity_service
from app.modules.kyb import service as kyb_service
from app.modules.notifications import (
    copy,
    feedback,
    library,
    marketing,
    policy,
    repository,
    unsubscribe,
)
from app.modules.notifications.domain import (
    COURSE_NUDGE_TEMPLATES,
    DAILY_REMINDER_TEMPLATE,
    DEFAULT_COURSE_NUDGE_RULES,
    DEFAULT_NUDGE_RULES,
    IST,
    KYB_REVIEWER_PERMISSION,
    NUDGE_TEMPLATES,
    SUPPORT_PERMISSION,
    CourseNudgeRules,
    CourseNudgeRulesError,
    DueCourse,
    NudgeRules,
    NudgeRulesError,
    Planned,
    Preferences,
    Recipient,
    choose_course_nudge,
    course_nudge_due,
    course_nudge_rules_from_config,
    daily_reminder_due,
    delivery_decision,
    destination_for,
    format_amount,
    format_date,
    format_moment,
    nudge_due,
    nudge_rules_from_config,
    plan_for,
    render,
    same_ist_day,
    within_sending_hours,
)
from app.modules.notifications.providers import (
    DeliveryError,
    get_email_provider,
    get_sms_provider,
)
from app.modules.notifications.schemas import (
    InboxDestination,
    InboxItem,
    InboxPage,
    PreferencesResponse,
    SuppressResponse,
)
from app.modules.notifications.templates import (
    TEMPLATES_VERSION,
    MessageTemplate,
    template_by_code,
)
from app.modules.resume import service as resume_service

logger = get_logger(__name__)

NUDGE_CONFIG_KEY: Final = "notifications.nudges"
COURSE_NUDGE_CONFIG_KEY: Final = "notifications.course_nudges"
NUDGE_PAGE_SIZE: Final = 500
EMPLOYER_OWNER_ROLES: Final = frozenset({"EMPLOYER_OWNER"})
EMPLOYER_HIRING_ROLES: Final = EMPLOYER_OWNER_ROLES | {"EMPLOYER_RECRUITER"}
COLLEGE_ADMIN_ROLES: Final = frozenset({"COLLEGE_ADMIN"})


class NotificationNotFoundError(NotFoundError):
    code = "notification_not_found"
    title = "Notification not found"


async def register_push_device(
    session: AsyncSession, *, ctx: TenantContext, token: str, platform: str
) -> None:
    await repository.register_push_device(
        session, user_id=ctx.user_id, token=token, platform=platform
    )


async def record_foreground(session: AsyncSession, *, ctx: TenantContext, token: str) -> None:
    if ctx.pool != "CANDIDATE":
        return
    prefs = (await repository.preferences_for(session, user_ids=[ctx.user_id])).get(ctx.user_id)
    now = datetime.now(UTC)
    if not prefs or not prefs.push_enabled or not policy.expanded(prefs.options):
        return
    opts = prefs.options
    if not (
        policy.permitted(opts, "marketing")
        and policy.local_time(now, opts).hour >= 20
        and int(opts.get("quiet_start", 21)) > 21
        and not policy.quiet(now, opts)
    ):
        return
    # Use server time. Only the current owner can mark their own active device.
    await session.execute(
        text("""
        UPDATE push_devices SET foreground_at=:now
        WHERE user_id=:uid AND active AND token=:token
        AND (foreground_at IS NULL OR foreground_at<:cutoff)
    """),
        {"now": now, "uid": ctx.user_id, "token": token, "cutoff": now - timedelta(minutes=2)},
    )


async def unregister_push_device(session: AsyncSession, *, ctx: TenantContext, token: str) -> None:
    await repository.unregister_push_device(session, user_id=ctx.user_id, token=token)


class NudgeRulesInvalidError(AppError):
    """A bad `notifications.nudges` row stops the sweep. Falling back to the
    defaults would nudge people on rules nobody chose."""

    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    code = "nudge_rules_invalid"
    title = "Nudge rules are misconfigured"


class CourseNudgeRulesInvalidError(AppError):
    """A bad `notifications.course_nudges` row stops the sweep, and the course
    analytics that reads its stalled threshold, for the same reason."""

    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    code = "course_nudge_rules_invalid"
    title = "Course reminder rules are misconfigured"


@dataclass(frozen=True, slots=True)
class Outgoing:
    """One message to hand to a provider. Held in memory only."""

    notification_id: uuid.UUID
    channel: str
    to: str
    subject: str | None
    body: str
    dlt_template_id: str | None
    #: Who it is for and what kind, so `send` can attach RFC 8058 unsubscribe
    #: headers to a nudge. A nudge is the only message a person
    #: may reasonably not want; a transactional one carries no unsubscribe,
    #: because "your payment failed" is not something to opt out of.
    user_id: uuid.UUID | None = None
    category: str = "TRANSACTIONAL"


@dataclass(frozen=True, slots=True)
class _Addressee:
    key: str
    user_id: uuid.UUID | None
    roster_entry_id: uuid.UUID | None
    locale: str
    recipient: Recipient
    preferences: Preferences
    suppressed: frozenset[str]
    options: dict[str, Any] | None = None


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


def _uuid(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value)) if value is not None else None
    except ValueError:
        return None


def _localised(template: MessageTemplate, locale: str) -> str:
    """The reader's language, else English, else the template's own source.
    Per key, so one missing translation does not revert the message."""
    return (
        load_bundle(locale).get(template.key)
        or load_bundle(DEFAULT_LOCALE).get(template.key)
        or template.body
    )


def _provider_configured(channel: str) -> bool:
    if channel == "SMS":
        return get_sms_provider().configured
    if channel == "EMAIL":
        return get_email_provider().configured
    return channel == "IN_APP"


# ---------------------------------------------------------------------------
# Who
# ---------------------------------------------------------------------------
async def _account_addressees(session: AsyncSession, user_ids: list[uuid.UUID]) -> list[_Addressee]:
    unique = list(dict.fromkeys(user_ids))
    contacts = await identity_service.contacts(session, user_ids=unique)
    preferences = await repository.preferences_for(session, user_ids=unique)
    suppressions = await repository.open_suppressions(session, user_ids=unique)
    addressees = []
    for user_id in unique:
        contact = contacts.get(user_id)
        if contact is None:
            continue
        stored = preferences.get(user_id)
        addressees.append(
            _Addressee(
                key=f"user:{user_id}",
                user_id=user_id,
                roster_entry_id=None,
                locale=contact.locale,
                recipient=Recipient(
                    account_active=contact.status == "ACTIVE",
                    phone=contact.phone,
                    email=contact.email,
                ),
                preferences=Preferences(
                    sms_enabled=stored.sms_enabled,
                    email_enabled=stored.email_enabled,
                    push_enabled=stored.push_enabled,
                    nudges_enabled=stored.nudges_enabled,
                )
                if stored
                else Preferences(),
                options=stored.options if stored else {},
                suppressed=suppressions.get(user_id, frozenset()),
            )
        )
    return addressees


async def _organisation_members(
    session: AsyncSession, tenant_id: uuid.UUID | None, roles: frozenset[str]
) -> list[uuid.UUID]:
    if tenant_id is None:
        return []
    return await identity_service.member_ids(session, tenant_id=tenant_id, roles=roles)


async def _addressees(
    session: AsyncSession, plan: Planned, payload: dict[str, Any], aggregate_id: str
) -> list[_Addressee]:
    audience = plan.audience
    if audience == "CANDIDATE":
        ids = [_uuid(payload.get("candidate_id"))]
    elif audience == "USER":
        ids = [_uuid(payload.get("user_id"))]
    elif audience == "DISPUTE_RAISER":
        ids = [_uuid(payload.get("raised_by"))]
    elif audience == "EMPLOYER_OWNERS":
        ids = list(
            await _organisation_members(
                session, _uuid(payload.get("tenant_id")), EMPLOYER_OWNER_ROLES
            )
        )
    elif audience == "AI_INTERVIEW_HOST":
        tenant_id, host = _uuid(payload.get("tenant_id")), _uuid(payload.get("invited_by"))
        hiring = await _organisation_members(session, tenant_id, EMPLOYER_HIRING_ROLES)
        ids = (
            [host]
            if host in hiring
            else list(await _organisation_members(session, tenant_id, EMPLOYER_OWNER_ROLES))
        )
    elif audience == "COLLEGE_ADMINS":
        ids = list(
            await _organisation_members(
                session, _uuid(payload.get("tenant_id")), COLLEGE_ADMIN_ROLES
            )
        )
    elif audience == "KYB_REVIEWERS":
        ids = list(await access_service.staff_holding(session, permission=KYB_REVIEWER_PERMISSION))
    elif audience == "INTEGRITY_AGENTS":
        ids = list(await access_service.staff_holding(session, permission="integrity.resolve"))
    elif audience == "DISPUTE_AGENTS":
        ids = list(await access_service.staff_holding(session, permission="disputes.resolve"))
    elif audience == "SUPPORT_AGENTS":
        ids = list(await access_service.staff_holding(session, permission=SUPPORT_PERMISSION))
        assigned = await session.scalar(
            text("SELECT assigned_to FROM support_threads WHERE id=:id"),
            {"id": _uuid(payload.get("thread_id"))},
        )
        if assigned in ids:
            ids = [assigned]
    elif audience == "ROSTER_ACCOUNT":
        # Never create an account or expose a match to the inviting college.
        # Reuse the student portal's own pending-invitation check, including expiry.
        from app.core.db import clear_transaction_tenant, set_transaction_user

        contacts = await _roster_addressee(session, payload, aggregate_id)
        # Candidate policies require an unbound tenant after the college lookup.
        await clear_transaction_tenant(session)
        if not contacts:
            return []
        address = contacts[0].recipient
        matches = list(
            await session.scalars(
                text("""
            SELECT id FROM users WHERE status='ACTIVE' AND pool='CANDIDATE'
            AND (phone=:phone OR lower(email)=lower(:email)) LIMIT 2
        """),
                {"phone": address.phone, "email": address.email},
            )
        )
        if len(matches) != 1:
            return []
        await set_transaction_user(session, matches[0])
        if not await session.scalar(
            text("""
            SELECT EXISTS(SELECT 1 FROM invitations_for_candidate() WHERE entry_id=:entry)
        """),
            {"entry": _uuid(aggregate_id)},
        ):
            return []
        ids = [matches[0]]
    elif audience == "SUBSCRIBER":
        subscriber = _uuid(payload.get("subscriber_id"))
        if payload.get("subscriber_type") == "USER":
            ids = [subscriber]
        elif subscriber is None:
            ids = []
        else:
            tenant = await identity_service.get_tenant(session, tenant_id=subscriber)
            roles = EMPLOYER_OWNER_ROLES if tenant.type == "EMPLOYER" else COLLEGE_ADMIN_ROLES
            ids = list(await _organisation_members(session, subscriber, roles))
    else:  # ROSTER_CONTACT
        return await _roster_addressee(session, payload, aggregate_id)
    return await _account_addressees(session, [i for i in ids if i is not None])


async def _roster_addressee(
    session: AsyncSession, payload: dict[str, Any], aggregate_id: str
) -> list[_Addressee]:
    """A college's invitation, to whatever contact the college uploaded. The
    contact may belong to nobody on the platform yet, so there is no account,
    no language and no preference to consult: English, everything on."""
    tenant_id, entry_id = _uuid(payload.get("tenant_id")), _uuid(aggregate_id)
    if tenant_id is None or entry_id is None:
        return []
    found = await college_service.invitation_recipient(
        session, tenant_id=tenant_id, entry_id=entry_id
    )
    if found is None:
        return []
    return [
        _Addressee(
            key=f"roster:{entry_id}",
            user_id=None,
            roster_entry_id=entry_id,
            locale=DEFAULT_LOCALE,
            recipient=Recipient(account_active=True, phone=found.phone, email=found.email),
            preferences=Preferences(),
            suppressed=frozenset(),
        )
    ]


async def _variables(
    session: AsyncSession, plan: Planned, payload: dict[str, Any]
) -> dict[str, Any]:
    values: dict[str, Any] = {}
    for name in plan.variables:
        if name in ("employer", "college"):
            tenant_id = _uuid(payload.get("tenant_id"))
            if tenant_id is not None:
                values[name] = (
                    await identity_service.get_tenant(session, tenant_id=tenant_id)
                ).name
        elif name == "amount" and isinstance(payload.get("amount_minor"), int):
            values[name] = int(payload["amount_minor"])
        elif name == "date" and payload.get("debit_not_before"):
            values[name] = datetime.fromisoformat(str(payload["debit_not_before"]))
        elif name == "when" and payload.get("expires_at"):
            values[name] = datetime.fromisoformat(str(payload["expires_at"]))
        elif name == "reason":
            tenant_id = _uuid(payload.get("tenant_id"))
            submission_id = _uuid(payload.get("submission_id"))
            if tenant_id is not None and submission_id is not None:
                values[name] = (
                    await kyb_service.decision_reason_for_delivery(
                        session, tenant_id=tenant_id, submission_id=submission_id
                    )
                    or ""
                )
    if payload.get("interview_at"):
        values["when"] = datetime.fromisoformat(str(payload["interview_at"]))
    elif {"message", "when", "link"} & set(plan.variables):
        values.update(await _message_variables(session, payload))
    return values


async def _message_variables(session: AsyncSession, payload: dict[str, Any]) -> dict[str, Any]:
    """An employer's message, read at dispatch: the payload names it and
    carries none of its words. A template that does not use a value ignores
    it; a missing link becomes an empty line, never a visible `{link}`."""
    message_id = _uuid(payload.get("message_id"))
    found = (
        await applications_service.message_for_delivery(session, message_id=message_id)
        if message_id is not None
        else None
    )
    if found is None:
        return {}
    values: dict[str, Any] = {"message": found.body, "link": found.link or ""}
    if found.scheduled_at is not None:
        values["when"] = found.scheduled_at
    return values


def _for_channel(values: dict[str, Any], channel: str) -> dict[str, str]:
    rendered: dict[str, str] = {}
    for name, value in values.items():
        if name == "amount":
            rendered[name] = format_amount(int(value), channel=channel)
        elif name == "date":
            rendered[name] = format_date(value)
        elif name == "when":
            rendered[name] = format_moment(value)
        else:
            rendered[name] = str(value)
    return rendered


# ---------------------------------------------------------------------------
# Decide
# ---------------------------------------------------------------------------
async def _write(
    session: AsyncSession,
    *,
    addressee: _Addressee,
    template: MessageTemplate,
    category: str,
    values: dict[str, Any],
    dedupe_key: str,
    source_event_id: uuid.UUID | None,
    mandatory: bool,
    now: datetime,
    payload: dict[str, Any] | None = None,
    target_id: uuid.UUID | None = None,
) -> Outgoing | None:
    channel = template.channel
    body = render(
        _localised(template, addressee.locale), _for_channel(values, channel), channel=channel
    )
    state, reason = delivery_decision(
        template=template,
        category=category,
        recipient=addressee.recipient,
        preferences=addressee.preferences,
        suppressed_channels=addressee.suppressed,
        provider_configured=_provider_configured(channel),
        mandatory=mandatory,
    )
    data = payload or {}
    code = template.code.removeprefix("EMAIL_").removeprefix("IN_APP_")
    opts = addressee.options or {}
    uid = addressee.user_id
    if await repository.contact_blocked(session, uid, code, data):
        return None
    subject = template.subject
    if channel == "EMAIL":
        if code in copy.SAFE_KEYS:
            safe = copy.words(addressee.locale, "notice." + copy.SAFE_KEYS[code])
            body = render(safe, _for_channel(values, channel), channel=channel)
        if addressee.locale != "en":
            subject = copy.heading(code, addressee.locale)
    reachable = bool(
        uid
        and code in policy.FALLBACK_HOURS
        and addressee.preferences.push_enabled
        and not addressee.suppressed.intersection({"PUSH", "ALL"})
        and await repository.users_with_active_push_device(session, user_ids=[uid])
    )
    fields = policy.timing(code, now, data, opts, reachable)
    if channel == "EMAIL":
        fields["push_after"] = None
    else:
        fields["email_after"] = None
    if code in (
        "ASSESSMENT_INVITATION",
        "ASSESSMENT_INVITATION_DEADLINE",
        "INTERVIEW_BOOKED",
        "INTERVIEW_INVITATION",
    ) and values.get("when"):
        fields["expires_at"] = min(fields["expires_at"], values["when"])
    alarm_key: str | None = None
    if (
        code in ("INTERVIEW_BOOKED", "INTERVIEW_INVITATION")
        and data.get("application_id")
        and values.get("when")
    ):
        # An invitation and the booking for the same time are one message, and
        # one alarm. A booking that moved is always its own message.
        booking = f"booking:{uid}:{data['application_id']}:{values['when'].timestamp()}:{channel}"
        alarm_key = booking + ":alarm"
        dedupe_key = f"{booking}:{source_event_id}" if data.get("moved") else booking
    if (
        code in ("MANUAL_RENEWAL", "PAYMENT_FAILED", "ACCESS_ENDED")
        and channel == "EMAIL"
        and uid
        and data.get("subscription_id")
    ):
        cycle = str(data["subscription_id"])
        fields["policy"]["cycle"] = cycle
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k,0))"), {"k": str(uid) + cycle}
        )
        if await session.scalar(
            text("""SELECT EXISTS(SELECT 1 FROM notifications WHERE user_id=:uid AND channel='EMAIL'
            AND policy->>'cycle'=:cycle AND state IN ('SENT','PENDING') AND created_at>:since
                AND dedupe_key<>:key)"""),
            {"uid": uid, "cycle": cycle, "since": now - timedelta(days=1), "key": dedupe_key},
        ):
            return None
    if code == "DAILY_REMINDER":
        channel = "PUSH"
        local = now.astimezone(IST)
        past = (
            await session.execute(
                text("""
            SELECT n.policy,max(d.attempted_at) AS accepted FROM notifications n
            JOIN push_deliveries d ON d.notification_id=n.id AND d.ticket_id IS NOT NULL
            WHERE n.user_id=:uid AND n.policy->>'topic'='streak'
              AND d.attempted_at BETWEEN :since AND :now
            GROUP BY n.id ORDER BY accepted DESC
        """),
                {"uid": uid, "since": now - timedelta(days=30), "now": now},
            )
        ).all()
        reminder = library.eligible(data["reminders"], local, 3, past, dedupe_key).get("streak")
        if not reminder:
            return None
        subject, body = reminder.render(
            addressee.locale, marketing.Suggestion("streak", "STREAK", 0)
        )
        fields["policy"].update(reminder.metadata(), slot=3)
        fields["expires_at"] = now + timedelta(minutes=reminder.config["ttl"])
    if code == "PROFILE_INCOMPLETE" and not addressee.preferences.nudges_enabled:
        fields["push_after"] = None
    group = None
    if (
        channel == "IN_APP"
        and uid
        and code
        in (
            "INTEGRITY_REVIEW",
            "SUPPORT_MESSAGE",
            "SUPPORT_REPLIED",
            "EMPLOYER_MESSAGE",
            "KYB_SUBMITTED",
            "KYB_RESUBMITTED",
            "APPLICATION_SENT",
            "EXPIRED",
            "STAGE_INTERVIEW",
            "STAGE_DECISION",
            "TEAM_APPLICANTS",
            "TEAM_ANSWERED",
            "PAYMENT_FAILED",
        )
    ):
        scope = (
            data.get("thread_id")
            or data.get("application_id")
            or data.get("tenant_id")
            or data.get("purpose")
        )
        if code in ("APPLICATION_SENT", "EXPIRED", "INTEGRITY_REVIEW"):
            scope = "daily"
        if code.startswith("TEAM_"):
            scope = data.get("job_id")
        label = "KYB" if code.startswith("KYB") else code
        group = f"{label}:{scope}:{now.astimezone(IST).date()}"
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k,0))"),
            {"k": str(uid) + group},
        )
    notification_id = await repository.insert_notification(
        session,
        **fields,
        group_key=group,
        user_id=addressee.user_id,
        roster_entry_id=addressee.roster_entry_id,
        template_code=template.code,
        channel=channel,
        category=category,
        locale=addressee.locale,
        templates_version=TEMPLATES_VERSION,
        subject=subject,
        body=body,
        state=state,
        skip_reason=reason,
        source_event_id=source_event_id,
        target_id=target_id,
        dedupe_key=dedupe_key,
        sent_at=now if state == "DELIVERED" else None,
    )
    if notification_id and group and state == "DELIVERED":
        await session.execute(
            text("""UPDATE notifications SET dismissed_at=now(),push_after=NULL
          WHERE user_id=:uid AND group_key=:g AND id<>:id AND dismissed_at IS NULL"""),
            {"uid": uid, "g": group, "id": notification_id},
        )
    # Not only when this row was written: the invitation may already have said
    # the time, and the alarm is still owed.
    if (
        alarm_key
        and uid
        and channel == "IN_APP"
        and code == "INTERVIEW_BOOKED"
        and values["when"] > now + timedelta(hours=1)
    ):
        await repository.insert_notification(
            session,
            user_id=uid,
            template_code="PUSH_INTERVIEW_ALARM",
            channel="PUSH",
            category="TRANSACTIONAL",
            locale=addressee.locale,
            templates_version=TEMPLATES_VERSION,
            body="Your interview starts in one hour.",
            state="DELIVERED",
            sent_at=now,
            source_event_id=source_event_id,
            dedupe_key=alarm_key,
            push_after=values["when"] - timedelta(hours=1),
            expires_at=values["when"] - timedelta(minutes=45),
            policy={"topic": "alarm", "urgent": True},
        )
    if fields["email_after"] is not None:
        return None
    if notification_id is None:
        # Written by an earlier delivery of the same event. Still PENDING if
        # that attempt died before sending, and then it is ours to send.
        existing = await repository.pending_by_key(session, dedupe_key=dedupe_key)
        if existing is None:
            return None
        notification_id, state = existing, "PENDING"
    if state != "PENDING":
        return None
    to = addressee.recipient.phone if channel == "SMS" else addressee.recipient.email
    assert to is not None  # delivery_decision refused a missing contact
    return Outgoing(
        notification_id=notification_id,
        channel=channel,
        to=to,
        subject=subject,
        body=body,
        dlt_template_id=template.dlt_template_id,
        user_id=addressee.user_id,
        category=category,
    )


def _event_dedupe_key(
    event: Any, plan: Planned, payload: dict[str, Any], addressee_key: str, code: str
) -> str:
    """One message per event, or per `plan.once_per` values when set."""
    if not plan.once_per:
        return f"event:{event.id}:{addressee_key}:{code}"
    values = ":".join(str(payload.get(key)) for key in plan.once_per)
    return f"once:{event.event_type}:{values}:{addressee_key}:{code}"


async def dispatch_event(
    session: AsyncSession, *, event_id: uuid.UUID, now: datetime | None = None
) -> list[Outgoing]:
    """Decide every message one outbox event causes. See the module docstring."""
    now = _now(now)
    event = await repository.outbox_event(session, event_id=event_id)
    if event is None:
        return []
    payload = dict(event.payload or {})
    outgoing: list[Outgoing] = []
    for plan in plan_for(event.event_type, payload):
        values = await _variables(session, plan, payload)
        for addressee in await _addressees(session, plan, payload, event.aggregate_id):
            for code in plan.templates:
                template = template_by_code(code)
                assert template is not None, code  # test_every_planned_template_exists
                message = await _write(
                    session,
                    addressee=addressee,
                    template=template,
                    category="TRANSACTIONAL",
                    values=values,
                    dedupe_key=_event_dedupe_key(event, plan, payload, addressee.key, code),
                    source_event_id=event.id,
                    payload=payload,
                    mandatory=plan.mandatory,
                    now=now,
                )
                if message is not None:
                    outgoing.append(message)
    logger.info("notifications_dispatched", event_type=event.event_type, to_send=len(outgoing))
    return outgoing


# ---------------------------------------------------------------------------
# Send
# ---------------------------------------------------------------------------
def _unsubscribe_headers(message: Outgoing) -> dict[str, str]:
    """RFC 8058 headers, on a nudge to an account, when configured.

    **Only a nudge.** A transactional message -- a receipt, a failed payment,
    a pre-debit notice -- carries no unsubscribe, because it is not something
    to opt out of and offering it would either lie or quietly turn off
    messages the person needs. A roster invitation has no account to
    unsubscribe, which is why `user_id` is checked and not assumed.
    """
    if message.category != "NUDGE" or message.user_id is None:
        return {}
    return unsubscribe.headers_for(message.user_id)


async def send(session: AsyncSession, *, message: Outgoing, now: datetime | None = None) -> str:
    """Hand one message to its provider and record the outcome. Returns the
    row's state, or `NOT_PENDING` if another worker has it or it is done."""
    row = await repository.claim_pending(session, notification_id=message.notification_id)
    if row is None:
        return "NOT_PENDING"
    from app.modules.notifications.delivery import stale

    moment = _now(now)
    if row.email_after and row.email_after > moment:
        return "NOT_PENDING"
    if row.channel not in ("EMAIL", "SMS"):
        return "NOT_PENDING"
    if row.template_code in (
        "EMAIL_APPLICATION_SENT",
        "EMAIL_APPLICATION_UPDATE",
        "EMAIL_PROFILE_INCOMPLETE",
    ):
        await repository.mark(
            session,
            notification_id=row.id,
            state="SKIPPED",
            skip_reason="OPTED_OUT",
            failure_code="policy_cutover",
        )
        return "SKIPPED"
    if row.user_id:
        current = await _account_addressees(session, [row.user_id])
        if not current or not current[0].recipient.account_active:
            await repository.mark(
                session, notification_id=row.id, state="SKIPPED", skip_reason="ACCOUNT_INACTIVE"
            )
            return "SKIPPED"
        recipient = current[0]
        if row.channel in recipient.suppressed or "ALL" in recipient.suppressed:
            await repository.mark(
                session, notification_id=row.id, state="SKIPPED", skip_reason="SUPPRESSED"
            )
            return "SKIPPED"
        if row.template_code != "EMAIL_MANDATE_PRE_DEBIT" and (
            not recipient.preferences.email_enabled
            or (row.category == "NUDGE" and not recipient.preferences.nudges_enabled)
            or (
                row.template_code == "EMAIL_TEAM_DIGEST"
                and not (recipient.options or {}).get("digest")
            )
            or await stale(session, row, moment)
        ):
            await repository.mark(
                session,
                notification_id=row.id,
                state="SKIPPED",
                skip_reason="OPTED_OUT",
                failure_code="stale_or_opted_out",
            )
            return "SKIPPED"
        address = recipient.recipient.email if row.channel == "EMAIL" else recipient.recipient.phone
    else:
        _, agg, data = await repository.source_event_of(session, event_id=row.source_event_id)
        roster = await _roster_addressee(session, data or {}, agg or "")
        address = roster[0].recipient.email if roster else None
    if not address:
        await repository.mark(
            session, notification_id=row.id, state="SKIPPED", skip_reason="NO_CONTACT"
        )
        return "SKIPPED"
    key = feedback.address_key(address) if message.channel == "EMAIL" else None
    if await feedback.blocked(session, key):
        await repository.mark(
            session,
            notification_id=row.id,
            state="SKIPPED",
            skip_reason="SUPPRESSED",
            failure_code="address_suppressed",
        )
        if row.template_code == "EMAIL_MANDATE_PRE_DEBIT":
            logger.warning("pre_debit_email_suppressed", notification_id=str(row.id))
        return "SKIPPED"
    try:
        if message.channel == "SMS":
            if message.dlt_template_id is None:  # pragma: no cover - refused at decision
                raise DeliveryError("dlt_unregistered")
            provider_name = get_sms_provider().name
            ref = await get_sms_provider().send(
                to=address, body=message.body, dlt_template_id=message.dlt_template_id
            )
        else:
            provider_name = get_email_provider().name
            ref = await get_email_provider().send(
                to=address,
                subject=message.subject or "",
                body=message.body,
                headers=_unsubscribe_headers(message),
            )
    except DeliveryError as exc:
        if (
            exc.code
            in (
                "ses_Throttling",
                "ses_TooManyRequestsException",
                "ses_ServiceUnavailableException",
                "ses_ThrottlingException",
            )
            and row.failure_code != "retry_2"
        ):
            second = row.failure_code == "retry_1"
            await repository.mark(
                session,
                notification_id=row.id,
                email_after=moment + timedelta(minutes=10 if second else 5),
                failure_code="retry_2" if second else "retry_1",
            )
            return "RETRY"
        await repository.mark(
            session, notification_id=row.id, state="FAILED", failure_code=exc.code[:64]
        )
        logger.warning("notification_failed", channel=message.channel, code=exc.code)
        return "FAILED"
    await repository.mark(
        session,
        notification_id=row.id,
        state="SENT",
        provider=provider_name,
        provider_ref=ref[:128],
        email_key=key,
        failure_code=None,
        sent_at=_now(now),
    )
    return "SENT"


# ---------------------------------------------------------------------------
# Incomplete-profile nudges (R9)
# ---------------------------------------------------------------------------
async def load_nudge_rules(session: AsyncSession, *, now: datetime) -> tuple[NudgeRules, int]:
    """The rules and the config version they came from (0: our defaults)."""
    row = await repository.current_config(session, key=NUDGE_CONFIG_KEY, now=now)
    if row is None:
        return DEFAULT_NUDGE_RULES, 0
    try:
        return nudge_rules_from_config(row.value), row.version
    except NudgeRulesError as exc:
        logger.error("nudge_rules_invalid", config_version=row.version, error=str(exc))
        raise NudgeRulesInvalidError() from exc


async def load_course_nudge_rules(
    session: AsyncSession, *, now: datetime
) -> tuple[CourseNudgeRules, int]:
    """The course reminders' rules and their config version (0: our defaults)."""
    row = await repository.current_config(session, key=COURSE_NUDGE_CONFIG_KEY, now=now)
    if row is None:
        return DEFAULT_COURSE_NUDGE_RULES, 0
    try:
        return course_nudge_rules_from_config(row.value), row.version
    except CourseNudgeRulesError as exc:
        logger.error("course_nudge_rules_invalid", config_version=row.version, error=str(exc))
        raise CourseNudgeRulesInvalidError() from exc


@dataclass(frozen=True, slots=True)
class NudgePage:
    examined: int
    nudged: int
    outgoing: list[Outgoing]
    #: Pass back as `after_id` for the next page; None when done.
    next_after: uuid.UUID | None


async def nudge_page(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    after_id: uuid.UUID | None = None,
    limit: int = NUDGE_PAGE_SIZE,
) -> NudgePage:
    """One page of the sweep: candidates who signed up long enough ago and
    have started no profile at all -- no upload, no paste, no form.

    Each is nudged only if due (`domain.nudge_due`: under the cap, past the
    interval), has not turned reminders off, and only inside sending hours.
    The nudge's number is claimed before any message is written, so two
    sweeps at once give a person one nudge, and that number is the cap.
    """
    now = _now(now)
    rules, version = await load_nudge_rules(session, now=now)
    if not rules.enabled or rules.max_nudges == 0 or not within_sending_hours(now, rules):
        return NudgePage(examined=0, nudged=0, outgoing=[], next_after=None)

    page = await identity_service.candidates_signed_up_before(
        session,
        before=now - timedelta(hours=rules.first_after_hours),
        after_id=after_id,
        limit=limit,
    )
    started = await resume_service.users_with_any_resume(session, user_ids=page)
    waiting = [user_id for user_id in page if user_id not in started]
    history = await repository.nudge_history(session, user_ids=waiting)
    due = [
        user_id
        for user_id in waiting
        if nudge_due(
            now=now,
            sent=history.get(user_id, (0, None))[0],
            last_sent_at=history.get(user_id, (0, None))[1],
            rules=rules,
        )
    ]

    outgoing: list[Outgoing] = []
    nudged = 0
    for addressee in await _account_addressees(session, due):
        if (
            addressee.user_id in history
            or not addressee.preferences.nudges_enabled
            or not addressee.recipient.account_active
        ):
            continue
        assert addressee.user_id is not None
        nudge_id = await repository.record_nudge(
            session,
            user_id=addressee.user_id,
            sequence=history.get(addressee.user_id, (0, None))[0] + 1,
            rules_version=version,
            now=now,
        )
        if nudge_id is None:
            continue
        nudged += 1
        for code in NUDGE_TEMPLATES:
            template = template_by_code(code)
            assert template is not None, code
            message = await _write(
                session,
                addressee=addressee,
                template=template,
                category="NUDGE",
                values={},
                dedupe_key=f"nudge:{nudge_id}:{code}",
                source_event_id=None,
                mandatory=False,
                now=now,
            )
            if message is not None:
                outgoing.append(message)

    logger.info("profile_nudge_page", examined=len(page), nudged=nudged)
    return NudgePage(
        examined=len(page),
        nudged=nudged,
        outgoing=outgoing,
        next_after=page[-1] if len(page) == limit else None,
    )


async def course_nudge_page(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    after_id: uuid.UUID | None = None,
    limit: int = NUDGE_PAGE_SIZE,
) -> NudgePage:
    """One page of the weekly course reminders (2026-12-22): people who bought,
    started paying for, or opened a course.

    `courses` says who is waiting on what; this decides whether to say so now.
    A person gets **at most one a day**, the one that matters most
    (`choose_course_nudge`); the others are not claimed, so waiting uses none of
    them up. The reminder is claimed before its message is written, so two
    sweeps at once send one. In the app only: the push relay does the rest.
    """
    now = _now(now)
    rules, version = await load_course_nudge_rules(session, now=now)
    if not rules.enabled or not within_sending_hours(now, rules):
        return NudgePage(examined=0, nudged=0, outgoing=[], next_after=None)

    page = await courses_service.people_with_course_interest(
        session, after_id=after_id, limit=limit
    )
    waiting = await courses_service.course_nudge_candidates(
        session, user_ids=page, now=now, rules=rules
    )
    history = await repository.course_nudge_history(
        session, user_ids=list({due.user_id for due in waiting})
    )
    reminded_today = {
        user_id for (user_id, *_), (_, last) in history.items() if same_ist_day(last, now)
    }
    last_sent: dict[tuple[uuid.UUID, str, str], datetime] = {}
    for (user_id, code, kind, _), (_, last) in history.items():
        key = (user_id, code, kind)
        last_sent[key] = max(last, last_sent.get(key, last))
    due: dict[uuid.UUID, list[DueCourse]] = {}
    for item in waiting:
        sent, _ = history.get(_episode(item), (0, None))
        if item.user_id not in reminded_today and course_nudge_due(
            kind=item.kind,
            anchor_at=item.anchor_at,
            now=now,
            sent_in_episode=sent,
            last_sent_at=last_sent.get((item.user_id, item.course_code, item.kind)),
            rules=rules,
        ):
            due.setdefault(item.user_id, []).append(item)

    nudged = 0
    for addressee in await _account_addressees(session, list(due)):
        if not addressee.preferences.nudges_enabled or not addressee.recipient.account_active:
            continue
        assert addressee.user_id is not None
        chosen = choose_course_nudge(due[addressee.user_id])
        assert chosen is not None
        nudge_id = await repository.record_course_nudge(
            session,
            due=chosen,
            sequence=history.get(_episode(chosen), (0, None))[0] + 1,
            rules_version=version,
            now=now,
        )
        if nudge_id is None:
            continue
        nudged += 1
        code = COURSE_NUDGE_TEMPLATES[chosen.kind]
        template = template_by_code(code)
        assert template is not None, code
        await _write(
            session,
            addressee=addressee,
            template=template,
            category="NUDGE",
            values={"course": chosen.title},
            dedupe_key=f"course_nudge:{nudge_id}",
            source_event_id=None,
            mandatory=False,
            now=now,
            target_id=chosen.course_id,
        )

    logger.info("course_nudge_page", examined=len(page), nudged=nudged)
    return NudgePage(
        examined=len(page),
        nudged=nudged,
        outgoing=[],
        next_after=page[-1] if len(page) == limit else None,
    )


def _episode(due: DueCourse) -> tuple[uuid.UUID, str, str, datetime]:
    return (due.user_id, due.course_code, due.kind, due.anchor_at)


async def daily_reminder_page(
    session: AsyncSession,
    *,
    now: datetime | None = None,
    after_id: uuid.UUID | None = None,
    limit: int = NUDGE_PAGE_SIZE,
) -> NudgePage:
    """One page of the end-of-day reminder (2026-11-23).

    A candidate is reminded when they have an opted-in device, have not
    opened the app on today's IST day, have reminders on, and have not been
    reminded today -- the dedupe key is the person and the day, so a second
    run, or a second beat, writes nothing. The worker persists a push-only
    intent, with no inbox or email copy.
    """
    now = _now(now)
    if not daily_reminder_due(now):
        return NudgePage(examined=0, nudged=0, outgoing=[], next_after=None)
    page = await identity_service.candidates_signed_up_before(
        session, before=now, after_id=after_id, limit=limit
    )
    with_device = await repository.users_with_active_push_device(session, user_ids=page)
    opened = await engagement_service.users_who_opened_today(
        session, user_ids=[u for u in page if u in with_device], now=now
    )
    due = [u for u in page if u in with_device and u not in opened]
    template = template_by_code(DAILY_REMINDER_TEMPLATE)
    assert template is not None
    day = now.astimezone(IST).date().isoformat()
    outgoing: list[Outgoing] = []
    reminded = 0
    reminders = await library.current(session, streak=True) if due else []
    for addressee in await _account_addressees(session, due):
        from app.modules.notifications.delivery import streak_due

        if (
            not policy.permitted(addressee.options or {}, "streak")
            or not addressee.user_id
            or not await streak_due(session, addressee.user_id, now)
        ):
            continue
        prefs = addressee.preferences
        if not (prefs.push_enabled and prefs.nudges_enabled) or not (
            addressee.recipient.account_active
        ):
            continue
        assert addressee.user_id is not None
        message = await _write(
            session,
            addressee=addressee,
            template=template,
            category="NUDGE",
            values={},
            payload={"reminders": reminders},
            dedupe_key=f"daily_reminder:{addressee.user_id}:{day}",
            source_event_id=None,
            mandatory=False,
            now=now,
        )
        # In-app rows have nothing to send here (the push queue picks them
        # up), so `reminded` counts people considered, a repeat included.
        reminded += 1
        if message is not None:
            outgoing.append(message)
    logger.info("daily_reminder_page", examined=len(page), reminded=reminded)
    return NudgePage(
        examined=len(page),
        nudged=reminded,
        outgoing=outgoing,
        next_after=page[-1] if len(page) == limit else None,
    )


# ---------------------------------------------------------------------------
# The reader's side
# ---------------------------------------------------------------------------
async def inbox(
    session: AsyncSession, *, ctx: TenantContext, cursor: str | None, limit: int | None
) -> InboxPage:
    size = clamp_limit(limit)
    after: tuple[datetime, uuid.UUID] | None = None
    if cursor is not None:
        payload = decode_cursor(cursor)
        try:
            after = (datetime.fromisoformat(str(payload["t"])), uuid.UUID(str(payload["i"])))
        except (KeyError, ValueError) as exc:
            raise ValidationError(code="invalid_cursor") from exc
    rows = await repository.inbox(session, user_id=ctx.user_id, after=after, limit=size)
    return InboxPage(
        items=[
            _inbox_item(row, aggregate_type=kind, aggregate_id=agg, payload=payload)
            for row, kind, agg, payload in rows
        ],
        next_cursor=encode_cursor(
            {
                "t": (rows[-1][0].sent_at or rows[-1][0].created_at).isoformat(),
                "i": str(rows[-1][0].id),
            }
        )
        if len(rows) == size
        else None,
        unread=await repository.unread_count(session, user_id=ctx.user_id),
    )


async def mark_read(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    notification_id: uuid.UUID,
    now: datetime | None = None,
) -> InboxItem:
    """Someone else's message is a 404, never a 403."""
    row = await repository.mark_read(
        session, user_id=ctx.user_id, notification_id=notification_id, now=_now(now)
    )
    if row is None:
        raise NotificationNotFoundError()
    kind, agg, payload = await repository.source_event_of(session, event_id=row.source_event_id)
    return _inbox_item(row, aggregate_type=kind, aggregate_id=agg, payload=payload)


def _inbox_item(
    row: Any,
    *,
    aggregate_type: str | None,
    aggregate_id: str | None,
    payload: dict[str, Any] | None,
) -> InboxItem:
    target = destination_for(
        row.template_code,
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        payload=payload,
        target_id=row.target_id,
    )
    item = InboxItem.model_validate(row)
    if row.locale != "en" and not row.campaign_id:
        item.heading = copy.heading(row.template_code.removeprefix("IN_APP_"), row.locale)
    item.created_at = row.sent_at or row.created_at
    item.destination = InboxDestination(
        kind=row.policy.get("destination", target.kind), id=target.id
    )
    return item


async def preferences(session: AsyncSession, *, ctx: TenantContext) -> PreferencesResponse:
    contacts = await identity_service.contacts(session, user_ids=[ctx.user_id])
    stored = (await repository.preferences_for(session, user_ids=[ctx.user_id])).get(ctx.user_id)
    current = (
        Preferences(
            sms_enabled=stored.sms_enabled,
            email_enabled=stored.email_enabled,
            push_enabled=stored.push_enabled,
            nudges_enabled=stored.nudges_enabled,
        )
        if stored
        else Preferences()
    )
    return PreferencesResponse(
        options=dict(stored.options if stored else {}),
        devices=int(
            await session.scalar(
                text("SELECT count(*) FROM push_devices WHERE user_id=:uid AND active"),
                {"uid": ctx.user_id},
            )
            or 0
        ),
        locale=contacts[ctx.user_id].locale,
        sms_enabled=current.sms_enabled,
        email_enabled=current.email_enabled,
        push_enabled=current.push_enabled,
        nudges_enabled=current.nudges_enabled,
    )


async def update_preferences(
    session: AsyncSession, *, ctx: TenantContext, changes: dict[str, Any]
) -> PreferencesResponse:
    locale = changes.pop("locale", None)
    if locale is not None:
        await identity_service.set_locale(session, user_id=ctx.user_id, locale=locale)
    opts = {k: v for k, v in (changes.pop("options", None) or {}).items() if v is not None}
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"), {"key": str(ctx.user_id)}
    )
    current = (await repository.preferences_for(session, user_ids=[ctx.user_id])).get(ctx.user_id)
    previous = dict(current.options if current else {})
    history = list(current.consent_history if current else [])
    if "timezone" in opts:
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(opts["timezone"])
        except (ValueError, KeyError) as exc:
            raise ValidationError(code="invalid_timezone") from exc
    if "marketing" in opts:
        if opts["marketing"] and (
            opts.get("consent_version") not in policy.CONSENTS or ctx.pool != "CANDIDATE"
        ):
            raise ValidationError(code="explicit_marketing_consent_required")
        version = (
            opts.get("consent_version") if opts["marketing"] else previous.get("consent_version")
        )
        if not opts["marketing"]:
            opts.pop("consent_version", None)
        if opts["marketing"] != previous.get("marketing", False) or (
            opts["marketing"] and version != previous.get("consent_version")
        ):
            history.append(
                {
                    "at": datetime.now(UTC).isoformat(),
                    "allowed": opts["marketing"],
                    "version": version,
                    "source": "preferences",
                    "locale": (await preferences(session, ctx=ctx)).locale,
                }
            )
    else:
        opts.pop("consent_version", None)
    flags = {k: v for k, v in changes.items() if v is not None}
    if "marketing" in opts:
        # The switch says reminders too, so it stops the ones in the
        # Notifications list as well, and a yes brings them back.
        flags.setdefault("nudges_enabled", opts["marketing"])
        if opts["marketing"]:
            # An older app turned alerts off for the whole account on "Not now".
            # Left there, this would be a switch that shows on and does nothing.
            flags.setdefault("push_enabled", True)
    if opts:
        flags.update(options={**previous, **opts}, consent_history=history)
    if flags:
        await repository.upsert_preferences(session, user_id=ctx.user_id, values=flags)
    return await preferences(session, ctx=ctx)


async def suppress(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    user_id: uuid.UUID,
    channel: str,
    reason: str,
    request_id: str | None = None,
) -> SuppressResponse:
    """Put one account on the suppression list for a channel, or for all of
    them. Our decision, not the person's preference: a bounced address, a
    complaint, a request made to support. Audited."""
    if not await identity_service.contacts(session, user_ids=[user_id]):
        raise NotificationNotFoundError(code="notification_recipient_not_found")
    created = await repository.suppress(
        session, user_id=user_id, channel=channel, reason=reason, created_by=ctx.user_id
    )
    await audit_event(
        session,
        action=AuditAction.NOTIFICATIONS_SUPPRESSED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="user",
        target_id=user_id,
        request_id=request_id,
        metadata={"channel": channel, "reason": reason, "created": created},
    )
    return SuppressResponse(user_id=user_id, channel=channel, created=created)


# ---------------------------------------------------------------------------
# Messages a crashed worker left behind
# ---------------------------------------------------------------------------
#: How long a message must sit PENDING before the sweep treats it as
#: abandoned rather than in flight. `send_all` works through a batch one short
#: transaction at a time, so a large fan-out can legitimately leave rows
#: PENDING for a while; fifteen minutes is far longer than that takes and far
#: shorter than a person would wait to hear about a payment.
ORPHAN_AFTER_MINUTES: Final = 15

#: A bounded batch, like every other sweep here. A backlog drains over
#: several runs rather than holding one worker for an unbounded time.
ORPHAN_BATCH: Final = 200


async def orphaned_messages(
    session: AsyncSession, *, now: datetime | None = None, limit: int = ORPHAN_BATCH
) -> list[Outgoing]:
    """Rebuild the messages a crashed worker decided and never sent.

    **The contact has to be resolved again, not read back.** Nothing stores
    it: `Notification` keeps the rendered body and who it was for, and never
    the address, because a contact on a message row is a second copy of
    personal data that the erasure would then have to find. So this asks
    `identity` for the address exactly as the original dispatch did.

    That re-resolution is also a correctness win rather than a cost. A
    message decided an hour ago and sent now goes to the address the person
    has *now*, and a message for somebody since deleted resolves to no
    contact and is dropped here rather than sent to a stranger.
    """
    moment = _now(now)
    rows = await repository.orphaned_pending(
        session, cutoff=moment - timedelta(minutes=ORPHAN_AFTER_MINUTES), limit=limit
    )
    if not rows:
        return []

    user_ids = [row.user_id for row in rows if row.user_id is not None]
    contacts = await identity_service.contacts(session, user_ids=user_ids)

    outgoing: list[Outgoing] = []
    for row in rows:
        contact = contacts.get(row.user_id) if row.user_id is not None else None
        if row.roster_entry_id:
            _, agg, data = await repository.source_event_of(session, event_id=row.source_event_id)
            roster = await _roster_addressee(session, data or {}, agg or "")
            address = roster[0].recipient.email if roster else None
        elif contact is None or contact.status != "ACTIVE":
            # Erased, suspended, or simply gone between the decision and now.
            await repository.mark(
                session, notification_id=row.id, state="SKIPPED", skip_reason="ACCOUNT_INACTIVE"
            )
            continue
        else:
            address = contact.phone if row.channel == "SMS" else contact.email
        if not address:
            await repository.mark(
                session, notification_id=row.id, state="SKIPPED", skip_reason="NO_CONTACT"
            )
            continue
        template = template_by_code(row.template_code)
        outgoing.append(
            Outgoing(
                notification_id=row.id,
                channel=row.channel,
                to=address,
                subject=row.subject,
                # The stored body, never re-rendered. It was written in the
                # reader's language at the time and against the template
                # version recorded on the row; re-rendering now could quietly
                # send different words than the ones we recorded sending.
                body=row.body,
                dlt_template_id=template.dlt_template_id if template is not None else None,
                user_id=row.user_id,
                category=row.category,
            )
        )
    return outgoing


async def unsubscribe_by_token(session: AsyncSession, *, token: str) -> bool:
    """Turn nudges off for whoever this token names.

    **Nudges only, and only off.** The token cannot turn anything on, cannot
    touch another preference, and cannot read anything. The worst a stolen
    one does is stop reminders its holder was already receiving.

    Returns False for a token that is expired, forged, for another purpose,
    or names an account that no longer exists. The caller answers the same
    way in every case: an unauthenticated endpoint that distinguishes them is
    a way to probe for valid tokens, and for an account's existence.

    Idempotent -- a mail client that retries one-click must not be an error.
    """
    user_id = unsubscribe.verify(token)
    if user_id is None:
        return False
    found = await identity_service.contacts(session, user_ids=[user_id])
    if user_id not in found:
        return False
    await repository.upsert_preferences(session, user_id=user_id, values={"nudges_enabled": False})
    logger.info("nudges_unsubscribed", user_id=str(user_id), via="email_link")
    return True


async def read_all(session: AsyncSession, *, ctx: TenantContext, through: datetime) -> None:
    if through.tzinfo is None:
        raise ValidationError(code="timezone_required")
    await session.execute(
        text("""UPDATE notifications SET read_at=now() WHERE user_id=:uid AND channel='IN_APP'
        AND state='DELIVERED' AND read_at IS NULL AND
            coalesce(sent_at,created_at)<=least(:cutoff,now())"""),
        {"uid": ctx.user_id, "cutoff": through},
    )


async def engagement(
    session: AsyncSession, *, ctx: TenantContext, nid: uuid.UUID, action: str
) -> InboxItem:
    from sqlalchemy import select

    from app.modules.notifications.models import Notification

    row = await session.scalar(
        select(Notification)
        .where(
            Notification.id == nid,
            Notification.user_id == ctx.user_id,
            Notification.state == "DELIVERED",
            Notification.channel.in_(("PUSH", "IN_APP")),
        )
        .with_for_update()
    )
    if row is None or (row.channel == "PUSH" and action != "PUSH_OPEN"):
        raise NotificationNotFoundError()
    now = datetime.now(UTC)
    if action == "PUSH_OPEN":
        if row.expires_at and row.expires_at <= now:
            raise NotificationNotFoundError()
        if not await session.scalar(
            text(
                "SELECT EXISTS(SELECT 1 FROM push_deliveries WHERE "
                "notification_id=:id AND state='SENT')"
            ),
            {"id": nid},
        ):
            raise NotificationNotFoundError()
        row.push_opened_at = row.push_opened_at or now
    if action == "DISPLAY":
        if row.campaign_id is None or row.dismissed_at:
            raise NotificationNotFoundError()
        row.displayed_at = row.displayed_at or now
    elif row.channel == "IN_APP":
        row.read_at = row.read_at or now
    if action == "DISMISS":
        row.dismissed_at = row.dismissed_at or now
    elif action != "DISPLAY":
        row.opened_at = row.opened_at or now
    kind, agg, data = await repository.source_event_of(session, event_id=row.source_event_id)
    item = _inbox_item(row, aggregate_type=kind, aggregate_id=agg, payload=data)
    if target_id := row.policy.get("job") or row.policy.get("target_id"):
        item.destination.id = uuid.UUID(target_id)
    return item


async def work_summaries(session: AsyncSession, now: datetime) -> list[Outgoing]:
    """One requested daily employer summary. Staff thresholds are deployment settings."""
    from app.settings import get_settings

    local = now.astimezone(IST)
    outgoing = []

    async def notify(uid: uuid.UUID, code: str, key: str) -> None:
        template = template_by_code(code)
        assert template is not None
        for person in await _account_addressees(session, [uid]):
            message = await _write(
                session,
                addressee=person,
                template=template,
                category="TRANSACTIONAL",
                values={},
                dedupe_key=f"summary:{uid}:{code}:{key}",
                source_event_id=None,
                mandatory=False,
                now=now,
            )
            if message:
                outgoing.append(message)

    if local.hour == 10:
        owners = await session.scalars(
            text("""SELECT DISTINCT n.user_id FROM notifications n
            JOIN notification_preferences p ON n.user_id=p.user_id
            JOIN outbox o ON o.id=n.source_event_id
            JOIN memberships m ON m.user_id=n.user_id AND
                m.tenant_id=(o.payload->>'tenant_id')::uuid
            WHERE m.status='ACTIVE' AND m.role='EMPLOYER_OWNER' AND
                n.template_code='IN_APP_TEAM_APPLICANTS'
            AND n.read_at IS NULL AND n.dismissed_at IS NULL AND n.created_at>:since
            AND p.options->>'digest'='true' AND p.email_enabled"""),
            {"since": now - timedelta(days=1)},
        )
        for owner in owners:
            await notify(owner, "EMAIL_TEAM_DIGEST", local.date().isoformat())
    threshold = get_settings().notifications_escalation_hours
    if threshold > 0:
        overdue = (
            await session.execute(
                text("""SELECT id,last_message_at FROM support_threads
           WHERE state='OPEN' AND last_author='USER' AND last_message_at<:cutoff ORDER BY
                    last_message_at LIMIT 100"""),
                {"cutoff": now - timedelta(hours=threshold)},
            )
        ).all()
        if overdue:
            leads = await access_service.staff_holding(session, permission="communications.approve")
            agents = await access_service.staff_holding(session, permission=SUPPORT_PERMISSION)
            for uid in set(leads).intersection(agents):
                for code in ("IN_APP_SUPPORT_ESCALATION", "EMAIL_SUPPORT_ESCALATION"):
                    await notify(uid, code, local.date().isoformat())
    return outgoing
