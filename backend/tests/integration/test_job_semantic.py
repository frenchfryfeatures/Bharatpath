"""Run with or without pgvector. No provider requests."""

import json
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy import text

from app.core.db import get_admin_session_factory
from app.modules.jobs import semantic
from app.settings import get_settings

pytestmark = pytest.mark.integration


async def test_index_refresh_and_retrieval(monkeypatch: Any) -> None:
    monkeypatch.setattr(get_settings(), "job_semantic_search", True)
    monkeypatch.setattr(get_settings(), "openai_api_key", SecretStr("offline"))

    async def fake(values: list[str]) -> list[str]:
        return [json.dumps([1.0] + [0.0] * 767) for _ in values]

    monkeypatch.setattr(semantic, "embed", fake)
    async with get_admin_session_factory()() as session:
        await session.execute(text(semantic._PUBLIC))
        if not await session.scalar(text("SELECT to_regtype('vector') IS NOT NULL")):
            assert await semantic.maintain(session) == {"semantic": "extension_missing"}
            return
        monkeypatch.setattr(
            semantic,
            "_PUBLIC",
            """SELECT
            'a93231c4-e151-46df-aafb-835110101c02'::uuid AS id,
            'Analyst' AS title, 'SQL' AS skills, 'Build reports' AS description""",
        )
        assert await semantic.maintain(session) == {"indexed": 1}
        assert await semantic.maintain(session) == {"indexed": 0}
        identifier = await session.scalar(text("SELECT listing_id FROM job_vectors"))
        hits = await semantic.nearest(session, None, "", identifier)
        assert hits[identifier] == 100
        monkeypatch.setattr(semantic, "_PUBLIC", semantic._PUBLIC + " WHERE false")
        await semantic.maintain(session)
        assert await session.scalar(text("select count(*) from job_vectors")) == 0
        await session.rollback()
