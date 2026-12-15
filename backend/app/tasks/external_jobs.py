"""Run company listing ingestion on its own worker queue."""

from uuid import UUID

from app.modules.external_jobs.service import (
    enabled_source_ids,
    reconcile_employers,
    sync_source,
)
from app.tasks.async_runner import run_async
from app.worker import celery_app


@celery_app.task(name="external_jobs.enqueue")
def enqueue_external_sources() -> None:
    # Re-check the employers first, so a company approved since yesterday is not read
    # tonight even if the periodic check below has not run since.
    run_async(reconcile_employers())
    for source_id in run_async(enabled_source_ids()):
        sync_external_source.delay(str(source_id))


@celery_app.task(name="external_jobs.reconcile_employers", ignore_result=True)
def reconcile_employer_blocks() -> None:
    """Hold back the boards of companies approved as employers since the last check.

    A board released by this check (an employer suspended or closed) is read at once."""
    for source_id in run_async(reconcile_employers()):
        sync_external_source.delay(str(source_id))


@celery_app.task(name="external_jobs.sync", ignore_result=True)
def sync_external_source(source_id: str) -> None:
    run_async(sync_source(UUID(source_id)))
