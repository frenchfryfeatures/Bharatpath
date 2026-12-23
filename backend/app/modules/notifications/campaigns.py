"""Staff communications. The frozen audience lives on account-owned notification
rows so existing account erasure removes identities and per-device attempts."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.errors import ConflictError, NotFoundError, PermissionDeniedError, ValidationError
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.access.service import staff_holding
from app.modules.notifications import outcomes
from app.modules.notifications.schemas import LocaleCode
from app.settings import get_settings


class Copy(ApiSchema):
    title: str = Field(min_length=3, max_length=45)
    body: str = Field(min_length=5, max_length=120)

    @model_validator(mode="after")
    def validate_text(self) -> Copy:
        if re.search(
            r"https?:|www\.|@|[{}]|\b(?:password|otp|upi|pay now|pin)\b|\d{7}|\w+\.[a-z]{2,}\b",
            self.title + " " + self.body,
            re.I,
        ):
            raise ValueError("Remove private details, external links and placeholders")
        return self


class Compose(Copy):
    translations: dict[LocaleCode, Copy] = Field(default_factory=dict)
    request_key: UUID
    purpose: Literal["SERVICE", "MARKETING"]
    audience: Literal["SELECTED", "CANDIDATES", "EMPLOYERS", "COLLEGES", "STAFF"]
    users: list[UUID] = Field(default_factory=list, max_length=500)
    reason: str = Field(min_length=4, max_length=200)
    destination: Literal[
        "INBOX",
        "JOBS",
        "COURSES",
        "PROFILE",
        "SUPPORT",
        "APPLICATIONS",
        "SUBSCRIPTION",
        "INTERVIEWS",
    ]
    scheduled_at: AwareDatetime | None = None
    expires_at: AwareDatetime
    inbox_only: bool = False

    @model_validator(mode="after")
    def check(self) -> Compose:
        if (self.audience == "SELECTED") != bool(self.users):
            raise ValueError("Select recipients or one segment")
        if self.purpose == "MARKETING" and (
            self.inbox_only
            or self.audience not in ("CANDIDATES", "SELECTED")
            or self.destination not in ("JOBS", "COURSES", "PROFILE", "INTERVIEWS")
        ):
            raise ValueError("Promotions need a candidate destination and consent")
        if (
            self.purpose == "SERVICE"
            and self.audience != "SELECTED"
            and self.destination != "INBOX"
        ):
            raise ValueError("Organisation-wide notices open in the inbox")
        if self.purpose == "SERVICE" and self.destination in ("JOBS", "COURSES"):
            raise ValueError("Use a promotional campaign")
        if self.expires_at <= (
            self.scheduled_at or datetime.now(UTC)
        ) or self.expires_at > datetime.now(UTC) + timedelta(days=90):
            raise ValueError("Choose an expiry after sending within 90 days")
        if "en" in self.translations:
            raise ValueError("Enter English in the default title and message")
        return self


class TestTarget(ApiSchema):
    user_id: UUID
    locale: LocaleCode = "en"


async def audit(
    session: AsyncSession, ctx: TenantContext, action: str, cid: UUID | None = None, **data: Any
) -> None:
    await audit_event(
        session,
        action=AuditAction.COMMUNICATIONS,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="notification_campaign",
        target_id=cid,
        metadata={"operation": action, **data},
    )


async def people(session: AsyncSession, ctx: TenantContext, q: str) -> list[dict[str, Any]]:
    await audit(session, ctx, "lookup")
    rows = await session.execute(
        text("""SELECT id,pool, left(email,2)||'***@'||split_part(email,'@',2) AS label
        FROM users WHERE status='ACTIVE' AND (lower(email)=lower(:q) OR id::text=:q) LIMIT 5"""),
        {"q": q.strip()},
    )
    return [dict(r) for r in rows.mappings()]


async def audience(session: AsyncSession, d: Compose) -> list[dict[str, Any]]:
    where = {
        "SELECTED": "u.id=ANY(CAST(:ids AS uuid[]))",
        "CANDIDATES": "u.pool='CANDIDATE'",
        "EMPLOYERS": (
            "EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND "
            "m.status='ACTIVE' AND m.role LIKE 'EMPLOYER_%')"
        ),
        "COLLEGES": (
            "EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND "
            "m.status='ACTIVE' AND m.role LIKE 'COLLEGE_%')"
        ),
        "STAFF": (
            "EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND "
            "m.status='ACTIVE' AND m.role='PLATFORM_STAFF')"
        ),
    }[d.audience]
    limit = get_settings().notifications_audience_limit
    reserved = {x.strip() for x in get_settings().notifications_test_user_ids.split(",")}
    result = await session.execute(
        text(f"""SELECT u.id,u.locale,u.pool,
        (SELECT count(*) FROM push_devices WHERE user_id=u.id AND active) devices,
        CASE WHEN u.status<>'ACTIVE' THEN 'inactive'
        WHEN :promo AND (u.pool<>'CANDIDATE' OR NOT coalesce(p.options @> '{{"marketing": true}}'
            AND p.options->>'consent_version' IN ('jobs-v2','jobs-v3'),false)) THEN 'no_consent'
        WHEN :inbox THEN 'inbox_only'
        WHEN u.pool<>'CANDIDATE' THEN 'no_mobile_portal'
        WHEN p.push_enabled=false THEN 'opted_out'
        WHEN EXISTS(SELECT 1 FROM notification_suppressions s WHERE s.user_id=u.id AND
            lifted_at IS NULL AND channel IN ('ALL','PUSH')) THEN 'suppressed'
        WHEN NOT EXISTS(SELECT 1 FROM push_devices WHERE user_id=u.id AND active) THEN 'no_device'
        ELSE NULL END exclusion
        FROM users u LEFT JOIN notification_preferences p ON p.user_id=u.id WHERE {where}
        ORDER BY u.id LIMIT :lim"""),  # noqa: S608
        {
            "ids": d.users,
            "promo": d.purpose == "MARKETING",
            "inbox": d.inbox_only,
            "lim": limit + len(reserved) + 1,
        },
    )
    rows = [
        dict(r)
        for r in result.mappings()
        if d.audience == "SELECTED" or str(r["id"]) not in reserved
    ]
    if not rows or len(rows) > limit or (d.users and len(rows) != len(set(d.users))):
        raise ValidationError(code="campaign_invalid_audience")
    if d.purpose == "MARKETING":
        for row in rows:
            if not row["exclusion"] and outcomes.held_out(row["id"]):
                row["exclusion"] = "holdout"
    return rows


def summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    from collections import Counter

    return {
        "selected": len(rows),
        "eligible": sum(r["exclusion"] is None for r in rows),
        "devices": sum(r["devices"] for r in rows if not r["exclusion"]),
        "excluded": dict(Counter(r["exclusion"] for r in rows if r["exclusion"])),
    }


async def compose(
    session: AsyncSession, ctx: TenantContext, d: Compose, preview: bool = False
) -> dict[str, Any]:
    rows = await audience(session, d)
    totals = summary(rows)
    totals["fallback"] = sum(
        r["locale"] != "en" and r["locale"] not in d.translations for r in rows
    )
    if preview:
        await audit(session, ctx, "preview", selected=len(rows))
        return totals
    if not totals["eligible"] and not d.inbox_only:
        raise ValidationError(code="no_eligible_devices")
    if await session.scalar(
        text(
            "SELECT count(*)>=30 FROM notification_campaigns WHERE author_id=:uid "
            "AND created_at>now()-interval '1 hour'"
        ),
        {"uid": ctx.user_id},
    ):
        raise ValidationError(code="campaign_hourly_limit")
    cid = uuid4()
    params = {
        **d.model_dump(),
        "translations": json.dumps(d.model_dump()["translations"]),
        "id": cid,
        "author": ctx.user_id,
        "scheduled_at": d.scheduled_at or datetime.now(UTC),
    }
    saved = await session.scalar(
        text("""INSERT INTO notification_campaigns
        (id,author_id,request_key,title,body,reason,purpose,audience,destination,
         scheduled_at,expires_at,translations)
        VALUES(:id, :author, :request_key, :title, :body, :reason, :purpose, :audience,
            :destination, :scheduled_at, :expires_at, CAST(:translations AS jsonb))
        ON CONFLICT(author_id,request_key) DO NOTHING RETURNING id"""),
        params,
    )
    if not saved:
        return {
            "id": await session.scalar(
                text(
                    "SELECT id FROM notification_campaigns WHERE "
                    "author_id=:author AND request_key=:request_key"
                ),
                params,
            )
        }
    promo = d.purpose == "MARKETING"
    await session.execute(
        text("""INSERT INTO
            notifications(id, user_id, campaign_id, template_code, channel, category, locale,
            templates_version, subject, body, state, skip_reason, dedupe_key, expires_at,
            policy)
        VALUES(:id, :uid, :cid, :template, :channel, :category, :locale, 'campaign-v1',
            :title, :body, :state, :skip_reason, :key, :expiry,
        jsonb_build_object('topic',CAST(:topic AS text),'destination',CAST(:dest AS
            text),'excluded',CAST(:excluded AS text),'copy_locale',CAST(:language AS text)))"""),
        [
            {
                "id": uuid4(),
                "uid": r["id"],
                "cid": cid,
                "template": "PUSH_PROMOTION" if promo else "IN_APP_ADMIN_SERVICE",
                "channel": "PUSH" if promo else "IN_APP",
                "category": "NUDGE" if promo else "TRANSACTIONAL",
                "locale": r["locale"],
                "language": r["locale"] if r["locale"] in d.translations else "en",
                "title": d.translations.get(r["locale"], d).title,
                "body": d.translations.get(r["locale"], d).body,
                "state": "PENDING" if promo else "SKIPPED",
                "skip_reason": None if promo else "OPTED_OUT",
                "key": f"campaign:{cid}:{r['id']}",
                "expiry": d.expires_at,
                "topic": "marketing" if promo else "service",
                "dest": d.destination if r["pool"] == "CANDIDATE" else "INBOX",
                "excluded": r["exclusion"],
            }
            for r in rows
        ],
    )
    # A single pre-reviewed service notice contains no author-supplied user-facing words.
    if (
        len(rows) == 1
        and d.audience == "SELECTED"
        and d.purpose == "SERVICE"
        and ctx.user_id in await staff_holding(session, permission="support.reply")
        and d.destination == "SUPPORT"
        and not d.translations
        and d.title == "Support update"
        and d.body == "Your support request has an update. Open Support to review it."
        and await session.scalar(
            text(
                "SELECT EXISTS(SELECT 1 FROM support_threads WHERE user_id=:uid "
                "AND state='OPEN' AND last_author='STAFF' AND (user_read_at IS NULL OR "
                "user_read_at<last_message_at))"
            ),
            {"uid": rows[0]["id"]},
        )
    ):
        await session.execute(
            text(
                "UPDATE notification_campaigns SET status='APPROVED', "
                "approved_at=now() WHERE id=:cid"
            ),
            {"cid": cid},
        )
    await audit(session, ctx, "draft", cid, selected=len(rows))
    return {"id": cid, **totals}


async def get_locked(session: AsyncSession, cid: UUID) -> dict[str, Any]:
    row = (
        (
            await session.execute(
                text("SELECT * FROM notification_campaigns WHERE id=:cid FOR UPDATE"), {"cid": cid}
            )
        )
        .mappings()
        .first()
    )
    if not row:
        raise NotFoundError()
    return dict(row)


async def test_send(
    session: AsyncSession, ctx: TenantContext, cid: UUID, user: UUID, locale: str = "en"
) -> dict[str, Any]:
    c = await get_locked(session, cid)
    if not get_settings().notifications_campaigns_enabled:
        raise ConflictError(code="campaigns_disabled")
    allowed = {x.strip() for x in get_settings().notifications_test_user_ids.split(",")}
    if c["status"] != "DRAFT" or str(user) not in allowed:
        raise PermissionDeniedError(code="test_device_not_allowed")
    valid = await session.scalar(
        text("""SELECT EXISTS(SELECT 1 FROM push_devices d WHERE d.user_id=:uid AND active
         AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=d.user_id AND
            n.campaign_id=:cid))"""),
        {"uid": user, "cid": cid},
    )
    if not valid:
        raise ValidationError(code="use_separate_test_device")
    copy = c if locale == "en" else c["translations"].get(locale)
    if not copy:
        raise ValidationError(code="missing_translation")
    await session.execute(
        text("""INSERT INTO
            notifications(id, user_id, template_code, channel, category, locale,
            templates_version, subject, body, state, dedupe_key, expires_at, push_after,
            policy)
        VALUES(:id, :uid, 'PUSH_TEST', 'PUSH', 'TRANSACTIONAL', :locale, 'campaign-v1', :title,
            :body, 'DELIVERED', :key, now()+interval
            '15 minutes',now(),
        jsonb_build_object('topic','service','test',CAST(:cid AS text),'destination',CAST(:dest
            AS text))) ON CONFLICT DO NOTHING"""),
        {
            "id": uuid4(),
            "uid": user,
            "locale": locale,
            "title": "[Test] " + copy["title"],
            "body": copy["body"],
            "key": f"test:{cid}:{user}:{locale}:{int(datetime.now(UTC).timestamp()) // 300}",
            "cid": str(cid),
            "dest": c["destination"],
        },
    )
    await audit(session, ctx, "test", cid)
    return {"status": "TEST_QUEUED"}


async def transition(
    session: AsyncSession, ctx: TenantContext, cid: UUID, action: str
) -> dict[str, Any]:
    c = await get_locked(session, cid)
    choices = {
        "approve": ({"DRAFT"}, "APPROVED"),
        "publish": ({"APPROVED"}, "SCHEDULED"),
        "pause": ({"SCHEDULED", "SENDING"}, "PAUSED"),
        "resume": ({"PAUSED"}, "SCHEDULED"),
        "cancel": ({"DRAFT", "APPROVED", "SCHEDULED", "SENDING", "PAUSED"}, "CANCELLED"),
    }
    valid, status = choices[action]
    if c["status"] == status:
        return {"status": status}
    if c["status"] not in valid or (action != "cancel" and c["expires_at"] <= datetime.now(UTC)):
        raise ConflictError(code="invalid_campaign_transition")
    if action == "approve":
        if ctx.user_id == c["author_id"]:
            raise PermissionDeniedError(code="independent_approval_required")
        bulk = await session.scalar(
            text(
                "SELECT count(*)>1 AND bool_or(policy->>'excluded' IS DISTINCT "
                "FROM 'inbox_only') FROM notifications WHERE campaign_id=:cid"
            ),
            {"cid": cid},
        )
        if bulk and not c["tested_at"]:
            raise ConflictError(code="test_push_required")
    await session.execute(
        text("""UPDATE notification_campaigns SET status=:s,updated_at=now(),
        approved_by=CASE WHEN :s='APPROVED' THEN :uid ELSE approved_by END,
        approved_at=CASE WHEN :s='APPROVED' THEN now() ELSE approved_at END,
        published_by=CASE WHEN :s='SCHEDULED' THEN :uid ELSE published_by END,
        published_at=CASE WHEN :s='SCHEDULED' THEN now() ELSE published_at END WHERE id=:cid"""),
        {"s": status, "uid": ctx.user_id, "cid": cid},
    )
    if action == "cancel":
        await session.execute(
            text("""UPDATE notifications SET push_after=NULL,failure_code='cancelled'
          WHERE campaign_id=:cid AND (sent_at IS NULL OR (push_after IS NOT NULL AND NOT
                EXISTS(SELECT 1 FROM push_deliveries p WHERE p.notification_id=notifications.id
                AND p.state='SENT')))"""),
            {"cid": cid},
        )
    await audit(session, ctx, action, cid)
    return {"status": status}


async def release(session: AsyncSession) -> None:
    """Bound each transaction. A paused campaign retains its cursor in the recipient rows."""
    if not get_settings().notifications_campaigns_enabled:
        return
    await session.execute(
        text("""WITH expired AS (
            UPDATE notification_campaigns SET status='EXPIRED',updated_at=now()
            WHERE expires_at<=now() AND status IN
                ('DRAFT','APPROVED','SCHEDULED','SENDING','PAUSED') RETURNING id
        )
        UPDATE notifications SET failure_code='expired',push_after=NULL
        WHERE campaign_id IN (SELECT id FROM expired) AND sent_at IS NULL""")
    )
    rows = await session.execute(
        text("""SELECT * FROM notification_campaigns WHERE status IN ('SCHEDULED','SENDING')
        AND scheduled_at<=now() ORDER BY updated_at LIMIT 5 FOR UPDATE SKIP LOCKED""")
    )
    for c in rows.mappings():
        cid = c["id"]
        if c["purpose"] == "MARKETING" and not get_settings().notifications_marketing_enabled:
            # Do not let five disabled promotions block the service campaign queue.
            await session.execute(
                text("UPDATE notification_campaigns SET updated_at=now() WHERE id=:id"),
                {"id": cid},
            )
            continue
        for person, permission in [
            (c["author_id"], "compose"),
            (c["approved_by"], "approve"),
            (c["published_by"], "send"),
        ]:
            if (
                permission == "approve"
                and person is None
                and c["approved_at"]
                and c["purpose"] == "SERVICE"
                and not c["translations"]
                and c["title"] == "Support update"
                and c["body"] == "Your support request has an update. Open Support to review it."
            ):
                continue
            if person not in await staff_holding(
                session, permission="communications." + permission
            ):
                await session.execute(
                    text("UPDATE notification_campaigns SET status='PAUSED' WHERE id=:id"),
                    {"id": cid},
                )
                break
        else:
            await session.execute(
                text("""WITH batch AS (
                SELECT n.id, u.status='ACTIVE' AND (CAST(:segment AS text) IN
                    ('SELECTED','CANDIDATES') OR EXISTS(
                    SELECT 1 FROM memberships m WHERE m.user_id=n.user_id AND m.status='ACTIVE'
                    AND split_part(m.role,'_',1)=CASE :segment WHEN 'STAFF' THEN 'PLATFORM'
                    WHEN 'EMPLOYERS' THEN 'EMPLOYER' ELSE 'COLLEGE' END
                )) AS valid FROM notifications n JOIN users u ON u.id=n.user_id
                WHERE n.campaign_id=:cid AND n.sent_at IS NULL AND n.failure_code IS NULL ORDER
                    BY n.id LIMIT 250)
                UPDATE notifications n SET state=CASE WHEN valid AND (channel='IN_APP' OR
                    policy->>'excluded' IS NULL) THEN 'DELIVERED' ELSE 'SKIPPED' END,
                skip_reason=CASE WHEN NOT valid THEN 'ACCOUNT_INACTIVE' WHEN channel='PUSH' AND
                    policy->>'excluded' IS NOT NULL THEN 'OPTED_OUT' END,
                sent_at=now(),push_after=CASE WHEN valid AND policy->>'excluded' IS NULL THEN
                    now() END
                FROM batch WHERE batch.id=n.id"""),
                {"cid": cid, "segment": c["audience"]},
            )
            await session.execute(
                text("""UPDATE notification_campaigns SET updated_at=now(),status=CASE WHEN EXISTS(
               SELECT 1 FROM notifications n WHERE n.campaign_id=:cid AND (n.sent_at IS NULL OR
                (n.push_after IS NOT NULL AND n.failure_code IS NULL AND (NOT EXISTS(SELECT 1
                    FROM push_deliveries p WHERE p.notification_id=n.id)
                   OR EXISTS(SELECT 1 FROM push_deliveries p WHERE p.notification_id=n.id AND
                    p.state='PENDING')))))
               THEN 'SENDING' ELSE 'COMPLETED' END WHERE id=:cid"""),
                {"cid": cid},
            )


# 'Read' includes bulk-read. Only an explicit authenticated open contributes to
# engagement. A provider ticket or receipt is never a human impression.
REPORT = """
SELECT n.campaign_id,n.id,n.user_id,n.channel,n.locale,n.state,n.sent_at AS released_at,n.read_at,
       n.opened_at,n.push_opened_at,n.dismissed_at,n.displayed_at,n.conversions,
       coalesce(n.policy->>'copy_locale','en') AS copy_locale,
       n.policy->>'excluded' AS excluded,
       p.attempts,p.accepted_at,p.receipt_at,p.devices,p.platforms,
       coalesce(n.failure_code,p.failure,n.policy->>'excluded',CASE WHEN n.sent_at IS NOT NULL
    THEN n.skip_reason END) AS reason,
       CASE WHEN p.receipt_at IS NOT NULL THEN 'RECEIPT_OK'
            WHEN p.accepted_at IS NOT NULL AND p.accepted THEN 'ACCEPTED'
            WHEN p.failed THEN 'FAILED'
            WHEN p.skipped OR n.failure_code IS NOT NULL OR n.policy->>'excluded' IS NOT NULL
    OR n.skip_reason='ACCOUNT_INACTIVE' THEN 'EXCLUDED'
            WHEN n.sent_at IS NOT NULL THEN 'QUEUED' ELSE 'WAITING' END AS delivery
FROM notifications n
LEFT JOIN LATERAL (
 SELECT sum(d.attempts) AS attempts,count(*) AS devices,string_agg(DISTINCT t.platform,',') AS
    platforms,
 min(d.attempted_at) FILTER(WHERE d.ticket_id IS NOT NULL) AS accepted_at,
 min(d.receipt_checked_at) FILTER(WHERE d.state='SENT') AS receipt_at,
 bool_or(d.state='SENT') AS accepted,
 bool_or(d.state='FAILED') AS failed,bool_and(d.state='SKIPPED') AS skipped,
 max(d.failure_code) AS failure
 FROM push_deliveries d JOIN push_devices t ON t.id=d.device_id WHERE d.notification_id=n.id
) p ON true
"""


async def history(session: AsyncSession, ctx: TenantContext, offset: int) -> list[dict[str, Any]]:
    await audit(session, ctx, "history", offset=offset)
    rows = await session.execute(
        text(f"""WITH campaigns AS (SELECT * FROM notification_campaigns
        ORDER BY created_at DESC,id LIMIT 30 OFFSET :offset), reports AS ({REPORT} WHERE
            n.campaign_id IN (SELECT id FROM campaigns))
        SELECT c.*,s.*,coalesce(variants.languages,'[]'::jsonb) AS languages
        FROM campaigns c CROSS JOIN LATERAL (
          SELECT jsonb_agg(to_jsonb(v) ORDER BY v.copy_locale) AS languages FROM (
            SELECT copy_locale,count(*) AS selected,count(accepted_at) AS accepted,
              count(push_opened_at) AS taps,count(opened_at) AS opened,
              count(*) FILTER(WHERE conversions<>'{{}}') AS converted
            FROM reports WHERE campaign_id=c.id GROUP BY copy_locale
          ) v
        ) variants CROSS JOIN LATERAL (
        SELECT count(*) AS total,count(*) FILTER(WHERE channel='IN_APP' AND released_at IS NOT
            NULL AND state='DELIVERED') AS inbox,
        count(accepted_at) AS accepted,count(receipt_at) AS receipts,count(opened_at) AS opened,
        count(push_opened_at) AS taps,count(read_at) AS marked_read,count(dismissed_at) AS
            dismissed,
        count(*) FILTER(WHERE opened_at IS NULL) AS unconfirmed,
        count(*) FILTER(WHERE conversions<>'{{}}') AS converted,
        count(conversions->'apply') AS applications,count(conversions->'save') AS saves,
        count(conversions->'lesson') AS lessons,count(conversions->'resume') AS resumes,
        count(conversions->'interview') AS interviews,
        count(conversions->'completed_mock') AS completed_mocks,
        count(displayed_at) AS displayed,
        count(*) FILTER(WHERE displayed_at IS NULL AND opened_at IS NULL) AS no_activity,
        count(*) FILTER(WHERE displayed_at IS NOT NULL AND opened_at IS NULL) AS display_only,
        count(*) FILTER(WHERE delivery='FAILED') AS failed,count(*) FILTER(WHERE
            delivery='EXCLUDED') AS excluded,
        count(*) FILTER(WHERE delivery IN ('WAITING','QUEUED')) AS pending,
        count(*) FILTER(WHERE opened_at<=released_at+interval '1 hour') AS first_hour,
        count(*) FILTER(WHERE opened_at<=released_at+interval '24 hours') AS first_day
        FROM reports r WHERE r.campaign_id=c.id) s ORDER BY c.created_at DESC,c.id"""),  # noqa: S608
        {"offset": offset},
    )
    return [dict(r) for r in rows.mappings()]


async def recipients(
    session: AsyncSession, ctx: TenantContext, cid: UUID, view: str, offset: int, q: str
) -> dict[str, Any]:
    await audit(session, ctx, "recipients", cid, view=view, offset=offset)
    clause = {
        "ALL": "true",
        "CONVERTED": "conversions<>'{}'",
        "TAP_WITHOUT_ACTION": "push_opened_at IS NOT NULL AND conversions='{}'",
        "DISPLAYED": "displayed_at IS NOT NULL",
        "DISPLAY_ONLY": "displayed_at IS NOT NULL AND opened_at IS NULL",
        "NO_ACTIVITY": "displayed_at IS NULL AND opened_at IS NULL",
        "OPENED": "opened_at IS NOT NULL",
        "NO_OPEN": "opened_at IS NULL",
        "TAPPED": "push_opened_at IS NOT NULL",
        "DELIVERED": "receipt_at IS NOT NULL",
        "FAILED": "delivery='FAILED'",
        "EXCLUDED": "delivery='EXCLUDED'",
        "READ_ONLY": "read_at IS NOT NULL AND opened_at IS NULL",
        "UNREAD": "read_at IS NULL",
        "ACCEPTED_NO_OPEN": "accepted_at IS NOT NULL AND opened_at IS NULL",
    }[view]
    result = await session.execute(
        text(f"""WITH report AS ({REPORT} WHERE n.campaign_id=:cid)
        SELECT r.*,u.email,count(*) OVER() AS matching FROM report r JOIN users u ON u.id=r.user_id
        WHERE ({clause}) AND (:q='' OR u.id::text=:q OR strpos(lower(u.email),lower(:q))>0)
        ORDER BY r.opened_at DESC NULLS LAST,r.user_id LIMIT 50 OFFSET :offset"""),  # noqa: S608
        {"cid": cid, "offset": offset, "q": q.strip()},
    )
    items = [dict(r) for r in result.mappings()]
    return {"items": items, "total": items[0]["matching"] if items else 0}
