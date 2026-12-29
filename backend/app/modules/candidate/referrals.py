"""Candidate invites. An anonymous journey carries no identity until first sign-in."""

from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib.parse import urlencode
from uuid import UUID

from pydantic import Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.errors import ConflictError, ValidationError
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.core.versioned_config import append_config, current_config
from app.modules.candidate.models import PersonalCode, ReferralJourney
from app.modules.college.domain import format_code, normalise_code
from app.settings import get_settings

CONFIG_KEY = "referrals.points_per_payment"
DEFAULT_POINTS = 100
LIFETIME = timedelta(days=30)


class Settings(ApiSchema):
    points: int = Field(ge=0, le=1_000_000, strict=True)


class Ticket(ApiSchema):
    journey_id: UUID


class Tracking(ApiSchema):
    event: Literal["click", "start"]
    code: str = Field(min_length=1, max_length=40)
    journey_id: UUID | None = None
    utm_source: str | None = Field(default=None, max_length=128)
    utm_medium: str | None = Field(default=None, max_length=128)
    utm_campaign: str | None = Field(default=None, max_length=128)
    utm_content: str | None = Field(default=None, max_length=128)
    utm_term: str | None = Field(default=None, max_length=128)


class Claim(ApiSchema):
    code: str = Field(min_length=1, max_length=40)


class HistoryItem(ApiSchema):
    reference: str
    registered_at: datetime
    paid_at: datetime | None
    status: str
    points: int


class Summary(ApiSchema):
    code: str
    link: str
    points_per_payment: int
    registrations: int
    paid: int
    eligible: int
    pending: int
    points: int
    history: list[HistoryItem]


async def settings(session: AsyncSession) -> Settings:
    row = await current_config(session, key=CONFIG_KEY, now=datetime.now(UTC))
    return Settings.model_validate(row.value) if row else Settings(points=DEFAULT_POINTS)


async def configure(
    session: AsyncSession, ctx: TenantContext, value: Settings, request_id: str | None
) -> Settings:
    version = await append_config(
        session,
        key=CONFIG_KEY,
        value=value.model_dump(),
        effective_from=datetime.now(UTC),
        note="Referral settings",
    )
    await audit_event(
        session,
        action=AuditAction.REFERRAL_CONFIG_CHANGED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="config_value",
        request_id=request_id,
        metadata={"key": CONFIG_KEY, "version": version, "points": value.points},
    )
    return value


def _refused() -> ValidationError:
    return ValidationError(code="invalid_personal_referral", title="Check the referral code")


async def _owner(session: AsyncSession, typed: str) -> UUID:
    """Whose invite code this is. Only an account that can still sign in has one."""
    raw = typed.strip().upper()
    code = normalise_code(raw[3:]) if raw.startswith("BP-") else None
    owner = (
        await session.scalar(
            text("""
        SELECT c.user_id FROM personal_codes c JOIN users u ON u.id=c.user_id
        WHERE c.code=:code AND u.status='ACTIVE' AND u.cognito_sub IS NOT NULL
    """),
            {"code": code},
        )
        if code
        else None
    )
    if not owner:
        raise _refused()
    return UUID(str(owner))


async def track(session: AsyncSession, payload: Tracking) -> Ticket:
    owner = await _owner(session, payload.code)
    now = datetime.now(UTC)
    if payload.event == "start" and payload.journey_id:
        visit = await session.get(ReferralJourney, payload.journey_id, with_for_update=True)
        if (
            visit
            and visit.referrer_id == owner
            and not visit.referred_id
            and (visit.clicked_at or visit.started_at or now) >= now - LIFETIME
        ):
            visit.started_at = visit.started_at or now
            return Ticket(journey_id=visit.id)

    tags = {
        key: value.strip() or None
        for key, value in payload.model_dump().items()
        if key.startswith("utm_") and value
    }
    visit = ReferralJourney(
        referrer_id=owner,
        clicked_at=now if payload.event == "click" else None,
        started_at=now if payload.event == "start" else None,
        **tags,
    )
    session.add(visit)
    await session.flush()
    return Ticket(journey_id=visit.id)


async def register(session: AsyncSession, user_id: UUID, ticket: Ticket) -> None:
    # A lost response can be retried, and a stale device ticket must never block login.
    if session.info.pop("new_user_id", None) != user_id:
        return
    await session.execute(
        text("""
        UPDATE referral_journeys j SET referred_id=:uid, registered_at=now()
          FROM users u WHERE j.id=:ticket AND j.referred_id IS NULL
          AND j.referrer_id=u.id AND u.status='ACTIVE' AND u.id<>:uid
          AND j.started_at >= now() - interval '30 days'
    """),
        {"uid": user_id, "ticket": ticket.journey_id},
    )


async def claim(session: AsyncSession, user_id: UUID, typed: str) -> None:
    """A friend's code typed on the plans page, after the account was made.

    One friend for each person, and only before they have paid anything: a code
    added afterwards would earn its owner points for a payment already made.
    """
    owner = await _owner(session, typed)
    args = {"uid": user_id, "owner": owner}
    # Only somebody who was here first can have brought them in. That also
    # refuses their own code, and accounts swapping codes to earn points.
    came_first = await session.scalar(
        text("""
        SELECT 1 FROM users friend, users me
         WHERE friend.id = :owner AND me.id = :uid AND friend.created_at < me.created_at
    """),
        args,
    )
    if not came_first:
        raise _refused()
    await session.execute(
        text("""
        INSERT INTO referral_journeys (id, referrer_id, referred_id, started_at, registered_at)
        SELECT gen_random_uuid(), :owner, :uid, now(), now()
         WHERE NOT EXISTS (SELECT 1 FROM payments
                            WHERE user_id = :uid AND status = 'SUCCEEDED' AND amount_minor > 0
                              AND subscriber_type IS DISTINCT FROM 'TENANT')
        ON CONFLICT (referred_id) DO NOTHING
    """),
        args,
    )
    recorded = await session.scalar(
        text("SELECT referrer_id FROM referral_journeys WHERE referred_id = :uid"), args
    )
    if recorded != owner:
        raise ConflictError(
            code="referral_closed",
            title="A friend's code can only be added once, before your first payment",
        )


async def settle(session: AsyncSession, payment_id: UUID) -> None:
    """Executed inside billing's settlement transaction, never by a client.

    Two different successful checkouts can race. The unique referred_id decides
    which one earns the reward. Free orders leave the later paid order eligible.
    """
    await session.execute(
        text("""
        INSERT INTO referral_rewards(referred_id,referrer_id,payment_id,paid_at,points)
        SELECT j.referred_id,j.referrer_id,p.id,p.settled_at,
            CASE WHEN u.status='ACTIVE' THEN coalesce((
                SELECT (value->>'points')::int FROM config_values
                 WHERE key=:key AND effective_from<=p.settled_at
                 ORDER BY version DESC LIMIT 1
            ), :default_points) ELSE 0 END
        FROM payments p JOIN referral_journeys j ON j.referred_id=p.user_id
        JOIN users u ON u.id=j.referrer_id
        WHERE p.id=:pid AND p.status='SUCCEEDED' AND p.amount_minor>0
          AND p.signature_verified_at IS NOT NULL AND p.settled_at>=j.registered_at
          AND p.subscriber_type IS DISTINCT FROM 'TENANT'
        ON CONFLICT (referred_id) DO NOTHING
    """),
        {"pid": payment_id, "key": CONFIG_KEY, "default_points": DEFAULT_POINTS},
    )


async def summary(session: AsyncSession, uid: UUID, offset: int) -> Summary:
    raw = (
        await session.execute(select(PersonalCode.code).where(PersonalCode.user_id == uid))
    ).scalar_one()
    code = "BP-" + format_code(raw)
    query = urlencode(
        {
            "ref": code,
            "utm_source": "bharatpath",
            "utm_medium": "referral",
            "utm_campaign": "refer_earn",
            "utm_content": code,
            "utm_term": "invite",
        }
    )
    link = get_settings().referral_web_origin.rstrip("/") + "/signup/student/?" + query
    args = {"uid": uid, "offset": offset}
    counts = (
        (
            await session.execute(
                text("""
        SELECT count(*) AS registrations, count(r.payment_id) AS paid,
               count(*) FILTER (WHERE r.points>0) AS eligible
          FROM referral_journeys j LEFT JOIN referral_rewards r USING(referred_id)
         WHERE j.referrer_id=:uid AND j.registered_at IS NOT NULL
    """),
                args,
            )
        )
        .mappings()
        .one()
    )
    # Erasure removes attribution and the invitee's history, never points already earned.
    points = await session.scalar(
        text("""
        SELECT coalesce(sum(points),0) FROM referral_rewards WHERE referrer_id=:uid
    """),
        args,
    )
    rows = (
        await session.execute(
            text("""
        SELECT left(j.id::text,8) AS reference, j.registered_at,r.paid_at,
               coalesce(r.points,0) AS points,
               CASE WHEN r.payment_id IS NOT NULL THEN 'PAID'
                    ELSE 'PENDING' END AS status
          FROM referral_journeys j LEFT JOIN referral_rewards r USING(referred_id)
         WHERE j.referrer_id=:uid AND j.registered_at IS NOT NULL
         ORDER BY j.registered_at DESC,j.id DESC LIMIT 20 OFFSET :offset
    """),
            args,
        )
    ).mappings()
    return Summary(
        code=code,
        link=link,
        points_per_payment=(await settings(session)).points,
        points=points,
        pending=counts["registrations"] - counts["paid"],
        history=[HistoryItem.model_validate(row) for row in rows],
        **counts,
    )
