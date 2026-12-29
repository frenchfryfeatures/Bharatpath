"""Candidate-owned organisation blocks. Job IDs are the public handles, never tenant IDs."""

import uuid

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.core.tenant import TenantContext
from app.modules.applications.models import EmployerShortlist
from app.modules.employer import service as employer_service
from app.modules.jobs import repository as jobs_repository
from app.modules.jobs import service as jobs_service


class ContactUnavailable(ConflictError):
    code = "employer_contact_unavailable"
    title = "This contact is unavailable"


async def blocked(session: AsyncSession, candidate: uuid.UUID, tenant: uuid.UUID) -> bool:
    return bool(
        await session.scalar(
            text("SELECT employer_contact_blocked(:candidate, :tenant)"),
            {"candidate": candidate, "tenant": tenant},
        )
    )


async def require_contact(session: AsyncSession, candidate: uuid.UUID, tenant: uuid.UUID) -> None:
    if await blocked(session, candidate, tenant):
        raise ContactUnavailable()


async def _organisation(
    session: AsyncSession, candidate: uuid.UUID, job_id: uuid.UUID
) -> uuid.UUID:
    # Bind the candidate first. Jobs and invitations are scoped by their read policies.
    jobs = await jobs_repository.jobs_by_id(session, job_ids=[job_id])
    if jobs:
        return jobs[0].tenant_id
    tenant = await session.scalar(
        select(EmployerShortlist.tenant_id).where(
            EmployerShortlist.candidate_id == candidate,
            EmployerShortlist.job_id == job_id,
            EmployerShortlist.status != "SAVED",
        )
    )
    if tenant is None:
        raise jobs_service.JobNotFoundError()
    return tenant


async def list_blocks(
    session: AsyncSession, ctx: TenantContext, job_id: uuid.UUID | None
) -> list[dict[str, str]]:
    candidate = await jobs_service.bind_candidate(session, ctx)
    tenant = await _organisation(session, candidate, job_id) if job_id else None
    rows = (
        await session.execute(
            text("""
        SELECT origin_job_id,tenant_id FROM candidate_employer_blocks
        WHERE candidate_id=:candidate AND (CAST(:tenant AS uuid) IS NULL OR tenant_id=:tenant)
        ORDER BY created_at DESC
    """),
            {"candidate": candidate, "tenant": tenant},
        )
    ).all()
    if not rows:
        return []
    names = await employer_service.public_names(session, tenant_ids=[r.tenant_id for r in rows])
    return [
        {"job_id": str(r.origin_job_id), "name": names.get(r.tenant_id) or "Employer"} for r in rows
    ]


async def block(session: AsyncSession, ctx: TenantContext, job_id: uuid.UUID) -> None:
    candidate = await jobs_service.bind_candidate(session, ctx)
    tenant = await _organisation(session, candidate, job_id)
    await session.execute(
        text("""
        INSERT INTO candidate_employer_blocks(candidate_id,tenant_id,origin_job_id)
        VALUES (:candidate,:tenant,:job) ON CONFLICT DO NOTHING
    """),
        {"candidate": candidate, "tenant": tenant, "job": job_id},
    )


async def unblock(session: AsyncSession, ctx: TenantContext, job_id: uuid.UUID) -> None:
    candidate = await jobs_service.bind_candidate(session, ctx)
    await session.execute(
        text("""
        DELETE FROM candidate_employer_blocks WHERE candidate_id=:candidate AND origin_job_id=:job
    """),
        {"candidate": candidate, "job": job_id},
    )
