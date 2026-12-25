"""Optional semantic retrieval. Store only listing vectors. Feature flags never enable training."""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import re
import uuid
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import get_redis
from app.core.logging import get_logger
from app.settings import get_settings

from .domain import MatchTerms

logger = get_logger(__name__)
MODEL = "text-embedding-3-small"
DIM = 768


def clean(value: str) -> str:
    # Never submit a resume, identity fields, full chat conversation or contact links.
    # The name before the @ is bounded, or a long text with no space takes seconds.
    return re.sub(
        r"https?://\S+|\S{1,64}@\S+|\+?\d[\d ().-]{7,}\d", " ", value, flags=re.I
    ).strip()[:3000]


async def embed(values: list[str], seconds: float = 15) -> list[str]:
    settings = get_settings()
    if not settings.openai_api_key:
        return []
    async with httpx.AsyncClient(timeout=seconds) as client:
        result = await client.post(
            settings.openai_base_url.rstrip("/") + "/embeddings",
            headers={"Authorization": "Bearer " + settings.openai_api_key.get_secret_value()},
            json={"model": MODEL, "dimensions": DIM, "input": values},
        )
        result.raise_for_status()
        payload = sorted(result.json()["data"], key=lambda d: d["index"])
        if [item["index"] for item in payload] != list(range(len(values))):
            raise ValueError("bad embedding response")
        vectors = []
        for item in payload:
            vector = item["embedding"]
            if len(vector) != DIM or not all(
                isinstance(x, (float, int)) and math.isfinite(x) for x in vector
            ):
                raise ValueError("bad embedding dimensions")
            vectors.append(json.dumps(vector, separators=(",", ":")))
        return vectors


async def nearest(
    session: AsyncSession,
    profile: MatchTerms | None,
    query: str,
    reference: uuid.UUID | None = None,
) -> dict[uuid.UUID, float]:
    settings = get_settings()
    if not settings.job_semantic_search or not settings.openai_api_key:
        return {}
    try:
        async with session.begin_nested():
            if not await session.scalar(
                text(
                    "SELECT to_regtype('vector') IS NOT NULL AND EXISTS (SELECT 1 FROM job_vectors)"
                )
            ):
                return {}
            vector = (
                await session.scalar(
                    text("SELECT embedding FROM job_vectors WHERE listing_id=:id"),
                    {"id": reference},
                )
                if reference
                else None
            )
            if reference and not vector:
                return {}
            if not vector:
                value = clean(
                    query
                    or (", ".join(sorted(profile.skills | profile.title_words)) if profile else "")
                )
                if not value:
                    return {}
                key = (
                    "job:embedding:"
                    + hashlib.sha256((MODEL + str(DIM) + value).encode()).hexdigest()
                )
                cache = get_redis()
                vector = await cache.get(key)
                if not vector:
                    lock = await cache.set(key + ":lock", "1", nx=True, ex=4)
                    if lock:
                        vector = (await embed([value], 1.8))[0]
                        await cache.set(key, vector, ex=86400)
                    else:
                        # Feed and count are often requested simultaneously.
                        for _ in range(20):
                            await asyncio.sleep(0.1)
                            vector = await cache.get(key)
                            if vector:
                                break
                        if not vector:
                            return {}
            rows = await session.execute(
                text("""
            SELECT listing_id, 1 - (embedding::vector <=> CAST(:v AS vector)) AS similarity
            FROM job_vectors ORDER BY embedding::vector <=> CAST(:v AS vector) LIMIT 300"""),
                {"v": vector},
            )
            return {
                r.listing_id: min(100, max(0, (r.similarity - 0.25) * 160))
                for r in rows
                if r.similarity > 0.25
            }
    except Exception as exc:
        logger.warning("job_semantics_unavailable", error=type(exc).__name__)
        return {}


# Background read uses only public job fields. User-facing reads always recheck
# publication, visibility, employer status and filters before returning IDs.
_PUBLIC = """
    SELECT id,title,skills::text AS skills,description FROM jobs
    WHERE status='PUBLISHED' AND coalesce(details->'settings'->>'visibility','PUBLIC')='PUBLIC'
    AND job_accepts_applications(id)
    AND coalesce(nullif(details->'application'->>'deadline',''),'9999-12-31')
        >= to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD')
    UNION ALL
    SELECT e.id,e.title,coalesce(e.payload->>'skills',''),coalesce(e.payload->>'description','')
    FROM external_jobs e JOIN external_job_sources s ON s.id=e.source_id
    WHERE s.enabled AND NOT s.blocked AND e.active AND e.deleted_at IS NULL
    AND (e.valid_through IS NULL OR e.valid_through>=now())
    AND (e.moderation IS NULL OR e.moderation<>'hidden')
    AND (e.review_reason IS NULL OR e.moderation='approved')
"""


async def maintain(session: AsyncSession) -> dict[str, Any]:
    if not await session.scalar(
        text("SELECT pg_try_advisory_xact_lock(hashtextextended('jobs:index',0))")
    ):
        return {"busy": True}
    await session.execute(
        text(
            "DELETE FROM job_exposures WHERE created_at < now()-interval '90 days' "
            "AND feedback IS DISTINCT FROM 'reset'"
        )
    )
    settings = get_settings()
    if not settings.job_semantic_search or not settings.openai_api_key:
        return {"semantic": "disabled"}
    if not await session.scalar(text("SELECT to_regtype('vector') IS NOT NULL")):
        logger.warning("job_pgvector_unavailable")
        return {"semantic": "extension_missing"}
    await session.execute(
        text(
            "WITH listings AS ("  # noqa: S608 - constant SQL
            + _PUBLIC
            + ") DELETE FROM job_vectors v WHERE NOT EXISTS "
            "(SELECT 1 FROM listings l WHERE l.id=v.listing_id)"
        )
    )
    rows = (
        await session.execute(
            text(
                """WITH listings AS ("""  # noqa: S608 - constant SQL
                + _PUBLIC
                + """), docs AS (
        SELECT id,left(concat_ws(' ',title,skills,description),3000) AS body FROM listings
    ) SELECT id,body,md5(:version || body) AS hash FROM docs LEFT JOIN job_vectors ON listing_id=id
    WHERE digest IS DISTINCT FROM md5(:version || body) ORDER BY id LIMIT 32"""
            ),
            {"version": MODEL + str(DIM)},
        )
    ).all()
    if rows:
        vectors = await embed([clean(r.body) or "job" for r in rows])
        await session.execute(
            text("""INSERT INTO job_vectors (listing_id,digest,embedding)
        VALUES (:id,:hash,:vector) ON CONFLICT(listing_id) DO UPDATE SET
        digest=excluded.digest,embedding=excluded.embedding,indexed_at=now()"""),
            [{"id": r.id, "hash": r.hash, "vector": v} for r, v in zip(rows, vectors, strict=True)],
        )
    return {"indexed": len(rows)}
