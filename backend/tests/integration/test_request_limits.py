"""What the API does with a request nobody honest would send.

Without a ceiling, a stranger with no account could post a body of any size:
all of it was read into memory, and a refused one was sent straight back in
the error. A few at once is enough to take a small host down.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.settings import get_settings

pytestmark = pytest.mark.integration

#: Read before anybody signs in, so they are what a stranger can reach.
JSON_ROUTE = "/api/v1/auth/dev/token"
FILE_ROUTE = "/api/v1/auth/resume-preview"
MB = 1024 * 1024


def _assert_too_large(response: Any) -> None:
    assert response.status_code == 413, response.text[:300]
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "request_too_large"
    assert len(response.content) < 2_000, "a refusal must not send the body back"


async def test_a_large_json_body_is_refused(client: Any) -> None:
    _assert_too_large(await client.post(JSON_ROUTE, json={"email": "x" * (3 * MB)}))


async def test_a_body_that_does_not_declare_its_size_is_counted(client: Any) -> None:
    """Chunked, so there is no Content-Length to refuse it by."""

    async def chunks() -> AsyncIterator[bytes]:
        yield b'{"email": "'
        for _ in range(6):
            yield b"x" * (MB // 2)
        yield b'"}'

    response = await client.post(
        JSON_ROUTE, content=chunks(), headers={"Content-Type": "application/json"}
    )

    _assert_too_large(response)


async def test_an_upload_may_be_larger_than_json_and_still_has_a_ceiling(client: Any) -> None:
    allowed = get_settings().resume_max_upload_bytes

    at_the_limit = await client.post(
        FILE_ROUTE, files={"file": ("cv.pdf", b"x" * allowed, "application/pdf")}
    )
    far_over = await client.post(
        FILE_ROUTE, files={"file": ("cv.pdf", b"x" * (2 * allowed), "application/pdf")}
    )

    # Refused for what it is, by the route's own rule, not for its size.
    assert at_the_limit.status_code == 422, at_the_limit.text[:300]
    assert at_the_limit.json()["code"].startswith("upload_")
    _assert_too_large(far_over)


async def test_a_browser_can_read_the_refusal(client: Any) -> None:
    """Without the CORS header a browser reports "network error" instead."""
    origin = get_settings().cors_allowed_origins[0]

    response = await client.post(
        JSON_ROUTE, json={"email": "x" * (3 * MB)}, headers={"Origin": origin}
    )

    _assert_too_large(response)
    assert response.headers["access-control-allow-origin"] == origin


async def test_a_validation_error_never_repeats_what_was_sent(client: Any) -> None:
    """The body can hold a password or a CV, and errors end up in logs."""
    response = await client.post(JSON_ROUTE, json={"email": 7, "secret": "hunter2-do-not-echo"})

    assert response.status_code == 422
    assert "hunter2" not in response.text
    # The shape the four apps already read is unchanged.
    assert {"type", "loc", "msg"} <= set(response.json()["detail"][0])


async def test_a_validation_error_about_binary_data_is_not_a_crash(client: Any) -> None:
    response = await client.post(
        JSON_ROUTE, content=b"\xff\xfe\x00\x81", headers={"Content-Type": "text/plain"}
    )

    assert response.status_code == 422, response.text[:300]


async def test_a_body_with_thousands_of_mistakes_gets_a_short_answer(client: Any) -> None:
    """One error per item turned 1 MB in into many times that out."""
    body = json.dumps({f"k{n}": 0 for n in range(50_000)})

    response = await client.post(
        JSON_ROUTE, content=body, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 422
    assert len(response.content) < 20_000
