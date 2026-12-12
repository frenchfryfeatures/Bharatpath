from typing import Any
from uuid import uuid4

import pytest

from app.core.db import tenant_session
from app.modules.external_jobs.models import ExternalSource
from app.modules.external_jobs.schemas import Compensation, ImportedJob, SourceInput
from app.modules.external_jobs.service import apply_snapshot
from tests.integration.test_candidate_marketplace import _candidate, _employer, _job

pytestmark = pytest.mark.integration

FEED = "/api/v1/candidate/job-feed"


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
        if not seen:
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
