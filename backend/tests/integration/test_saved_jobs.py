"""Saved jobs (2026-12-01): a candidate's bookmarks on the board.

Through HTTP for the routes, and on an app-role session for what the
policies leave if the service is bypassed. The board is shared with every
other test, so each test works with the jobs it made and reads them by id.
"""

from __future__ import annotations

import os
import uuid
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core.db import set_transaction_tenant, set_transaction_user
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import (
    BOARD,
    _candidate,
    _employer,
    _job,
    _move,
    _subscribe,
)

pytestmark = pytest.mark.integration

API = "/api/v1"
SAVED = f"{API}/candidate/saved-jobs"
APP_URL = os.getenv("DATABASE_URL", "")


def _saved_url(job: dict[str, Any]) -> str:
    return f"{BOARD}/{job['id']}/saved"


async def _saved_list(client: Any, who: dict[str, Any], **params: Any) -> dict[str, Any]:
    response = await client.get(SAVED, params=params, headers=who["headers"])
    assert response.status_code == 200, response.text
    return response.json()


async def _rows(candidate_id: uuid.UUID) -> int:
    async with sessions(_seed_url())() as session:
        return int(
            await session.scalar(
                text("SELECT count(*) FROM saved_jobs WHERE candidate_id = :c"),
                {"c": str(candidate_id)},
            )
        )


async def test_saving_marks_the_job_everywhere_and_lists_it(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, title=f"Saved Fitter {uuid.uuid4().hex[:8]}")
    me = await _candidate(mint_token)

    detail = await client.get(f"{BOARD}/{job['id']}", headers=me["headers"])
    assert detail.json()["saved"] is False

    saved = await client.put(_saved_url(job), headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert saved.json()["saved"] is True and saved.json()["saved_at"]
    # Idempotent: one bookmark, the same time.
    again = await client.put(_saved_url(job), headers=me["headers"])
    assert again.status_code == 200 and again.json()["saved_at"] == saved.json()["saved_at"]
    assert await _rows(me["id"]) == 1

    detail = await client.get(f"{BOARD}/{job['id']}", headers=me["headers"])
    assert detail.json()["saved"] is True
    board = await client.get(BOARD, params={"q": job["title"]}, headers=me["headers"])
    assert [i["saved"] for i in board.json()["items"] if i["id"] == job["id"]] == [True]

    listed = await _saved_list(client, me)
    assert [i["id"] for i in listed["items"]] == [job["id"]]
    item = listed["items"][0]
    assert item["is_open"] is True and item["saved"] is True
    assert item["title"] == job["title"] and item["employer_name"] == employer["name"]
    assert "min_score" not in item


async def test_unsaving_is_idempotent(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer)
    me = await _candidate(mint_token)
    await client.put(_saved_url(job), headers=me["headers"])

    for _ in range(2):
        removed = await client.delete(_saved_url(job), headers=me["headers"])
        assert removed.status_code == 200, removed.text
        assert removed.json() == {"job_id": job["id"], "saved": False, "saved_at": None}
    assert (await _saved_list(client, me))["items"] == []
    detail = await client.get(f"{BOARD}/{job['id']}", headers=me["headers"])
    assert detail.json()["saved"] is False


async def test_a_job_off_the_board_cannot_be_saved(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    draft = await _job(client, employer, publish=False)
    closed = await _job(client, employer)
    await _move(client, employer, closed, "close")
    me = await _candidate(mint_token)

    for job in (draft, closed, {"id": str(uuid.uuid4())}):
        response = await client.put(_saved_url(job), headers=me["headers"])
        assert response.status_code == 404 and response.json()["code"] == "job_not_found"
    assert await _rows(me["id"]) == 0


@pytest.mark.parametrize("action", ["pause", "close"])
async def test_a_saved_job_that_leaves_the_board_stays_listed_as_not_open(
    client: Any, mint_token: Any, action: str
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, title=f"Saved Welder {uuid.uuid4().hex[:8]}")
    me = await _candidate(mint_token)
    await client.put(_saved_url(job), headers=me["headers"])
    await _move(client, employer, job, action)

    listed = await _saved_list(client, me)
    assert [(i["id"], i["title"], i["is_open"]) for i in listed["items"]] == [
        (job["id"], job["title"], False)
    ]
    assert listed["items"][0]["employer_name"] == employer["name"]
    # Its detail screen is gone like any job off the board, and the board
    # itself does not show it again.
    detail = await client.get(f"{BOARD}/{job['id']}", headers=me["headers"])
    assert detail.status_code == 404
    board = await client.get(BOARD, params={"q": job["title"]}, headers=me["headers"])
    assert job["id"] not in [i["id"] for i in board.json()["items"]]
    # It can still be removed.
    removed = await client.delete(_saved_url(job), headers=me["headers"])
    assert removed.status_code == 200
    assert (await _saved_list(client, me))["items"] == []


async def test_the_list_pages_most_recent_first(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    jobs = [await _job(client, employer) for _ in range(3)]
    me = await _candidate(mint_token)
    for job in jobs:
        await client.put(_saved_url(job), headers=me["headers"])

    first = await _saved_list(client, me, limit=2)
    assert first["next_cursor"]
    second = await _saved_list(client, me, limit=2, cursor=first["next_cursor"])
    assert second["next_cursor"] is None
    ids = [i["id"] for i in first["items"] + second["items"]]
    assert ids == [job["id"] for job in reversed(jobs)]

    tampered = await client.get(SAVED, params={"cursor": "nope"}, headers=me["headers"])
    assert tampered.status_code == 422


async def test_bookmarks_are_the_candidates_own(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer)
    me = await _candidate(mint_token)
    other = await _candidate(mint_token)
    await client.put(_saved_url(job), headers=me["headers"])

    assert (await _saved_list(client, other))["items"] == []
    detail = await client.get(f"{BOARD}/{job['id']}", headers=other["headers"])
    assert detail.json()["saved"] is False
    # Another candidate's removal touches only their own (absent) bookmark.
    await client.delete(_saved_url(job), headers=other["headers"])
    assert await _rows(me["id"]) == 1

    for response in (
        await client.get(SAVED, headers=employer["headers"]),
        await client.put(_saved_url(job), headers=employer["headers"]),
        await client.delete(_saved_url(job), headers=employer["headers"]),
    ):
        assert response.status_code == 403, response.text


async def test_a_lapsed_subscriber_keeps_their_list_but_cannot_save(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    kept, other = await _job(client, employer), await _job(client, employer)
    me = await _candidate(mint_token, subscribed=False)
    refused = await client.put(_saved_url(kept), headers=me["headers"])
    assert refused.status_code == 402 and refused.json()["code"] == "subscription_required"

    # Saved while paying; the subscription then lapses (seeded directly).
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("INSERT INTO saved_jobs (id, candidate_id, job_id) VALUES (:i, :c, :j)"),
            {"i": str(uuid.uuid4()), "c": str(me["id"]), "j": kept["id"]},
        )
    await _subscribe(me["id"], lapsed=True)

    assert [i["id"] for i in (await _saved_list(client, me))["items"]] == [kept["id"]]
    assert (await client.put(_saved_url(other), headers=me["headers"])).status_code == 402
    assert (await client.delete(_saved_url(kept), headers=me["headers"])).status_code == 200


# --- the policies, with the service out of the way ----------------------------
async def test_no_tenant_can_read_who_saved_a_job(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer)
    me = await _candidate(mint_token)
    await client.put(_saved_url(job), headers=me["headers"])

    async with sessions(APP_URL)() as session, session.begin():
        await set_transaction_tenant(session, uuid.UUID(employer["tenant_id"]))
        seen = await session.scalar(
            text("SELECT count(*) FROM saved_jobs WHERE job_id = :j"), {"j": job["id"]}
        )
    assert seen == 0


async def test_a_candidate_cannot_save_for_someone_else_or_a_closed_job(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    open_job = await _job(client, employer)
    closed = await _job(client, employer)
    await _move(client, employer, closed, "close")
    me = await _candidate(mint_token)
    other = await _candidate(mint_token)

    for candidate_id, job_id in ((other["id"], open_job["id"]), (me["id"], closed["id"])):
        with pytest.raises(DBAPIError, match="row-level security"):
            async with sessions(APP_URL)() as session, session.begin():
                await set_transaction_user(session, me["id"])
                await session.execute(
                    text("INSERT INTO saved_jobs (id, candidate_id, job_id) VALUES (:i, :c, :j)"),
                    {"i": str(uuid.uuid4()), "c": str(candidate_id), "j": job_id},
                )


async def test_saving_a_job_does_not_bring_a_suspended_employer_back(
    client: Any, mint_token: Any
) -> None:
    """The board policy admits a saved job whatever its organisation's
    state, so the board queries check the organisation themselves: a
    suspended employer's job leaves the board for everyone, saved or not,
    and stays on the saved list as no longer open."""
    from tests.integration.test_admin_console import ADMIN, _staff

    token = uuid.uuid4().hex[:10]
    admin = await _staff(mint_token)
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, title=f"Suspended Saved {token}")
    me = await _candidate(mint_token)
    assert (await client.put(_saved_url(job), headers=me["headers"])).status_code == 200

    suspended = await client.post(
        f"{ADMIN}/tenants/{employer['tenant_id']}/suspend",
        json={"reason": "Fraud review"},
        headers=admin["headers"],
    )
    assert suspended.status_code == 201, suspended.text

    board = await client.get(BOARD, params={"q": token}, headers=me["headers"])
    assert board.status_code == 200, board.text
    assert job["id"] not in [i["id"] for i in board.json()["items"]]
    detail = await client.get(f"{BOARD}/{job['id']}", headers=me["headers"])
    assert detail.status_code == 404
    listed = await _saved_list(client, me)
    assert [(i["id"], i["is_open"]) for i in listed["items"]] == [(job["id"], False)]
