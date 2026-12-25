"""S3 access: presigned URLs in, ranged reads back.

**Every bucket is private.** Objects reach clients only through presigned URLs
with a short expiry, never a public read (SRS 1.4.2) -- the buckets carry a
public-access block in `infra/terraform/s3.tf`, so a mistake here fails rather
than quietly publishing a CV.

boto3 is synchronous. Each call is pushed to a worker thread instead of being
awaited directly, because a blocking socket read on the event loop stalls every
other request in the process, and an S3 round trip to Mumbai is long enough to
notice.
"""

from __future__ import annotations

import asyncio
import re
from typing import Any, Final, TypedDict
from urllib.parse import urlparse

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.core.logging import get_logger
from app.settings import get_settings

logger = get_logger(__name__)

#: Where a client's upload lands. Nothing here is ever shown, read or scored:
#: `take_upload` moves a finished one to the key its row names, and what is
#: never finished may be expired by prefix.
UPLOAD_PREFIX: Final = "uploads/"

#: The ending a saved file needs before a computer knows what opens it.
_ENDINGS: Final = {
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/zip": ".zip",
    "image/jpeg": ".jpg",
    "image/png": ".png",
}


class ObjectTooLargeError(Exception):
    """The object is larger than its reader allows. Not an `AppError`: each
    caller already has its own answer for a file that is too large."""


#: One client for the process. boto3 clients are thread-safe and hold a
#: connection pool, so building one per request would throw that pool away
#: every time. Not `lru_cache` keyed on Settings -- Settings is a Pydantic
#: model and is not hashable.
_s3_client: Any | None = None

#: A second client used only to *sign* presigned URLs, against a host a phone
#: or emulator can reach. Server-side reads/writes keep using `_s3_client`
#: (localhost in dev); presigning against localhost produces a URL whose
#: `Host` header is `localhost:4566`, which on a device is the device itself
#: and whose signature cannot be rewritten client-side without breaking it.
_s3_presign_client: Any | None = None


class _LocalCredentials(TypedDict, total=False):
    aws_access_key_id: str
    aws_secret_access_key: str


def _local_credentials() -> _LocalCredentials:
    settings = get_settings()
    if (
        settings.environment == "local"
        and settings.aws_endpoint_url
        and urlparse(settings.aws_endpoint_url).hostname in ("localhost", "127.0.0.1")
    ):
        return {"aws_access_key_id": "local-preview", "aws_secret_access_key": "local-preview"}
    return {}


def get_s3_client() -> Any:
    global _s3_client
    if _s3_client is None:
        settings = get_settings()
        # The regional endpoint is pinned explicitly rather than left to
        # boto3. Given only `region_name`, boto3 signs presigned URLs against
        # the global host `<bucket>.s3.amazonaws.com`, and S3 answers a PUT
        # there with `307 Temporary Redirect` to the regional host. Browsers
        # and mobile HTTP clients do not resend a PUT body across a redirect,
        # so every upload from a real client fails while a curl test passes.
        endpoint = settings.aws_endpoint_url or f"https://s3.{settings.aws_region}.amazonaws.com"
        _s3_client = boto3.client(
            "s3",
            region_name=settings.aws_region,
            **_local_credentials(),
            endpoint_url=endpoint,
            config=Config(
                signature_version="s3v4",
                retries={"max_attempts": 3, "mode": "standard"},
            ),
        )
    return _s3_client


def _get_presign_client() -> Any:
    """The client presigned URLs are signed with.

    When `aws_endpoint_url_external` is set (local dev, so a phone can reach
    LocalStack), this is a client pointed at that host. Otherwise it is the
    same client as `get_s3_client()` — in prod the real regional endpoint is
    reachable from every client, so no second client is needed.
    """
    global _s3_presign_client
    if _s3_presign_client is None:
        settings = get_settings()
        external = settings.aws_endpoint_url_external
        if external:
            _s3_presign_client = boto3.client(
                "s3",
                region_name=settings.aws_region,
                **_local_credentials(),
                endpoint_url=external,
                config=Config(
                    signature_version="s3v4",
                    retries={"max_attempts": 3, "mode": "standard"},
                ),
            )
        else:
            _s3_presign_client = get_s3_client()
    return _s3_presign_client


def dispose_s3() -> None:
    """Drop the cached clients. Called on shutdown and by tests that swap
    settings, so a stale endpoint or credential never outlives its config."""
    global _s3_client, _s3_presign_client
    if _s3_client is not None:
        _s3_client.close()
        _s3_client = None
    if _s3_presign_client is not None and _s3_presign_client is not _s3_client:
        _s3_presign_client.close()
    _s3_presign_client = None


async def presign_put(
    *, bucket: str, key: str, expires_in: int, content_length: int | None = None
) -> str:
    """A URL that authorises writing exactly this key, and nothing else.

    Content-Type is deliberately not bound into the signature. Binding it
    would only force the client to repeat a value we refuse to trust anyway --
    the type is sniffed from the stored bytes afterwards.

    Signed with `_get_presign_client()`, which targets `aws_endpoint_url_external`
    when set, so the URL's host is one a phone or emulator can reach. The
    server-side read of the same object still goes through `get_s3_client()`
    (localhost in dev); the two clients point at the same store.
    """
    client = _get_presign_client()
    params: dict[str, Any] = {"Bucket": bucket, "Key": key}
    if content_length is not None:
        params["ContentLength"] = content_length
    url: str = await asyncio.to_thread(
        client.generate_presigned_url,
        "put_object",
        Params=params,
        ExpiresIn=expires_in,
    )
    return url


def _opens_in_browser(content_type: str) -> bool:
    # An SVG is a picture that can also carry a script.
    return content_type == "application/pdf" or (
        content_type.partition("/")[0] in ("image", "audio", "video")
        and content_type != "image/svg+xml"
    )


async def presign_get(
    *,
    bucket: str,
    key: str,
    expires_in: int,
    content_type: str | None,
    filename: str | None = None,
) -> str:
    """A short-lived link to read one object.

    `content_type` is the type the server found in the file's own bytes and
    keeps on its row, **never the one S3 holds**: that one is whatever the
    sender said, and a browser believes it. A PDF, a picture, audio and video
    open in the browser; anything else, an unknown type (`None`) included, is
    saved instead.

    `filename` is what to call it when saved, without an ending. Say what the
    file is, never whose: the link carries it.
    """
    kind = content_type or "application/octet-stream"
    disposition = "inline" if _opens_in_browser(kind) else "attachment"
    if filename is not None:
        name = re.sub(r"[^A-Za-z0-9_-]+", "-", filename)
        disposition += f'; filename="{name}{_ENDINGS.get(kind, "")}"'
    client = _get_presign_client()
    url: str = await asyncio.to_thread(
        client.generate_presigned_url,
        "get_object",
        Params={
            "Bucket": bucket,
            "Key": key,
            "ResponseContentType": kind,
            "ResponseContentDisposition": disposition,
        },
        ExpiresIn=expires_in,
    )
    return url


def incoming_key(key: str) -> str:
    """Where a client sends the file that will be kept at `key`."""
    return f"{UPLOAD_PREFIX}{key}"


async def take_upload(*, bucket: str, key: str, max_bytes: int) -> int | None:
    """Move a finished upload to `key`. Its size, or None if there is none.

    The link its sender holds goes on working for a while after they say they
    are done, and it writes to `incoming_key(key)` only. So the file is copied
    out of their reach first, and the caller checks, keeps and shows the copy:
    what was checked is what stays (2026-12-24).

    An upload past `max_bytes` is deleted, not copied. Its size is still the
    answer, for the caller's own size check to refuse.

    The caller holds a lock for `key`: a second completion running beside the
    first could otherwise copy over a file already checked.
    """
    incoming = incoming_key(key)
    sent = await head_object(bucket=bucket, key=incoming)
    if sent is None:
        # Moved by an attempt that was cut off before its row was saved.
        kept = await head_object(bucket=bucket, key=key)
        return None if kept is None else int(kept["size_bytes"])
    size_bytes = int(sent["size_bytes"])
    if size_bytes <= max_bytes and not await copy_object(
        bucket=bucket, source=incoming, key=key, if_match=sent["etag"]
    ):
        return None
    await delete_object(bucket=bucket, key=incoming)
    return size_bytes


async def copy_object(*, bucket: str, source: str, key: str, if_match: str) -> bool:
    """Copy within a bucket, if `source` still holds exactly the bytes with
    this ETag. False when it has changed or gone.

    Nothing the sender said about the file comes with it: not its type, and
    not the malware scanner's tag, which is the verdict on another object.
    """
    client = get_s3_client()
    try:
        await asyncio.to_thread(
            client.copy_object,
            Bucket=bucket,
            Key=key,
            CopySource={"Bucket": bucket, "Key": source},
            CopySourceIfMatch=f'"{if_match}"',
            ContentType="application/octet-stream",
            MetadataDirective="REPLACE",
            TaggingDirective="REPLACE",
            ServerSideEncryption="AES256",
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in (
            "404",
            "NoSuchKey",
            "NotFound",
            "412",
            "PreconditionFailed",
        ):
            return False
        raise
    return True


async def head_object(*, bucket: str, key: str) -> dict[str, Any] | None:
    """Size and metadata, or `None` if the object is not there.

    A missing object is an ordinary outcome, not an error: it is what a client
    claiming to have finished an upload that never happened looks like.
    """
    client = get_s3_client()
    try:
        response = await asyncio.to_thread(client.head_object, Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            return None
        raise
    return {
        "size_bytes": int(response["ContentLength"]),
        "etag": str(response.get("ETag", "")).strip('"'),
        "content_type": response.get("ContentType"),
        "last_modified": response.get("LastModified"),
        "metadata": response.get("Metadata") or {},
    }


async def read_head_bytes(*, bucket: str, key: str, count: int) -> bytes:
    """The first `count` bytes, as a ranged GET.

    Ranged rather than whole-object on purpose: identifying a file needs a few
    bytes, and pulling a 10 MB upload into memory to read eight of them is how
    a file-type check becomes a denial-of-service vector.
    """
    client = get_s3_client()
    try:
        response = await asyncio.to_thread(
            client.get_object, Bucket=bucket, Key=key, Range=f"bytes=0-{count - 1}"
        )
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code in ("404", "NoSuchKey", "NotFound"):
            return b""
        # A range beyond a short object is not a failure -- read it whole.
        if code == "InvalidRange":
            response = await asyncio.to_thread(client.get_object, Bucket=bucket, Key=key)
        else:
            raise
    body = response["Body"]
    try:
        return bytes(await asyncio.to_thread(body.read))
    finally:
        await asyncio.to_thread(body.close)


async def read_whole_object(*, bucket: str, key: str, max_bytes: int) -> bytes:
    """The complete object. Used by the parser, which needs all of it.

    Separate from `read_head_bytes` so the size of the read is always an
    explicit choice at the call site: identifying a file must stay cheap even
    though parsing one cannot be. Past `max_bytes` nothing is read and it
    raises `ObjectTooLargeError`: a check made at upload is not a bound on
    what is stored now.
    """
    client = get_s3_client()
    try:
        response = await asyncio.to_thread(client.get_object, Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            return b""
        raise
    body = response["Body"]
    try:
        if int(response["ContentLength"]) > max_bytes:
            raise ObjectTooLargeError(f"{response['ContentLength']} bytes, {max_bytes} allowed")
        return bytes(await asyncio.to_thread(body.read))
    finally:
        await asyncio.to_thread(body.close)


async def download_object(*, bucket: str, key: str, path: str) -> None:
    """The whole object to a file, in pieces: for a video, which is too large
    to hold in memory beside everybody else's."""
    client = get_s3_client()
    await asyncio.to_thread(client.download_file, bucket, key, path)


async def delete_object(*, bucket: str, key: str) -> None:
    """Remove an object **and every earlier version of it**.

    Used to clean up an upload that failed validation, to drop a replaced
    photo, and by erasure. Every bucket is versioned (invariant 1, so a later
    overwrite never loses the bytes a score was computed from), and on a
    versioned bucket a plain DELETE only lays a delete marker over the object:
    every prior version stays, one `GetObjectVersion` away. An erased person's
    CV surviving that way is not an erasure (BP-30), so a delete here removes
    each version of exactly this key, delete markers included.

    Needs `s3:ListBucketVersions` and `s3:DeleteObjectVersion`. A deployment
    whose role predates them falls back to the plain delete and logs
    `s3_version_purge_unavailable` -- loudly, because that object's history
    is still in the bucket.
    """
    client = get_s3_client()
    await asyncio.to_thread(_purge_versions, client, bucket, key)


def _purge_versions(client: Any, bucket: str, key: str) -> None:
    try:
        targets: list[dict[str, str]] = []
        paginator = client.get_paginator("list_object_versions")
        for page in paginator.paginate(Bucket=bucket, Prefix=key):
            for entry in [*page.get("Versions", []), *page.get("DeleteMarkers", [])]:
                # A prefix also matches `key.extra`; only this key is ours.
                if entry.get("Key") == key:
                    targets.append({"Key": key, "VersionId": str(entry["VersionId"])})
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") not in ("AccessDenied", "NotImplemented"):
            raise
        logger.error("s3_version_purge_unavailable", bucket=bucket, key=key)
        client.delete_object(Bucket=bucket, Key=key)
        return
    if not targets:
        client.delete_object(Bucket=bucket, Key=key)  # nothing there: idempotent
        return
    _delete_all(client, bucket, targets)


async def delete_prefix(*, bucket: str, prefix: str, keys: list[str]) -> None:
    """Remove every object under `prefix`, earlier versions included, in one
    listing rather than one per object. `keys` are the ones known to be there:
    all that can be deleted when the role may not list versions (as for
    `delete_object`, which also says why versions matter).

    `prefix` must end with `/`, so it can never match a neighbour's objects.
    """
    if not prefix.endswith("/"):
        raise ValueError("a prefix to delete must end with /")
    await asyncio.to_thread(_purge_prefix, get_s3_client(), bucket, prefix, keys)


def _purge_prefix(client: Any, bucket: str, prefix: str, keys: list[str]) -> None:
    targets: list[dict[str, str]] = []
    try:
        for page in client.get_paginator("list_object_versions").paginate(
            Bucket=bucket, Prefix=prefix
        ):
            for entry in [*page.get("Versions", []), *page.get("DeleteMarkers", [])]:
                targets.append({"Key": str(entry["Key"]), "VersionId": str(entry["VersionId"])})
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") not in ("AccessDenied", "NotImplemented"):
            raise
        logger.error("s3_version_purge_unavailable", bucket=bucket, key=prefix)
        targets = [{"Key": key} for key in keys]
    _delete_all(client, bucket, targets)


def _delete_plainly(client: Any, bucket: str, targets: list[dict[str, str]]) -> None:
    """What a role that may not remove versions can still do."""
    for key in sorted({target["Key"] for target in targets}):
        logger.error("s3_version_purge_unavailable", bucket=bucket, key=key)
        client.delete_object(Bucket=bucket, Key=key)


def _delete_all(client: Any, bucket: str, targets: list[dict[str, str]]) -> None:
    for start in range(0, len(targets), 1000):
        try:
            result = client.delete_objects(
                Bucket=bucket, Delete={"Objects": targets[start : start + 1000], "Quiet": True}
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") not in ("AccessDenied", "NotImplemented"):
                raise
            _delete_plainly(client, bucket, targets[start:])
            return
        errors = result.get("Errors") or []
        if errors:
            codes = sorted({str(e.get("Code")) for e in errors})
            if set(codes) <= {"AccessDenied", "NotImplemented"}:
                _delete_plainly(client, bucket, targets[start:])
                return
            raise RuntimeError(f"could not delete every version of an object: {codes}")


async def get_object_tags(*, bucket: str, key: str) -> dict[str, str]:
    """An object's tags as a plain dict. Read by the malware-scan gate, which
    looks for the tag GuardDuty writes after scanning (BP-36)."""
    client = get_s3_client()
    result = await asyncio.to_thread(client.get_object_tagging, Bucket=bucket, Key=key)
    return {str(t["Key"]): str(t["Value"]) for t in result.get("TagSet", [])}


async def put_object(
    *,
    bucket: str,
    key: str,
    body: bytes,
    content_type: str,
    metadata: dict[str, str] | None = None,
) -> None:
    """Write an object the server built itself, **encrypted at rest**.

    Used for data-subject exports, which are a whole person's data in
    one file. `ServerSideEncryption` is set on the request rather than trusted
    to a bucket default, so an export can never land unencrypted because
    somebody changed a bucket in the console. The archive is not additionally
    password-protected: a password has to reach the requester by some second
    channel, and every channel we have is the same account the download link
    already goes to.

    `metadata` is kept with the object and comes back from `head_object`: ASCII,
    and never anything about a person.
    """
    client = get_s3_client()
    await asyncio.to_thread(
        client.put_object,
        Bucket=bucket,
        Key=key,
        Body=body,
        ContentType=content_type,
        ServerSideEncryption="AES256",
        **({"Metadata": metadata} if metadata else {}),
    )
