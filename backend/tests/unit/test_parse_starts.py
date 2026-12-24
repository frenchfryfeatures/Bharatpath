"""A document that takes its worker down is not started for ever (2026-12-24).

The queue hands a parse back when the process doing it dies or runs out of
time. That is right for a deploy and never ends when the file is the reason, so
starts are counted, and an end of any kind clears the count.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from billiard.einfo import ExceptionInfo
from billiard.exceptions import TimeLimitExceeded, WorkerLostError
from celery.exceptions import Retry
from celery.worker.request import Request

import app.tasks.parse_resume as task_module
from app.core import cache
from app.core.openai_responses import TIMEOUT
from app.settings import Settings
from app.tasks.parse_resume import parse_resume
from app.worker import celery_app

FILE = "7b0c7a52-9f0c-4a0e-8a43-0f4f0d1f9b11"


class _Redis:
    """As much of Redis as the count needs."""

    def __init__(self) -> None:
        self.counts: dict[str, int] = {}
        self.expires: dict[str, int] = {}
        self.fault: Exception | None = None
        self.process_dies = False

    async def incr(self, key: str) -> int:
        if self.fault:
            raise self.fault
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    async def expire(self, key: str, seconds: int) -> None:
        self.expires[key] = seconds

    async def delete(self, key: str) -> None:
        if self.fault:
            raise self.fault
        if not self.process_dies:  # a process that is gone never gets here
            self.counts.pop(key, None)


@pytest.fixture
def worker(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """The task as a worker runs it. The parse, and what is written when it is
    given up on, are only noted."""
    worker = SimpleNamespace(redis=_Redis(), starts=[], marked=[], fault=None)

    async def parse(resume_file_id: str) -> dict[str, Any]:
        worker.starts.append(sum(worker.redis.counts.values()))
        if worker.fault:
            raise worker.fault
        return {"status": "parsed"}

    async def mark(resume_file_id: str, code: str = task_module.PARSE_UNAVAILABLE) -> None:
        worker.marked.append(code)

    monkeypatch.setattr(cache, "get_redis", lambda: worker.redis)
    monkeypatch.setattr(task_module, "_parse", parse)
    monkeypatch.setattr(task_module, "_mark_unavailable", mark)
    monkeypatch.setattr(parse_resume, "retry", lambda **_: Retry())
    worker.run = lambda: parse_resume.apply(args=[FILE])
    return worker


def test_a_file_that_takes_its_worker_down_is_not_started_a_fourth_time(
    worker: SimpleNamespace,
) -> None:
    worker.redis.process_dies = True
    for _ in range(3):
        worker.run()
    assert worker.starts == [1, 2, 3]
    assert worker.marked == []
    assert all(0 < seconds <= 86_400 for seconds in worker.redis.expires.values())
    assert set(worker.redis.expires) == set(worker.redis.counts)

    worker.redis.process_dies = False
    assert worker.run().result == {"status": "gave_up"}
    assert worker.starts == [1, 2, 3], "it was started again"
    # The file is the reason, so the advice is about the file and not to retry.
    assert worker.marked == ["resume_unreadable_document"]
    assert worker.redis.counts == {}


@pytest.mark.parametrize(
    "fault", [None, ValueError("ours"), ConnectionError("tried again later")], ids=repr
)
def test_any_end_clears_the_count(worker: SimpleNamespace, fault: Exception | None) -> None:
    """Only starts with no end count: a file parsed again, or a fault that is
    tried again, is not a file that takes the worker down."""
    worker.fault = fault
    for _ in range(5):
        worker.run()
    assert worker.starts == [1] * 5
    assert worker.redis.counts == {}


def test_a_count_that_cannot_be_kept_stops_no_parse(worker: SimpleNamespace) -> None:
    worker.redis.fault = ConnectionError("Redis is down")
    assert worker.run().result == {"status": "parsed"}


def test_a_parse_has_longer_than_everything_it_waits_for() -> None:
    """Stopped sooner, a slow scan or a slow model would be started three times
    and then refused. And less than the hour after which the broker hands a
    parse that is still running to a second worker."""
    ocr = Settings.model_fields["resume_textract_timeout_seconds"].default
    assert ocr + TIMEOUT.read + 60 < parse_resume.time_limit < 3_600


@pytest.mark.parametrize(
    ("fault", "goes_back"),
    [
        (TimeLimitExceeded(1), True),
        (WorkerLostError("killed"), True),
        (ValueError("a fault that is recorded"), False),
    ],
    ids=["out of time", "worker lost", "failed"],
)
def test_what_goes_back_in_the_queue(fault: Exception, goes_back: bool) -> None:
    """Asked of Celery itself. A parse out of time is acknowledged unless it is
    told otherwise, and its upload would then stay QUEUED for good."""
    asked: list[bool] = []
    message = SimpleNamespace(
        headers={"id": "1", "task": parse_resume.name},
        body=((FILE,), {}, {}),
        delivery_info={},
        properties={},
        delivery_tag="1",
    )
    request = Request(
        message,
        app=celery_app,
        task=parse_resume,
        decoded=True,
        on_ack=lambda *_: asked.append(False),
        on_reject=lambda _logger, _errors, requeue: asked.append(requeue),
    )
    try:
        raise fault
    except Exception:
        request.on_failure(ExceptionInfo())
    if isinstance(fault, TimeLimitExceeded):
        request.on_timeout(soft=False, timeout=1)
    assert asked == [goes_back]
