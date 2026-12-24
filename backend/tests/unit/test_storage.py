"""A file stays the file we checked, a link says what the file is, and no read
is larger than its caller allows (2026-12-24).

A real boto3 client, answered by botocore's `Stubber`, so a misspelt parameter
fails here. Nothing is sent anywhere.
"""

from __future__ import annotations

import io
from collections.abc import Iterator
from typing import Any
from urllib.parse import parse_qs, urlparse

import boto3
import pytest
from botocore.response import StreamingBody
from botocore.stub import Stubber

from app.core import storage

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
KEPT = "resumes/user/file"
SENT = f"uploads/{KEPT}"


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> Iterator[Stubber]:
    client = boto3.client(
        "s3", region_name="ap-south-1", aws_access_key_id="test", aws_secret_access_key="test"
    )
    monkeypatch.setattr(storage, "_s3_client", client)
    monkeypatch.setattr(storage, "_s3_presign_client", client)
    with Stubber(client) as stub:
        yield stub
        stub.assert_no_pending_responses()


# ---------------------------------------------------------------------------
# A link says what the file is
# ---------------------------------------------------------------------------
async def _signed(**kwargs: Any) -> dict[str, str]:
    url = await storage.presign_get(bucket="b", key=KEPT, expires_in=60, **kwargs)
    return {name: values[0] for name, values in parse_qs(urlparse(url).query).items()}


@pytest.mark.parametrize(
    ("content_type", "how"),
    [
        ("application/pdf", "inline"),
        ("image/png", "inline"),
        ("audio/webm", "inline"),
        ("video/mp4", "inline"),
        (DOCX, "attachment"),
        ("application/zip", "attachment"),
        # Pages, whatever they call themselves: saved, never opened.
        ("text/html", "attachment"),
        ("image/svg+xml", "attachment"),
    ],
)
async def test_a_link_carries_our_type_and_opens_only_what_is_safe_to_open(
    s3: Stubber, content_type: str, how: str
) -> None:
    link = await _signed(content_type=content_type)
    assert link["response-content-type"] == content_type
    assert link["response-content-disposition"] == how


async def test_a_file_of_unknown_type_is_saved_not_opened(s3: Stubber) -> None:
    link = await _signed(content_type=None)
    assert link["response-content-type"] == "application/octet-stream"
    assert link["response-content-disposition"] == "attachment"


async def test_a_saved_file_has_the_ending_of_its_type_and_a_plain_name(s3: Stubber) -> None:
    word = await _signed(content_type=DOCX, filename="resume")
    assert word["response-content-disposition"] == 'attachment; filename="resume.docx"'
    odd = await _signed(content_type="application/pdf", filename='a"b\r\nc: ../d.html')
    assert odd["response-content-disposition"] == 'inline; filename="a-b-c-d-html.pdf"'


# ---------------------------------------------------------------------------
# No read is larger than its caller allows
# ---------------------------------------------------------------------------
class _Body(io.BytesIO):
    """The bytes of one object, counting how many were taken."""

    taken = 0

    def read(self, size: int | None = -1) -> bytes:
        chunk = super().read(size)
        self.taken += len(chunk)
        return chunk


def _answers_with(s3: Stubber, content: bytes) -> _Body:
    body = _Body(content)
    s3.add_response(
        "get_object",
        {"Body": StreamingBody(body, len(content)), "ContentLength": len(content)},
        {"Bucket": "b", "Key": KEPT},
    )
    return body


async def test_a_file_at_the_limit_is_read_whole(s3: Stubber) -> None:
    _answers_with(s3, b"x" * 100)
    assert await storage.read_whole_object(bucket="b", key=KEPT, max_bytes=100) == b"x" * 100


async def test_a_file_past_the_limit_is_never_taken_into_memory(s3: Stubber) -> None:
    body = _answers_with(s3, b"x" * 101)
    with pytest.raises(storage.ObjectTooLargeError):
        await storage.read_whole_object(bucket="b", key=KEPT, max_bytes=100)
    assert body.taken == 0
    assert body.closed, "the connection goes back to the pool"


async def test_a_missing_file_reads_as_nothing(s3: Stubber) -> None:
    s3.add_client_error("get_object", "NoSuchKey", http_status_code=404)
    assert await storage.read_whole_object(bucket="b", key=KEPT, max_bytes=100) == b""


# ---------------------------------------------------------------------------
# A finished upload is moved out of its sender's reach
# ---------------------------------------------------------------------------
@pytest.fixture
def deleted(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    gone: list[str] = []

    async def delete_object(*, bucket: str, key: str) -> None:
        gone.append(key)

    monkeypatch.setattr(storage, "delete_object", delete_object)
    return gone


def _holds(s3: Stubber, key: str, size: int | None, etag: str = "seen") -> None:
    if size is None:
        s3.add_client_error("head_object", "404", http_status_code=404)
    else:
        s3.add_response(
            "head_object", {"ContentLength": size, "ETag": f'"{etag}"'}, {"Bucket": "b", "Key": key}
        )


#: The copy of exactly the bytes that were measured, described by us alone: no
#: type, metadata or tag of the sender's comes with it. A tag copied over would
#: be the scanner's verdict on a different object.
COPY = {
    "Bucket": "b",
    "Key": KEPT,
    "CopySource": {"Bucket": "b", "Key": SENT},
    "CopySourceIfMatch": '"seen"',
    "ContentType": "application/octet-stream",
    "MetadataDirective": "REPLACE",
    "TaggingDirective": "REPLACE",
    "ServerSideEncryption": "AES256",
}


async def test_an_upload_is_moved_to_the_key_no_link_can_write(
    s3: Stubber, deleted: list[str]
) -> None:
    assert storage.incoming_key(KEPT) == SENT
    _holds(s3, SENT, 100)
    s3.add_response("copy_object", {}, COPY)
    assert await storage.take_upload(bucket="b", key=KEPT, max_bytes=100) == 100
    assert deleted == [SENT]


async def test_an_upload_that_changes_while_it_is_measured_is_not_taken(
    s3: Stubber, deleted: list[str]
) -> None:
    _holds(s3, SENT, 100)
    s3.add_client_error("copy_object", "PreconditionFailed", http_status_code=412)
    assert await storage.take_upload(bucket="b", key=KEPT, max_bytes=100) is None
    assert deleted == []


async def test_an_upload_past_the_limit_is_measured_and_never_copied(
    s3: Stubber, deleted: list[str]
) -> None:
    _holds(s3, SENT, 101)
    assert await storage.take_upload(bucket="b", key=KEPT, max_bytes=100) == 101
    assert deleted == [SENT]


async def test_a_file_already_moved_is_found_where_it_is_kept(
    s3: Stubber, deleted: list[str]
) -> None:
    """The first attempt moved it and was then cut off before its row was
    saved. The retry must not tell the sender that nothing arrived."""
    _holds(s3, SENT, None)
    _holds(s3, KEPT, 100)
    assert await storage.take_upload(bucket="b", key=KEPT, max_bytes=100) == 100
    assert deleted == []


async def test_nothing_uploaded_is_nothing(s3: Stubber, deleted: list[str]) -> None:
    _holds(s3, SENT, None)
    _holds(s3, KEPT, None)
    assert await storage.take_upload(bucket="b", key=KEPT, max_bytes=100) is None
    assert deleted == []
