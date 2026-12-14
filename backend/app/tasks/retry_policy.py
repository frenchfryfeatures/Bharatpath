"""Which task failures are worth another attempt, and how long to wait.

BP-35 (2026-12-02): `resume.parse`, `scoring.score_resume` and
`interview.evaluate_session` each declared `max_retries` and never called
`self.retry`, so a model timeout or a dropped database connection ended the
task at once and left the candidate watching a PENDING that nothing would
ever move. Celery does not retry on its own; `max_retries` is only the budget
for a retry the task asks for.

**Transient means the same input could succeed later**: a network or
database fault, a provider timeout or rate limit. A document we cannot read,
a resume that is not confirmed or an evaluator answer outside the rubric are
final answers, and retrying them would spend money (Textract pages, model
calls) on an outcome that cannot change.
"""

from __future__ import annotations

from typing import Any

#: Exponential backoff, capped: 30s, 60s, 120s, 240s, 480s, then 600s.
BASE_DELAY_SECONDS = 30
MAX_DELAY_SECONDS = 600


def backoff_seconds(retries: int) -> int:
    return int(min(MAX_DELAY_SECONDS, BASE_DELAY_SECONDS * (2 ** max(0, retries))))


def _transient_types() -> tuple[type[BaseException], ...]:
    found: list[type[BaseException]] = [ConnectionError, TimeoutError]
    try:
        from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError

        found += [OperationalError, InterfaceError]
        _ = DBAPIError  # a constraint violation is a DBAPIError too: not listed
    except ImportError:  # pragma: no cover - sqlalchemy is a hard dependency
        pass
    try:
        from botocore.exceptions import (
            ConnectionClosedError,
            ConnectTimeoutError,
            EndpointConnectionError,
            ReadTimeoutError,
        )

        found += [
            ConnectionClosedError,
            ConnectTimeoutError,
            EndpointConnectionError,
            ReadTimeoutError,
        ]
    except ImportError:  # pragma: no cover
        pass
    try:
        import httpx

        found += [httpx.TransportError]
    except ImportError:  # pragma: no cover
        pass
    return tuple(found)


TRANSIENT_ERRORS: tuple[type[BaseException], ...] = _transient_types()


def _model_call_is_transient(exc: BaseException) -> bool:
    """Our OpenAI client (`app.core.openai_responses`) wraps every transport
    failure and every non-200 in `OpenAIUnavailableError`, its reason the
    exception name or `http_<status>`. A timeout, a 429 or a 5xx can pass on
    a later try; a missing key or another 4xx will not."""
    from app.core.openai_responses import OpenAIUnavailableError

    if not isinstance(exc, OpenAIUnavailableError):
        return False
    reason = str(exc)
    if reason == "no_api_key":
        return False
    if reason.startswith("http_"):
        status = reason.removeprefix("http_")
        return status == "429" or status.startswith("5")
    return True


def is_transient(exc: BaseException, *, also: tuple[type[BaseException], ...] = ()) -> bool:
    """True for a failure another attempt could get past. `also` adds a
    task's own retryable errors (scoring's `ExtractionError`)."""
    return isinstance(exc, TRANSIENT_ERRORS + also) or _model_call_is_transient(exc)


def retry_or_raise(
    task: Any,
    exc: BaseException,
    *,
    also: tuple[type[BaseException], ...] = (),
) -> None:
    """Ask Celery for another attempt if `exc` is transient and the budget
    allows; otherwise return, so the caller records its terminal state and
    re-raises. `task.retry` raises `Retry`, which is how Celery reschedules."""
    if not is_transient(exc, also=also):
        return
    retries = int(getattr(task.request, "retries", 0) or 0)
    if retries >= int(task.max_retries or 0):
        return
    raise task.retry(exc=exc, countdown=backoff_seconds(retries))


def retries_exhausted(task: Any) -> bool:
    return int(getattr(task.request, "retries", 0) or 0) >= int(task.max_retries or 0)
