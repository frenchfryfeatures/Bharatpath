from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import BigInteger, cast, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from .models import ExternalJob, ExternalSource


async def claim_sync(session: AsyncSession, source_id: UUID) -> bool:
    return bool(
        await session.scalar(
            text("SELECT pg_try_advisory_xact_lock(hashtext(:scope))"),
            {"scope": f"external-jobs:{source_id}"},
        )
    )


async def public_rows(
    session: AsyncSession,
    limit: int,
    cursor: UUID | None = None,
    q: str = "",
    location: str = "",
    job_id: UUID | None = None,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> Sequence[tuple[ExternalJob, ExternalSource]]:
    statement = (
        select(ExternalJob, ExternalSource)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(
            ExternalSource.enabled,
            ExternalJob.active,
            or_(ExternalJob.moderation.is_(None), ExternalJob.moderation != "hidden"),
            or_(ExternalJob.review_reason.is_(None), ExternalJob.moderation == "approved"),
            or_(
                ExternalJob.valid_through.is_(None),
                ExternalJob.valid_through >= func.now(),
            ),
        )
        .order_by(ExternalJob.id)
        .limit(limit)
    )
    if cursor:
        statement = statement.where(ExternalJob.id > cursor)
    if job_id:
        statement = statement.where(ExternalJob.id == job_id)
    if q:
        statement = statement.where(
            or_(
                ExternalJob.title.icontains(q, autoescape=True),
                ExternalSource.config["company"].astext.icontains(q, autoescape=True),
                ExternalJob.location_search.icontains(q, autoescape=True),
                ExternalJob.payload["skills"].astext.icontains(q, autoescape=True),
            )
        )
    if location and location.casefold() != "india":
        statement = statement.where(
            ExternalJob.location_search.icontains(location, autoescape=True)
        )
    if work_mode:
        statement = statement.where(
            func.upper(ExternalJob.payload["work_mode"].astext) == work_mode
        )
    if skill:
        skills = func.jsonb_array_elements_text(ExternalJob.payload["skills"]).column_valued(
            "job_skill", joins_implicitly=True
        )
        statement = statement.where(select(1).where(func.lower(skills) == skill.lower()).exists())
    if min_salary_minor:
        pay = ExternalJob.payload["compensation"]
        statement = statement.where(
            pay["period"].astext == "monthly",
            cast(pay["maximum_minor"].astext, BigInteger) >= min_salary_minor,
        )
    return (await session.execute(statement)).tuples().all()
