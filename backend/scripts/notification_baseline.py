"""Read-only comparison. From backend run python -m scripts.notification_baseline.

Use a reporting copy. Works before 0046 as well as after. Only aggregate counts
leave the process. A planned route counts once per source event and audience.
It is an upper bound before contact, permission, opt-out and timing checks.
"""

import asyncio
import json
from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import text

from app.core.db import get_session_factory
from app.modules.notifications.domain import NOTIFYING_EVENTS, plan_for
from app.modules.notifications.policy import timing


async def baseline() -> None:
    since = datetime.now(UTC) - timedelta(days=28)
    async with get_session_factory()() as db, db.begin():
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        for label, sql in (
            (
                "actual",
                """
                SELECT template_code,channel,state,skip_reason,count(*) AS decisions,
                       count(DISTINCT user_id) AS accounts,count(read_at) AS read_markers
                FROM notifications WHERE created_at>=:since
                GROUP BY 1,2,3,4 ORDER BY 1,2,3,4""",
            ),
            (
                "device_attempts",
                """
                SELECT n.template_code,d.state,count(*) AS phones,
                       count(d.ticket_id) AS accepted,
                       count(*) FILTER(WHERE d.state='SENT'
                           AND d.receipt_checked_at IS NOT NULL) AS positive_receipts
                FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id
                WHERE n.created_at>=:since GROUP BY 1,2 ORDER BY 1,2""",
            ),
            (
                "daily_pressure",
                """
                WITH pressure AS (
                    SELECT user_id,(created_at AT TIME ZONE 'Asia/Kolkata')::date,
                           channel,count(*) AS volume FROM notifications
                    WHERE created_at>=:since AND user_id IS NOT NULL
                       AND state IN ('DELIVERED','SENT') GROUP BY 1,2,3
                )
                SELECT channel, percentile_disc(0.5) WITHIN GROUP(ORDER BY volume) AS median,
                       percentile_disc(0.95) WITHIN GROUP(ORDER BY volume) AS p95,
                       max(volume) AS peak FROM pressure GROUP BY 1""",
            ),
        ):
            results = await db.execute(text(sql), {"since": since})
            print(json.dumps({label: [dict(row) for row in results.mappings()]}))

        routes: Counter[str] = Counter()
        events = await db.stream(
            text("""
            SELECT event_type,payload,created_at FROM outbox
            WHERE created_at>=:since AND event_type=ANY(CAST(:kinds AS text[]))
        """),
            {"since": since, "kinds": list(NOTIFYING_EVENTS)},
        )
        async for kind, data, created in events:
            plans = plan_for(kind, data or {})
            if not plans:
                routes[kind + " | no route"] += 1
            for plan in plans:
                for template in plan.templates:
                    key = f"{kind} | {plan.audience} | {template}"
                    routes[key] += 1
                    if template.startswith("IN_APP_"):
                        decision = timing(template[7:], created, data or {}, {}, True)
                        if decision["push_after"] is not None:
                            routes[key + " | default push eligible"] += 1
        print(json.dumps({"shadow_by_source_event": dict(sorted(routes.items()))}))


if __name__ == "__main__":
    asyncio.run(baseline())
