"""Backend fixes from the student release audit of 2026-11-27.

* BP-30 -- a delete removes every version of the key, not just the current one.
* BP-35 -- the parse, score and evaluation tasks retry transient failures.
* BP-36 -- with scanning on, only a file GuardDuty tagged clean is parsed.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from botocore.exceptions import ClientError

from app.core.storage import _purge_versions
from app.modules.resume.scanner import (
    GUARDDUTY_TAG,
    GuardDutyTagScanner,
    NullDocumentScanner,
    get_document_scanner,
    may_process,
    scan_status_from_tags,
)
from app.tasks import retry_policy

# ---------------------------------------------------------------------------
# BP-30: every version goes
# ---------------------------------------------------------------------------


class _VersionedBucket:
    def __init__(
        self,
        entries: list[dict[str, str]],
        *,
        deny_listing: bool = False,
        deny_version_delete: bool = False,
    ) -> None:
        self.entries = entries
        self.deny_listing = deny_listing
        self.deny_version_delete = deny_version_delete
        self.deleted_batches: list[list[dict[str, str]]] = []
        self.plain_deletes: list[str] = []

    def get_paginator(self, name: str) -> Any:
        assert name == "list_object_versions"
        bucket = self

        class _Pages:
            def paginate(self, *, Bucket: str, Prefix: str) -> Any:
                if bucket.deny_listing:
                    raise ClientError({"Error": {"Code": "AccessDenied"}}, "ListObjectVersions")
                versions = [e for e in bucket.entries if not e.get("marker")]
                markers = [e for e in bucket.entries if e.get("marker")]
                yield {"Versions": versions, "DeleteMarkers": markers}

        return _Pages()

    def delete_objects(self, *, Bucket: str, Delete: dict[str, Any]) -> dict[str, Any]:
        self.deleted_batches.append(Delete["Objects"])
        if self.deny_version_delete:
            return {
                "Errors": [
                    {"Key": o["Key"], "VersionId": o["VersionId"], "Code": "AccessDenied"}
                    for o in Delete["Objects"]
                ]
            }
        return {}

    def delete_object(self, *, Bucket: str, Key: str) -> None:
        self.plain_deletes.append(Key)


def test_a_delete_removes_every_version_and_marker_of_exactly_that_key() -> None:
    bucket = _VersionedBucket(
        [
            {"Key": "resumes/u/cv.pdf", "VersionId": "v1"},
            {"Key": "resumes/u/cv.pdf", "VersionId": "v2"},
            {"Key": "resumes/u/cv.pdf", "VersionId": "m1", "marker": "1"},
            # Shares the prefix, is somebody else's object: never touched.
            {"Key": "resumes/u/cv.pdf.bak", "VersionId": "x1"},
        ]
    )
    _purge_versions(bucket, "b", "resumes/u/cv.pdf")
    deleted = [(o["Key"], o["VersionId"]) for batch in bucket.deleted_batches for o in batch]
    assert sorted(deleted) == [
        ("resumes/u/cv.pdf", "m1"),
        ("resumes/u/cv.pdf", "v1"),
        ("resumes/u/cv.pdf", "v2"),
    ]


def test_a_role_without_version_permissions_still_deletes_the_current_object() -> None:
    bucket = _VersionedBucket([], deny_listing=True)
    _purge_versions(bucket, "b", "k")
    assert bucket.plain_deletes == ["k"]


def test_a_role_without_delete_version_permission_falls_back_to_plain_delete() -> None:
    bucket = _VersionedBucket(
        [{"Key": "device-probes/u/s/p", "VersionId": "v1"}],
        deny_version_delete=True,
    )
    _purge_versions(bucket, "b", "device-probes/u/s/p")
    assert bucket.plain_deletes == ["device-probes/u/s/p"]


def test_deleting_an_absent_object_is_not_an_error() -> None:
    bucket = _VersionedBucket([])
    _purge_versions(bucket, "b", "k")
    assert bucket.plain_deletes == ["k"] and bucket.deleted_batches == []


# ---------------------------------------------------------------------------
# BP-35: transient failures retry, final answers do not
# ---------------------------------------------------------------------------


class _Retry(Exception):
    pass


def _task(retries: int, max_retries: int = 3) -> Any:
    calls: list[int] = []

    def retry(*, exc: BaseException, countdown: int) -> _Retry:
        calls.append(countdown)
        return _Retry()

    return SimpleNamespace(
        request=SimpleNamespace(retries=retries), max_retries=max_retries, retry=retry, calls=calls
    )


def test_a_timeout_is_retried_with_backoff() -> None:
    task = _task(retries=1)
    with pytest.raises(_Retry):
        retry_policy.retry_or_raise(task, TimeoutError("model timed out"))
    assert task.calls == [60]


def test_a_final_answer_is_not_retried() -> None:
    task = _task(retries=0)
    retry_policy.retry_or_raise(task, ValueError("not a CV"))
    assert task.calls == []


def test_the_budget_is_respected() -> None:
    task = _task(retries=3, max_retries=3)
    retry_policy.retry_or_raise(task, ConnectionError("db gone"))
    assert task.calls == []


def test_a_task_can_name_its_own_retryable_errors() -> None:
    class ExtractionError(Exception):
        pass

    task = _task(retries=0)
    with pytest.raises(_Retry):
        retry_policy.retry_or_raise(task, ExtractionError(), also=(ExtractionError,))


@pytest.mark.parametrize(
    ("reason", "transient"),
    [
        ("ReadTimeout", True),
        ("http_429", True),
        ("http_503", True),
        ("http_400", False),
        ("no_api_key", False),
    ],
)
def test_a_model_call_retries_only_what_could_pass_later(reason: str, transient: bool) -> None:
    from app.core.openai_responses import OpenAIUnavailableError

    assert retry_policy.is_transient(OpenAIUnavailableError(reason)) is transient


def test_backoff_is_capped() -> None:
    assert retry_policy.backoff_seconds(0) == 30
    assert retry_policy.backoff_seconds(20) == retry_policy.MAX_DELAY_SECONDS


def test_the_three_student_facing_tasks_ask_for_retries() -> None:
    import inspect

    from app.tasks import evaluate_interview, parse_resume, score_resume

    for module in (parse_resume, score_resume, evaluate_interview):
        assert "retry_or_raise" in inspect.getsource(module), module.__name__


# ---------------------------------------------------------------------------
# BP-36: the scan gate
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tag", "status"),
    [
        ("NO_THREATS_FOUND", "CLEAN"),
        ("THREATS_FOUND", "INFECTED"),
        ("UNSUPPORTED", "FAILED"),
        ("ACCESS_DENIED", "FAILED"),
        ("FAILED", "FAILED"),
        (None, "PENDING"),
    ],
)
def test_guardduty_tags_map_to_scan_status(tag: str | None, status: str) -> None:
    tags = {GUARDDUTY_TAG: tag} if tag else {"other": "x"}
    assert scan_status_from_tags(tags) == status


def test_with_scanning_on_only_clean_is_parsed() -> None:
    assert may_process("CLEAN", scanning_enabled=True)
    for status in ("PENDING", "INFECTED", "FAILED"):
        assert not may_process(status, scanning_enabled=True), status


def test_with_scanning_off_an_unscanned_file_still_parses() -> None:
    assert may_process("PENDING", scanning_enabled=False)
    assert not may_process("INFECTED", scanning_enabled=False)


def test_switching_scanning_on_chooses_a_real_scanner() -> None:
    on = SimpleNamespace(resume_scan_enabled=True)
    off = SimpleNamespace(resume_scan_enabled=False)
    assert isinstance(get_document_scanner(on), GuardDutyTagScanner)  # type: ignore[arg-type]
    assert isinstance(get_document_scanner(off), NullDocumentScanner)  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# Device-check upload probe resilience
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_device_probe_delete_failure_does_not_fail_device_check(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import uuid
    from datetime import UTC, datetime

    from app.core import storage
    from app.modules.interview import domain as interview_domain
    from app.modules.interview import service as interview_service

    async def fake_head(*, bucket: str, key: str) -> dict[str, Any]:
        return {
            "size_bytes": interview_domain.DEVICE_PROBE_BYTES,
            "last_modified": datetime.now(UTC),
        }

    async def failing_delete(*, bucket: str, key: str) -> None:
        raise RuntimeError("could not delete every version of an object: ['AccessDenied']")

    monkeypatch.setattr(storage, "head_object", fake_head)
    monkeypatch.setattr(storage, "delete_object", failing_delete)

    kbps = await interview_service.probe_network_kbps(
        user_id=uuid.uuid4(),
        device_scope=uuid.uuid4(),
        probe_id=uuid.uuid4(),
        elapsed_ms=200,
    )
    assert kbps == interview_domain.DEVICE_PROBE_BYTES * 8 // 200


@pytest.mark.asyncio
async def test_device_probe_head_failure_raises_503_not_500(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import uuid

    from app.core import storage
    from app.modules.interview import service as interview_service

    async def failing_head(*, bucket: str, key: str) -> dict[str, Any]:
        raise ClientError({"Error": {"Code": "403"}}, "HeadObject")

    monkeypatch.setattr(storage, "head_object", failing_head)

    with pytest.raises(interview_service.DeviceCheckStorageUnavailableError) as exc:
        await interview_service.probe_network_kbps(
            user_id=uuid.uuid4(),
            device_scope=uuid.uuid4(),
            probe_id=uuid.uuid4(),
            elapsed_ms=200,
        )
    assert exc.value.status_code == 503
    assert exc.value.code == "interview_storage_unavailable"
