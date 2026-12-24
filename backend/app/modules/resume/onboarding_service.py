"""Transient pre-account reading and owner-only resume intake."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.db import connection_given_back
from app.core.outbox import emit
from app.modules.candidate.extraction import extract_career
from app.modules.resume import apart, repository
from app.modules.resume.domain import clean_filename, sniff_mime, upload_key, validate_upload
from app.modules.resume.models import ResumeVersion
from app.modules.resume.parser import ExtractedDocument, readable
from app.modules.resume.scanner import get_document_scanner, may_process
from app.modules.resume.service import UploadRejectedError
from app.modules.resume.structuring import STORED_KEY as STRUCTURED_KEY
from app.modules.resume.structuring import structure_resume
from app.settings import get_settings


class Upload(Protocol):
    """What the API is handed. Its bytes are on the disk until they are read."""

    async def read(self, size: int = -1, /) -> bytes: ...


async def _kept() -> None:
    """For an upload that is stored: it is there when its owner comes back."""


async def read_upload(
    file: Upload, *, sender: str, still_there: Callable[[], Awaitable[None]] = _kept
) -> tuple[bytes, str, ExtractedDocument]:
    """The file, its type and what it says, when it is this sender's turn. The
    files of everybody still waiting would fill the memory."""
    async with apart.turns.take(sender):
        await still_there()
        content = await file.read(get_settings().resume_max_upload_bytes + 1)
        return content, *await read_document(content)


async def read_document(content: bytes) -> tuple[str, ExtractedDocument]:
    settings = get_settings()
    rejection = validate_upload(
        head=content[: settings.resume_sniff_bytes],
        size_bytes=len(content),
        max_bytes=settings.resume_max_upload_bytes,
        allowed=settings.resume_allowed_mime_types,
    )
    if rejection:
        raise UploadRejectedError(code=rejection.code, params={"detail": rejection.detail})
    mime = sniff_mime(content[: settings.resume_sniff_bytes])
    assert mime is not None  # validate_upload has already rejected unknown content
    parser = apart.ApartResumeParser()
    extracted = await asyncio.to_thread(parser.extract, content=content, mime=mime)
    return mime, readable(extracted)


async def preview(
    file: Upload,
    session: AsyncSession | None = None,
    *,
    sender: str,
    still_there: Callable[[], Awaitable[None]] = _kept,
) -> dict[str, Any]:
    """`still_there` raises when the sender has hung up. Nothing is kept here,
    so a file nobody waits for any more is not read and not paid for."""
    _, _, extracted = await read_upload(file, sender=sender, still_there=still_there)
    await still_there()
    facts = await extract_career(extracted.text)
    if session is not None:
        # The catalogue's options, as the signed-in prefill does
        # (`education_taxonomy.service.match_education`). Reading the
        # catalogue needs no account.
        from app.modules.education_taxonomy.service import match_education

        facts = await match_education(session, facts)
    values = facts.model_dump()
    full_name = values.pop("full_name")
    email = values.pop("email")
    # No original bytes, user record, resume version, or scoring event is stored.
    return {"full_name": full_name, "email": email, "details": values}


async def intake(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    file: Upload,
    filename: str | None = None,
) -> ResumeVersion:
    async with connection_given_back(session):
        content, mime, extracted = await read_upload(file, sender=str(user_id))
        settings = get_settings()
        file_id = uuid.uuid4()
        key = upload_key(user_id=user_id, upload_id=file_id)
        await asyncio.to_thread(
            storage.get_s3_client().put_object,
            Bucket=settings.s3_bucket_resumes,
            Key=key,
            Body=content,
            ContentType=mime,
        )
        scanner = get_document_scanner(settings)
        scan_status = await scanner.scan(bucket=settings.s3_bucket_resumes, key=key)
        # This intake reads the file in the request, so with a scanner on it
        # waits -- briefly -- for the verdict rather than reading bytes nobody
        # has checked (BP-36). Too slow, and the upload is refused as retryable.
        waited = 0.0
        while (
            settings.resume_scan_enabled
            and scan_status == "PENDING"
            and waited < settings.resume_scan_wait_seconds
        ):
            await asyncio.sleep(2.0)
            waited += 2.0
            scan_status = await scanner.scan(bucket=settings.s3_bucket_resumes, key=key)
        if settings.resume_scan_enabled and scan_status == "PENDING":
            await storage.delete_object(bucket=settings.s3_bucket_resumes, key=key)
            raise UploadRejectedError(code="resume_scan_pending")
        if not may_process(scan_status, scanning_enabled=settings.resume_scan_enabled):
            await storage.delete_object(bucket=settings.s3_bucket_resumes, key=key)
            raise UploadRejectedError(code="resume_scan_blocked")
        # Before any row is written: the model call is the slow part of this
        # request, and it never fails it (`resume/structuring.py`).
        structured = await structure_resume(extracted.text, settings=settings)
    await repository.create_resume_file(
        session,
        resume_file_id=file_id,
        user_id=user_id,
        s3_key=key,
        mime=mime,
        size_bytes=len(content),
        scan_status=scan_status,
        original_filename=clean_filename(filename),
    )
    row = await repository.create_version(
        session,
        user_id=user_id,
        source="UPLOAD",
        resume_file_id=file_id,
        parsed={
            "raw_text": extracted.text,
            "page_count": extracted.page_count,
            "hidden_text": extracted.hidden.as_stored(),
            "extractor": {"parser": extracted.parser, "parser_version": extracted.parser_version},
            STRUCTURED_KEY: structured,
        },
    )
    from app.modules.candidate.name_check import check_upload

    await check_upload(session, row)
    await repository.set_parse_status(session, resume_file_id=file_id, status="DONE")
    await emit(
        session,
        event_type="resume.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "UPLOAD"},
    )
    return row
