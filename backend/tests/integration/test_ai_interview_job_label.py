"""The "AI Interview" label a job carries once a package was bought for it."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import pytest

from tests.conftest import config_row
from tests.integration.ai_interview_helpers import API, bought_job, buy, on_sale
from tests.integration.test_candidate_marketplace import _candidate, _employer, _job

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
async def _on_sale() -> AsyncIterator[None]:
    async with on_sale():
        yield


async def _get(client: Any, path: str, who: dict[str, Any] | None = None) -> dict[str, Any]:
    response = await client.get(f"{API}{path}", headers=(who or {}).get("headers"))
    assert response.status_code == 200, response.text
    return dict(response.json())


@pytest.mark.parametrize("kind", ["AUDIO", "VIDEO"])
async def test_a_job_with_a_package_says_so_wherever_it_is_shown(
    client: Any, mint_token: Any, kind: str
) -> None:
    employer, job = await bought_job(client, mint_token, kind=kind)
    student = await _candidate(mint_token)
    job_id = job["id"]
    assert (await _get(client, f"/candidate/jobs/{job_id}", student))["ai_interview"] == kind
    assert (await _get(client, f"/employer/jobs/{job_id}", employer))["ai_interview"] == kind
    listed = (await _get(client, "/employer/jobs", employer))["items"]
    assert [j["ai_interview"] for j in listed if j["id"] == job_id] == [kind]

    saved = await client.put(f"{API}/candidate/jobs/{job_id}/saved", headers=student["headers"])
    assert saved.status_code == 200, saved.text
    (kept,) = (await _get(client, "/candidate/saved-jobs", student))["items"]
    assert kept["ai_interview"] == kind

    shown = (await _get(client, "/public/jobs?limit=50"))["items"]
    assert [j["ai_interview"] for j in shown if j["id"] == job_id] == [kind]


@pytest.mark.parametrize("first", ["AUDIO", "VIDEO"])
async def test_a_job_with_both_kinds_is_labelled_video(
    client: Any, mint_token: Any, first: str
) -> None:
    """Whichever was bought first: a student may be asked to go on camera, and
    may always answer with their voice instead."""
    employer, job = await bought_job(client, mint_token, kind=first)
    await buy(client, employer, job, "VIDEO" if first == "AUDIO" else "AUDIO")
    student = await _candidate(mint_token)
    seen = await _get(client, f"/candidate/jobs/{job['id']}", student)
    assert seen["ai_interview"] == "VIDEO"


async def test_the_board_labels_the_right_job(client: Any, mint_token: Any) -> None:
    _, with_one = await bought_job(client, mint_token)
    without = await _job(client, await _employer(client, mint_token))
    student = await _candidate(mint_token)
    seen: dict[str, Any] = {}
    cursor = ""
    while len(seen) < 2:
        page = await _get(client, f"/candidate/jobs?limit=50{cursor}", student)
        seen |= {
            j["id"]: j["ai_interview"]
            for j in page["items"]
            if j["id"] in (with_one["id"], without["id"])
        }
        if not page["next_cursor"]:
            break
        cursor = f"&cursor={page['next_cursor']}"
    assert seen == {with_one["id"]: "AUDIO", without["id"]: None}


async def test_no_label_while_the_feature_is_switched_off(client: Any, mint_token: Any) -> None:
    employer, job = await bought_job(client, mint_token)
    async with config_row("ai_interviews.sale", {"enabled": False}):
        student = await _candidate(mint_token)
        seen = await _get(client, f"/candidate/jobs/{job['id']}", student)
        assert seen["ai_interview"] is None
        assert (await _get(client, f"/employer/jobs/{job['id']}", employer))["ai_interview"] is None
