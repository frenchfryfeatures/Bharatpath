from datetime import UTC, datetime
from hashlib import sha256
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.db import tenant_session
from app.core.logging import get_logger
from app.core.tenant import TenantContext

from . import repository
from .adapters import IngestError, fetch_jobs
from .analytics import click_day
from .models import ExternalJob, ExternalJobClick, ExternalJobRun, ExternalSource
from .schemas import (
    ClickSurface,
    ImportedJob,
    JobDetail,
    JobPage,
    JobSummary,
    ModerationItem,
    RunView,
    SourceInput,
    SourceView,
)

logger = get_logger(__name__)


def source_view(source: ExternalSource) -> SourceView:
    return SourceView(id=source.id, enabled=source.enabled, **source.config)


async def record_change(
    session: AsyncSession, user: TenantContext, target: UUID, operation: str
) -> None:
    await audit_event(
        session,
        action=AuditAction.EXTERNAL_JOBS_CHANGED,
        actor_id=user.user_id,
        actor_role=user.role,
        target_type="external_jobs",
        target_id=str(target),
        metadata={"operation": operation},
    )


async def list_sources(session: AsyncSession) -> list[SourceView]:
    return [
        source_view(row)
        for row in await session.scalars(
            select(ExternalSource).order_by(ExternalSource.config["company"].astext)
        )
    ]


async def create_source(
    session: AsyncSession, user: TenantContext, config: SourceInput
) -> SourceView | None:
    key = f"{config.provider}:{config.workday_host or ''}:{config.board}"
    statement = (
        insert(ExternalSource)
        .values(key=key, config=config.model_dump(mode="json"), enabled=False)
        .on_conflict_do_nothing(index_elements=[ExternalSource.key])
        .returning(ExternalSource)
    )
    source = await session.scalar(statement)
    if source is None:
        return None
    await record_change(session, user, source.id, "create_source")
    return source_view(source)


async def get_source(session: AsyncSession, source_id: UUID) -> SourceView | None:
    row = await session.get(ExternalSource, source_id)
    return source_view(row) if row else None


async def update_source_settings(
    session: AsyncSession,
    user: TenantContext,
    source_id: UUID,
    *,
    enabled: bool | None = None,
    publish_description: bool | None = None,
) -> SourceView | None:
    source = await session.get(ExternalSource, source_id, with_for_update=True)
    if source is None:
        return None
    if enabled is not None and source.enabled != enabled:
        source.version += 1
    if enabled is not None:
        source.enabled = enabled
        await record_change(
            session, user, source.id, "enable_source" if enabled else "pause_source"
        )
    if enabled is False:
        # Require a fresh inventory before a paused board publishes again.
        jobs = await session.scalars(
            select(ExternalJob).where(ExternalJob.source_id == source_id, ExternalJob.active)
        )
        for job in jobs:
            job.active = False
    if publish_description is not None:
        source.config = {**source.config, "publish_description": publish_description}
        await record_change(
            session,
            user,
            source.id,
            "publish_descriptions" if publish_description else "hide_descriptions",
        )
    return source_view(source)


async def enabled_source_ids() -> list[UUID]:
    async with tenant_session(None) as session:
        return list(await session.scalars(select(ExternalSource.id).where(ExternalSource.enabled)))


def ingest_error(exc: Exception) -> str:
    if isinstance(exc, IngestError):
        return str(exc)
    if isinstance(exc, httpx.HTTPStatusError):
        return f"Provider returned HTTP {exc.response.status_code}"
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)):
        return "Provider did not respond before the timeout"
    if isinstance(exc, httpx.RequestError):
        return "Could not reach provider"
    return "Provider returned an unexpected response"


async def sync_source(source_id: UUID) -> None:
    started = datetime.now(UTC)
    async with tenant_session(None) as session:
        if not await repository.claim_sync(session, source_id):
            return
        source = await session.get(ExternalSource, source_id)
        if source is None or not source.enabled:
            return
        config = SourceInput.model_validate(source.config)
        version = source.version
        run = ExternalJobRun(source_id=source_id, started_at=started, found=0, held=0, closed=0)
        try:
            imported = await fetch_jobs(config)
            snapshot = {job.external_id: job for job in imported}
            if len(snapshot) != len(imported):
                raise IngestError("Provider returned duplicate posting IDs")
        except (
            IngestError,
            httpx.HTTPError,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            TimeoutError,
        ) as exc:
            run.error = ingest_error(exc)
            logger.warning("external_jobs_sync_failed", source_id=str(source_id), reason=run.error)
        else:
            await session.refresh(source, with_for_update=True)
            if not source.enabled or source.version != version:
                return
            run.found = len(snapshot)
            run.closed, run.held = await apply_snapshot(session, source_id, snapshot)
        run.finished_at = datetime.now(UTC)
        session.add(run)


async def apply_snapshot(
    session: AsyncSession, source_id: UUID, snapshot: dict[str, ImportedJob]
) -> tuple[int, int]:
    existing = {
        row.external_id: row
        for row in await session.scalars(
            select(ExternalJob).where(ExternalJob.source_id == source_id).with_for_update()
        )
    }
    closed = 0
    held = 0
    verified = datetime.now(UTC)
    for external_id, posting in snapshot.items():
        digest = sha256(posting.model_dump_json().encode()).hexdigest()
        job = existing.pop(external_id, None)
        if job is None:
            job = ExternalJob(source_id=source_id, external_id=external_id)
            session.add(job)
        if job.content_hash != digest:
            if job.moderation == "approved":
                job.moderation = None
            job.content_hash = digest
            job.title = posting.title
            job.location_search = " ".join(posting.locations)
            job.payload = posting.model_dump(mode="json")
            job.review_reason = posting.review_reason
            job.valid_through = posting.valid_through
        job.last_verified_at = verified
        job.active = True
        held += int(
            job.moderation == "hidden" or (bool(job.review_reason) and job.moderation != "approved")
        )
    for job in existing.values():
        if job.active:
            job.active = False
            closed += 1
    return closed, held


async def run_history(session: AsyncSession, source_id: UUID) -> list[RunView]:
    rows = await session.scalars(
        select(ExternalJobRun)
        .where(ExternalJobRun.source_id == source_id)
        .order_by(ExternalJobRun.started_at.desc())
        .limit(15)
    )
    return [RunView.model_validate(row) for row in rows]


async def needs_review(session: AsyncSession) -> list[ModerationItem]:
    rows = await session.scalars(
        select(ExternalJob)
        .where(
            ExternalJob.active,
            ExternalJob.review_reason.is_not(None),
            ExternalJob.moderation.is_(None),
        )
        .order_by(ExternalJob.last_verified_at.desc(), ExternalJob.id)
        .limit(50)
    )
    return [
        ModerationItem(
            id=row.id,
            title=row.title,
            description=row.payload["description"],
            source_url=row.payload["source_url"],
            review_reason=row.review_reason,
        )
        for row in rows
        if row.review_reason is not None
    ]


async def moderate(
    session: AsyncSession, user: TenantContext, job_id: UUID, approved: bool
) -> bool:
    row = await session.get(ExternalJob, job_id, with_for_update=True)
    if row is None or row.review_reason is None:
        return False
    row.moderation = "approved" if approved else "hidden"
    await record_change(session, user, job_id, row.moderation)
    return True


def job_summary(row: ExternalJob, source: ExternalSource) -> JobSummary:
    fields = {key: row.payload[key] for key in JobSummary.model_fields if key in row.payload}
    return JobSummary(
        id=row.id, company=source.config["company"], provider=source.config["provider"], **fields
    )


async def public_jobs(
    session: AsyncSession,
    limit: int,
    cursor: UUID | None,
    q: str,
    location: str,
    *,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> JobPage:
    rows = await repository.public_rows(
        session,
        limit + 1,
        cursor,
        q,
        location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
    )
    items = [job_summary(*row) for row in rows[:limit]]
    return JobPage(items=items, next_cursor=items[-1].id if len(rows) > limit else None)


async def public_job(session: AsyncSession, job_id: UUID) -> JobDetail | None:
    rows = await repository.public_rows(session, 1, job_id=job_id)
    if not rows:
        return None
    job, source = rows[0]
    return JobDetail(
        **job_summary(job, source).model_dump(),
        source_url=job.payload["source_url"],
        apply_url=job.payload["apply_url"],
        description=job.payload["description"] if source.config["publish_description"] else "",
        source_updated_at=job.payload.get("source_updated_at"),
        last_verified_at=job.last_verified_at,
    )


async def record_apply_click(session: AsyncSession, job_id: UUID, surface: ClickSurface) -> bool:
    if not await repository.public_rows(session, 1, job_id=job_id):
        return False
    statement = (
        insert(ExternalJobClick)
        .values(job_id=job_id, day=click_day(), surface=surface, clicks=1)
        .on_conflict_do_update(
            index_elements=[
                ExternalJobClick.job_id,
                ExternalJobClick.day,
                ExternalJobClick.surface,
            ],
            set_={"clicks": ExternalJobClick.clicks + 1},
        )
    )
    await session.execute(statement)
    return True
