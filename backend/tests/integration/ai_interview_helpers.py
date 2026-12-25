"""Shared by the AI Interview tests: an employer who has bought, an applicant who was passed."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.ai_interviews import offer as ai_offer
from tests.conftest import _seed_url, config_row, sessions
from tests.integration.test_candidate_marketplace import API, _apply, _candidate, _employer, _job
from tests.integration.test_payments import _settle
from tests.integration.test_pipeline import _move
from tests.integration.test_resume_intake import FakeS3

BASE = f"{API}/employer/ai-interviews"
MINE = f"{API}/candidate/ai-interviews"

DUTIES = ["Close the monthly books for three clients", "Reconcile bank statements daily"]


def fake_storage(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    from app.core import storage

    fake = FakeS3()
    for name in (
        "head_object",
        "read_head_bytes",
        "read_whole_object",
        "download_object",
        "delete_object",
        "delete_prefix",
        "presign_put",
        "presign_get",
        "put_object",
    ):
        monkeypatch.setattr(storage, name, getattr(fake, name))
    return fake


@asynccontextmanager
async def on_sale() -> AsyncIterator[None]:
    async with sessions(_seed_url())() as session, session.begin():
        await ai_offer.sync_catalogue(session)
    async with config_row("ai_interviews.sale", {"enabled": True}):
        yield


async def scalar(sql: str, **params: Any) -> Any:
    async with sessions(_seed_url())() as session:
        return await session.scalar(text(sql), params)


async def rows(sql: str, **params: Any) -> list[dict[str, Any]]:
    async with sessions(_seed_url())() as session:
        return [dict(r) for r in (await session.execute(text(sql), params)).mappings()]


async def as_migrator(sql: str, **params: Any) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(text(sql), params)


async def as_app(sql: str, *, tenant: str | None = None, user: Any = None, **params: Any) -> Any:
    """One statement as the app role, with one party bound -- what a bug would be."""
    import os

    url = os.environ.get("DATABASE_URL_APP") or os.environ["DATABASE_URL"]
    async with sessions(url)() as session, session.begin():
        if tenant:
            await session.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant)}
            )
        if user:
            await session.execute(
                text("SELECT set_config('app.user_id', :u, true)"), {"u": str(user)}
            )
        return await session.execute(text(sql), params)


async def buy(
    client: Any, employer: dict[str, Any], job: dict[str, Any], kind: str = "AUDIO"
) -> str:
    checkout = await client.post(
        f"{BASE}/jobs/{job['id']}/checkout", json={"kind": kind}, headers=employer["headers"]
    )
    assert checkout.status_code == 201, checkout.text
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    return str(checkout.json()["payment_id"])


async def overview(client: Any, employer: dict[str, Any], job: dict[str, Any]) -> dict[str, Any]:
    response = await client.get(f"{BASE}/jobs/{job['id']}", headers=employer["headers"])
    assert response.status_code == 200, response.text
    return response.json()


async def save_questions(
    client: Any, employer: dict[str, Any], job: dict[str, Any], *questions: tuple[str, bool]
) -> Any:
    return await client.put(
        f"{BASE}/jobs/{job['id']}/questions",
        json={"questions": [{"text": t, "priority": p} for t, p in questions]},
        headers=employer["headers"],
    )


async def bought_job(
    client: Any, mint_token: Any, *, kind: str = "AUDIO", seats: int | None = None
) -> tuple[dict[str, Any], dict[str, Any]]:
    """A published job with one package. `seats` shrinks it, as the migrator,
    so a test can fill a package without twenty-five applicants."""
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details={"content": {"responsibilities": DUTIES}})
    await buy(client, employer, job, kind)
    if seats is not None:
        await as_migrator(
            "UPDATE ai_interview_packages SET seats = :n WHERE job_id = :j", n=seats, j=job["id"]
        )
    return employer, job


async def passed_applicant(
    client: Any, mint_token: Any, employer: dict[str, Any], job: dict[str, Any]
) -> dict[str, Any]:
    candidate = await _candidate(mint_token)
    applied = await _apply(client, candidate, job)
    assert applied.status_code == 201, applied.text
    a = {"employer": employer, "candidate": candidate, "job": job, "id": applied.json()["id"]}
    moved = await _move(client, a, "SHORTLISTED")
    assert moved.status_code == 200, moved.text
    return a


async def invite(client: Any, a: dict[str, Any], who: dict[str, Any] | None = None) -> Any:
    return await client.post(
        f"{BASE}/applications/{a['id']}/invitation",
        headers=(who or a["employer"])["headers"],
    )


async def age_invitation(interview_id: str, **delta: float) -> None:
    """Move an invitation into the past. The guard refuses that to everyone, so
    it is switched off, as the migrator, for this one statement."""
    ago = timedelta(**delta)
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("ALTER TABLE ai_interviews DISABLE TRIGGER trg_guard_ai_interview_write")
        )
        await session.execute(
            text(
                "UPDATE ai_interviews SET invited_at = invited_at - CAST(:d AS interval), "
                "expires_at = expires_at - CAST(:d AS interval), "
                "started_at = started_at - CAST(:d AS interval), "
                "finish_by = finish_by - CAST(:d AS interval) WHERE id = :i"
            ),
            {"d": ago, "i": interview_id},
        )
        await session.execute(
            text("ALTER TABLE ai_interviews ENABLE TRIGGER trg_guard_ai_interview_write")
        )


def when(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def new_id() -> str:
    return str(uuid.uuid4())


# --- the student's side ---------------------------------------------------------------
#: Heard by the stub transcriber as speech (it hears 2 KB or less as silence).
SPOKEN = b"OggS\x00\x02" + b"\x07" * 4096
FILMED = b"\x1a\x45\xdf\xa3" + b"\x09" * 8192


async def look(client: Any, a: dict[str, Any], interview_id: str) -> dict[str, Any]:
    response = await client.get(f"{MINE}/{interview_id}", headers=a["candidate"]["headers"])
    assert response.status_code == 200, response.text
    return dict(response.json())


async def start(
    client: Any, a: dict[str, Any], interview_id: str, *, kind: str = "AUDIO", **extra: Any
) -> Any:
    consents = {c["kind"]: c for c in (await look(client, a, interview_id))["consents"]}
    body = {"kind": kind, "consent_version": consents.get(kind, {}).get("version", "none")}
    return await client.post(
        f"{MINE}/{interview_id}/start",
        json={**body, **extra},
        headers=a["candidate"]["headers"],
    )


async def next_question(client: Any, a: dict[str, Any], interview_id: str) -> Any:
    return await client.post(
        f"{MINE}/{interview_id}/next-question", headers=a["candidate"]["headers"]
    )


async def act(client: Any, a: dict[str, Any], interview_id: str, index: int, what: str) -> Any:
    return await client.post(
        f"{MINE}/{interview_id}/questions/{index}/{what}", headers=a["candidate"]["headers"]
    )


async def confirm(
    client: Any, a: dict[str, Any], interview_id: str, index: int, duration_ms: int = 60_000
) -> Any:
    return await client.put(
        f"{MINE}/{interview_id}/questions/{index}",
        json={"duration_ms": duration_ms},
        headers=a["candidate"]["headers"],
    )


async def answer(
    client: Any,
    a: dict[str, Any],
    s3: Any,
    interview_id: str,
    index: int,
    *,
    body: bytes = SPOKEN,
    duration_ms: int = 60_000,
) -> Any:
    """Record, upload and confirm one answer, as the app does."""
    for what in ("begin", "recorded"):
        done = await act(client, a, interview_id, index, what)
        assert done.status_code == 200, done.text
    ticket = await act(client, a, interview_id, index, "upload")
    assert ticket.status_code == 201, ticket.text
    key = ticket.json()["url"].split("/", 4)[4].split("?")[0]
    s3.objects[key] = body
    return await confirm(client, a, interview_id, index, duration_ms)


async def sit(
    client: Any, a: dict[str, Any], s3: Any, interview_id: str, *, body: bytes = SPOKEN
) -> dict[str, Any]:
    """The whole interview, start to submitted. Returns the last view."""
    view: dict[str, Any] = {}
    for index in range(6):
        asked = await next_question(client, a, interview_id)
        assert asked.status_code == 200, asked.text
        stored = await answer(client, a, s3, interview_id, index, body=body + bytes([index]) * 9)
        assert stored.status_code == 200, stored.text
        view = stored.json()
    return view
