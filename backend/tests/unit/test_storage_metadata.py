"""What an object says about itself: written with it, and read back (2026-12-24)."""

from __future__ import annotations

from typing import Any

import pytest

from app.core import storage


class _Client:
    def __init__(self) -> None:
        self.put: dict[str, Any] = {}

    def put_object(self, **given: Any) -> None:
        self.put = given

    def head_object(self, **_: Any) -> dict[str, Any]:
        return {"ContentLength": 3, "Metadata": self.put.get("Metadata")}


async def test_metadata_is_written_and_read_back_and_absent_when_not_given(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = _Client()
    monkeypatch.setattr(storage, "get_s3_client", lambda: client)
    where = {"bucket": "b", "key": "k"}

    await storage.put_object(
        **where, body=b"abc", content_type="audio/mpeg", metadata={"voice": "v"}
    )
    assert client.put["ServerSideEncryption"] == "AES256"
    held = await storage.head_object(**where)
    assert held is not None and held["metadata"] == {"voice": "v"}

    await storage.put_object(**where, body=b"abc", content_type="audio/mpeg")
    assert "Metadata" not in client.put
    held = await storage.head_object(**where)
    assert held is not None and held["metadata"] == {}
