from typing import Annotated
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from app.core.deps import (
    CANDIDATE,
    CurrentUser,
    DbSession,
    client_ip,
    require_active_subscription,
    require_permission,
    require_role,
)
from app.core.pagination import Page
from app.modules.jobs.schemas import MAX_SALARY_MINOR, JobSort, WorkMode

from . import service
from .adapters import FetchContext, IngestError, fetch_jobs
from .analytics import summarize_clicks
from .feed import FeedJob, candidate_feed, candidate_feed_count
from .schemas import (
    PUBLIC_API_PROVIDERS,
    AdminJobDetail,
    AdminJobFilter,
    AdminJobPage,
    ClickAnalytics,
    ClickSurface,
    FeedCount,
    ImportedJob,
    JobDetail,
    JobPage,
    JobPatch,
    JobWrite,
    ModerationItem,
    ModerationUpdate,
    PlacePage,
    PlaceView,
    PlaceWrite,
    RunView,
    SourceImport,
    SourceImportResult,
    SourceInput,
    SourceUpdate,
    SourceView,
    SyncAllResult,
)

public_router = APIRouter()
candidate_router = APIRouter(
    dependencies=[
        Depends(require_role(CANDIDATE)),
        Depends(require_active_subscription),
    ]
)
admin_router = APIRouter(dependencies=[Depends(require_permission("external_jobs.manage"))])


@candidate_router.get("", response_model=Page[FeedJob])
async def list_candidate_job_feed(
    user: CurrentUser,
    session: DbSession,
    q: Annotated[str | None, Query(max_length=100)] = None,
    location: Annotated[str | None, Query(max_length=300)] = None,
    work_mode: WorkMode | None = None,
    skill: Annotated[str | None, Query(max_length=300)] = None,
    min_salary_minor: Annotated[int | None, Query(ge=0, le=MAX_SALARY_MINOR)] = None,
    verified_only: bool = False,
    eligible_only: bool = False,
    exclude_applied: Annotated[
        bool,
        Query(description="Leave out jobs this candidate already applied to"),
    ] = False,
    sort: Annotated[
        JobSort,
        Query(
            description=(
                "The order to read the feed in: `relevant` (the job engine, the default), "
                "`newest` (posted, latest first) or `deadline` (closing soonest first, then "
                "those with no deadline). A cursor belongs to the order it came from."
            )
        ),
    ] = "relevant",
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
        verified_only=verified_only,
        eligible_only=eligible_only,
        exclude_applied=exclude_applied,
        sort=sort,
    )


@candidate_router.get("/count", response_model=FeedCount)
async def count_candidate_job_feed(
    user: CurrentUser,
    session: DbSession,
    q: Annotated[str | None, Query(max_length=100)] = None,
    location: Annotated[str | None, Query(max_length=300)] = None,
    work_mode: WorkMode | None = None,
    skill: Annotated[str | None, Query(max_length=300)] = None,
    min_salary_minor: Annotated[int | None, Query(ge=0, le=MAX_SALARY_MINOR)] = None,
    verified_only: bool = False,
    eligible_only: bool = False,
    exclude_applied: Annotated[
        bool,
        Query(description="Leave out jobs this candidate already applied to"),
    ] = False,
) -> FeedCount:
    """How many jobs the feed lists for these filters: the number on the filter sheet's
    button. Takes exactly the filters `GET /candidate/job-feed` takes (a test holds the two
    lists equal), and never more than scrolling can reach."""
    return FeedCount(
        count=await candidate_feed_count(
            session,
            ctx=user,
            query=q,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            verified_only=verified_only,
            eligible_only=eligible_only,
            exclude_applied=exclude_applied,
        )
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
    job_id: UUID, request: Request, session: DbSession, surface: ClickSurface = "unspecified"
) -> Response:
    if not await service.record_apply_click(session, job_id, surface, address=client_ip(request)):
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


@admin_router.post("/sources/sync", response_model=SyncAllResult, status_code=202)
async def enqueue_all_external_sources(user: CurrentUser, session: DbSession) -> SyncAllResult:
    """Read every enabled, unblocked board now instead of at the nightly run.

    Writes nothing the workers need to see, so it is safe to queue from inside the request."""
    from app.tasks.external_jobs import sync_external_source

    source_ids = await service.enabled_source_ids()
    for source_id in source_ids:
        sync_external_source.delay(str(source_id))
    await service.record_change(session, user, uuid4(), "queue_sync_all")
    return SyncAllResult(queued=len(source_ids))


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
    index = await service.employer_index(session)
    for config in configs:
        source = await service.create_source(session, user, config, index=index)
        if source is None:
            result.existing += 1
            continue
        result.created += 1
        if source.blocked:
            result.blocked += 1
            continue
        reads_public_api = config.provider in PUBLIC_API_PROVIDERS
        if (request.enable_api_boards and reads_public_api) or (
            request.enable_greenhouse and config.provider == "greenhouse"
        ):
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
        employer_match=change.employer_match,
    )
    if result is None:
        raise HTTPException(404, "Career board not found")
    return result


@admin_router.post("/preview", response_model=list[ImportedJob])
async def preview(config: SourceInput, session: DbSession) -> list[ImportedJob]:
    ctx = FetchContext(places=await service.all_places(session))
    try:
        return await fetch_jobs(config, preview=True, ctx=ctx)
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
    if source.blocked:
        raise HTTPException(409, source.blocked_by or "This company is already on BharatPath")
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


# -- staff: create, read, change and remove the listings of one source -------


def _not_found() -> HTTPException:
    return HTTPException(404, "Listing not found")


@admin_router.get("/sources/{source_id}/jobs", response_model=AdminJobPage)
async def list_source_jobs(
    source_id: UUID,
    session: DbSession,
    status: AdminJobFilter = "all",
    q: Annotated[str, Query(max_length=120)] = "",
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: Annotated[str | None, Query(max_length=300)] = None,
) -> AdminJobPage:
    page = await service.admin_jobs(
        session, source_id, status=status, q=q.strip(), limit=limit, cursor=cursor
    )
    if page is None:
        raise HTTPException(404, "Career board not found")
    return page


@admin_router.post("/sources/{source_id}/jobs", response_model=AdminJobDetail, status_code=201)
async def create_source_job(
    source_id: UUID, data: JobWrite, session: DbSession, user: CurrentUser
) -> AdminJobDetail:
    result = await service.create_manual_job(session, user, source_id, data)
    if result is None:
        raise HTTPException(404, "Career board not found")
    return result


@admin_router.get("/sources/{source_id}/jobs/{job_id}", response_model=AdminJobDetail)
async def get_source_job(source_id: UUID, job_id: UUID, session: DbSession) -> AdminJobDetail:
    result = await service.admin_job(session, source_id, job_id)
    if result is None:
        raise _not_found()
    return result


@admin_router.patch("/sources/{source_id}/jobs/{job_id}", response_model=AdminJobDetail)
async def update_source_job(
    source_id: UUID, job_id: UUID, patch: JobPatch, session: DbSession, user: CurrentUser
) -> AdminJobDetail:
    result = await service.update_job(session, user, source_id, job_id, patch)
    if result is None:
        raise _not_found()
    return result


@admin_router.delete("/sources/{source_id}/jobs/{job_id}", status_code=204)
async def delete_source_job(
    source_id: UUID, job_id: UUID, session: DbSession, user: CurrentUser
) -> Response:
    if not await service.delete_job(session, user, source_id, job_id):
        raise _not_found()
    return Response(status_code=204)


@admin_router.post("/sources/{source_id}/jobs/{job_id}/restore", response_model=AdminJobDetail)
async def restore_source_job(
    source_id: UUID, job_id: UUID, session: DbSession, user: CurrentUser
) -> AdminJobDetail:
    result = await service.restore_job(session, user, source_id, job_id)
    if result is None:
        raise _not_found()
    return result


# -- staff: the Indian cities the boards have shown us -------------------------


@admin_router.get("/places", response_model=PlacePage)
async def list_external_places(
    session: DbSession,
    q: Annotated[str, Query(max_length=60)] = "",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    cursor: Annotated[str | None, Query(max_length=80)] = None,
) -> PlacePage:
    return await service.list_places(session, q.strip(), limit, cursor)


@admin_router.post("/places", response_model=PlaceView, status_code=201)
async def add_external_place(data: PlaceWrite, session: DbSession, user: CurrentUser) -> PlaceView:
    return await service.add_place(session, user, data.name)


@admin_router.delete("/places/{name_key}", status_code=204)
async def remove_external_place(name_key: str, session: DbSession, user: CurrentUser) -> Response:
    if not await service.remove_place(session, user, name_key):
        raise HTTPException(404, "Place not found")
    return Response(status_code=204)
