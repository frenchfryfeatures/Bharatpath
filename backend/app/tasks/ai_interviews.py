"""AI Interviews: what the clock decides, deleting recordings on their day, and
writing the employer's feedback on a finished one.

Hourly, on Celery Beat (`app/tasks/schedule.py`). An invitation past its last
day already holds no seat and a recording past its day is already not played;
this writes the first down and removes the second. **It must keep running
whatever `ai_interviews.sale` says**: students were told when their recordings
go.

**One transaction per organisation**, bound to it, as the application-expiry
sweep does. **Files before rows**: a file that will not delete leaves the row
due, and the next sweep tries again.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from app.core.logging import get_logger
from app.tasks.async_runner import run_async
from app.worker import celery_app

logger = get_logger(__name__)


@celery_app.task(name="ai_interviews.sweep", bind=True, max_retries=3)
def sweep_ai_interviews(self: Any) -> dict[str, int]:
    return run_async(sweep(now=datetime.now(UTC)))


async def sweep(*, now: datetime) -> dict[str, int]:
    from app.core.db import get_session_factory
    from app.modules.identity import service as identity_service

    async with get_session_factory()() as session, session.begin():
        tenant_ids = await identity_service.employer_tenant_ids(session)
    total: dict[str, int] = {}
    for tenant_id in tenant_ids:
        for name, count in (await sweep_employer(tenant_id, now=now)).items():
            total[name] = total.get(name, 0) + count
    logger.info("ai_interview_sweep", tenants=len(tenant_ids), **total)
    return total


async def sweep_employer(tenant_id: uuid.UUID, *, now: datetime) -> dict[str, int]:
    from app.core.db import get_session_factory
    from app.modules.ai_interviews import recordings, reviews

    factory = get_session_factory()
    async with factory() as session, session.begin():
        moved = await recordings.move_on(session, tenant_id=tenant_id, now=now)
    async with factory() as session, session.begin():
        asked_again = await reviews.ask_again(session, tenant_id=tenant_id, now=now)
    async with factory() as session, session.begin():
        due = await recordings.due_for_deletion(session, tenant_id=tenant_id, now=now)

    deleted = failed = 0
    for interview_id, candidate_id in due:
        try:
            await recordings.delete_files(interview_id=interview_id, candidate_id=candidate_id)
        except Exception:
            # One stuck file must not hold up every deletion behind it.
            logger.exception("ai_interview_deletion_failed", interview_id=str(interview_id))
            failed += 1
            continue
        async with factory() as session, session.begin():
            await recordings.mark_deleted(
                session, tenant_id=tenant_id, interview_id=interview_id, now=now
            )
        deleted += 1
    return {
        "expired": moved.expired,
        "reminded": moved.reminded,
        "submitted": moved.submitted,
        "feedback_asked_again": asked_again,
        "deleted": deleted,
        "failed": failed,
    }


@celery_app.task(name="ai_interviews.job_closed", bind=True, max_retries=5, default_retry_delay=60)
def job_closed(self: Any, job_id: str, tenant_id: str) -> int:
    return run_async(tell_invited(job_id=uuid.UUID(job_id), tenant_id=uuid.UUID(tenant_id)))


async def tell_invited(*, job_id: uuid.UUID, tenant_id: uuid.UUID) -> int:
    from app.core.db import get_session_factory
    from app.modules.ai_interviews import recordings

    async with get_session_factory()() as session, session.begin():
        return await recordings.tell_job_closed(session, tenant_id=tenant_id, job_id=job_id)


@celery_app.task(name="ai_interviews.write_feedback", bind=True, max_retries=5)
def write_feedback(self: Any, interview_id: str, tenant_id: str) -> str:
    """Six tries in a quarter of an hour, then the hourly sweep asks again, so
    feedback that is late still comes (`reviews.MAX_ATTEMPTS`)."""
    from app.modules.interview.evaluation import EvaluationUnavailableError
    from app.tasks.retry_policy import retry_or_raise

    try:
        outcome = run_async(
            _write_feedback(interview_id=uuid.UUID(interview_id), tenant_id=uuid.UUID(tenant_id))
        )
    except Exception as exc:
        retry_or_raise(self, exc)
        logger.error("ai_interview_feedback_failed", error=type(exc).__name__)
        raise
    if outcome == "try_again":
        retry_or_raise(self, EvaluationUnavailableError(), also=(EvaluationUnavailableError,))
    return outcome


async def _write_feedback(*, interview_id: uuid.UUID, tenant_id: uuid.UUID) -> str:
    from app.core.db import get_session_factory
    from app.modules.ai_interviews import reviews

    return await reviews.write(
        get_session_factory(), tenant_id=tenant_id, interview_id=interview_id
    )
