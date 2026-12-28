"""The set-up that runs before every test (`tests/conftest.py`).

Each test opens its own connection to Redis, so a full run opens over six
thousand. The app gives up on one after a second, which is right for a request
and wrong here: a busy machine paused for longer than that once in several
runs, and a whole run failed with one test that never started.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.core.cache import dispose_redis, get_redis
from tests.conftest import forget_rate_limits


async def test_a_machine_that_pauses_does_not_stop_a_test_from_starting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await get_redis().set("ratelimit:suite-setup", 1, ex=60)
    await dispose_redis()
    connect = asyncio.open_connection

    async def after_a_pause(*args: Any, **kwargs: Any) -> Any:
        await asyncio.sleep(1.2)
        return await connect(*args, **kwargs)

    monkeypatch.setattr(asyncio, "open_connection", after_a_pause)

    await forget_rate_limits()

    assert await get_redis().exists("ratelimit:suite-setup") == 0


async def test_the_app_itself_still_gives_up_on_redis_after_a_second() -> None:
    """Only the suite waits. A cache must never be why a request hangs."""
    await dispose_redis()

    limits = get_redis().connection_pool.connection_kwargs

    assert limits["socket_connect_timeout"] == 1.0
    assert limits["socket_timeout"] == 1.0
