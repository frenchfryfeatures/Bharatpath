"""Run company listing ingestion on its own worker queue."""

from uuid import UUID

from app.modules.external_jobs.service import enabled_source_ids, sync_source
from app.tasks.async_runner import run_async
from app.worker import celery_app


@celery_app.task(name="external_jobs.enqueue")
def enqueue_external_sources() -> None:
    for source_id in run_async(enabled_source_ids()):
        sync_external_source.delay(str(source_id))


@celery_app.task(name="external_jobs.sync", ignore_result=True)
def sync_external_source(source_id: str) -> None:
    run_async(sync_source(UUID(source_id)))
