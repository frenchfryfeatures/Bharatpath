"""The security-scan gate between an upload and any processing.

Two scanners, chosen by `resume_scan_enabled`:

* **`NullDocumentScanner`** (off, the default) performs no malware detection
  and says so: it records `PENDING`, never `CLEAN`, and parsing proceeds --
  the documented exposure in docs/malware-scanning.md.
* **`GuardDutyTagScanner`** (on, BP-36, 2026-12-02) reads the tag GuardDuty
  Malware Protection for S3 writes after scanning an object on create
  (`infra/terraform/guardduty.tf`). No CV is ever streamed through the
  application for AV. With it on, **only `CLEAN` is parsed**; a file not yet
  tagged stays PENDING and the parse task retries until it is.

Recording `CLEAN` from a scanner that scans nothing would be a lie told to
every later reader of that column, including whoever decides it is safe to
parse.
"""

from __future__ import annotations

from typing import Final, Literal, Protocol, runtime_checkable

from app.core.logging import get_logger
from app.settings import Settings, get_settings

logger = get_logger(__name__)

ScanStatus = Literal["PENDING", "CLEAN", "INFECTED", "FAILED"]

#: Statuses that permit parsing while **no scanner is configured**
#: (`resume_scan_enabled` off): nothing has looked at the file, PENDING says
#: so honestly, and parsing proceeds -- the documented exposure in
#: docs/malware-scanning.md.
PROCESSABLE: Final[frozenset[str]] = frozenset({"CLEAN", "PENDING"})

#: With a scanner configured, only a file it found clean is ever parsed
#: (BP-36). PENDING then means "not scanned *yet*": the parse task waits and
#: retries instead of reading untrusted bytes.
PROCESSABLE_WHEN_SCANNING: Final[frozenset[str]] = frozenset({"CLEAN"})


def may_process(status: str, *, scanning_enabled: bool | None = None) -> bool:
    if scanning_enabled is None:
        scanning_enabled = get_settings().resume_scan_enabled
    allowed = PROCESSABLE_WHEN_SCANNING if scanning_enabled else PROCESSABLE
    return status in allowed


@runtime_checkable
class DocumentScanner(Protocol):
    @property
    def name(self) -> str: ...

    async def scan(self, *, bucket: str, key: str) -> ScanStatus: ...


class NullDocumentScanner:
    """Scans nothing and says so, loudly and in the record."""

    name = "none"

    async def scan(self, *, bucket: str, key: str) -> ScanStatus:
        logger.warning(
            "document_not_scanned",
            bucket=bucket,
            key=key,
            detail="no malware scanning configured; status recorded as PENDING",
        )
        return "PENDING"


#: The tag GuardDuty Malware Protection for S3 writes on every object it
#: scans, and its values.
GUARDDUTY_TAG: Final = "GuardDutyMalwareScanStatus"
_GUARDDUTY_RESULT: Final[dict[str, ScanStatus]] = {
    "NO_THREATS_FOUND": "CLEAN",
    "THREATS_FOUND": "INFECTED",
    "UNSUPPORTED": "FAILED",
    "ACCESS_DENIED": "FAILED",
    "FAILED": "FAILED",
}


def scan_status_from_tags(tags: dict[str, str]) -> ScanStatus:
    """No tag yet means GuardDuty has not finished: the scan is asynchronous."""
    return _GUARDDUTY_RESULT.get(tags.get(GUARDDUTY_TAG, ""), "PENDING")


class GuardDutyTagScanner:
    """Reads the tag GuardDuty wrote on object-create. Scans nothing itself,
    so no CV is streamed through the application for antivirus
    (docs/malware-scanning.md §3). Needs `s3:GetObjectTagging`."""

    name = "guardduty-s3"

    async def scan(self, *, bucket: str, key: str) -> ScanStatus:
        from app.core import storage

        status = scan_status_from_tags(await storage.get_object_tags(bucket=bucket, key=key))
        if status != "CLEAN":
            logger.info("document_scan_result", bucket=bucket, key=key, status=status)
        return status


def get_document_scanner(settings: Settings | None = None) -> DocumentScanner:
    """The single place a scanner is chosen (BP-36: switching scanning on
    used to raise NotImplementedError)."""
    settings = settings or get_settings()
    if not settings.resume_scan_enabled:
        return NullDocumentScanner()
    return GuardDutyTagScanner()
