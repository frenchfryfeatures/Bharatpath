"""Last-mile checks. Re-evaluate volatile choices before every provider call."""

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import set_transaction_user
from app.modules.notifications import library, marketing, outcomes, policy, repository
from app.settings import get_settings


async def stale(session: AsyncSession, row: Any, now: datetime) -> bool:
    if row.expires_at and row.expires_at <= now:
        return True
    if row.dismissed_at or row.read_at:
        return True
    if (
        row.policy.get("fallback")
        and row.channel == "EMAIL"
        and await session.scalar(
            text("""SELECT EXISTS(SELECT 1 FROM notifications WHERE user_id=:uid AND
                source_event_id=:eid
            AND channel='IN_APP' AND (read_at IS NOT NULL OR dismissed_at IS NOT NULL))"""),
            {"uid": row.user_id, "eid": row.source_event_id},
        )
    ):
        return True
    if row.template_code == "EMAIL_TEAM_DIGEST":
        return not await session.scalar(
            text(
                """SELECT EXISTS(SELECT 1 FROM memberships WHERE user_id=:u AND status='ACTIVE'
                    AND role='EMPLOYER_OWNER')"""
            ),
            {"u": row.user_id},
        )
    if not row.source_event_id:
        return False
    kind, agg, payload = await repository.source_event_of(session, event_id=row.source_event_id)
    data = payload or {}
    code = row.template_code.removeprefix("EMAIL_").removeprefix("IN_APP_").removeprefix("PUSH_")
    if code == "INTERVIEW_ALARM":
        code = "INTERVIEW_BOOKED"
    if await repository.contact_blocked(session, row.user_id, code, data):
        return True
    if (
        data.get("tenant_id")
        and row.template_code.startswith(("EMAIL_KYB_", "EMAIL_TEAM_"))
        and not await session.scalar(
            text(
                """SELECT EXISTS(SELECT 1 FROM memberships WHERE user_id=:uid AND
                    tenant_id=:tid AND role='EMPLOYER_OWNER' AND status='ACTIVE')"""
            ),
            {"uid": row.user_id, "tid": UUID(data["tenant_id"])},
        )
    ):
        return True
    if kind == "support_thread" and row.template_code.endswith("SUPPORT_REPLIED"):
        return bool(
            await session.scalar(
                text(
                    "SELECT user_read_at>=last_message_at FROM support_threads "
                    "WHERE id=:id AND user_id=:u"
                ),
                {"id": UUID(str(agg)), "u": row.user_id},
            )
        )
    if data.get("candidate_id") == str(row.user_id):
        await set_transaction_user(session, row.user_id)
        if kind == "shortlist":
            return not await session.scalar(
                text("""SELECT EXISTS(SELECT 1 FROM employer_shortlists s JOIN jobs j ON
                    j.id=s.job_id
                WHERE s.id=:id AND s.candidate_id=:uid AND s.status='INVITED' AND
                    j.status='PUBLISHED')"""),
                {"id": UUID(str(agg)), "uid": row.user_id},
            )
        if data.get("application_id"):
            app = (
                await session.execute(
                    text(
                        "SELECT stage,interview_at,hire_disputed_at FROM "
                        "applications WHERE id=:id AND candidate_id=:uid"
                    ),
                    {"id": UUID(data["application_id"]), "uid": row.user_id},
                )
            ).first()
            if not app or app.stage in ("WITHDRAWN", "EXPIRED", "REJECTED", "HIRED"):
                return True
            if row.template_code.endswith("STAGE_SHORTLISTED"):
                return bool(app.stage != "SHORTLISTED")
            if row.template_code.endswith("HIRE_PROPOSED"):
                return app.hire_disputed_at is not None
            if data.get("interview_at"):
                return bool(app.interview_at != datetime.fromisoformat(data["interview_at"]))
    return False


async def check_push(session: AsyncSession, row: Any, device: Any, now: datetime) -> str | None:
    uid = row.user_id
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k,0))"), {"k": str(uid)}
    )
    prefs = (await repository.preferences_for(session, user_ids=[uid])).get(uid)
    opts = prefs.options if prefs else {}
    name = row.policy.get("topic", "")
    promotion = name in policy.PROMOTIONS
    if not row.push_after or not name:
        return "policy"
    if row.policy.get("automation_test") and (
        not get_settings().notifications_campaigns_enabled
        or str(uid)
        not in {x.strip() for x in get_settings().notifications_test_user_ids.split(",")}
    ):
        return "disabled"
    if row.policy.get("test") and not get_settings().notifications_campaigns_enabled:
        return "disabled"
    if row.campaign_id:
        if not get_settings().notifications_campaigns_enabled:
            return "disabled"
        status = await session.scalar(
            text("SELECT status FROM notification_campaigns WHERE id=:id FOR SHARE"),
            {"id": row.campaign_id},
        )
        if status in ("PAUSED", "SCHEDULED"):
            return "defer"
        if status != "SENDING":
            return "cancelled"
    if await stale(session, row, now):
        return "stale"
    if not await session.scalar(
        text(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=:uid AND status='ACTIVE' "
            "AND pool='CANDIDATE')"
        ),
        {"uid": uid},
    ):
        return "inactive"
    if prefs and (
        not prefs.push_enabled
        or (name in ("profile", "streak", "courses") and not prefs.nudges_enabled)
    ):
        return "opted_out"
    if not policy.permitted(opts, name):
        return "opted_out"
    if (
        (await repository.open_suppressions(session, user_ids=[uid]))
        .get(uid, set())
        .intersection({"ALL", "PUSH"})
    ):
        return "suppressed"
    if (
        row.campaign_id
        and name == "service"
        and await session.scalar(
            text("""SELECT count(*)>=2 FROM notifications n WHERE n.user_id=:u AND
                n.campaign_id IS NOT NULL
           AND n.policy->>'topic'='service' AND n.id<>:id AND n.sent_at>:since AND EXISTS
           (SELECT 1 FROM push_deliveries d WHERE d.notification_id=n.id AND d.state='SENT')"""),
            {"u": uid, "id": row.id, "since": now - timedelta(days=7)},
        )
    ):
        return "service_limit"
    if (
        row.campaign_id
        and name == "service"
        and await session.scalar(
            text("""SELECT EXISTS(
            SELECT 1 FROM notifications n
            JOIN notification_campaigns old ON old.id=n.campaign_id
            JOIN notification_campaigns cur ON cur.id=:cid
            JOIN push_deliveries d ON d.notification_id=n.id
            WHERE n.user_id=:u AND n.id<>:id AND old.purpose='SERVICE'
              AND lower(trim(old.reason))=lower(trim(cur.reason))
              AND d.state='SENT' AND d.attempted_at>:since)"""),
            {"cid": row.campaign_id, "u": uid, "id": row.id, "since": now - timedelta(days=1)},
        )
    ):
        return "case_limit"
    if promotion:
        if outcomes.held_out(uid):
            return "holdout"
        if not get_settings().notifications_marketing_enabled:
            return "disabled"
        local = policy.local_time(now, opts)
        expanded = policy.expanded(opts)
        if row.policy.get("consent") and row.policy["consent"] != opts.get("consent_version"):
            return "consent_changed"
        if local.hour < 11 or (not expanded and local.hour >= 19):
            return "defer"
        if local.hour >= 21 and (
            not device.foreground_at
            or not now - marketing.ACTIVE_WINDOW <= device.foreground_at <= now
        ):
            return "inactive_phone"
        if row.policy.get("variant") == "buildProfile" and not (prefs and prefs.nudges_enabled):
            return "opted_out"
        if await session.scalar(
            text("""
            SELECT EXISTS(SELECT 1 FROM push_deliveries WHERE notification_id=:nid
            AND ticket_id IS NOT NULL)
        """),
            {"nid": row.id},
        ):
            return "already_sent"
        if name == "courses":
            if reason := await course_reminder_blocked(session, row, now):
                return reason
        elif not row.campaign_id and not row.policy.get("automation"):
            await set_transaction_user(session, uid)
            if not await marketing.valid(
                session, uid, row.policy, now, local, row.locale, row.subject, row.body
            ):
                return "job_closed" if row.policy.get("job") else "completed"
    if row.policy.get("automation"):
        await set_transaction_user(session, uid)
        if not await library.valid(session, row, now, policy.local_time(now, opts)):
            return "stale"
    if name == "profile" and await session.scalar(
        text(
            "SELECT EXISTS(SELECT 1 FROM resume_versions WHERE user_id=:u UNION "
            "ALL SELECT 1 FROM resume_files WHERE user_id=:u)"
        ),
        {"u": uid},
    ):
        return "completed"
    if name == "streak" and not await streak_due(session, uid, now):
        return "completed"
    if policy.quiet(now, opts):
        local = policy.local_time(now, opts)
        morning = local.replace(
            hour=int(opts.get("quiet_end", 9)), minute=0, second=0, microsecond=0
        )
        if morning <= local:
            morning += timedelta(days=1)
        # Waiting for morning would deliver it too late, or not at all.
        if not (row.policy.get("urgent") and row.expires_at and row.expires_at <= morning):
            return "defer"
    if not row.policy.get("urgent"):
        if row.category == "NUDGE":
            latest = await session.scalar(
                text(
                    "SELECT id FROM push_devices WHERE active AND user_id=:u "
                    "ORDER BY CASE WHEN foreground_at>=:since THEN foreground_at END "
                    "DESC NULLS LAST,updated_at DESC,id LIMIT 1"
                ),
                {"u": uid, "since": now - marketing.ACTIVE_WINDOW},
            )
            if latest != device.id:
                return "other_device"
        total = await session.scalar(
            text("""SELECT count(DISTINCT n.id) FROM notifications n JOIN push_deliveries d ON
                d.notification_id=n.id
            WHERE n.user_id=:uid AND (d.state='SENT' OR d.ticket_id IS NOT NULL)
            AND n.id<>:id AND d.attempted_at>=:since AND
            CASE WHEN :promotion THEN n.policy->>'topic'=ANY(:promotions)
            WHEN :name='streak' THEN n.policy->>'topic'='streak'
            ELSE n.category='TRANSACTIONAL' AND n.policy->>'urgent' IS DISTINCT FROM 'true' END"""),
            {
                "uid": uid,
                "id": row.id,
                "name": name,
                "promotion": promotion,
                "promotions": list(policy.PROMOTIONS),
                "since": policy.local_time(now, opts).replace(
                    hour=0, minute=0, second=0, microsecond=0
                )
                if promotion
                else now - timedelta(days=7 if name == "streak" else 1),
            },
        )
        if (not promotion or not policy.expanded(opts)) and total >= (
            2 if promotion or name == "streak" else 4
        ):
            return "limit"
        if promotion and await session.scalar(
            text(
                """SELECT EXISTS(SELECT 1 FROM notifications n JOIN push_deliveries d ON
                    d.notification_id=n.id WHERE n.user_id=:u AND d.ticket_id IS NOT NULL AND
                    d.attempted_at>:since AND n.policy->>'topic'=ANY(:promotions))"""
            ),
            {
                "u": uid,
                "promotions": list(policy.PROMOTIONS),
                "since": now - (marketing.SPACING if policy.expanded(opts) else timedelta(hours=4)),
            },
        ):
            return "frequency"
        if row.group_key and await session.scalar(
            text(
                """SELECT EXISTS(SELECT 1 FROM notifications n JOIN push_deliveries d ON
                    d.notification_id=n.id WHERE n.user_id=:u AND n.group_key=:g AND n.id<>:id
                    AND d.state='SENT' AND d.attempted_at>:since)"""
            ),
            {"u": uid, "g": row.group_key, "id": row.id, "since": now - timedelta(minutes=30)},
        ):
            return "grouped"
    return None


async def streak_due(session: AsyncSession, uid: UUID, now: datetime) -> bool:
    from app.modules.notifications.domain import IST

    return bool(
        await session.scalar(
            text(
                "SELECT current_streak>0 AND last_active_on=:yesterday FROM "
                "user_streaks WHERE user_id=:uid"
            ),
            {"uid": uid, "yesterday": now.astimezone(IST).date() - timedelta(days=1)},
        )
    )


async def course_reminder_blocked(session: AsyncSession, row: Any, now: datetime) -> str | None:
    """Whether a written course reminder should still reach a phone. The inbox
    has it either way."""
    from app.modules.courses import service as courses
    from app.modules.notifications import service

    try:
        rules, _ = await service.load_course_nudge_rules(session, now=now)
    except service.CourseNudgeRulesInvalidError:
        # This reminder only. The rest of the phone queue is not its to stop.
        return "disabled"
    if not rules.enabled:
        return "disabled"
    waiting = await courses.course_nudge_candidates(
        session, user_ids=[row.user_id], now=now, rules=rules
    )
    if not any(
        f"IN_APP_{due.kind}" == row.template_code and due.course_id == row.target_id
        for due in waiting
    ):
        return "completed"
    # The message library sends "pick up where you left off" too. A new price is
    # a new course row, so the two are matched by the course's code.
    if await session.scalar(
        text("""SELECT EXISTS(SELECT 1 FROM notifications n
            JOIN push_deliveries d ON d.notification_id=n.id
            JOIN courses theirs ON theirs.id::text=n.policy->>'target_id'
            JOIN courses ours ON ours.code=theirs.code AND ours.id=:course
            WHERE n.user_id=:u AND n.policy->>'topic'='marketing' AND d.ticket_id IS NOT NULL
            AND d.attempted_at>:since)"""),
        {"u": row.user_id, "course": row.target_id, "since": now - timedelta(days=7)},
    ):
        return "frequency"
    return None


async def marketing_page(
    session: AsyncSession, now: datetime, after: UUID | None = None
) -> UUID | None:
    """Drive local windows, allowing later windows to recover a missed send."""
    if not get_settings().notifications_marketing_enabled:
        return None
    users = (
        await session.execute(
            text("""
        SELECT u.id,u.locale,p.options,p.nudges_enabled FROM users u
        JOIN notification_preferences p ON p.user_id=u.id
        WHERE u.pool='CANDIDATE' AND u.status='ACTIVE' AND p.push_enabled
        AND p.options @> '{"marketing": true}'
        AND p.options->>'consent_version' IN ('jobs-v2','jobs-v3')
        AND EXISTS(SELECT 1 FROM push_devices d WHERE d.active AND d.user_id=u.id)
        AND NOT EXISTS(SELECT 1 FROM notification_suppressions s WHERE s.user_id=u.id
            AND s.channel IN ('ALL','PUSH') AND lifted_at IS NULL)
        AND u.id>:after ORDER BY u.id LIMIT 200
    """),
            {"after": after or UUID(int=0)},
        )
    ).all()
    templates = await library.current(session) if users else []
    for user in users:
        opts = user.options
        local = policy.local_time(now, opts)
        expanded = policy.expanded(opts)
        window = marketing.window(local.hour, expanded)
        if not window or policy.quiet(now, opts) or not policy.permitted(opts, "marketing"):
            continue
        slot, label = window
        key = f"marketing:{user.id}:{local.date()}:{slot}"
        if await session.scalar(
            text("SELECT EXISTS(SELECT 1 FROM notifications WHERE dedupe_key=:k)"), {"k": key}
        ):
            continue
        if local.hour >= 21 and not await session.scalar(
            text("""
            SELECT EXISTS(SELECT 1 FROM push_devices WHERE user_id=:uid AND active
              AND foreground_at BETWEEN :since AND :now)
        """),
            {"uid": user.id, "since": now - marketing.ACTIVE_WINDOW, "now": now},
        ):
            continue
        await set_transaction_user(session, user.id)
        # Count one provider acceptance per notification regardless of receipt status.
        day = local.replace(hour=0, minute=0, second=0, microsecond=0)
        past = (
            await session.execute(
                text("""
            SELECT n.policy,max(d.attempted_at) AS accepted FROM notifications n
            JOIN push_deliveries d ON d.notification_id=n.id AND d.ticket_id IS NOT NULL
            WHERE n.user_id=:uid AND n.policy->>'topic'=ANY(:promotions)
              AND d.attempted_at BETWEEN :since AND :now
            GROUP BY n.id ORDER BY accepted DESC
        """),
                {
                    "uid": user.id,
                    "since": now - timedelta(days=30),
                    "now": now,
                    "promotions": list(policy.PROMOTIONS),
                },
            )
        ).all()
        if expanded and past and now - past[0].accepted < marketing.SPACING:
            continue
        today = [row for row in past if row.accepted >= day]
        # Keep morning and evening anchors. Other windows use real signals
        # or make up missed slots, with at most one generic late-night tip.
        need = (
            slot == 0
            or (slot == 2 and not today)
            or (local.hour >= 17 and len(today) < marketing.TARGET)
        )
        evening = slot == 3 and not any(r.accepted >= day + timedelta(hours=19) for r in today)
        active_night = slot in (4, 5) and not any(
            r.accepted >= day + timedelta(hours=21) for r in today
        )
        allow_tip = not expanded or need or evening or active_night

        items = await marketing.opportunities(session, user.id, now, local)
        selected = library.choose(
            templates,
            items,
            past,
            key,
            local,
            slot,
            allow_tip,
            bool(user.nudges_enabled),
        )
        if not selected:
            continue
        template, choice = selected
        title, body = template.render(user.locale, choice)
        info: dict[str, Any] = {
            "topic": "marketing",
            **template.metadata(),
            "slot": slot,
            "window": label,
            "consent": opts["consent_version"],
        }
        if choice.target:
            info["job" if choice.destination == "JOB" else "target_id"] = str(choice.target)
        holdout = outcomes.held_out(user.id)
        if get_settings().notifications_holdout_percent:
            info["experiment"] = "holdout" if holdout else "treatment"
        await repository.insert_notification(
            session,
            user_id=user.id,
            channel="PUSH",
            category="NUDGE",
            template_code="PUSH_JOB_SUGGESTION",
            locale=user.locale,
            templates_version="engagement-v3",
            subject=title,
            body=body,
            state="SKIPPED" if holdout else "DELIVERED",
            skip_reason="SUPPRESSED" if holdout else None,
            failure_code="holdout" if holdout else None,
            sent_at=now,
            dedupe_key=key,
            policy=info,
            push_after=None if holdout else now,
            expires_at=min(
                marketing.expires(now, local, opts), now + timedelta(minutes=template.config["ttl"])
            ),
        )
    return users[-1].id if len(users) == 200 else None
