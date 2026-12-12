from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.db import tenant_session
from app.modules.external_jobs import service
from app.modules.external_jobs.adapters import IngestError
from app.modules.external_jobs.models import ExternalJobClick, ExternalSource
from app.modules.external_jobs.schemas import ImportedJob, SourceInput
from tests.integration.test_admin_console import _staff

pytestmark = pytest.mark.integration
PATH = "/api/v1/public/external-jobs"


async def test_job_lifecycle_and_failed_sync_leaves_last_snapshot(
    client: Any,
    monkeypatch: pytest.MonkeyPatch,
    mint_token: Any,
) -> None:
    company = f"Integration {uuid4()}"
    config = SourceInput(
        company=company, provider="greenhouse", board="sample", publish_description=True
    )
    async with tenant_session(None) as session:
        source = ExternalSource(key=company, config=config.model_dump(mode="json"), enabled=True)
        session.add(source)
        await session.flush()
        source_id = source.id

    url = "https://example.com/apply"
    first = ImportedJob(
        external_id="1",
        title="Engineer",
        locations=["Pune"],
        source_url=url,
        apply_url=url,
        description="See https://example.com/team",
    )
    held = first.model_copy(
        update={
            "external_id": "2",
            "title": "Held job",
            "review_reason": "Review required",
        }
    )

    async def sample(_: SourceInput) -> list[ImportedJob]:
        return [first, held]

    async def failure(_: SourceInput) -> list[ImportedJob]:
        raise IngestError("Incomplete snapshot")

    async def empty(_: SourceInput) -> list[ImportedJob]:
        return []

    monkeypatch.setattr(service, "fetch_jobs", sample)
    await service.sync_source(source_id)
    await service.sync_source(source_id)
    response = await client.get(PATH, params={"q": company, "location": "Pune"})
    assert response.status_code == 200, response.text
    [item] = response.json()["items"]
    assert item["title"] == "Engineer"
    assert "description" not in item and "apply_url" not in item
    path = f"{PATH}/{item['id']}"

    monkeypatch.setattr(service, "fetch_jobs", failure)
    await service.sync_source(source_id)
    response = await client.get(path)
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["apply_url"] == url and "https://example.com/team" in detail["description"]
    assert (await client.get("/api/v1/admin/external-jobs/sources")).status_code == 401

    for _ in range(2):
        assert (await client.post(path + "/apply-click")).status_code == 204
    async with tenant_session(None) as session:
        [count] = await session.scalars(
            select(ExternalJobClick.clicks).where(ExternalJobClick.job_id == UUID(item["id"]))
        )
    assert count == 2

    analytics = "/api/v1/admin/external-jobs/analytics"
    assert (await client.get(analytics)).status_code == 401
    staff = await _staff(mint_token)
    params = {"days": 7, "surface": "student_web"}
    before = await client.get(analytics, params=params, headers=staff["headers"])
    assert before.status_code == 200, before.text
    assert (await client.post(path + "/apply-click", params={"surface": "bad"})).status_code == 422
    assert (
        await client.post(path + "/apply-click", params={"surface": "student_web"})
    ).status_code == 204
    after = await client.get(analytics, params=params, headers=staff["headers"])
    assert after.status_code == 200, after.text
    report = after.json()
    assert report["total_clicks"] == before.json()["total_clicks"] + 1
    assert len(report["daily"]) == 7
    assert report["daily"][-1]["clicks"] == before.json()["daily"][-1]["clicks"] + 1
    assert any(row["id"] == item["id"] and row["clicks"] == 1 for row in report["top_listings"])

    monkeypatch.setattr(service, "fetch_jobs", empty)
    await service.sync_source(source_id)
    assert (await client.get(path)).status_code == 404
    assert (await client.post(path + "/apply-click")).status_code == 404
    async with tenant_session(None) as session:
        latest, failed, *_ = await service.run_history(session, source_id)
    assert latest.closed == 2
    assert failed.error == "Incomplete snapshot"
