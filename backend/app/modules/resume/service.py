"""resume - business rules and transaction boundaries

Upload, parse jobs, versions, review and confirm.

Services own the transaction. They never touch `Request`, and anything that
reveals private data writes its audit row on the same session before the
transaction closes.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.db import connection_given_back
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationError
from app.core.logging import get_logger
from app.core.outbox import emit
from app.modules.resume import apart, domain, repository
from app.modules.resume.domain import (
    DEFAULT_SCORING_INTERVAL,
    ScoringInterval,
    ScoringIntervalError,
    build_edited_parsed,
    clean_filename,
    next_scoring_at,
    refuse_version_change,
    scoring_interval_from_config,
    sniff_mime,
    upload_key,
    validate_upload,
)
from app.modules.resume.events import MODULE
from app.modules.resume.parser import (
    MAX_PAGES,
    MAX_TEXT_CHARS,
    DocumentTooLongError,
    UnreadableDocumentError,
)
from app.modules.resume.scanner import get_document_scanner
from app.modules.resume.schemas import (
    ManualResumeRequest,
    ResumeEditRequest,
    SharedResumeSection,
    SharedResumeView,
)
from app.modules.resume.sections import split_sections
from app.modules.resume.structuring import SCHEMA_VERSION as STRUCTURED_SCHEMA_VERSION
from app.modules.resume.structuring import STORED_KEY as STRUCTURED_KEY
from app.modules.resume.structuring import (
    StructuredResume,
    StructuredStatus,
    structure_resume,
    structured_view,
)
from app.settings import Settings, get_settings

logger = get_logger(__name__)


class UploadNotFoundError(NotFoundError):
    """Completing or reading an upload that is not there."""

    code = "resume_upload_not_found"
    title = "Upload not found"


class UploadRejectedError(ValidationError):
    """The stored object is not an acceptable resume.

    Carries the domain's reason code so the client renders the right localised
    message rather than a sentence written here.
    """

    code = "resume_upload_rejected"
    title = "Upload rejected"


class VersionNotFoundError(NotFoundError):
    """A version that is not there, or is not the caller's.

    Deliberately the same error either way: 404 rather than 403, because a 403
    would confirm that another candidate's version exists.
    """

    code = "resume_version_not_found"
    title = "Resume version not found"


class VersionSupersededError(ConflictError):
    """Editing or confirming a version that a newer one has replaced."""

    code = "resume_version_superseded"
    title = "Resume version superseded"


class BuiltVersionEditError(ConflictError):
    """Correcting a resume made in the resume builder (2026-10-13).

    An edit carries the version's file forward, and a built version's file is
    the PDF drawn from its content: corrected here, the PDF an employer
    receives would no longer say what the version does. The builder is where
    a built resume is edited; using it again writes a new version and a new
    PDF together.
    """

    code = "resume_version_built"
    title = "Edit this resume in the resume builder"


class ResumeNotConfirmedError(ConflictError):
    """**The confirm gate, refusing** (SRS 1.4.4).

    Raised when something asks for a scorable resume and the candidate has
    reviewed none. It is a 409 rather than a 404 because the distinction
    matters to the client: a resume exists, it simply has not been through the
    gate, and the action that fixes it is confirming rather than uploading.
    """

    code = "resume_not_confirmed"
    title = "No confirmed resume"


class ScoringCooldownError(ConflictError):
    """A confirmation sends a resume to scoring, and a candidate gets one per
    `resume.scoring_interval`. Uploading and correcting stay open; only the
    confirm waits. `params` carry `next_scoring_at` and `interval_days` for
    the client's copy."""

    code = "resume_scoring_cooldown"
    title = "Your resume can be scored again later"


class ScoringIntervalInvalidError(AppError):
    """The `resume.scoring_interval` row is malformed. A 500, never the
    default: a bad row must not silently decide how often people are scored."""

    code = "resume_scoring_interval_invalid"
    title = "Scoring interval is misconfigured"


#: The `config_values` key replacing `DEFAULT_SCORING_INTERVAL`:
#: `{"days": n}`, 0 (off) to 365.
SCORING_INTERVAL_CONFIG_KEY: Final = "resume.scoring_interval"


@dataclass(frozen=True, slots=True)
class ScoringWindow:
    """When this candidate may next send a resume to scoring."""

    interval_days: int
    last_confirmed_at: datetime | None
    #: None when a confirmation is allowed now.
    next_scoring_at: datetime | None
    remaining: int | None = None
    resets_at: datetime | None = None


def allowance_month(start: datetime, end: datetime, now: datetime) -> tuple[datetime, datetime]:
    from app.modules.subscriptions.domain import add_months

    months = (now.year - start.year) * 12 + now.month - start.month
    if months and add_months(start, months) > now:
        months -= 1
    return (add_months(start, months) if months else start, min(end, add_months(start, months + 1)))


async def score_in_progress(session: AsyncSession, *, user_id: uuid.UUID) -> bool:
    """Whether this candidate is waiting for a score they asked for. False when
    they never confirmed a resume, and when the request failed for good and its
    update was given back: nothing is coming until they ask again."""
    version = await repository.latest_confirmed_version(session, user_id=user_id)
    return version is not None and not await can_retry_score(session, version_id=version.id)


async def can_retry_score(session: AsyncSession, *, version_id: uuid.UUID) -> bool:
    usage = await repository.usage_for(session, version_id)
    return usage is not None and usage.state == "FAILED"


async def finish_score_request(
    session: AsyncSession, *, version_id: uuid.UUID, success: bool
) -> None:
    usage = await repository.usage_for(session, version_id)
    if usage and usage.state == "PENDING":
        usage.state = "COMPLETED" if success else "FAILED"
        await session.flush()


async def lock_score_work(
    session: AsyncSession, *, user_id: uuid.UUID, version_id: uuid.UUID
) -> bool:
    await repository.lock_confirmations(session, user_id=user_id)
    usage = await repository.usage_for(session, version_id)
    return usage is None or (usage.user_id == user_id and usage.state != "FAILED")


async def load_scoring_interval(session: AsyncSession, *, now: datetime) -> ScoringInterval:
    """The interval in force at `now`: the latest config row, else the code default."""
    row = await repository.current_config(session, key=SCORING_INTERVAL_CONFIG_KEY, now=now)
    if row is None:
        return DEFAULT_SCORING_INTERVAL
    try:
        return scoring_interval_from_config(row.value, version=f"config-v{row.version}")
    except ScoringIntervalError as exc:
        logger.error("resume_scoring_interval_invalid", config_version=row.version, error=str(exc))
        raise ScoringIntervalInvalidError() from exc


async def scoring_window(
    session: AsyncSession, *, user_id: uuid.UUID, now: datetime | None = None
) -> ScoringWindow:
    """Read-only: what the confirm gate would say about timing right now."""
    now = now or datetime.now(UTC)
    last = await repository.last_confirmed_at(session, user_id=user_id)
    period = await repository.subscription_period(session, user_id)
    if period:
        start, end = allowance_month(*period, now)
        remaining = max(0, 10 - await repository.credits_used(session, user_id, start, end))
        return ScoringWindow(
            interval_days=0 if remaining else 1,
            last_confirmed_at=last,
            next_scoring_at=None if remaining else end,
            remaining=remaining,
            resets_at=end,
        )
    # Legacy internal callers without a subscription retain the interval policy.
    # The HTTP confirmation route still requires an active entitlement.
    interval = await load_scoring_interval(session, now=now)
    return ScoringWindow(
        interval_days=interval.days,
        last_confirmed_at=last,
        next_scoring_at=next_scoring_at(last_confirmed_at=last, interval=interval, now=now),
    )


async def issue_upload_ticket(
    *, user_id: uuid.UUID, settings: Settings | None = None
) -> tuple[uuid.UUID, str, int]:
    """Presign a PUT. **Writes nothing.**

    This is the transaction boundary the plan asks for, expressed as an
    absence: no row exists until bytes have arrived and passed validation, so
    a failed or abandoned upload cannot leave a partial `resume_files` record
    behind. What an abandoned one leaves is a file under
    `storage.UPLOAD_PREFIX`, where nothing reads it and a bucket rule can
    expire it: a resume we keep is never stored there.
    """
    settings = settings or get_settings()
    upload_id = uuid.uuid4()
    key = upload_key(user_id=user_id, upload_id=upload_id)
    url = await storage.presign_put(
        bucket=settings.s3_bucket_resumes,
        key=storage.incoming_key(key),
        expires_in=settings.presigned_url_ttl_seconds,
    )
    return upload_id, url, settings.presigned_url_ttl_seconds


async def complete_upload(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    upload_id: uuid.UUID,
    filename: str | None = None,
    settings: Settings | None = None,
) -> tuple[uuid.UUID, str, str]:
    """Validate what was actually stored, then record it -- in that order.

    Everything that can refuse the upload happens before the first write, so
    the row and its event are one atomic unit on the caller's transaction.

    Nothing is trusted from the client: the key is rebuilt from the
    authenticated user, the size is read from S3 rather than accepted, and the
    type is sniffed from the stored bytes. Those bytes are first moved out of
    the upload link's reach (`storage.take_upload`), so the file that is
    checked here is the one that is parsed, scored and opened later.

    Completing the same upload twice returns the existing row instead of
    creating a second one -- the row id IS the upload id, so a retried request
    is naturally idempotent.

    `filename` is the name the candidate's device gave the file, kept as a
    label for their history (`domain.clean_filename`) and trusted for
    nothing. A retry does not rename the row.
    """
    settings = settings or get_settings()
    bucket = settings.s3_bucket_resumes
    key = upload_key(user_id=user_id, upload_id=upload_id)

    await repository.lock_upload(session, upload_id=upload_id)
    existing = await repository.get_resume_file(session, resume_file_id=upload_id, user_id=user_id)
    if existing is not None:
        # The row's own state, not an assumed QUEUED. A client that retries
        # the completion after the worker has already run would otherwise be
        # told to start polling something that finished -- or, worse, told
        # QUEUED for a parse that has permanently failed.
        return existing.id, existing.scan_status, existing.parse_status

    max_bytes = settings.resume_max_upload_bytes
    size_bytes = await storage.take_upload(bucket=bucket, key=key, max_bytes=max_bytes)
    if size_bytes is None:
        raise UploadNotFoundError()

    head = await storage.read_head_bytes(bucket=bucket, key=key, count=settings.resume_sniff_bytes)
    rejection = validate_upload(
        head=head,
        size_bytes=size_bytes,
        max_bytes=max_bytes,
        allowed=settings.resume_allowed_mime_types,
    )
    if rejection is not None:
        # Remove the object before refusing. A rejected file left in the
        # bucket is storage we pay for and personal data we hold under DPDP
        # with no lawful reason to.
        await storage.delete_object(bucket=bucket, key=key)
        logger.info("upload_rejected", reason=rejection.code, user_id=str(user_id))
        raise UploadRejectedError(code=rejection.code, params={"detail": rejection.detail})

    mime = sniff_mime(head) or "application/octet-stream"
    scan_status = await get_document_scanner(settings).scan(bucket=bucket, key=key)

    row = await repository.create_resume_file(
        session,
        resume_file_id=upload_id,
        user_id=user_id,
        s3_key=key,
        mime=mime,
        size_bytes=size_bytes,
        scan_status=scan_status,
        original_filename=clean_filename(filename),
    )

    # Emitted on the same transaction as the row. The relay publishes only
    # after that commits, so a rolled-back upload can never queue a parse job
    # for a row that does not exist.
    await emit(
        session,
        event_type=f"{MODULE}.file_uploaded",
        aggregate_type="resume_file",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "mime": mime, "scan_status": scan_status},
    )
    return row.id, scan_status, row.parse_status


def _refuse_overlong(text: str) -> None:
    """Typed text has the ceiling an uploaded file has. It is refused before a
    model is paid to read it, and never cut short and scored."""
    if len(text) > MAX_TEXT_CHARS:
        raise DocumentTooLongError(params={"max_pages": MAX_PAGES})


async def create_pasted_version(session: AsyncSession, *, user_id: uuid.UUID, text: str) -> Any:
    """The paste-text path. No file, no scan, no OCR -- the text is the input.

    It arrives already normalised: `PasteTextRequest` does that on the way in,
    once, so what is scored is exactly what is stored (invariant 1).
    """
    _refuse_overlong(text)
    async with connection_given_back(session):
        structured = await structure_resume(text)
    row = await repository.create_version(
        session,
        user_id=user_id,
        source="PASTE",
        parsed={
            "raw_text": text,
            "extractor": {"parser": "paste", "parser_version": "1"},
            STRUCTURED_KEY: structured,
        },
    )
    await emit(
        session,
        event_type=f"{MODULE}.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "PASTE"},
    )
    return row


async def create_manual_version(
    session: AsyncSession, *, user_id: uuid.UUID, payload: ManualResumeRequest
) -> Any:
    """The structured-form path (PRD 4.2), for candidates with no file.

    Stored in the same `parsed` shape a parser produces, so scoring has one
    input format rather than three.
    """
    row = await repository.create_version(
        session,
        user_id=user_id,
        source="MANUAL",
        parsed={
            "full_name": payload.full_name,
            "headline": payload.headline,
            "experience": [e.model_dump() for e in payload.experience],
            "education": [e.model_dump() for e in payload.education],
            "skills": list(payload.skills),
            "extractor": {"parser": "manual", "parser_version": "1"},
        },
    )
    await emit(
        session,
        event_type=f"{MODULE}.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "MANUAL"},
    )
    return row


async def create_document_version(
    session: AsyncSession, *, user_id: uuid.UUID, document: StructuredResume
) -> Any:
    """A full manual resume, preserved without an AI structuring round trip."""
    from app.modules.resume.document import document_payload

    parsed = document_payload(document)
    parsed["extractor"] = {"parser": "manual_document", "parser_version": "1"}
    row = await repository.create_version(session, user_id=user_id, source="MANUAL", parsed=parsed)
    await emit(
        session,
        event_type=f"{MODULE}.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "MANUAL"},
    )
    return row


async def create_builder_version(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    fields: dict[str, Any],
    structured: dict[str, Any],
    pdf: bytes,
    extractor: dict[str, Any],
    filename: str | None = None,
) -> Any:
    """The resume-builder path (2026-10-13): a version and its PDF, together.

    * `fields` -- what Layer 1 reads, in the manual form's shape: rendered to
      text by `resume.structured_text.render_structured_resume`, as a form-built
      version always has been. No `raw_text`, so no name or contact reaches
      the scored text.
    * `structured` -- the builder's document, stored as this version's
      display view under `STRUCTURED_KEY`. Typed by the candidate rather than
      read by a model, so it is `READY` with no model named. Never scored.
    * `pdf` -- the document the candidate saw, stored as the version's file,
      so an employer who opens them receives exactly that. We drew it, so
      there is nothing to scan and nothing to parse: the file is `CLEAN` and
      `DONE` from the start, and no parse event is emitted.

    Unconfirmed, like every new version. Scoring waits for the confirm gate.
    """
    settings = get_settings()
    file_id = uuid.uuid4()
    key = upload_key(user_id=user_id, upload_id=file_id)
    await storage.put_object(
        bucket=settings.s3_bucket_resumes, key=key, body=pdf, content_type="application/pdf"
    )
    await repository.create_resume_file(
        session,
        resume_file_id=file_id,
        user_id=user_id,
        s3_key=key,
        mime="application/pdf",
        size_bytes=len(pdf),
        scan_status="CLEAN",
        original_filename=clean_filename(filename),
    )
    await repository.set_parse_status(session, resume_file_id=file_id, status="DONE")
    row = await repository.create_version(
        session,
        user_id=user_id,
        source="BUILDER",
        resume_file_id=file_id,
        parsed={
            **fields,
            "extractor": extractor,
            STRUCTURED_KEY: {
                "status": "READY",
                "reason": "typed_by_candidate",
                "data": structured,
                "model_id": None,
                "prompt_version": None,
                "schema_version": STRUCTURED_SCHEMA_VERSION,
            },
        },
    )
    await emit(
        session,
        event_type=f"{MODULE}.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "BUILDER"},
    )
    return row


async def get_file_status(
    session: AsyncSession, *, user_id: uuid.UUID, resume_file_id: uuid.UUID
) -> tuple[Any, Any]:
    """Status for one upload, scoped to its owner.

    A miss raises 404 even when the file exists for someone else -- a 403
    would confirm that it does.
    """
    row = await repository.get_resume_file(session, resume_file_id=resume_file_id, user_id=user_id)
    if row is None:
        raise UploadNotFoundError()
    version = await repository.latest_version_for_file(session, resume_file_id=row.id)
    return row, version


# ---------------------------------------------------------------------------
# Review, edit, confirm (SRS 1.4.4)
# ---------------------------------------------------------------------------
#: How much history one candidate can read back. Generous -- a candidate with
#: more corrections than this still gets the newest ones, which is what the
#: screen shows -- but bounded, because an unbounded list is a response size
#: decided by whoever is most persistent.
MAX_VERSION_HISTORY: int = 50
#: How many resumes the history lists (2026-12-11). Older ones are only left
#: off the list, never deleted: past scores are replayed from them.
MAX_FILE_HISTORY: int = 10


async def list_versions(session: AsyncSession, *, user_id: uuid.UUID) -> list[tuple[Any, bool]]:
    """The candidate's version history, newest first, each with whether a
    newer version has replaced it.

    The supersession flag is derived from the chain rather than stored: every
    version whose id appears as some other version's `supersedes_id` has been
    replaced. Computed here over one already-fetched page, so it costs no
    extra query -- and a stored flag would be a second source of truth able to
    disagree with the links.
    """
    rows = await repository.list_versions(session, user_id=user_id, limit=MAX_VERSION_HISTORY)
    superseded = {r.supersedes_id for r in rows if r.supersedes_id is not None}
    return [(row, row.id in superseded) for row in rows]


@dataclass(frozen=True, slots=True)
class VersionEntry:
    """One row of the version history, with what the list screen needs
    beside the version itself."""

    version: Any
    superseded: bool
    #: The saved primary resume. Scoring is independent.
    current: bool
    #: The file's name, when the version has a file that kept one.
    filename: str | None


async def version_history(session: AsyncSession, *, user_id: uuid.UUID) -> list[VersionEntry]:
    """`list_versions`, with which one is current and each file's name.

    A reviewed save takes precedence over the legacy confirmed resume.
    """
    rows = await list_versions(session, user_id=user_id)
    current_id = await repository.primary_id(session, user_id=user_id)
    if current_id is None:
        latest = await repository.latest_confirmed_version(session, user_id=user_id)
        current_id = latest.id if latest else None
    if current_id and all(row.id != current_id for row, _ in rows):
        primary = await repository.get_version(
            session, user_id=user_id, resume_version_id=current_id
        )
        if primary:
            rows.append(
                (
                    primary,
                    await repository.successor_of(session, resume_version_id=primary.id)
                    is not None,
                )
            )
    files = await repository.files_by_id(
        session,
        user_id=user_id,
        resume_file_ids=list({row.resume_file_id for row, _ in rows if row.resume_file_id}),
    )
    return [
        VersionEntry(
            version=row,
            superseded=superseded,
            current=row.id == current_id,
            filename=(
                files[row.resume_file_id].original_filename if row.resume_file_id in files else None
            ),
        )
        for row, superseded in rows
    ]


@dataclass(frozen=True, slots=True)
class FileEntry:
    """One file in the candidate's list of resumes, and what became of it."""

    file: Any
    #: The newest version made from it (its upload, or the latest correction
    #: of that), or None when it was never read -- failed, blocked, or queued.
    latest_version: Any | None
    #: Its versions include the one a score is computed from now.
    current: bool
    #: UPLOAD for a file the candidate sent; BUILDER for one the builder drew.
    origin: str


async def file_history(session: AsyncSession, *, user_id: uuid.UUID) -> list[FileEntry]:
    """The candidate's resumes as files, newest first (2026-10-22): the
    newest `MAX_FILE_HISTORY`, and always the one being scored.

    One row per document rather than per version: an upload and its
    corrections are one resume to the person who sent it. A file that never
    produced a version is listed too, with its parse state, so the history
    says an upload failed rather than silently missing it.
    """
    saved = await repository.primary_id(session, user_id=user_id)
    current = (
        await repository.get_version(session, user_id=user_id, resume_version_id=saved)
        if saved
        else await repository.latest_confirmed_version(session, user_id=user_id)
    )
    current_file = current.resume_file_id if current is not None else None
    files = await repository.list_files(session, user_id=user_id, limit=MAX_FILE_HISTORY)
    if current_file is not None and current_file not in {f.id for f in files}:
        # The scored resume is older than all of these, so it takes the last place.
        scored = await repository.files_by_id(
            session, user_id=user_id, resume_file_ids=[current_file]
        )
        files = [*files[: MAX_FILE_HISTORY - 1], *scored.values()]
    versions = await repository.versions_of_files(
        session, user_id=user_id, resume_file_ids=[f.id for f in files]
    )
    newest: dict[uuid.UUID, Any] = {}
    for version in versions:  # newest first: keep the first seen per file
        if version.resume_file_id is not None:
            newest.setdefault(version.resume_file_id, version)
    return [
        FileEntry(
            file=f,
            latest_version=newest.get(f.id),
            current=current_file is not None and f.id == current_file,
            origin=(
                "BUILDER"
                if (v := newest.get(f.id)) is not None and v.source == "BUILDER"
                else "UPLOAD"
            ),
        )
        for f in files
    ]


async def saved_primary(session: AsyncSession, *, user_id: uuid.UUID) -> Any:
    primary_id = await repository.primary_id(session, user_id=user_id)
    if primary_id is None:
        return None
    return await repository.get_version(session, user_id=user_id, resume_version_id=primary_id)


async def onboarding_versions(
    session: AsyncSession, *, user_id: uuid.UUID
) -> tuple[tuple[uuid.UUID, datetime] | None, bool]:
    """Include a newer upload even when history has a saved primary."""
    newest = await repository.newest_text_version(session, user_id=user_id)
    confirmed = await repository.last_confirmed_at(session, user_id=user_id)
    return newest, confirmed is not None


async def newest_text_version(
    session: AsyncSession, *, user_id: uuid.UUID
) -> tuple[uuid.UUID, datetime] | None:
    """`(id, created_at)` of the newest CV read from text, confirmed or not;
    never a built or form-built version. The resume builder compares it with
    when its draft last caught up. Owner-scoped, ids only."""
    primary = await saved_primary(session, user_id=user_id)
    if primary and isinstance(primary.parsed.get("raw_text"), str):
        return primary.id, primary.created_at
    return await repository.newest_text_version(session, user_id=user_id)


async def get_version_for_review(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> tuple[Any, bool]:
    """**The review step.** Returns the version and whether it is superseded.

    This is the read that makes the confirm gate meaningful: a candidate
    cannot meaningfully confirm content they have not been shown.
    """
    row = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if row is None:
        raise VersionNotFoundError()
    successor = await repository.successor_of(session, resume_version_id=row.id)
    return row, successor is not None


async def edit_version(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    resume_version_id: uuid.UUID,
    payload: ResumeEditRequest,
) -> Any:
    """A correction. **Creates a version; never updates one.**

    The new row is deliberately *unconfirmed* even when the version it
    supersedes was confirmed. Inheriting confirmation would turn editing into
    a way to change scored content without anyone reviewing it -- which is
    precisely the gate SRS 1.4.4 puts in the way, reached through a side door.

    The file link is carried forward so an edited version still points at the
    document it came from, and `extractor` records that a human touched it.
    """
    previous = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if previous is None:
        raise VersionNotFoundError()

    successor = await repository.successor_of(session, resume_version_id=previous.id)
    refusal = refuse_version_change(is_superseded=successor is not None)
    if refusal is not None:
        raise VersionSupersededError(code=refusal.code, params={"detail": refusal.detail})
    if (
        previous.resume_file_id
        and previous.source != "BUILDER"
        and (
            payload.structured_resume is not None
            or payload.structured is not None
            or payload.edited_text() != previous.parsed.get("raw_text")
        )
    ):
        raise ConflictError(
            code="uploaded_resume_read_only",
            title="Upload a replacement or use the resume builder.",
        )
    if previous.source == "BUILDER":
        raise BuiltVersionEditError()

    replacement: dict[str, Any]
    if payload.structured_resume is not None:
        from app.modules.resume.document import document_payload

        replacement = document_payload(payload.structured_resume)
    elif payload.structured is not None:
        replacement = {
            "full_name": payload.structured.full_name,
            "headline": payload.structured.headline,
            "experience": [e.model_dump() for e in payload.structured.experience],
            "education": [e.model_dump() for e in payload.structured.education],
            "skills": list(payload.structured.skills),
        }
    else:
        # `text` or `sections`: the schema guarantees exactly one shape was
        # sent, and a section edit is stored as the text it assembles to.
        # The corrected text is structured afresh: a structured view carried
        # over from the version being replaced would show what was corrected.
        edited = payload.edited_text() or ""
        _refuse_overlong(edited)
        async with connection_given_back(session):
            structured = await structure_resume(edited)
        replacement = {"raw_text": edited, STRUCTURED_KEY: structured}

    parsed = build_edited_parsed(previous_parsed=previous.parsed, replacement=replacement)

    try:
        row = await repository.create_version(
            session,
            user_id=user_id,
            source="EDIT",
            parsed=parsed,
            resume_file_id=previous.resume_file_id,
            supersedes_id=previous.id,
        )
    except IntegrityError as exc:
        # Two edits of the same version raced. The unique index caught the one
        # that lost; translate it into the same 409 the sequential path gives,
        # so a client sees one behaviour rather than a 409 or a 500 depending
        # on timing.
        raise VersionSupersededError(
            code="resume_version_superseded",
            params={"detail": "This version was edited by another request."},
        ) from exc

    await emit(
        session,
        event_type=f"{MODULE}.version_created",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": "EDIT", "supersedes": str(previous.id)},
    )
    return row


async def confirm_version(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> tuple[Any, bool]:
    """**The confirm gate** (SRS 1.4.4). Returns the version, and whether this
    call found it already confirmed.

    Confirming is the moment a candidate takes responsibility for what will be
    scored, so the order is not arbitrary: existence first (404), then
    supersession (409), then the latch. Confirming something the candidate has
    already replaced would make stale content scorable.

    Re-confirming is a retry, not an error. The latch reports the original
    timestamp rather than moving it -- when the candidate approved the content
    is a fact about them, not about how many times their phone lost signal
    mid-request.

    A paid confirmation reserves one monthly credit under a candidate lock.
    A terminal failure releases it and allows a retry of the same version.
    """
    await repository.lock_confirmations(session, user_id=user_id)
    existing = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if existing is None:
        raise VersionNotFoundError()

    successor = await repository.successor_of(session, resume_version_id=existing.id)
    refusal = refuse_version_change(is_superseded=successor is not None)
    if refusal is not None:
        raise VersionSupersededError(code=refusal.code, params={"detail": refusal.detail})

    if existing.confirmed_at is not None:
        usage = await repository.usage_for(session, existing.id)
        if not usage or usage.state != "FAILED":
            return existing, True

    window = await scoring_window(session, user_id=user_id)
    if window.next_scoring_at is not None:
        raise ScoringCooldownError(
            params={
                "next_scoring_at": window.next_scoring_at.isoformat(),
                "interval_days": window.interval_days,
            }
        )

    row = (
        existing
        if existing.confirmed_at is not None
        else await repository.confirm_version(
            session, resume_version_id=resume_version_id, user_id=user_id
        )
    )
    if row is None:  # pragma: no cover - only reachable under a concurrent confirm
        # Lost a race with another confirm. That request won and the version
        # is confirmed, which is the outcome this caller asked for -- so this
        # is an idempotent retry, not a failure.
        refreshed = await repository.get_version(
            session, resume_version_id=resume_version_id, user_id=user_id
        )
        if refreshed is None or refreshed.confirmed_at is None:
            raise VersionNotFoundError()
        return refreshed, True

    if window.remaining is not None:
        await repository.reserve(session, user_id, row.id)

    # **This is the event scoring consumes, and `version_created` is not.**
    # Wiring recalculation to version creation would score every parse and
    # every correction the moment it landed -- the confirm gate bypassed by
    # subscribing to the wrong event. Pinned by
    # tests/invariants/test_confirm_gate.py.
    await emit(
        session,
        event_type=f"{MODULE}.version_confirmed",
        aggregate_type="resume_version",
        aggregate_id=row.id,
        payload={"user_id": str(user_id), "source": row.source},
    )
    from app.modules.notifications.outcomes import record as record_marketing_action

    await record_marketing_action(session, user_id, "resume", at=row.confirmed_at)
    logger.info("resume_version_confirmed", resume_version_id=str(row.id))
    return row, False


async def declared_name(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> str | None:
    """The name the candidate typed on the structured form, or None.

    For a profile an employer has opened. **Only the form carries a
    name.** Uploaded and pasted CVs are stored as text, and a name guessed
    from a first line would put the wrong name in front of an employer, so
    none is guessed. The version passed is the one a score was computed from,
    which the confirm gate has already let through.
    """
    row = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    name = (row.parsed or {}).get("full_name") if row is not None else None
    if not isinstance(name, str) or not name.strip():
        return None
    return name.strip()


async def get_scorable_version(session: AsyncSession, *, user_id: uuid.UUID) -> Any:
    """**The only supported way to obtain a resume to score** (SRS 1.4.4).

    Scoring cannot reach `repository` -- the `module-privacy` contract stops
    one module importing another's data access -- so this is the door, and the
    gate is on this side of it. No confirmed version raises rather than
    returning something a caller might score by forgetting to check.
    """
    row = await repository.latest_confirmed_version(session, user_id=user_id)
    if row is None:
        raise ResumeNotConfirmedError()
    return row


def shared_fields(parsed: object) -> dict[str, Any]:
    """A form-built CV's fields for someone other than its owner: empty for a
    version with text, and never the extractor's provenance block or the stored
    structured document (that goes out once, as `structured_resume`)."""
    if not isinstance(parsed, dict) or isinstance(parsed.get("raw_text"), str):
        return {}
    return {k: v for k, v in parsed.items() if k not in ("extractor", STRUCTURED_KEY)}


async def shared_resume(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    resume_version_id: uuid.UUID,
    settings: Settings | None = None,
) -> SharedResumeView | None:
    """The version a score was built from, for showing to someone other than
    its owner (an employer who opened the candidate), or None.

    **Confirmed versions only** (SRS 1.4.4): an unconfirmed version is what
    the candidate has not yet checked, and it reaches nobody. Callers pass the
    version a score names, which is confirmed by construction; the check here
    keeps that true for a caller that passes anything else. `sections` is the
    review screen's view of the text, computed here and never stored. The
    caller audits; this only reads.
    """
    settings = settings or get_settings()
    row = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if row is None or row.confirmed_at is None:
        return None
    return await _shared_view(session, row=row, user_id=user_id, settings=settings)


async def discovery_resume(
    session: AsyncSession, *, user_id: uuid.UUID, assessed_id: uuid.UUID
) -> SharedResumeView | None:
    """Called only after the audited employer reveal. Never expose a pending upload."""
    from app.modules.integrity import service as integrity_service

    primary = await saved_primary(session, user_id=user_id)
    if primary is None or primary.id == assessed_id:
        return await shared_resume(session, user_id=user_id, resume_version_id=assessed_id)
    if await integrity_service.blocks_submission(session, parsed=primary.parsed):
        return None
    return await _shared_view(session, row=primary, user_id=user_id, settings=get_settings())


async def submitted_resume(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> SharedResumeView | None:
    """Application-only path. The audited application query supplies the pinned id."""
    row = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if row is None:
        return None
    return await _shared_view(session, row=row, user_id=user_id, settings=get_settings())


async def _shared_view(
    session: AsyncSession, *, row: Any, user_id: uuid.UUID, settings: Settings
) -> SharedResumeView:
    parsed = row.parsed if isinstance(row.parsed, dict) else {}
    body = parsed.get("raw_text")
    text = body if isinstance(body, str) else None
    file = (
        await repository.get_resume_file(
            session, resume_file_id=row.resume_file_id, user_id=user_id
        )
        if row.resume_file_id is not None
        else None
    )
    ttl = settings.presigned_url_ttl_seconds
    url = (
        await storage.presign_get(
            bucket=settings.s3_bucket_resumes,
            key=file.s3_key,
            expires_in=ttl,
            content_type=file.mime,
            filename="resume",
        )
        if file is not None
        else None
    )
    structured, structured_status, study_levels = await read_in_order(session, parsed)
    return SharedResumeView(
        version_id=row.id,
        source=row.source,
        confirmed_at=row.confirmed_at,
        text=text,
        sections=[
            SharedResumeSection(kind=s.kind, heading=s.heading, body=s.body)
            for s in (split_sections(text) if text is not None else [])
        ],
        fields=shared_fields(parsed),
        structured_resume=structured,
        structured_status=structured_status,
        study_levels=study_levels,
        file_url=url,
        file_mime=file.mime if file is not None else None,
        file_url_expires_at=datetime.now(UTC) + timedelta(seconds=ttl) if url else None,
    )


async def get_version_for_profile(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    resume_version_id: uuid.UUID,
) -> Any:
    """Owner-scoped reading before payment, independent of the confirm gate."""
    row = await repository.get_version(
        session, resume_version_id=resume_version_id, user_id=user_id
    )
    if row is None:
        raise VersionNotFoundError()
    return row


async def latest_version_for_profile(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> Any:
    """The newest version in this version's chain, owner-scoped.

    A client holding an older version of the same CV -- the one it uploaded,
    before a profile save or a correction superseded it -- means the CV, not
    that exact row. The chain cannot fork (unique `supersedes_id`), so
    following it is unambiguous, and it stays within the caller's versions.
    """
    row = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    while (
        successor := await repository.successor_of(session, resume_version_id=row.id)
    ) is not None:
        row = successor
    return row


async def original_filename(session: AsyncSession, *, user_id: uuid.UUID, version: Any) -> str:
    if version.resume_file_id:
        file = await repository.get_resume_file(
            session, resume_file_id=version.resume_file_id, user_id=user_id
        )
        if file and file.original_filename:
            return str(file.original_filename)
    return domain.download_filename(version_full_name(version.parsed))


async def profile_resume_file(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> dict[str, str | None]:
    """The version's original uploaded file (2026-11-23): a link that expires,
    its real type and the name it was uploaded under, so a download keeps
    the candidate's own format. All null for a version with no file.
    `download_filename` is what the client saves it as
    (`First_Last_BharatPath.<ext>`), whichever file it ends up saving."""
    url = await profile_resume_url(session, user_id=user_id, resume_version_id=resume_version_id)
    version = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    name = version_full_name(version.parsed)
    if url is None:
        return {
            "url": None,
            "mime": None,
            "filename": None,
            "download_filename": domain.download_filename(name),
        }
    assert version.resume_file_id is not None
    row = await repository.get_resume_file(
        session, resume_file_id=version.resume_file_id, user_id=user_id
    )
    # A link to an object that is gone would hand the client a storage error;
    # surface the failure instead of silently redrawing an uploaded file.
    if (
        row is None
        or await storage.head_object(bucket=get_settings().s3_bucket_resumes, key=row.s3_key)
        is None
    ):
        raise UploadNotFoundError()
    return {
        "url": url,
        "mime": row.mime,
        "filename": row.original_filename,
        "download_filename": domain.download_filename(name, mime=row.mime),
    }


def version_full_name(parsed: object) -> str | None:
    """The name on a version, for its download's file name only: the read
    CV's (the owner's own screen), else the form's."""
    document, _ = structured_view(parsed)
    if document is not None and document.full_name:
        return document.full_name
    name = parsed.get("full_name") if isinstance(parsed, dict) else None
    return name if isinstance(name, str) else None


async def version_download_filename(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> str:
    """`First_Last_BharatPath.pdf` for a rendered version."""
    version = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    return domain.download_filename(version_full_name(version.parsed))


async def profile_resume_url(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> str | None:
    version = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    if version.resume_file_id is None:
        return None
    row = await repository.get_resume_file(
        session, resume_file_id=version.resume_file_id, user_id=user_id
    )
    if row is None:
        raise UploadNotFoundError()
    settings = get_settings()
    return await storage.presign_get(
        bucket=settings.s3_bucket_resumes,
        key=row.s3_key,
        expires_in=settings.presigned_url_ttl_seconds,
        content_type=row.mime,
        filename="resume",
    )


async def profile_resume_preview(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID
) -> dict[str, Any]:
    version = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    parsed = version.parsed or {}
    text = parsed.get("raw_text", "")
    structured, structured_status = structured_view(parsed)
    # Beside whatever the preview draws: the fields the candidate reviews.
    fields = {
        "has_file": version.resume_file_id is not None,
        "structured_resume": structured.model_dump(mode="json") if structured else None,
        "structured_status": structured_status,
    }
    if version.resume_file_id is None:
        shown = {k: v for k, v in parsed.items() if k != STRUCTURED_KEY}
        return {"pages": [], "text": text or str(shown), "truncated": False, **fields}
    row = await repository.get_resume_file(
        session, resume_file_id=version.resume_file_id, user_id=user_id
    )
    if row is None:
        raise UploadNotFoundError()
    if row.mime != "application/pdf":
        return {"pages": [], "text": text, "truncated": False, **fields}
    settings = get_settings()
    # With no pages, clients open the original file. Never substitute a template.
    async with connection_given_back(session), apart.turns.take(str(user_id)):
        try:
            content = await storage.read_whole_object(
                bucket=settings.s3_bucket_resumes,
                key=row.s3_key,
                max_bytes=settings.resume_max_upload_bytes,
            )
        except storage.ObjectTooLargeError:
            logger.warning("resume_original_too_large", resume_file_id=str(row.id))
            return {"pages": [], "text": text, "truncated": False, **fields}
        if not content:
            logger.warning("resume_original_missing", resume_file_id=str(row.id))
            return {"pages": [], "text": text, "truncated": False, **fields}
        try:
            pages, truncated = await asyncio.to_thread(apart.draw, content)
        except (UnreadableDocumentError, OSError):
            logger.warning("resume_original_unreadable", resume_file_id=str(row.id))
            return {"pages": [], "text": text, "truncated": False, **fields}
    return {"pages": pages, "text": "", "truncated": truncated, **fields}


async def users_with_any_resume(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> set[uuid.UUID]:
    """For the incomplete-profile sweep: who has started a profile at
    all -- an upload, a paste or the form, confirmed or not. **Not a scoring
    read**: it says whether a version exists, never what one holds, so it does
    not go near the confirm gate."""
    return await repository.users_with_any_resume(session, user_ids=user_ids)


async def printed(session: AsyncSession, doc: dict[str, Any]) -> dict[str, Any]:
    """The document in the one order every reader sees. Only its own words
    decide it, so a PDF and every portal agree."""
    from app.modules.candidate import professional
    from app.modules.education_taxonomy.service import study_levels

    return professional.in_order(doc, await study_levels(session, doc["education"]))


async def study_headings(session: AsyncSession, education: list[dict[str, Any]]) -> list[str]:
    """What is written above each study, from the resume's own words only: a
    level the student chose privately is not said to anybody else."""
    from app.modules.education_taxonomy.domain import level_heading
    from app.modules.education_taxonomy.service import study_levels

    return [level_heading(level) for level in await study_levels(session, education)]


async def read_in_order(
    session: AsyncSession, parsed: object
) -> tuple[StructuredResume | None, StructuredStatus, list[str]]:
    """`structured_view` as anybody but its owner reads it: in the printed
    order, with a heading for each study."""
    document, status = structured_view(parsed)
    if document is None:
        return None, status, []
    shown = await printed(session, document.model_dump(mode="json"))
    headings = await study_headings(session, shown["education"])
    return StructuredResume.model_validate(shown), status, headings


async def render_review_document(
    session: AsyncSession, *, user_id: uuid.UUID, resume_version_id: uuid.UUID, preview: bool
) -> bytes | dict[str, Any]:
    """Render exactly the reviewed version, without saving a draft or scoring."""
    from app.modules.resume_builder import domain as builder_domain
    from app.modules.resume_builder import rendering

    version = await get_version_for_profile(
        session, user_id=user_id, resume_version_id=resume_version_id
    )
    parsed = version.parsed or {}
    document, _ = structured_view(parsed)
    if document is None:
        # Keep the read-only export available for legacy text resumes too.
        text = str(parsed.get("raw_text") or "")
        chunks = [text[index : index + 5000] for index in range(0, len(text), 5000)]
        document = StructuredResume(
            summary=chunks[0] if chunks else "",
            other_sections=[
                {"heading": "Resume details", "items": chunks[index : index + 60]}
                for index in range(1, len(chunks), 60)
            ],
        )
    extractor = parsed.get("extractor") or {}
    template = extractor.get("template_key", builder_domain.DEFAULT_TEMPLATE)
    if template not in builder_domain.TEMPLATE_KEYS:
        template = builder_domain.DEFAULT_TEMPLATE
    # The look the version was built with, when it was built; never the photo:
    # this re-draws the reviewed text, and the built PDF is the version's file.
    style = {"font": extractor.get("font"), "accent": extractor.get("accent")}
    view = builder_domain.template_view(await printed(session, document.model_dump(mode="json")))
    async with connection_given_back(session):
        if preview:
            pages, total = await rendering.preview(template, view, style=style)
            return {"pages": pages, "truncated": total > len(pages)}
        return await rendering.pdf(template, view, style=style)
