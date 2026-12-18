from typing import Any

from app.tasks.async_runner import run_async
from app.worker import celery_app


@celery_app.task(name="jobs.maintain_index")
def maintain_index() -> dict[str, Any]:
    return run_async(sweep())


async def sweep() -> dict[str, Any]:
    from app.core.db import get_admin_session_factory
    from app.modules.jobs.semantic import maintain

    async with get_admin_session_factory()() as session, session.begin():
        return await maintain(session)
