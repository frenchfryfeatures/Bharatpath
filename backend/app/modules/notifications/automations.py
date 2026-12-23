"""Staff controls over versioned push templates. Publishing never sends a broadcast."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from pydantic import Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError, PermissionDeniedError, ValidationError
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.notifications import campaigns, library, marketing, repository
from app.settings import get_settings


class Change(ApiSchema):
    code: str = Field(pattern=r"^[a-z][a-z0-9-]{2,63}$")
    version: int = Field(ge=0, le=2147483646)


class Edit(Change):
    action: Literal["save", "discard", "test"]
    config: library.Rule | None = None
    target: campaigns.TestTarget | None = None


class Review(Change):
    action: Literal["approve", "reject"]


class Release(Change):
    action: Literal["publish", "pause", "resume"]


async def catalogue(session: AsyncSession, ctx: TenantContext, code: str | None) -> dict[str, Any]:
    await campaigns.audit(session, ctx, "library_view", template=code)
    if code:
        item = (
            (
                await session.execute(
                    text("""
            SELECT *,author=:actor AS mine FROM notification_automations WHERE code=:code
            AND (live IS NOT NULL OR draft IS NOT NULL)
        """),
                    {"code": code, "actor": ctx.user_id},
                )
            )
            .mappings()
            .first()
        )
        if not item:
            raise NotFoundError()
        versions = await session.execute(
            text("""
            SELECT * FROM notification_automation_versions WHERE code=:code
            AND revision<=:revision ORDER BY revision DESC
        """),
            {"code": code, "revision": item["revision"]},
        )
        return {**item, "versions": [dict(r) for r in versions.mappings()]}
    result = await session.execute(
        text("""
        WITH stats AS (
          SELECT n.policy->>'automation' AS code,
            count(*) FILTER(WHERE EXISTS(SELECT 1 FROM push_deliveries d
              WHERE d.notification_id=n.id AND d.ticket_id IS NOT NULL)) AS accepted,
            count(n.push_opened_at) AS taps,
            count(*) FILTER(WHERE n.conversions<>'{}') AS converted
          FROM notifications n WHERE n.policy ? 'automation'
            AND n.created_at>=now()-interval '28 days' AND n.state='DELIVERED'
          GROUP BY 1
        )
        SELECT a.code,revision,version,paused,updated_at,
            draft IS NOT NULL AS editing, reviewer IS NOT NULL AS approved,
            coalesce(live,draft)->>'trigger' AS trigger,
            coalesce(live,draft)#>>'{copies,en,title}' AS title,
            coalesce(live,draft)#>>'{copies,en,body}' AS body,
            coalesce(accepted,0) AS accepted,coalesce(taps,0) AS taps,
            coalesce(converted,0) AS converted
        FROM notification_automations a LEFT JOIN stats USING(code)
        WHERE live IS NOT NULL OR draft IS NOT NULL ORDER BY code
    """)
    )
    return {
        "items": [dict(r) for r in result.mappings()],
        "destinations": library.DESTINATIONS,
        "enabled": get_settings().notifications_marketing_enabled,
    }


async def _test(session: AsyncSession, edit: Edit, config: dict[str, Any]) -> None:
    settings = get_settings()
    if not settings.notifications_campaigns_enabled:
        raise ConflictError(code="campaigns_disabled")
    target = edit.target
    if not target or str(target.user_id) not in {
        x.strip() for x in settings.notifications_test_user_ids.split(",")
    }:
        raise PermissionDeniedError(code="test_device_not_allowed")
    if not await session.scalar(
        text("""
        SELECT EXISTS(SELECT 1 FROM push_devices WHERE user_id=:uid AND active)
    """),
        {"uid": target.user_id},
    ):
        raise ValidationError(code="use_separate_test_device")
    now = datetime.now(UTC)
    kind = config["trigger"]
    dest = library.DESTINATIONS[kind]
    title, body = library.Template(edit.code, 0, config).render(
        target.locale,
        marketing.Suggestion(kind, dest, 0, title="Sample role", company="Sample company"),
    )
    bucket = int(now.timestamp()) // 300
    saved = await repository.insert_notification(
        session,
        user_id=target.user_id,
        template_code="PUSH_TEST",
        channel="PUSH",
        category="TRANSACTIONAL",
        locale=target.locale,
        templates_version="library-v1",
        subject="[Test] " + title,
        body=body,
        state="DELIVERED",
        dedupe_key=f"preview:{edit.code}:{target.user_id}:{target.locale}:{bucket}",
        expires_at=now + timedelta(minutes=15),
        push_after=now,
        policy={
            "topic": "service",
            "automation_test": edit.code,
            "destination": "JOBS" if dest == "JOB" else dest,
        },
    )
    if not saved:
        raise ConflictError(code="preview_recently_queued")


async def change(
    session: AsyncSession, ctx: TenantContext, request: Edit | Review | Release
) -> dict[str, int]:
    code = request.code
    action = request.action
    actor = ctx.user_id
    if isinstance(request, Edit) and action == "save" and request.version == 0:
        await session.execute(
            text("""
          INSERT INTO notification_automations(code,revision,version)
          VALUES(:code,0,0) ON CONFLICT DO NOTHING
        """),
            {"code": code},
        )
    row = (
        (
            await session.execute(
                text("""
        SELECT * FROM notification_automations WHERE code=:code FOR UPDATE
    """),
                {"code": code},
            )
        )
        .mappings()
        .first()
    )
    if not row:
        raise NotFoundError()
    if row["version"] != request.version and not (
        request.version == 0 and action == "save" and not row["draft"] and not row["live"]
    ):
        raise ConflictError(code="refresh_template")
    live, draft, author, reviewer, paused, revision = (
        row[k] for k in ("live", "draft", "author", "reviewer", "paused", "revision")
    )
    if action == "test" and isinstance(request, Edit):
        if not (draft or live):
            raise NotFoundError()
        await _test(session, request, draft or live)
    elif action == "save" and isinstance(request, Edit):
        if not request.config:
            raise ValidationError(code="missing_config")
        if draft and author != actor:
            raise PermissionDeniedError(code="draft_owned_by_another_author")
        if live and (live["trigger"] == "streak") != (request.config.trigger == "streak"):
            raise ValidationError(code="different_consent_required")
        draft, author, reviewer = request.config.model_dump(), actor, None
    elif action in ("approve", "reject", "discard"):
        if not draft:
            raise ConflictError(code="no_draft")
        if (actor == author) != (action == "discard"):
            raise PermissionDeniedError(code="independent_review")
        if action == "approve":
            reviewer = actor
        else:
            draft = author = reviewer = None
    elif action == "publish":
        if not draft or not reviewer or author == reviewer:
            raise ConflictError(code="review_required")
        revision += 1
        await session.execute(
            text("""
            INSERT INTO notification_automation_versions
                (code,revision,config,author,reviewer,publisher)
            VALUES(:code,:revision,CAST(:config AS jsonb),:author,:reviewer,:actor)
        """),
            {
                "code": code,
                "revision": revision,
                "config": json.dumps(draft),
                "author": author,
                "reviewer": reviewer,
                "actor": actor,
            },
        )
        live = draft
        draft = author = reviewer = None
    elif action in ("pause", "resume") and live and paused == (action == "resume"):
        paused = not paused
    else:
        raise ConflictError(code="invalid_template_state")
    version = row["version"]
    if action != "test":
        version += 1
        await session.execute(
            text("""
            UPDATE notification_automations SET version=:version,revision=:revision,
              live=CAST(:live AS jsonb),draft=CAST(:draft AS jsonb),author=:author,
              reviewer=:reviewer,paused=:paused,updated_at=now() WHERE code=:code
        """),
            {
                "version": version,
                "revision": revision,
                "code": code,
                "author": author,
                "reviewer": reviewer,
                "live": json.dumps(live) if live else None,
                "draft": json.dumps(draft) if draft else None,
                "paused": paused,
            },
        )
    await campaigns.audit(
        session, ctx, "library_" + action, template=code, revision=revision, version=version
    )
    return {"version": version, "revision": revision}
