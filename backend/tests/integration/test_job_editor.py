"""Posting workflow, candidate projection and tenant-specific metrics."""

from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import (
    API,
    BOARD,
    JOB,
    _apply,
    _candidate,
    _employer,
    _job,
)

pytestmark = pytest.mark.integration
JOBS = f"{API}/employer/jobs"


async def test_unfinished_job_must_be_completed(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    h = employer["headers"]
    res = await client.post(
        JOBS,
        headers=h,
        json={
            "title": "T",
            "partial": True,
            "missing_pay": ["min", "max"],
            "salary_min_minor": 0,
            "salary_max_minor": 0,
        },
    )
    assert res.status_code == 201, res.text
    assert res.json()["incomplete"]
    path = JOBS + "/" + res.json()["id"]
    assert (await client.post(path + "/publish", headers=h)).status_code == 422
    assert (await client.patch(path, headers=h, json={"title": "Accountant"})).status_code == 422
    r = await client.patch(
        path, headers=h, json={**JOB, "details": {"posting": {"candidate_fee": False}}}
    )
    assert r.status_code == 200, r.text
    assert not r.json()["incomplete"]
    assert (await client.post(path + "/publish", headers=h)).status_code == 200
    assert (await client.post(path + "/pause", headers=h)).status_code == 200
    assert (await client.patch(path, headers=h, json={"title": "Accountant"})).status_code == 422


async def test_fee_job_referred_once_and_publication_refused(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    h = employer["headers"]
    job = await _job(client, employer, publish=False, details={"posting": {"candidate_fee": True}})
    path = JOBS + "/" + job["id"]
    assert (await client.patch(path, headers=h, json={"title": "Another job"})).status_code == 200
    assert (await client.post(path + "/publish", headers=h)).status_code == 422
    assert (await client.patch(path, headers=h, json={"details": {}})).status_code == 422
    async with sessions(_seed_url())() as s:
        n = await s.scalar(
            text("SELECT count(*) FROM support_messages WHERE body LIKE :ref"),
            {"ref": "%" + job["id"] + "%"},
        )
        assert n == 1


async def test_candidate_and_employer_projections(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    candidate = await _candidate(mint_token)
    posting = {
        "candidate_fee": False,
        "address": "Private building",
        "latitude": 28.3,
        "longitude": 77.1,
        "territory": "Gurugram",
        "interviews": ["Walk-in", "Video"],
        "walk_dates": ["2001-01-01", "2099-01-01"],
        "walk_start": "10:00",
        "walk_end": "16:00",
        "venue": "Public hall",
    }
    job = await _job(
        client,
        employer,
        work_mode="FIELD",
        details={"posting": posting, "basics": {"job_type": "BOTH"}},
    )
    r = await client.get(BOARD + "/" + job["id"], headers=candidate["headers"])
    assert r.status_code == 200, r.text
    assert "Private building" not in r.text
    assert r.json()["details"]["posting"]["latitude"] is None
    assert r.json()["walk_in_date"] == "2099-01-01"
    assert "2001-01-01" not in r.text
    assert "history" not in r.json()
    assert (await _apply(client, candidate, job)).status_code == 201
    r = await client.get(JOBS + "/" + job["id"], headers=employer["headers"])
    assert r.json()["insights"]["total"] == 1
    assert r.json()["history"][0]["fields"] == ["Published"]
    other = await _employer(client, mint_token)
    assert (await client.get(JOBS + "/" + job["id"], headers=other["headers"])).status_code == 404
    r = await client.get(
        JOBS + "/threshold-preview?min_score=750&skill=Accounting&months=12",
        headers=employer["headers"],
    )
    assert r.status_code == 200, r.text


async def test_walk_in_expires_without_disclosing_the_office(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(
        client,
        employer,
        publish=False,
        details={
            "posting": {
                "candidate_fee": False,
                "interviews": ["Walk-in"],
                "walk_dates": ["2000-01-01"],
                "walk_start": "10:00",
                "walk_end": "16:00",
                "venue": "Test",
            }
        },
    )
    assert (
        await client.post(JOBS + "/" + job["id"] + "/publish", headers=employer["headers"])
    ).status_code == 422
