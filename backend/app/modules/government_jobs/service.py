from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.tenant import TenantContext

from .models import GovernmentJobSource
from .schemas import SourceFields


class DuplicateSourceError(Exception):
    """The same homepage already belongs to a source in the directory."""


async def list_sources(session: AsyncSession, *, public: bool) -> list[GovernmentJobSource]:
    query = select(GovernmentJobSource).order_by(
        GovernmentJobSource.state, GovernmentJobSource.name, GovernmentJobSource.id
    )
    if public:
        query = query.where(GovernmentJobSource.enabled.is_(True))
    return list(await session.scalars(query))


async def save_source(
    session: AsyncSession,
    actor: TenantContext,
    details: SourceFields,
    source_id: UUID | None = None,
) -> GovernmentJobSource | None:
    source = (
        GovernmentJobSource(source_key=str(uuid4()), enabled=True, imports_notices=False)
        if source_id is None
        else await session.get(GovernmentJobSource, source_id, with_for_update=True)
    )
    if source is None:
        return None
    try:
        async with session.begin_nested():
            source.name = details.name
            source.homepage = str(details.homepage)
            source.state = details.state
            source.category = details.category
            session.add(source)
            await session.flush()
    except IntegrityError as exc:
        cause = getattr(exc.orig, "__cause__", None)
        if getattr(cause, "constraint_name", None) != "uq_government_job_source_homepage":
            raise
        raise DuplicateSourceError from exc
    await _audit(session, actor, source, "create" if source_id is None else "update")
    return source


async def set_enabled(
    session: AsyncSession, actor: TenantContext, source_id: UUID, *, enabled: bool
) -> GovernmentJobSource | None:
    source = await session.get(GovernmentJobSource, source_id, with_for_update=True)
    if source is not None and source.enabled != enabled:
        source.enabled = enabled
        await _audit(session, actor, source, "restore" if enabled else "archive")
    return source


async def _audit(
    session: AsyncSession, actor: TenantContext, source: GovernmentJobSource, operation: str
) -> None:
    await audit_event(
        session,
        action=AuditAction.GOVERNMENT_JOB_SOURCE_CHANGED,
        actor_id=actor.user_id,
        actor_role=actor.role,
        target_type="government_job_source",
        target_id=str(source.id),
        metadata={"operation": operation},
    )
