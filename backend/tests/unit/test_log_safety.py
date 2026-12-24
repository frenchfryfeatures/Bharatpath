"""What reaches the log: enough to follow one request, nothing about a person."""

from __future__ import annotations

import json
import logging
import random
import time
import uuid
from collections.abc import Iterator
from typing import Any

import pytest
import structlog

from app.core import db
from app.core.logging import REDACTION, configure_logging, get_logger, redact_pii


@pytest.fixture
def as_deployed() -> Iterator[None]:
    """The logger as a server sets it up, put back afterwards."""
    before = structlog.get_config()
    configure_logging()
    structlog.configure(cache_logger_on_first_use=False)
    yield
    structlog.configure(**before)


def _line(capsys: pytest.CaptureFixture[str]) -> dict[str, Any]:
    return dict(json.loads(capsys.readouterr().out.strip().splitlines()[-1]))


def _kept(value: str) -> str:
    return str(redact_pii(None, "info", {"event": value})["event"])


def test_a_line_says_when_it_was_written(
    as_deployed: None, capsys: pytest.CaptureFixture[str]
) -> None:
    get_logger().info("startup")
    assert _line(capsys)["timestamp"].startswith("20")


def test_the_numbers_we_look_requests_up_by_are_left_whole() -> None:
    chosen = random.Random(7)
    for _ in range(3000):
        number = uuid.UUID(int=chosen.getrandbits(128))
        assert _kept(f"payment {number} settled") == f"payment {number} settled"
        assert _kept(number.hex) == number.hex


@pytest.mark.parametrize("when", ["2026-12-24", "due 2026-12-24T09:30:00Z", "from 2026-01-31 on"])
def test_a_date_is_not_a_phone_number(when: str) -> None:
    assert _kept(when) == when


@pytest.mark.parametrize(
    "written",
    ["9876543210", "+91 98765 43210", "98765-43210", "0091 98765 43210", "2012 345 6789"],
)
def test_a_phone_number_is_still_removed(written: str) -> None:
    number = uuid.uuid4()
    for text in (written, f"call {written} now", f"{number} {written}", f"{written} {number}"):
        assert written not in _kept(text), text
        assert REDACTION in _kept(text)


def test_a_failure_does_not_carry_somebodys_details_into_the_log(
    as_deployed: None, capsys: pytest.CaptureFixture[str]
) -> None:
    """The database names the clashing value: `Key (email)=(...) already exists`."""
    try:
        raise ValueError("Key (email)=(asha@example.test) exists, phone +919876543210")
    except ValueError:
        get_logger().error("unhandled_error", exc_info=True)
    line = _line(capsys)
    assert "ValueError" in line["exception"], "the failure itself is still there"
    assert "asha" not in json.dumps(line) and "9876543210" not in json.dumps(line)


def test_failed_statements_leave_their_values_out(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(db, "_engine", None)
    monkeypatch.setattr(db, "_admin_engine", None)
    for engine in (db.get_engine(), db.get_admin_engine()):
        assert engine.sync_engine.hide_parameters


def test_what_somebody_searched_for_is_not_in_the_access_line(
    as_deployed: None, caplog: pytest.LogCaptureFixture
) -> None:
    access = logging.getLogger("uvicorn.access")
    with caplog.at_level(logging.INFO, logger="uvicorn.access"):
        access.info(
            '%s - "%s %s HTTP/%s" %d',
            "10.0.0.1:5000",
            "GET",
            "/api/v1/admin/people?q=asha%40example.test",
            "1.1",
            200,
        )
    assert "asha" not in caplog.text
    assert "/api/v1/admin/people" in caplog.text


def test_a_long_text_does_not_hold_the_server_up() -> None:
    started = time.perf_counter()
    _kept("a" * 30_000)
    assert time.perf_counter() - started < 0.1
