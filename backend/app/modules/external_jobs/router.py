from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.core.deps import (
    CANDIDATE,
    CurrentUser,
    DbSession,
    require_active_subscription,
    require_role,
)
from app.core.pagination import Page
from app.modules.jobs.schemas import WorkMode

from . import service
from .adapters import IngestError, fetch_jobs
from .analytics import summarize_clicks
from .feed import FeedJob, candidate_feed
from .schemas import (
    ClickAnalytics,
    ClickSurface,
    ImportedJob,
    JobDetail,
    JobPage,
    ModerationItem,
    ModerationUpdate,
    RunView,
    SourceImport,
    SourceImportResult,
    SourceInput,
    SourceUpdate,
    SourceView,
)

public_router = APIRouter()
candidate_router = APIRouter(
    dependencies=[
        Depends(require_role(CANDIDATE)),
        Depends(require_active_subscription),
    ]
)
admin_router = APIRouter(dependencies=[Depends(require_role("PLATFORM_ADMIN"))])


@candidate_router.get("", response_model=Page[FeedJob])
async def list_candidate_job_feed(
    user: CurrentUser,
    session: DbSession,
    q: Annotated[str | None, Query(max_length=100)] = None,
    location: Annotated[str | None, Query(max_length=300)] = None,
    work_mode: WorkMode | None = None,
    skill: Annotated[str | None, Query(max_length=300)] = None,
    min_salary_minor: Annotated[int | None, Query(ge=0)] = None,
    eligible_only: bool = False,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> Page[FeedJob]:
    return await candidate_feed(
        session,
        ctx=user,
        cursor=cursor,
        limit=limit,
        query=q,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_only=eligible_only,
    )


@public_router.get("", response_model=JobPage)
async def list_jobs(
    session: DbSession,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    cursor: UUID | None = None,
    q: Annotated[str, Query(max_length=120)] = "",
    location: Annotated[str, Query(max_length=120)] = "",
) -> JobPage:
    return await service.public_jobs(session, limit, cursor, q.strip(), location.strip())


@public_router.get("/{job_id}", response_model=JobDetail)
async def get_job(job_id: UUID, session: DbSession) -> JobDetail:
    result = await service.public_job(session, job_id)
    if result is None:
        raise HTTPException(404, "Company listing is unavailable")
    return result


@public_router.post("/{job_id}/apply-click", status_code=204)
async def apply_click(
    job_id: UUID, session: DbSession, surface: ClickSurface = "unspecified"
) -> Response:
    if not await service.record_apply_click(session, job_id, surface):
        raise HTTPException(404, "Company listing is unavailable")
    return Response(status_code=204)


@admin_router.get("/analytics", response_model=ClickAnalytics)
async def external_click_analytics(
    session: DbSession,
    days: Annotated[int, Query(ge=1, le=90)] = 30,
    surface: ClickSurface | None = None,
) -> ClickAnalytics:
    return await summarize_clicks(session, days, surface)


@admin_router.get("/sources", response_model=list[SourceView])
async def sources(session: DbSession) -> list[SourceView]:
    return await service.list_sources(session)


@admin_router.post("/sources", response_model=SourceView, status_code=201)
async def add_source(config: SourceInput, session: DbSession, user: CurrentUser) -> SourceView:
    result = await service.create_source(session, user, config)
    if result is None:
        raise HTTPException(409, "Career board already exists")
    return result


@admin_router.post("/sources/import", response_model=SourceImportResult)
async def import_external_sources(
    request: SourceImport, session: DbSession, user: CurrentUser
) -> SourceImportResult:
    configs = []
    for position, site in enumerate(request.sites, start=1):
        try:
            configs.append(site.config())
        except ValueError as exc:
            raise HTTPException(
                422, f"Row {position}: invalid career-board URL for {site.company}"
            ) from exc
    result = SourceImportResult(created=0, existing=0, enabled=0)
    for config in configs:
        source = await service.create_source(session, user, config)
        if source is None:
            result.existing += 1
            continue
        result.created += 1
        if request.enable_greenhouse and config.provider == "greenhouse":
            await service.update_source_settings(session, user, source.id, enabled=True)
            result.enabled += 1
    return result


@admin_router.patch("/sources/{source_id}", response_model=SourceView)
async def update_source(
    source_id: UUID, change: SourceUpdate, session: DbSession, user: CurrentUser
) -> SourceView:
    result = await service.update_source_settings(
        session,
        user,
        source_id,
        enabled=change.enabled,
        publish_description=change.publish_description,
    )
    if result is None:
        raise HTTPException(404, "Career board not found")
    return result


@admin_router.post("/preview", response_model=list[ImportedJob])
async def preview(config: SourceInput) -> list[ImportedJob]:
    try:
        return await fetch_jobs(config, preview=True)
    except (
        IngestError,
        httpx.HTTPError,
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        TimeoutError,
    ) as exc:
        raise HTTPException(502, service.ingest_error(exc)) from exc


@admin_router.post("/sources/{source_id}/sync", status_code=202)
async def enqueue(source_id: UUID, session: DbSession, user: CurrentUser) -> Response:
    source = await service.get_source(session, source_id)
    if source is None:
        raise HTTPException(404, "Career board not found")
    if not source.enabled:
        raise HTTPException(409, "Enable this board before syncing")
    from app.tasks.external_jobs import sync_external_source

    sync_external_source.delay(str(source_id))
    await service.record_change(session, user, source_id, "queue_sync")
    return Response(status_code=202)


@admin_router.get("/sources/{source_id}/runs", response_model=list[RunView])
async def runs(source_id: UUID, session: DbSession) -> list[RunView]:
    return await service.run_history(session, source_id)


@admin_router.get("/moderation", response_model=list[ModerationItem])
async def moderation(session: DbSession) -> list[ModerationItem]:
    return await service.needs_review(session)


@admin_router.patch("/moderation/{job_id}", status_code=204)
async def moderate(
    job_id: UUID, change: ModerationUpdate, session: DbSession, user: CurrentUser
) -> Response:
    if not await service.moderate(session, user, job_id, change.approved):
        raise HTTPException(404, "Listing review not found")
    return Response(status_code=204)
