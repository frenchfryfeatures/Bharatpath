"""Remind people about a course they stopped, did not finish paying for, or only
looked at (2026-12-22).

Hourly, on Celery Beat (`app/tasks/schedule.py`). The rules decide who is due
(`notifications.domain`, "Course reminders"), so running it more often sends
nothing extra: each reminder is claimed before its message is written. The rows
are in-app messages, which `push-pending` turns into pushes for opted-in
devices.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.core.logging import get_logger
from app.tasks.async_runner import run_async
from app.worker import celery_app

logger = get_logger(__name__)


@celery_app.task(name="notifications.nudge_course_learners", bind=True, max_retries=3)
def nudge_course_learners(self: Any) -> dict[str, int]:
    return run_async(sweep(now=datetime.now(UTC)))


async def sweep(*, now: datetime) -> dict[str, int]:
    """One transaction per page of people."""
    from app.core.db import get_session_factory
    from app.modules.notifications import service

    examined = nudged = 0
    after = None
    while True:
        async with get_session_factory()() as session, session.begin():
            page = await service.course_nudge_page(session, now=now, after_id=after)
        examined += page.examined
        nudged += page.nudged
        if page.next_after is None:
            break
        after = page.next_after
    logger.info("course_nudge_sweep", examined=examined, nudged=nudged)
    return {"examined": examined, "nudged": nudged}
