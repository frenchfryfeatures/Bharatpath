"""notifications - data access

Event to channel fan-out, templates.

All database access for this module lives here. Private to the module:
no other module may import it (import-linter contract `module-privacy`).

No table here is tenant-scoped. **Every read of a message filters on the
person it was addressed to**, taken from the verified caller, never from a
request.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Uuid, exists, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import ConfigValue, OutboxEvent
from app.modules.notifications.domain import DueCourse
from app.modules.notifications.models import (
    Notification,
    NotificationPreference,
    NotificationSuppression,
    ProfileNudge,
    PushDelivery,
    PushDevice,
)


async def register_push_device(
    session: AsyncSession, *, user_id: uuid.UUID, token: str, platform: str
) -> None:
    await session.execute(
        pg_insert(PushDevice)
        .values(id=uuid.uuid4(), user_id=user_id, token=token, platform=platform, active=True)
        .on_conflict_do_update(
            index_elements=["token"],
            set_={
                "user_id": user_id,
                "platform": platform,
                "active": True,
                "created_at": func.now(),
                "updated_at": func.now(),
                "foreground_at": None,
            },
            where=or_(PushDevice.user_id != user_id, PushDevice.active.is_(False)),
        )
    )


async def unregister_push_device(session: AsyncSession, *, user_id: uuid.UUID, token: str) -> None:
    await session.execute(
        update(PushDevice)
        .where(PushDevice.user_id == user_id, PushDevice.token == token)
        .values(active=False, updated_at=func.now(), foreground_at=None)
    )


async def users_with_active_push_device(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> set[uuid.UUID]:
    if not user_ids:
        return set()
    rows = await session.execute(
        select(PushDevice.user_id)
        .where(PushDevice.user_id.in_(user_ids), PushDevice.active.is_(True))
        .distinct()
    )
    return set(rows.scalars().all())


async def deactivate_push_device(session: AsyncSession, *, device_id: uuid.UUID) -> None:
    await session.execute(update(PushDevice).where(PushDevice.id == device_id).values(active=False))


async def queue_push_deliveries(session: AsyncSession, *, since: datetime, limit: int = 500) -> int:
    """Queue only messages created while this device was registered and opted in."""
    # A device may be unregistered or move to a different owner after queueing.
    # Resolve these attempts even though the sender will no longer pick them up.
    await session.execute(
        text("""
        UPDATE push_deliveries d SET state='SKIPPED', failure_code=CASE
          WHEN n.failure_code IS NOT NULL THEN n.failure_code
          WHEN n.expires_at<=now() THEN 'expired'
          WHEN n.dismissed_at IS NOT NULL THEN 'dismissed'
          WHEN n.read_at IS NOT NULL THEN 'already_read'
          ELSE 'device_changed' END
        FROM notifications n, push_devices p
        WHERE d.notification_id=n.id AND d.device_id=p.id AND d.state='PENDING'
          AND (n.expires_at<=now() OR n.read_at IS NOT NULL OR n.dismissed_at IS NOT NULL
            OR n.push_after IS NULL OR n.failure_code IS NOT NULL
            OR NOT p.active OR p.user_id<>n.user_id OR p.created_at>n.created_at)
    """)
    )
    await session.execute(
        text("""
        UPDATE notifications n SET push_after=NULL, failure_code=CASE
          WHEN n.expires_at<=now() THEN 'expired'
          WHEN n.dismissed_at IS NOT NULL THEN 'dismissed'
          WHEN n.read_at IS NOT NULL THEN 'already_read'
          ELSE 'no_device' END
        WHERE n.campaign_id IS NOT NULL AND n.push_after IS NOT NULL
          AND n.failure_code IS NULL
          AND NOT EXISTS(SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id)
          AND (n.expires_at<=now() OR n.read_at IS NOT NULL OR n.dismissed_at IS NOT NULL
            OR NOT EXISTS(SELECT 1 FROM push_devices p WHERE p.user_id=n.user_id
                         AND p.active AND p.created_at<=n.created_at))
    """)
    )
    missing = ~exists(
        select(PushDelivery.notification_id).where(
            PushDelivery.notification_id == Notification.id,
            PushDelivery.device_id == PushDevice.id,
        )
    )
    suppressed = exists(
        select(NotificationSuppression.id).where(
            NotificationSuppression.user_id == Notification.user_id,
            NotificationSuppression.channel.in_(("PUSH", "ALL")),
            NotificationSuppression.lifted_at.is_(None),
        )
    )
    rows = (
        await session.execute(
            select(Notification.id, PushDevice.id, NotificationPreference.push_enabled, suppressed)
            .join(PushDevice, PushDevice.user_id == Notification.user_id)
            .outerjoin(
                NotificationPreference, NotificationPreference.user_id == Notification.user_id
            )
            .where(
                Notification.dismissed_at.is_(None),
                Notification.channel.in_(("IN_APP", "PUSH")),
                Notification.state == "DELIVERED",
                Notification.push_after <= func.now(),
                Notification.failure_code.is_(None),
                Notification.expires_at > func.now(),
                Notification.read_at.is_(None),
                PushDevice.active.is_(True),
                PushDevice.created_at <= Notification.created_at,
                missing,
            )
            .order_by(
                Notification.campaign_id.is_not(None),
                Notification.category.desc(),
                Notification.created_at,
            )
            .limit(limit)
        )
    ).all()
    for notification_id, device_id, push_enabled, is_suppressed in rows:
        enabled = push_enabled is not False and not is_suppressed
        await session.execute(
            pg_insert(PushDelivery)
            .values(
                notification_id=notification_id,
                device_id=device_id,
                state="PENDING" if enabled else "SKIPPED",
                failure_code=None if enabled else "suppressed" if is_suppressed else "opted_out",
            )
            .on_conflict_do_nothing()
        )
    return len(rows)


async def pending_push_deliveries(
    session: AsyncSession, *, before: datetime, limit: int = 100
) -> list[tuple[PushDelivery, Notification, PushDevice]]:
    rows = (
        await session.execute(
            select(PushDelivery, Notification, PushDevice)
            .join(Notification, Notification.id == PushDelivery.notification_id)
            .join(PushDevice, PushDevice.id == PushDelivery.device_id)
            .where(
                PushDelivery.state == "PENDING",
                PushDelivery.attempts < 3,
                Notification.push_after <= func.now(),
                Notification.failure_code.is_(None),
                or_(PushDelivery.attempted_at.is_(None), PushDelivery.attempted_at < before),
                PushDevice.active.is_(True),
                PushDevice.user_id == Notification.user_id,
                PushDevice.created_at <= Notification.created_at,
            )
            .order_by(
                Notification.campaign_id.is_not(None),
                Notification.category.desc(),
                Notification.created_at,
            )
            .limit(limit)
            .with_for_update(skip_locked=True, of=PushDelivery)
        )
    ).all()
    return [(delivery, notification, device) for delivery, notification, device in rows]


async def unchecked_push_receipts(
    session: AsyncSession, *, before: datetime, after: datetime, limit: int = 100
) -> list[tuple[PushDelivery, PushDevice]]:
    """Tickets old enough to have a receipt, and young enough that Expo still
    holds one -- it keeps them about a day. A ticket past that is never
    answered, and without the lower bound it would be asked about forever."""
    rows = (
        await session.execute(
            select(PushDelivery, PushDevice)
            .join(PushDevice, PushDevice.id == PushDelivery.device_id)
            .where(
                PushDelivery.state == "SENT",
                PushDelivery.ticket_id.is_not(None),
                PushDelivery.receipt_checked_at.is_(None),
                PushDelivery.attempted_at < before,
                PushDelivery.attempted_at > after,
            )
            .order_by(PushDelivery.attempted_at)
            .limit(limit)
            .with_for_update(skip_locked=True, of=PushDelivery)
        )
    ).all()
    return [(delivery, device) for delivery, device in rows]


async def current_config(session: AsyncSession, *, key: str, now: datetime) -> ConfigValue | None:
    result = await session.execute(
        select(ConfigValue)
        .where(ConfigValue.key == key, ConfigValue.effective_from <= now)
        .order_by(ConfigValue.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def outbox_event(session: AsyncSession, *, event_id: uuid.UUID) -> OutboxEvent | None:
    result = await session.execute(select(OutboxEvent).where(OutboxEvent.id == event_id))
    return result.scalar_one_or_none()


# ---------------------------------------------------------------------------
# Messages
# ---------------------------------------------------------------------------
async def insert_notification(session: AsyncSession, **values: Any) -> uuid.UUID | None:
    """None when `dedupe_key` already exists: the event was delivered twice,
    and the first delivery's row is the message."""
    return await session.scalar(
        pg_insert(Notification)
        .values(id=uuid.uuid4(), **values)
        .on_conflict_do_nothing(index_elements=["dedupe_key"])
        .returning(Notification.id)
    )


async def claim_pending(
    session: AsyncSession, *, notification_id: uuid.UUID
) -> Notification | None:
    """Lock one PENDING row for sending. `SKIP LOCKED`: a second worker on the
    same row moves on rather than sending it again."""
    result = await session.execute(
        select(Notification)
        .where(Notification.id == notification_id, Notification.state == "PENDING")
        .with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def orphaned_pending(
    session: AsyncSession, *, cutoff: datetime, limit: int
) -> list[Notification]:
    """PENDING rows decided a while ago and never handed to a provider.

    **How a message is orphaned.** `dispatch_event` decides every message in
    one transaction and commits; `send_all` then sends each in its own. A
    worker that dies in between leaves committed PENDING rows that no longer
    have anybody to send them.

    An event-sourced message gets another chance when the outbox redelivers
    it -- `send` finds the row still PENDING and sends it. **A nudge does
    not**: its sequence number is already claimed
    (`uq_profile_nudges_sequence`), so the sweep will not generate it again
    and nothing will ever pick the row up. This is the only path back for
    those.

    `cutoff` keeps the sweep away from messages a live worker is mid-way
    through: a row decided seconds ago is far more likely to be in flight
    than abandoned, and racing it wastes a provider call. Oldest first, so a
    backlog drains in the order people were meant to hear.

    **Account-addressed messages only.** A roster invitation addresses a
    contact a college uploaded, and re-resolving it needs that college's
    tenant bound -- which this row does not carry, and which would mean a new
    cross-tenant read path for a case that already has a way back: an
    invitation is event-sourced, so the outbox redelivers it. The nudge is
    the one with no second chance, and the nudge has a `user_id`.
    """
    result = await session.execute(
        select(Notification)
        .where(
            Notification.state == "PENDING",
            Notification.channel.in_(("EMAIL", "SMS")),
            or_(
                (Notification.email_after.is_(None) & (Notification.created_at < cutoff)),
                Notification.email_after <= func.now(),
            ),
        )
        .order_by(Notification.created_at)
        .limit(limit)
    )
    return list(result.scalars().all())


async def pending_by_key(session: AsyncSession, *, dedupe_key: str) -> uuid.UUID | None:
    result = await session.execute(
        select(Notification.id).where(
            Notification.dedupe_key == dedupe_key, Notification.state == "PENDING"
        )
    )
    return result.scalar_one_or_none()


async def pending_ids(session: AsyncSession, *, limit: int) -> list[uuid.UUID]:
    result = await session.execute(
        select(Notification.id)
        .where(Notification.state == "PENDING", Notification.channel.in_(("EMAIL", "SMS")))
        .order_by(Notification.created_at)
        .limit(limit)
    )
    return list(result.scalars().all())


async def mark(session: AsyncSession, *, notification_id: uuid.UUID, **values: Any) -> None:
    await session.execute(
        update(Notification).where(Notification.id == notification_id).values(**values)
    )


async def get_notification(
    session: AsyncSession, *, notification_id: uuid.UUID
) -> Notification | None:
    result = await session.execute(
        select(Notification)
        .where(Notification.id == notification_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


# These templates contain employer-authored content or a direct invitation.
# Application decisions and dispute updates are still available to the candidate.
CONTACT_CODES = (
    "EMPLOYER_MESSAGE",
    "ASSESSMENT_INVITATION",
    "ASSESSMENT_INVITATION_DEADLINE",
    "INTERVIEW_INVITATION",
    "INTERVIEW_BOOKED",
    "SHORTLIST_INVITED",
    "AI_INTERVIEW_INVITED",
    "AI_INTERVIEW_REMINDER",
)


async def contact_blocked(
    session: AsyncSession, user_id: uuid.UUID | None, code: str, payload: dict[str, Any]
) -> bool:
    if not user_id or code not in CONTACT_CODES or payload.get("candidate_id") != str(user_id):
        return False
    tenant = payload.get("tenant_id")
    if not tenant:
        return False
    return bool(
        await session.scalar(select(func.employer_contact_blocked(user_id, uuid.UUID(str(tenant)))))
    )


def _visible_contact() -> Any:
    event = OutboxEvent.__table__.alias("contact_event")
    return or_(
        Notification.template_code.not_in(["IN_APP_" + code for code in CONTACT_CODES]),
        ~exists().where(
            event.c.id == Notification.source_event_id,
            func.employer_contact_blocked(
                Notification.user_id, event.c.payload["tenant_id"].astext.cast(Uuid)
            ),
        ),
    )


async def inbox(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    after: tuple[datetime, uuid.UUID] | None,
    limit: int,
) -> list[tuple[Notification, str | None, str | None, dict[str, Any] | None]]:
    """The reader's messages, each with the event that caused it (aggregate
    type, aggregate id, payload -- ids only), so the service can say where
    the message leads. A nudge has no event; the outer join keeps it."""
    stmt = (
        select(
            Notification,
            OutboxEvent.aggregate_type,
            OutboxEvent.aggregate_id,
            OutboxEvent.payload,
        )
        .outerjoin(OutboxEvent, OutboxEvent.id == Notification.source_event_id)
        .where(
            Notification.user_id == user_id,
            Notification.dismissed_at.is_(None),
            _visible_contact(),
            Notification.channel == "IN_APP",
            Notification.state == "DELIVERED",
        )
    )
    if after is not None:
        stmt = stmt.where(
            (func.coalesce(Notification.sent_at, Notification.created_at) < after[0])
            | (
                (func.coalesce(Notification.sent_at, Notification.created_at) == after[0])
                & (Notification.id < after[1])
            )
        )
    stmt = stmt.order_by(
        func.coalesce(Notification.sent_at, Notification.created_at).desc(), Notification.id.desc()
    ).limit(limit)
    return [(row[0], row[1], row[2], row[3]) for row in (await session.execute(stmt)).all()]


async def source_event_of(
    session: AsyncSession, *, event_id: uuid.UUID | None
) -> tuple[str | None, str | None, dict[str, Any] | None]:
    """The aggregate and payload of the event behind one message."""
    if event_id is None:
        return (None, None, None)
    row = (
        await session.execute(
            select(OutboxEvent.aggregate_type, OutboxEvent.aggregate_id, OutboxEvent.payload).where(
                OutboxEvent.id == event_id
            )
        )
    ).first()
    return (row[0], row[1], row[2]) if row else (None, None, None)


async def unread_count(session: AsyncSession, *, user_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(
                Notification.user_id == user_id,
                Notification.dismissed_at.is_(None),
                _visible_contact(),
                Notification.channel == "IN_APP",
                Notification.state == "DELIVERED",
                Notification.read_at.is_(None),
            )
        )
        or 0
    )


async def mark_read(
    session: AsyncSession, *, user_id: uuid.UUID, notification_id: uuid.UUID, now: datetime
) -> Notification | None:
    """The reader's own in-app message, or None. Reading twice keeps the
    first time."""
    await session.execute(
        update(Notification)
        .where(
            Notification.id == notification_id,
            Notification.user_id == user_id,
            Notification.dismissed_at.is_(None),
            _visible_contact(),
            Notification.channel == "IN_APP",
            Notification.state == "DELIVERED",
            Notification.read_at.is_(None),
        )
        .values(read_at=now)
    )
    result = await session.execute(
        select(Notification)
        .where(
            Notification.id == notification_id,
            Notification.user_id == user_id,
            Notification.dismissed_at.is_(None),
            _visible_contact(),
            Notification.channel == "IN_APP",
            Notification.state == "DELIVERED",
        )
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


# ---------------------------------------------------------------------------
# Preferences and suppressions
# ---------------------------------------------------------------------------
async def preferences_for(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> dict[uuid.UUID, NotificationPreference]:
    if not user_ids:
        return {}
    result = await session.execute(
        select(NotificationPreference).where(NotificationPreference.user_id.in_(user_ids))
    )
    return {row.user_id: row for row in result.scalars().all()}


async def upsert_preferences(
    session: AsyncSession, *, user_id: uuid.UUID, values: dict[str, Any]
) -> NotificationPreference:
    await session.execute(
        pg_insert(NotificationPreference)
        .values(user_id=user_id, **values)
        .on_conflict_do_update(
            index_elements=["user_id"], set_={**values, "updated_at": func.now()}
        )
    )
    result = await session.execute(
        select(NotificationPreference)
        .where(NotificationPreference.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()


async def open_suppressions(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> dict[uuid.UUID, frozenset[str]]:
    if not user_ids:
        return {}
    result = await session.execute(
        select(NotificationSuppression.user_id, NotificationSuppression.channel).where(
            NotificationSuppression.user_id.in_(user_ids),
            NotificationSuppression.lifted_at.is_(None),
        )
    )
    found: dict[uuid.UUID, set[str]] = {}
    for user_id, channel in result.tuples():
        found.setdefault(user_id, set()).add(channel)
    return {user_id: frozenset(channels) for user_id, channels in found.items()}


async def suppress(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    channel: str,
    reason: str,
    created_by: uuid.UUID | None,
) -> bool:
    """False when that channel is already suppressed for this person."""
    row_id = await session.scalar(
        pg_insert(NotificationSuppression)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            channel=channel,
            reason=reason,
            created_by=created_by,
        )
        .on_conflict_do_nothing(
            index_elements=["user_id", "channel"],
            index_where=NotificationSuppression.lifted_at.is_(None),
        )
        .returning(NotificationSuppression.id)
    )
    return row_id is not None


# ---------------------------------------------------------------------------
# Nudges
# ---------------------------------------------------------------------------
async def nudge_history(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[int, datetime]]:
    """`user_id -> (nudges sent, last sent)`, for those nudged at least once."""
    if not user_ids:
        return {}
    result = await session.execute(
        select(
            ProfileNudge.user_id, func.max(ProfileNudge.sequence), func.max(ProfileNudge.sent_at)
        )
        .where(ProfileNudge.user_id.in_(user_ids))
        .group_by(ProfileNudge.user_id)
    )
    return {user_id: (int(sent), last) for user_id, sent, last in result.tuples()}


async def course_nudge_history(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> dict[tuple[uuid.UUID, str, str, datetime], tuple[int, datetime]]:
    """`(user, course code, kind, anchor) -> (reminders sent, last sent)`: one
    entry per quiet spell that has had any."""
    if not user_ids:
        return {}
    result = await session.execute(
        text(
            "SELECT user_id, course_code, kind, anchor_at, max(sequence), max(created_at) "
            "FROM course_nudges WHERE user_id = ANY(CAST(:user_ids AS uuid[])) "
            "GROUP BY user_id, course_code, kind, anchor_at"
        ),
        {"user_ids": user_ids},
    )
    return {
        (user_id, code, kind, anchor_at): (int(sent), last)
        for user_id, code, kind, anchor_at, sent, last in result.tuples()
    }


async def record_course_nudge(
    session: AsyncSession, *, due: DueCourse, sequence: int, rules_version: int, now: datetime
) -> uuid.UUID | None:
    """Claim one reminder. None when another sweep claimed the same one first:
    the person should receive one, so the loser writes no message."""
    claimed: uuid.UUID | None = await session.scalar(
        text(
            "INSERT INTO course_nudges (id, user_id, course_code, kind, anchor_at, sequence, "
            "rules_version, created_at) VALUES (:id, :user_id, :code, :kind, :anchor_at, "
            ":sequence, :rules_version, :now) "
            "ON CONFLICT ON CONSTRAINT uq_course_nudges_claim DO NOTHING RETURNING id"
        ),
        {
            "id": uuid.uuid4(),
            "user_id": due.user_id,
            "code": due.course_code,
            "kind": due.kind,
            "anchor_at": due.anchor_at,
            "sequence": sequence,
            "rules_version": rules_version,
            "now": now,
        },
    )
    return claimed


async def record_nudge(
    session: AsyncSession, *, user_id: uuid.UUID, sequence: int, rules_version: int, now: datetime
) -> uuid.UUID | None:
    """None when this person's nudge number `sequence` exists already: another
    sweep got there first, and one nudge is what the person should receive."""
    return await session.scalar(
        pg_insert(ProfileNudge)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            sequence=sequence,
            rules_version=rules_version,
            sent_at=now,
        )
        .on_conflict_do_nothing(constraint="uq_profile_nudges_sequence")
        .returning(ProfileNudge.id)
    )
