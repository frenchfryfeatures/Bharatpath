"""Who reads the candidate's message (2026-10-13), behind one interface.

The planner turns a message into the JSON `domain.parse_plan` reads. It
decides what to do and what to say; code does it.

**The model answers, or nobody does** (the user, 2026-12-23). OpenAI
(`openai_planner.py`) is the only implementation, and with
`ASSISTANT_PROVIDER=none` every message is a 503. A stub used to stand in for
work without a key, refused in staging and production only, while both live
hosts run `ENVIRONMENT=dev`. The tests' own is `tests/fake_planner.py`, which
no setting can reach.

What an implementation must satisfy:

  * It is shown `domain.PlanContext` and nothing else: no score, no
    threshold, no name, contact, CV or profile.
  * It returns exactly the shape `domain.parse_plan` reads. A refused plan
    is never repaired: the planner is asked again, told why
    (`PlanContext.refused`), up to `MAX_PLAN_ATTEMPTS`, then 503.
  * `model_id` pinned exactly and `prompt_version` bumped on any change to
    the instructions.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Protocol

from fastapi import status

from app.core.errors import AppError
from app.modules.assistant.domain import PlanContext
from app.settings import get_settings


class AssistantUnavailableError(AppError):
    """The model could not be reached, wrote nothing usable in
    `MAX_PLAN_ATTEMPTS` tries, or is not set up. Nothing happened; send the
    message again."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "assistant_unavailable"
    title = "BharatPath Saathi could not answer just now"


class Planner(Protocol):
    name: str
    model_id: str
    prompt_version: str

    async def plan(self, *, context: PlanContext) -> dict[str, Any]: ...


@lru_cache(maxsize=1)
def get_planner() -> Planner:
    """The model, or `AssistantUnavailableError`. Never a stand-in."""
    settings = get_settings()
    if settings.assistant_provider == "openai":
        # Imported here: `openai_planner` imports this module.
        from app.modules.assistant.openai_planner import OpenAIPlanner

        return OpenAIPlanner(model_id=settings.assistant_model_id)
    raise AssistantUnavailableError()
