"""Look at the photos of a video interview, then delete them (2026-12-23).

`interview.review_photos` runs for one answer's photos, on
`interview.photos_stored`. `interview.clear_photos` runs every ten minutes and
is what makes "always within 24 hours" true when a phone, a worker or the model
does not finish.

**Feedback only**, like `evaluate_interview`: nothing here imports or touches a
score, an integrity signal, an employer or a message. Giving up costs the
student the camera section of one report.
"""

from __future__ import annotations

from typing import Any

from app.core.logging import get_logger
from app.tasks.async_runner import run_async
from app.worker import celery_app

logger = get_logger(__name__)


@celery_app.task(name="interview.review_photos", bind=True, max_retries=5)
def review_photos(self: Any, photo_set_id: str) -> dict[str, str]:
    from app.modules.interview.vision import VisionUnavailableError, get_vision_provider
    from app.tasks.retry_policy import retry_or_raise

    if get_vision_provider().name == "none":
        # Switched off with photos on their way: the sweep deletes them.
        logger.warning("interview_photos_no_provider")
        return {"status": "unavailable"}
    try:
        return {"status": run_async(_review(photo_set_id))}
    except Exception as exc:
        retry_or_raise(self, exc, also=(VisionUnavailableError,))
        logger.error("interview_photo_review_gave_up", error=type(exc).__name__)
        raise


async def _review(photo_set_id: str) -> str:
    import uuid

    from app.core.db import get_session_factory
    from app.modules.interview import visual_service

    return await visual_service.review_photos(
        get_session_factory(), photo_set_id=uuid.UUID(photo_set_id)
    )


@celery_app.task(name="interview.clear_photos", bind=True, max_retries=3)
def clear_photos(self: Any) -> dict[str, int]:
    return run_async(clear())


async def clear() -> dict[str, int]:
    """One transaction per page of photo sets."""
    from app.core.db import get_session_factory
    from app.modules.interview import visual_service

    counts = {"deleted": 0, "given_up": 0, "asked_again": 0}
    after = None
    while True:
        async with get_session_factory()() as session, session.begin():
            page = await visual_service.sweep_page(session, after_id=after)
        counts["deleted"] += page.deleted
        counts["given_up"] += page.given_up
        counts["asked_again"] += page.asked_again
        if page.next_after is None:
            break
        after = page.next_after
    logger.info("interview_photo_sweep", **counts)
    return counts
