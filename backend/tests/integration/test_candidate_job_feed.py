from typing import Any
from uuid import uuid4

import pytest

from app.core.db import tenant_session
from app.modules.external_jobs.models import ExternalSource
from app.modules.external_jobs.schemas import Compensation, ImportedJob, SourceInput
from app.modules.external_jobs.service import apply_snapshot
from app.settings import get_settings
from tests.integration.test_candidate_marketplace import APPLICATIONS, _candidate, _employer, _job

pytestmark = pytest.mark.integration

FEED = "/api/v1/candidate/job-feed"


@pytest.mark.usefixtures("both_ranking_policies")
async def test_native_and_external_jobs_share_one_feed_and_cursor(
    client: Any, mint_token: Any
) -> None:
    tag = uuid4().hex[:10]
    employer = await _employer(client, mint_token)
    regular = await _job(client, employer, title=f"Unified engineer {tag}")
    candidate = await _candidate(mint_token, scored=False)
    config = SourceInput(company=f"Unified employer {tag}", provider="greenhouse", board=tag)
    async with tenant_session(None) as session:
        source = ExternalSource(key=tag, config=config.model_dump(mode="json"), enabled=True)
        session.add(source)
        await session.flush()
        postings = {
            str(i): ImportedJob(
                external_id=str(i),
                title=f"Unified company engineer {tag} {i}",
                locations=["Pune"],
                work_mode="HYBRID",
                skills=["Python"],
                compensation=Compensation(
                    minimum_minor=2_000_000, maximum_minor=3_000_000, period="monthly"
                ),
                source_url="https://example.com/job",
                apply_url="https://example.com/apply",
            )
            for i in range(3)
        }
        await apply_snapshot(session, source.id, postings)

    assert (await client.get(FEED)).status_code == 401
    params = {"q": tag, "limit": 2}
    seen = []
    for _ in range(4):
        response = await client.get(FEED, headers=candidate["headers"], params=params)
        assert response.status_code == 200, response.text
        page = response.json()
        if not seen and not get_settings().job_ranking_v2:
            assert page["items"][0]["id"] == regular["id"]
            assert page["items"][1]["provider"] == "greenhouse"
        seen.extend(page["items"])
        if not page["next_cursor"]:
            break
        params["cursor"] = page["next_cursor"]
    assert len({row["id"] for row in seen}) == len(seen) == 4
    assert sum("provider" in row for row in seen) == 3

    response = await client.get(
        FEED,
        headers=candidate["headers"],
        params={
            "q": tag,
            "location": "Pune",
            "skill": "python",
            "work_mode": "HYBRID",
            "min_salary_minor": 2_500_000,
        },
    )
    assert response.status_code == 200, response.text
    assert sum("provider" in row for row in response.json()["items"]) == 3

    response = await client.get(
        FEED,
        headers=candidate["headers"],
        params={
            "q": tag,
            "eligible_only": "true",
        },
    )
    assert response.status_code == 200, response.text
    assert all("provider" not in row for row in response.json()["items"])


async def test_exclude_applied_hides_applied_marketplace_jobs_only(
    client: Any, mint_token: Any
) -> None:
    tag = uuid4().hex[:10]
    employer = await _employer(client, mint_token)
    applied_job = await _job(client, employer, title=f"Applied role {tag}")
    open_job = await _job(client, employer, title=f"Unapplied role {tag}")
    candidate = await _candidate(mint_token)
    config = SourceInput(company=f"External employer {tag}", provider="greenhouse", board=tag)
    async with tenant_session(None) as session:
        source = ExternalSource(key=tag, config=config.model_dump(mode="json"), enabled=True)
        session.add(source)
        await session.flush()
        await apply_snapshot(
            session,
            source.id,
            {
                "ext-1": ImportedJob(
                    external_id="ext-1",
                    title=f"External role {tag}",
                    locations=["Pune"],
                    source_url="https://example.com/job",
                    apply_url="https://example.com/apply",
                )
            },
        )

    apply_resp = await client.post(
        APPLICATIONS, headers=candidate["headers"], json={"job_id": applied_job["id"]}
    )
    assert apply_resp.status_code == 201, apply_resp.text

    default_resp = await client.get(FEED, headers=candidate["headers"], params={"q": tag})
    assert default_resp.status_code == 200, default_resp.text
    default_ids = {row["id"] for row in default_resp.json()["items"]}
    assert applied_job["id"] in default_ids
    assert open_job["id"] in default_ids

    filtered_resp = await client.get(
        FEED,
        headers=candidate["headers"],
        params={"q": tag, "exclude_applied": "true"},
    )
    assert filtered_resp.status_code == 200, filtered_resp.text
    filtered_items = filtered_resp.json()["items"]
    filtered_ids = {row["id"] for row in filtered_items}
    assert applied_job["id"] not in filtered_ids
    assert open_job["id"] in filtered_ids
    assert sum("provider" in row for row in filtered_items) == 1


async def test_ranking_receipts(client: Any, mint_token: Any, monkeypatch: Any) -> None:
    from sqlalchemy import text

    from app.core.db import get_admin_session_factory
    from app.modules.jobs.semantic import _PUBLIC, maintain

    monkeypatch.setattr(get_settings(), "job_ranking_v2", True)
    monkeypatch.setattr(get_settings(), "job_ranking_events", True)
    tag = uuid4().hex[:10]
    employer = await _employer(client, mint_token)
    regular = await _job(client, employer, title=f"Engineer {tag}")
    owner = await _candidate(mint_token, scored=False)
    candidate = owner["headers"]
    other = (await _candidate(mint_token, scored=False))["headers"]
    params = {"q": tag, "verified_only": "true"}
    events = "/api/v1/candidate/jobs/ranking-events"

    async def count() -> int:
        return int(
            (await client.get(FEED + "/count", headers=candidate, params=params)).json()["count"]
        )

    response = await client.get(FEED, headers=candidate, params=params)
    assert response.status_code == 200, response.text
    (item,) = response.json()["items"]
    assert item["id"] == regular["id"]
    token = item["exposure_id"]

    async def event(action: str, headers: Any = candidate) -> None:
        result = await client.post(
            events, headers=headers, json={"event": action, "exposure_ids": [token]}
        )
        assert result.status_code == 204, result.text

    await event("dismiss", other)
    assert await count() == 1
    await event("seen")
    await event("open")
    from scripts.ranking_data import DATA

    from app.core.db import set_transaction_user

    async with tenant_session(None) as session:
        await set_transaction_user(session, owner["id"])
        assert not (await session.execute(text(DATA))).all()
        await session.execute(
            text("""UPDATE job_exposures SET created_at=now()-interval '9 days',
            seen_at=now()-interval '9 days',opened_at=now()-interval '8 days' WHERE id=:id"""),
            {"id": token},
        )
        (sample,) = (await session.execute(text(DATA))).mappings().all()
        assert sample["label"] == 1
        assert {"candidate_id", "company_key", "listing_id", "batch_id"}.isdisjoint(sample)
    await event("dismiss")
    assert await count() == 0
    async with get_admin_session_factory()() as session:
        assert (
            await session.scalar(
                text(
                    "select count(*) from job_exposures where id=:id "
                    "and opened_at is not null and seen_at is not null"
                ),
                {"id": token},
            )
            == 1
        )

        await session.execute(text(_PUBLIC))
        await session.execute(text(DATA))
        await maintain(session)
    await event("reset")
    assert await count() == 1
    result = await client.get(
        "/api/v1/candidate/jobs/" + item["id"] + "/similar", headers=candidate
    )
    assert result.status_code == 200, result.text
    assert not any(row["id"] == item["id"] for row in result.json()["items"])
