"""Public catalogue reads and Platform Admin maintenance."""

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import text

from app.core.deps import DbSession, current_user, require_permission
from app.core.tenant import TenantContext
from app.modules.admin.domain import mask_email

from . import service
from .schemas import Level, OptionWrite, Priorities, Reorder, Resolve

# Signed-in callers only: the options are picked on profile screens after
# sign-up, and nothing before an account reads them.
router = APIRouter(tags=["Job taxonomy"], dependencies=[Depends(current_user)])
admin_router = APIRouter(tags=["Admin job taxonomy"])
# One guard object per permission, so a request runs it once: the route
# declares it (the console's invariant test reads it there) and the context
# dependency takes its result.
_view = require_permission("catalogues.view")
_edit = require_permission("catalogues.edit")
_import = require_permission("catalogues.import")
_resolve = require_permission("catalogues.resolve")


def _acting(guard: Any) -> Any:
    """The guard's caller, named to the database: suggestions are under a row
    policy that asks who is acting."""

    async def context(
        session: DbSession,
        ctx: Annotated[TenantContext, Depends(guard)],
    ) -> TenantContext:
        await session.execute(
            text("SELECT set_config('app.taxonomy_actor', :actor, true)"),
            {"actor": str(ctx.user_id)},
        )
        return ctx

    return context


Viewer = Annotated[TenantContext, Depends(_acting(_view))]
Editor = Annotated[TenantContext, Depends(_acting(_edit))]
Importer = Annotated[TenantContext, Depends(_acting(_import))]
Resolver = Annotated[TenantContext, Depends(_acting(_resolve))]


@router.get("/industries")
async def industries(
    session: DbSession,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(1000, ge=1, le=1000),
) -> Any:
    return await service.list_options(session, "industry", q=q, limit=limit, offset=offset)


@router.get("/departments")
async def departments(
    session: DbSession,
    industry_id: UUID,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(1000, ge=1, le=1000),
) -> Any:
    return await service.list_options(
        session, "department", industry=industry_id, q=q, limit=limit, offset=offset
    )


@router.get("/categories")
async def categories(
    session: DbSession,
    department_id: UUID,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(100, ge=1, le=1000),
) -> Any:
    return await service.list_options(
        session, "category", parent=department_id, q=q, offset=offset, limit=limit
    )


@router.get("/roles")
async def roles(
    session: DbSession,
    category_id: UUID,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(100, ge=1, le=1000),
) -> Any:
    return await service.list_options(
        session, "role", parent=category_id, q=q, offset=offset, limit=limit
    )


@admin_router.get("/others", dependencies=[Depends(_view)])
async def others(
    session: DbSession,
    ctx: Viewer,
    status: Literal["pending", "approved", "rejected", "merged"] = "pending",
    level: Level | None = None,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(50, ge=1, le=200),
) -> Any:
    await service.changed(session, ctx, "read_submissions", "others")
    result = await service.others(
        session, status=status, level=level, q=q, offset=offset, limit=limit
    )
    if not ctx.can("candidate_contact.view"):
        # Curating a list does not need to say whose suggestion it was.
        for item in result["items"]:
            item["user_email"] = mask_email(item["user_email"])
    return result


@admin_router.post("/others/{submission_id}/resolve", dependencies=[Depends(_resolve)])
async def resolve(session: DbSession, ctx: Resolver, submission_id: UUID, payload: Resolve) -> Any:
    return await service.resolve_other(session, submission_id, payload, ctx)


@admin_router.get("/priorities/{industry_id}", dependencies=[Depends(_view)])
async def priorities(session: DbSession, ctx: Viewer, industry_id: UUID) -> Any:
    return await service.priorities(session, industry_id)


@admin_router.put("/priorities/{industry_id}", dependencies=[Depends(_edit)])
async def save_priorities(
    session: DbSession, ctx: Editor, industry_id: UUID, payload: Priorities
) -> Any:
    return await service.save_priorities(session, industry_id, payload, ctx)


@admin_router.get("/{level}/export", dependencies=[Depends(_view)])
async def export_options(
    session: DbSession, ctx: Viewer, level: Level, format: Literal["csv", "xlsx"] = "csv"
) -> Any:
    from .transfer import export_rows

    content, media = await export_rows(session, level, format)
    await service.changed(session, ctx, "export", level)
    return Response(
        content,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{level}.{format}"'},
    )


@admin_router.post("/{level}/import", dependencies=[Depends(_import)])
async def import_options(
    session: DbSession, ctx: Importer, level: Level, file: UploadFile = File()
) -> Any:
    from .transfer import import_rows

    content = await file.read(2_000_001)
    return await import_rows(session, level, content, file.filename or "", ctx)


@admin_router.get("/{level}", dependencies=[Depends(_view)])
async def options(
    session: DbSession,
    ctx: Viewer,
    level: Level,
    parent_id: UUID | None = None,
    q: str = Query("", max_length=160),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(100, ge=1, le=1000),
) -> Any:
    return await service.list_options(
        session, level, parent=parent_id, q=q, offset=offset, limit=limit, admin=True
    )


@admin_router.post("/{level}/reorder", dependencies=[Depends(_edit)])
async def reorder(session: DbSession, ctx: Editor, level: Level, payload: Reorder) -> Any:
    return await service.reorder(session, level, payload, ctx)


@admin_router.post("/{level}", status_code=201, dependencies=[Depends(_edit)])
async def create(session: DbSession, ctx: Editor, level: Level, payload: OptionWrite) -> Any:
    return await service.write_option(session, level, payload, ctx)


@admin_router.put("/{level}/{option_id}", dependencies=[Depends(_edit)])
async def update(
    session: DbSession, ctx: Editor, level: Level, option_id: UUID, payload: OptionWrite
) -> Any:
    return await service.write_option(session, level, payload, ctx, option_id)


@admin_router.delete("/{level}/{option_id}", dependencies=[Depends(_edit)])
async def delete(
    session: DbSession,
    ctx: Editor,
    level: Level,
    option_id: UUID,
    version: int = Query(ge=1, le=2_147_483_647),
    hard: bool = False,
) -> Any:
    return await service.delete_option(session, level, option_id, version, ctx, hard=hard)
