from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.deps import CurrentUser, DbSession, require_permission

from . import service
from .models import GovernmentJobSource
from .schemas import AdminSource, PublicSource, SourceFields

public_router = APIRouter()
admin_router = APIRouter(dependencies=[Depends(require_permission("government_sources.manage"))])


@public_router.get("", response_model=list[PublicSource])
async def list_public_government_sources(
    session: DbSession, response: Response
) -> list[GovernmentJobSource]:
    response.headers["Cache-Control"] = "no-store"
    return await service.list_sources(session, public=True)


@admin_router.get("", response_model=list[AdminSource])
async def list_government_sources(session: DbSession) -> list[GovernmentJobSource]:
    return await service.list_sources(session, public=False)


@admin_router.post("", response_model=AdminSource, status_code=201)
async def create_government_source(
    details: SourceFields, session: DbSession, user: CurrentUser
) -> GovernmentJobSource:
    try:
        source = await service.save_source(session, user, details)
    except service.DuplicateSourceError as exc:
        raise HTTPException(409, "This website is already in the directory") from exc
    assert source is not None
    return source


@admin_router.put("/{source_id}", response_model=AdminSource)
async def update_government_source(
    source_id: UUID, details: SourceFields, session: DbSession, user: CurrentUser
) -> GovernmentJobSource:
    try:
        source = await service.save_source(session, user, details, source_id)
    except service.DuplicateSourceError as exc:
        raise HTTPException(409, "This website is already in the directory") from exc
    if source is None:
        raise HTTPException(404, "Government job source not found")
    return source


@admin_router.delete("/{source_id}", status_code=204)
async def archive_government_source(
    source_id: UUID, session: DbSession, user: CurrentUser
) -> Response:
    if await service.set_enabled(session, user, source_id, enabled=False) is None:
        raise HTTPException(404, "Government job source not found")
    return Response(status_code=204)


@admin_router.post("/{source_id}/restore", response_model=AdminSource)
async def restore_government_source(
    source_id: UUID, session: DbSession, user: CurrentUser
) -> GovernmentJobSource:
    source = await service.set_enabled(session, user, source_id, enabled=True)
    if source is None:
        raise HTTPException(404, "Government job source not found")
    return source
