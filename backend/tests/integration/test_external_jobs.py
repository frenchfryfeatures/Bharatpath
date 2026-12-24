from datetime import timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.cache import get_redis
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

    async def sample(_: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
        return [first, held]

    async def failure(_: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
        raise IngestError("Incomplete snapshot")

    async def empty(_: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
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

    # Once per address, listing and day (2026-12-24). A second tap from the same
    # phone adds nothing, and is answered like the first.
    here, elsewhere = ({"X-Forwarded-For": f"203.0.113.{n}"} for n in (7, 8))
    for sender in (here, here, elsewhere):
        assert (await client.post(path + "/apply-click", headers=sender)).status_code == 204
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


async def test_a_click_is_counted_once_a_day_and_even_when_redis_is_away(
    client: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    company = f"Clicks {uuid4()}"
    async with tenant_session(None) as session:
        config = SourceInput(company=company, provider="greenhouse", board="clicks")
        source = ExternalSource(key=company, config=config.model_dump(mode="json"), enabled=True)
        session.add(source)
        await session.flush()
        source_id = source.id
    url = "https://example.com/apply"

    async def sample(_: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
        return [
            ImportedJob(
                external_id="1",
                title="Engineer",
                locations=["Pune"],
                source_url=url,
                apply_url=url,
                description="Build things.",
            )
        ]

    monkeypatch.setattr(service, "fetch_jobs", sample)
    await service.sync_source(source_id)
    [item] = (await client.get(PATH, params={"q": company})).json()["items"]
    today = service.click_day()

    async def click() -> list[int]:
        """One more tap from one phone, then the count of each day so far."""
        sent = await client.post(
            f"{PATH}/{item['id']}/apply-click", headers={"X-Forwarded-For": "203.0.113.9"}
        )
        assert sent.status_code == 204
        async with tenant_session(None) as session:
            counts = await session.scalars(
                select(ExternalJobClick.clicks)
                .where(ExternalJobClick.job_id == UUID(item["id"]))
                .order_by(ExternalJobClick.day)
            )
            return list(counts)

    assert await click() == [1]
    assert await click() == [1]
    monkeypatch.setattr(service, "click_day", lambda: today + timedelta(days=1))
    assert await click() == [1, 1]
    assert await click() == [1, 1]
    kept = [key async for key in get_redis().scan_iter("external-click:*")]
    assert kept and not any("203.0.113" in key or item["id"] in key for key in kept)

    def away() -> Any:
        raise ConnectionError("redis is unreachable")

    monkeypatch.setattr(service, "get_redis", away)
    assert await click() == [1, 2], "counted as before rather than lost"


async def test_admin_import_moderation_pause_and_description_controls(
    client: Any,
    monkeypatch: pytest.MonkeyPatch,
    mint_token: Any,
) -> None:
    staff = await _staff(mint_token)
    headers = staff["headers"]
    tag = uuid4().hex[:8]
    gh_board = f"gh-{tag}"
    wd_board = f"WD_{tag}"
    wd_host = f"acme-{tag}.wd3.myworkdayjobs.com"

    # Invalid URL rejected with 422
    bad_import = await client.post(
        "/api/v1/admin/external-jobs/sources/import",
        headers=headers,
        json={"sites": [{"company": "Bad", "url": "https://linkedin.com/jobs"}]},
    )
    assert bad_import.status_code == 422

    # Valid bulk import of Greenhouse + Workday with enable_greenhouse=True
    import_resp = await client.post(
        "/api/v1/admin/external-jobs/sources/import",
        headers=headers,
        json={
            "enable_greenhouse": True,
            "sites": [
                {"company": f"GH Co {tag}", "url": f"https://job-boards.greenhouse.io/{gh_board}"},
                {"company": f"WD Co {tag}", "url": f"https://{wd_host}/en-US/{wd_board}"},
            ],
        },
    )
    assert import_resp.status_code == 200, import_resp.text
    assert import_resp.json() == {"created": 2, "existing": 0, "enabled": 1, "blocked": 0}

    # Re-importing same boards counts them as existing
    reimport_resp = await client.post(
        "/api/v1/admin/external-jobs/sources/import",
        headers=headers,
        json={
            "enable_greenhouse": True,
            "sites": [
                {"company": f"GH Co {tag}", "url": f"https://job-boards.greenhouse.io/{gh_board}"},
            ],
        },
    )
    assert reimport_resp.status_code == 200
    assert reimport_resp.json() == {"created": 0, "existing": 1, "enabled": 0, "blocked": 0}

    sources = (await client.get("/api/v1/admin/external-jobs/sources", headers=headers)).json()
    gh_source = next(s for s in sources if s["board"] == gh_board)
    wd_source = next(s for s in sources if s["board"] == wd_board)
    assert gh_source["enabled"] is True
    # Full descriptions are published unless staff switch a company off (2026-12-15).
    assert gh_source["publish_description"] is True
    assert wd_source["publish_description"] is True
    assert wd_source["enabled"] is False

    # Syncing a paused board returns 409
    assert (
        await client.post(
            f"/api/v1/admin/external-jobs/sources/{wd_source['id']}/sync", headers=headers
        )
    ).status_code == 409

    # Preview returns sample items without saving
    url = "https://job-boards.greenhouse.io/sample/jobs/1"
    flagged = ImportedJob(
        external_id="flagged-1",
        title=f"Restricted Engineer {tag}",
        locations=["Bengaluru"],
        source_url=url,
        apply_url=url,
        description="Full role details here.",
        review_reason="Possible age or gender restriction",
    )

    async def fake_preview(
        config: SourceInput, *, preview: bool = False, ctx: object = None
    ) -> list[ImportedJob]:
        assert preview is True
        return [flagged]

    from app.modules.external_jobs import router as ext_router

    monkeypatch.setattr(ext_router, "fetch_jobs", fake_preview)
    preview_resp = await client.post(
        "/api/v1/admin/external-jobs/preview",
        headers=headers,
        json={"company": f"GH Co {tag}", "provider": "greenhouse", "board": gh_board},
    )
    assert preview_resp.status_code == 200, preview_resp.text
    assert len(preview_resp.json()) == 1

    # Sync flagged job -> held in moderation queue, hidden from public
    async def fake_sync(_: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
        return [flagged]

    monkeypatch.setattr(service, "fetch_jobs", fake_sync)
    await service.sync_source(UUID(gh_source["id"]))

    assert (await client.get(PATH, params={"q": tag})).json()["items"] == []

    queue = (await client.get("/api/v1/admin/external-jobs/moderation", headers=headers)).json()
    mod_item = next(item for item in queue if item["title"] == f"Restricted Engineer {tag}")

    # Approve moderation -> visible on public list, with the full description
    approve_resp = await client.patch(
        f"/api/v1/admin/external-jobs/moderation/{mod_item['id']}",
        headers=headers,
        json={"approved": True},
    )
    assert approve_resp.status_code == 204

    detail = await client.get(f"{PATH}/{mod_item['id']}")
    assert detail.status_code == 200
    assert detail.json()["description"] == "Full role details here."

    # Staff can switch one company's text off, and back on
    hide_desc = await client.patch(
        f"/api/v1/admin/external-jobs/sources/{gh_source['id']}",
        headers=headers,
        json={"publish_description": False},
    )
    assert hide_desc.status_code == 200
    assert hide_desc.json()["publish_description"] is False
    assert (await client.get(f"{PATH}/{mod_item['id']}")).json()["description"] == ""

    enable_desc = await client.patch(
        f"/api/v1/admin/external-jobs/sources/{gh_source['id']}",
        headers=headers,
        json={"publish_description": True},
    )
    assert enable_desc.status_code == 200
    assert (await client.get(f"{PATH}/{mod_item['id']}")).json()[
        "description"
    ] == "Full role details here."

    # Pausing source immediately hides its active listings
    pause_resp = await client.patch(
        f"/api/v1/admin/external-jobs/sources/{gh_source['id']}",
        headers=headers,
        json={"enabled": False},
    )
    assert pause_resp.status_code == 200
    assert (await client.get(f"{PATH}/{mod_item['id']}")).status_code == 404
