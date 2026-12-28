"""Parse an uploaded CV into a resume version.

Runs out of band because it is slow and can be expensive: reading a PDF takes
hundreds of milliseconds, and a scanned one goes to Textract for OCR, which
takes seconds and bills per page. Neither belongs on the request that uploaded
the file -- the endpoint returns 202 and this finishes the work.

**Idempotent by resume file id.** The outbox relays at-least-once, so this task
will be handed the same upload again. It creates a version only if that file
has none, because two versions of one upload would give a candidate two
different scores for a single CV.

**Every exit writes a terminal `parse_status`**, on the same transaction as
whatever else that exit did. That is what the client polls: without it the
only observable signal is whether a version exists, which cannot distinguish
"still working" from "this document will never parse" -- so a candidate whose
CV we cannot read waits on an endpoint that never changes.
"""

from __future__ import annotations

from typing import Any, Final

from app.core.logging import get_logger
from app.tasks.async_runner import run_async
from app.worker import celery_app

logger = get_logger(__name__)

#: How long one parse may run before its process is stopped (2026-12-24): more
#: than its waits together, 120 seconds for Textract and 180 for the model. A
#: `--pool=solo` worker, which is how it runs on Windows, stops nothing.
TIME_LIMIT_SECONDS: Final = 480

#: Celery puts a parse back in the queue when the process doing it dies or runs
#: out of time, every time. A file started this often without an end is the
#: reason itself, and is marked FAILED instead of started again.
MAX_STARTS: Final = 3
#: Longer than that many starts can take: the broker waits an hour before it
#: hands on what a lost worker held.
STARTS_KEPT_SECONDS: Final = 86_400


@celery_app.task(
    name="resume.parse",
    bind=True,
    max_retries=3,
    time_limit=TIME_LIMIT_SECONDS,
    # Out of time counts as a lost worker. Acknowledged, which is what Celery
    # does unless told, the upload would stay QUEUED with nothing to move it.
    acks_on_failure_or_timeout=False,
)
def parse_resume(self: Any, resume_file_id: str) -> dict[str, Any]:
    """Entry point. Retries on infrastructure failure, never on a bad file.

    A document we cannot read will not become readable on the third attempt,
    so it is recorded and left alone. Retrying it would burn Textract pages
    and leave the candidate waiting for an outcome that cannot change.
    """
    from app.tasks.retry_policy import retry_or_raise

    try:
        if run_async(_count_start(resume_file_id)) > MAX_STARTS:
            from app.modules.resume.parser import UnreadableDocumentError

            logger.error("parse_gave_up_never_ended", resume_file_id=resume_file_id)
            # Advice about the file: sent again, it would do the same.
            run_async(_mark_unavailable(resume_file_id, UnreadableDocumentError.code))
            return {"status": "gave_up"}
        return run_async(_parse(resume_file_id))
    except ScanStillPendingError as exc:
        retry_or_raise(self, exc, also=(ScanStillPendingError,))
        # Never scanned in time: the file was not read, and the candidate is
        # asked to upload again rather than left waiting.
        logger.error("parse_gave_up_scan_pending", resume_file_id=resume_file_id)
        run_async(_mark_unavailable(resume_file_id))
        raise
    except Exception as exc:
        # A transient fault (storage, Textract, the database) is retried with
        # backoff (BP-35). Out of attempts, or not transient, the upload is
        # marked FAILED so the candidate is told to try again rather than
        # waiting on a QUEUED nothing will move.
        retry_or_raise(self, exc)
        logger.error("parse_gave_up", resume_file_id=resume_file_id, error=type(exc).__name__)
        run_async(_mark_unavailable(resume_file_id))
        raise
    finally:
        # Not reached by a process that was killed, which is what is counted.
        run_async(_forget_starts(resume_file_id))


class ScanStillPendingError(Exception):
    """The malware scanner has not reported on this file yet. Retryable."""


#: The `parse_error_code` of an upload the worker could not finish because
#: something of ours kept failing -- not the document's fault, so the client
#: invites a retry rather than a different file.
PARSE_UNAVAILABLE = "resume_parse_unavailable"


async def _count_start(resume_file_id: str) -> int:
    """How often this file was started since it last came to an end, this time
    included. With no Redis there is no count, and the parse goes ahead."""
    from app.core.cache import get_redis

    key = f"resume-parse-starts:{resume_file_id}"
    try:
        starts = int(await get_redis().incr(key))
        await get_redis().expire(key, STARTS_KEPT_SECONDS)
        return starts
    except Exception:
        logger.warning("parse_start_not_counted", resume_file_id=resume_file_id)
        return 0


async def _forget_starts(resume_file_id: str) -> None:
    from app.core.cache import get_redis

    try:
        await get_redis().delete(f"resume-parse-starts:{resume_file_id}")
    except Exception:
        logger.warning("parse_starts_not_forgotten", resume_file_id=resume_file_id)


async def _mark_unavailable(resume_file_id: str, code: str = PARSE_UNAVAILABLE) -> None:
    import uuid

    from app.core.db import get_session_factory
    from app.modules.resume import repository

    try:
        async with get_session_factory()() as session, session.begin():
            file_id = uuid.UUID(resume_file_id)
            if await repository.latest_version_for_file(session, resume_file_id=file_id):
                return  # an earlier attempt finished after all
            await repository.set_parse_status(
                session, resume_file_id=file_id, status="FAILED", error_code=code
            )
    except Exception:  # the database may be what is down
        logger.exception("parse_status_not_recorded", resume_file_id=resume_file_id)


async def _unparseable(session: Any, row: Any, *, code: str) -> dict[str, Any]:
    """A file we cannot read is a final answer, not a transient fault."""
    from app.core.outbox import emit
    from app.modules.resume import repository
    from app.modules.resume.events import MODULE

    logger.warning("parse_failed", resume_file_id=str(row.id), code=code)
    # Written on the same transaction as the event, so a candidate can
    # never poll a QUEUED that the worker has already given up on.
    await repository.set_parse_status(
        session, resume_file_id=row.id, status="FAILED", error_code=code
    )
    await emit(
        session,
        event_type=f"{MODULE}.parse_failed",
        aggregate_type="resume_file",
        aggregate_id=row.id,
        payload={"user_id": str(row.user_id), "code": code},
    )
    return {"status": "unparseable", "code": code}


async def _parse(resume_file_id: str) -> dict[str, Any]:
    import uuid

    from app.core import storage
    from app.core.db import get_session_factory
    from app.core.errors import AppError
    from app.core.outbox import emit
    from app.modules.resume import repository
    from app.modules.resume.events import MODULE
    from app.modules.resume.models import ResumeFile
    from app.modules.resume.parser import get_resume_parser, readable
    from app.modules.resume.scanner import get_document_scanner, may_process
    from app.modules.resume.structuring import STORED_KEY as STRUCTURED_KEY
    from app.modules.resume.structuring import structure_resume
    from app.settings import get_settings

    settings = get_settings()
    file_id = uuid.UUID(resume_file_id)

    async with get_session_factory()() as session, session.begin():
        row = await session.get(ResumeFile, file_id)
        if row is None:
            logger.warning("parse_skipped_missing_file", resume_file_id=resume_file_id)
            return {"status": "missing"}

        # At-least-once delivery means this can arrive twice. One upload gets
        # one version, or the candidate has two scores for one CV.
        existing = await repository.latest_version_for_file(session, resume_file_id=file_id)
        if existing is not None:
            logger.info("parse_skipped_already_parsed", resume_file_id=resume_file_id)
            # Re-asserted rather than assumed. If the first delivery created
            # the version but its transaction lost the status write, the row
            # would poll QUEUED forever with a version sitting next to it.
            await repository.set_parse_status(session, resume_file_id=file_id, status="DONE")
            return {"status": "already_parsed", "resume_version_id": str(existing.id)}

        # The scan gate. With no scanner configured PENDING passes (the
        # documented exposure). With one, only CLEAN does (BP-36): a file
        # still PENDING is asked about again, and if GuardDuty has not tagged
        # it yet the task retries with backoff instead of reading it.
        if settings.resume_scan_enabled and row.scan_status == "PENDING":
            row.scan_status = await get_document_scanner(settings).scan(
                bucket=settings.s3_bucket_resumes, key=row.s3_key
            )
            await session.flush()
            if row.scan_status == "PENDING":
                raise ScanStillPendingError(resume_file_id)
        if not may_process(row.scan_status, scanning_enabled=settings.resume_scan_enabled):
            logger.warning(
                "parse_blocked_by_scan", resume_file_id=resume_file_id, scan=row.scan_status
            )
            # BLOCKED rather than FAILED: the document may be perfectly
            # readable, and the candidate cannot act on this the way they can
            # on a file we could not parse. Conflating the two would tell them
            # to re-upload a CV that would be held again.
            await repository.set_parse_status(session, resume_file_id=file_id, status="BLOCKED")
            return {"status": "blocked", "scan_status": row.scan_status}

        try:
            content = await storage.read_whole_object(
                bucket=settings.s3_bucket_resumes,
                key=row.s3_key,
                max_bytes=settings.resume_max_upload_bytes,
            )
        except storage.ObjectTooLargeError:
            return await _unparseable(session, row, code="upload_too_large")
        if not content:
            logger.warning("parse_object_missing", key=row.s3_key)
            # A missing object is a parse failure, not a scan one. The earlier
            # version recorded it on `scan_status`, which read as "the scanner
            # failed" to anyone looking at the row later -- two different
            # facts in one column, and the wrong one.
            await repository.set_parse_status(
                session,
                resume_file_id=file_id,
                status="FAILED",
                error_code="resume_object_missing",
            )
            return {"status": "object_missing"}

        parser = get_resume_parser(settings)
        try:
            # Synchronous on purpose: this is a worker process with nothing
            # else on its event loop, and both pypdf and Textract's poller are
            # blocking. Wrapping them in threads here would add machinery for
            # no concurrency that anyone benefits from.
            extracted = readable(
                parser.extract(
                    content=content,
                    mime=row.mime,
                    bucket=settings.s3_bucket_resumes,
                    key=row.s3_key,
                )
            )
        except AppError as exc:
            return await _unparseable(session, row, code=exc.code)

        # Display only, never scored, and never fatal: a model that is down
        # leaves a FAILED status beside a perfectly good version.
        structured = await structure_resume(extracted.text, settings=settings)

        version = await repository.create_version(
            session,
            user_id=row.user_id,
            source="UPLOAD",
            resume_file_id=file_id,
            read_just_now=True,
            parsed={
                "raw_text": extracted.text,
                "page_count": extracted.page_count,
                # Text the document renders and a reader cannot see (E5).
                # **Absent on every version created before 2026-09-22**, which
                # is how a reader tells "never analysed" from "analysed and
                # clean" -- `{"analysed": true, "text": ""}`. Integrity reads
                # it through `hidden_text_of()`.
                "hidden_text": extracted.hidden.as_stored(),
                # Stored so a score can say which engine produced the text it
                # was computed from. Invariant 1: a different parser means a
                # different score, and a replay has to be able to tell.
                "extractor": {
                    "parser": extracted.parser,
                    "parser_version": extracted.parser_version,
                },
                # The review screen's structured view (`resume/structuring.py`).
                STRUCTURED_KEY: structured,
            },
        )
        from app.modules.candidate.name_check import check_upload

        await check_upload(session, version)
        await emit(
            session,
            event_type=f"{MODULE}.version_created",
            aggregate_type="resume_version",
            aggregate_id=version.id,
            payload={
                "user_id": str(row.user_id),
                "source": "UPLOAD",
                "parser": extracted.parser,
            },
        )
        await repository.set_parse_status(session, resume_file_id=file_id, status="DONE")
        logger.info(
            "parse_complete",
            resume_file_id=resume_file_id,
            parser=extracted.parser,
            chars=len(extracted.text),
        )
        return {"status": "parsed", "resume_version_id": str(version.id)}
