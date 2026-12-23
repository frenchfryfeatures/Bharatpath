"""First-party marketing metrics. Only successful domain actions call record()."""

from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.settings import get_settings

logger = get_logger(__name__)

Action = Literal["save", "apply", "interview", "lesson", "resume", "completed_mock"]
DESTINATIONS = {
    "save": ["JOBS", "JOB"],
    "apply": ["JOBS", "JOB"],
    "interview": ["INTERVIEWS"],
    "completed_mock": ["INTERVIEWS"],
    "lesson": ["COURSES"],
    "resume": ["PROFILE"],
}


def held_out(uid: UUID) -> bool:
    # Stable across both daily slots and staff promotions. No personal attributes.
    return uid.int % 100 < get_settings().notifications_holdout_percent


async def record(
    session: AsyncSession,
    uid: UUID,
    action: Action,
    *,
    job: UUID | None = None,
    target: UUID | None = None,
    at: datetime | None = None,
) -> None:
    """Credit one matching tap. Never count a bookmark that pre-dates that tap.

    Separately measure organic actions for both arms of the optional experiment.
    Both updates share the committing product transaction. Nothing is sent.
    """
    now = at or datetime.now(UTC)
    params = {
        "uid": uid,
        "kind": action,
        "job": str(job) if job else None,
        "dest": DESTINATIONS[action],
        "target": str(target) if target else None,
        "now": now,
        "since": now - timedelta(hours=48),
    }
    # Isolate analytics failures from the user's application, lesson or save.
    # A connection savepoint avoids flushing unrelated ORM changes.
    connection = await session.connection()
    try:
        async with connection.begin_nested():
            await _attribute(session, params)
    except SQLAlchemyError as exc:
        logger.warning(
            "notification_attribution_failed", action=action, error_type=type(exc).__name__
        )


async def _attribute(session: AsyncSession, params: dict[str, Any]) -> None:
    await session.execute(
        text("""
        WITH touch AS (
            SELECT id FROM notifications WHERE user_id=:uid AND policy->>'topic'='marketing'
              AND state='DELIVERED' AND push_opened_at BETWEEN :since AND :now
              AND policy->>'destination'=ANY(CAST(:dest AS text[]))
              AND (policy->>'job' IS NULL OR policy->>'job'=CAST(:job AS text))
              AND (policy->>'target_id' IS NULL OR policy->>'target_id'=CAST(:target AS text))
            ORDER BY push_opened_at DESC,id LIMIT 1
        )
        UPDATE notifications SET conversions=conversions ||
            jsonb_build_object(CAST(:kind AS text),CAST(:now AS timestamptz))
        WHERE id IN (SELECT id FROM touch) AND NOT jsonb_exists(conversions,:kind)
    """),
        params,
    )
    if get_settings().notifications_holdout_percent:
        await session.execute(
            text("""
            UPDATE notifications SET experiment_action_at=:now
            WHERE user_id=:uid AND policy->>'topic'='marketing'
              AND policy->>'experiment' IS NOT NULL AND sent_at BETWEEN :since AND :now
              AND experiment_action_at IS NULL
        """),
            params,
        )


async def summary(session: AsyncSession, days: int) -> dict[str, Any]:
    args = {"since": datetime.now(UTC) - timedelta(days=days)}
    rows = await session.execute(
        text("""
        WITH audience AS (
          SELECT n.id,n.user_id,n.policy,n.conversions,n.push_opened_at,
            coalesce(n.policy->>'copy_locale',CASE WHEN campaign_id IS NULL THEN n.locale
                     ELSE 'en' END) AS language,
            CASE WHEN campaign_id IS NOT NULL THEN 'Admin'
                     WHEN policy->>'window' IS NOT NULL THEN policy->>'window'
                     WHEN policy->>'slot'='0' THEN 'Morning' ELSE 'Evening' END AS source,
            (SELECT min(d.attempted_at) FROM push_deliveries d WHERE d.notification_id=n.id
                   AND d.ticket_id IS NOT NULL) AS accepted_at
          FROM notifications n WHERE n.policy->>'topic'='marketing'
            AND n.state='DELIVERED' AND n.sent_at>=:since
        ), exposure AS (
            SELECT a.*,lag(accepted_at) OVER (PARTITION BY user_id ORDER BY accepted_at,id)
              AS prior,lead(accepted_at) OVER (PARTITION BY user_id ORDER BY accepted_at,id)
              AS following FROM audience a
        )
        SELECT source,policy->>'destination' AS destination,language,
            coalesce(policy->>'variant','default') AS variant,count(*) AS opportunities,
            count(accepted_at) AS accepted,count(push_opened_at) AS taps,
            count(*) FILTER(WHERE accepted_at IS NOT NULL AND prior IS NOT NULL) AS repeats,
            count(*) FILTER(WHERE accepted_at IS NOT NULL AND EXISTS(
                SELECT 1 FROM notification_preferences p,
                  jsonb_array_elements(p.consent_history) AS item
                WHERE p.user_id=exposure.user_id AND item->>'allowed'='false'
                AND (item->>'at')::timestamptz>=accepted_at
                AND (item->>'at')::timestamptz<least(following,accepted_at+interval '48 hours')
            )) AS withdrawals,
            count(*) FILTER(WHERE conversions<>'{}') AS converted,
            count(DISTINCT user_id) FILTER(WHERE conversions<>'{}') AS people,
            count(conversions->'save') AS saves,count(conversions->'apply') AS applications,
            count(conversions->'lesson') AS lessons,count(conversions->'resume') AS resumes,
            count(conversions->'interview') AS interviews,
            count(conversions->'completed_mock') AS completed_mocks
        FROM exposure GROUP BY 1,2,3,4 ORDER BY 1,2,3,4
    """),
        args,
    )
    # One observation per account, only after the full outcome window has elapsed.
    cohort = await session.execute(
        text("""
        WITH first_slot AS (
          SELECT DISTINCT ON (user_id) user_id,policy->>'experiment' AS arm,
            experiment_action_at AS acted,sent_at
          FROM notifications WHERE policy->>'topic'='marketing'
            AND policy->>'experiment' IS NOT NULL AND sent_at>=:since
          ORDER BY user_id,sent_at,id
        ) SELECT arm,count(*) AS accounts,count(acted) AS acted FROM first_slot
          WHERE sent_at<=now()-interval '48 hours' GROUP BY arm ORDER BY arm
    """),
        args,
    )
    mail = await session.execute(
        text("""
        SELECT count(*) AS accepted,count(*) FILTER(WHERE email_feedback='DELIVERY') AS delivered,
         count(*) FILTER(WHERE email_feedback='PERMANENT') AS permanent,
         count(*) FILTER(WHERE email_feedback='COMPLAINT') AS complaints,
         count(*) FILTER(WHERE email_feedback='TRANSIENT') AS transient,
         count(*) FILTER(WHERE email_feedback='UNDETERMINED') AS undetermined,
         count(*) FILTER(WHERE email_feedback IS NULL) AS unknown,
         count(*) FILTER(WHERE template_code='EMAIL_MANDATE_PRE_DEBIT'
             AND email_feedback IS NOT NULL AND email_feedback<>'DELIVERY') AS debit_failures,
         max(feedback_at) AS last_feedback
        FROM notifications WHERE channel='EMAIL' AND provider='ses' AND state='SENT'
          AND sent_at>=:since
    """),
        args,
    )
    skipped = (
        (
            await session.execute(
                text("""
        SELECT count(*) AS suppressed,
           count(*) FILTER(WHERE template_code='EMAIL_MANDATE_PRE_DEBIT') AS debit_blocked
        FROM notifications WHERE channel='EMAIL'
        AND failure_code='address_suppressed' AND created_at>=:since
    """),
                args,
            )
        )
        .mappings()
        .one()
    )
    return {
        "days": days,
        "routes": [dict(r) for r in rows.mappings()],
        "cohorts": [dict(r) for r in cohort.mappings()],
        "mail": {
            **dict(mail.mappings().one()),
            **dict(skipped),
            "configured": bool(get_settings().notifications_feedback_queue_url),
        },
    }
