"""Pasting, uploading and editing a CV each cost a model call.

They are unlimited for a person, by design (the limit that matters is at the
confirm). They were also unlimited for a script holding one free account, which
is somebody else's bill (launch test, 2026-12-22).
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from app.core import ratelimit

pytestmark = pytest.mark.integration


async def test_every_way_to_have_a_cv_read_shares_one_limit(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    tight = ratelimit.Policy("resume:read", ratelimit.Scope.USER, 1, 3600)
    monkeypatch.setitem(ratelimit.STATIC_POLICIES, "resume.read", tight)  # type: ignore[arg-type]
    headers, _ = mint_token(pool="CANDIDATE", email=f"reads-{uuid.uuid4().hex}@example.test")
    text = f"Priya Sharma {uuid.uuid4().hex}\nStore manager, Pune, 2019 to 2024. " * 3
    first = await client.post("/api/v1/candidate/resume/text", headers=headers, json={"text": text})
    assert first.status_code == 201, first.text

    version = first.json()["resume_version_id"]
    refused = [
        await client.post("/api/v1/candidate/resume/text", headers=headers, json={"text": text}),
        await client.post(
            f"/api/v1/candidate/resume/versions/{version}/edit",
            headers=headers,
            json={"text": text + "Edited."},
        ),
        await client.post(
            "/api/v1/candidate/resume/intake",
            headers=headers,
            files={"file": ("cv.pdf", b"%PDF-1.4 anything")},
        ),
        await client.post(
            f"/api/v1/candidate/resume/uploads/{uuid.uuid4()}/complete", headers=headers
        ),
    ]
    assert [(r.status_code, r.json().get("code")) for r in refused] == [(429, "rate_limited")] * 4

    # Reading what is already saved, and confirming it, are never held up.
    seen = await client.get(f"/api/v1/candidate/resume/versions/{version}", headers=headers)
    assert seen.status_code == 200, seen.text
