"""Idempotent deployment preflight. Run as the migrator after Alembic."""

import asyncio

from sqlalchemy import text

from app.core.db import get_admin_session_factory, get_engine
from app.settings import get_settings


async def prepare() -> None:
    config = get_settings()
    async with get_admin_session_factory()() as session:
        for table in (
            "job_exposures",
            "job_vectors",
            "applications",
            "application_events",
            "saved_jobs",
            "jobs",
            "external_jobs",
            "external_job_sources",
        ):
            if not await session.scalar(
                text("SELECT has_table_privilege(:name,'SELECT')"), {"name": table}
            ):
                raise RuntimeError(f"Ranking worker cannot read {table}")
    if not config.job_semantic_search:
        print("Ranking tables ready. Semantic search disabled.")
        return
    if not config.openai_api_key:
        raise RuntimeError("JOB_SEMANTIC_SEARCH requires OPENAI_API_KEY")
    async with get_engine().begin() as connection:
        if not await connection.scalar(text("SELECT to_regtype('vector') IS NOT NULL")):
            await connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await connection.execute(text("SELECT '[1,0]'::vector <=> '[0,1]'::vector"))
    print("Ranking tables and pgvector ready.")


if __name__ == "__main__":
    asyncio.run(prepare())
