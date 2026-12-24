"""Read or draw one document in a process of its own (2026-12-24).

What pypdf, python-docx and pdfium do with a file cannot be known before they
do it. The ceilings in `parser.py` and `hidden_text_render.py` refuse what can
be counted; this holds the rest. A thread cannot be stopped and shares the
server's memory. A process can be stopped, and has a memory of its own.

One process for each document, so nothing of one person's file is around while
the next is read. Starting it takes about two seconds and reading a CV a fifth
of one, beside a model call that takes ten. So one server reads about one
document a second, and in a hall where everybody uploads at once the last ones
wait. The text is the same to the character (invariant 1): the same code reads
it.
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from dataclasses import asdict
from pathlib import Path
from typing import Any, Final
from weakref import WeakValueDictionary

from app.core.errors import AppError
from app.core.logging import configure_logging, get_logger
from app.modules.resume.hidden_text import HiddenTextReport
from app.modules.resume.parser import (
    DocumentTooLongError,
    EncryptedDocumentError,
    ExtractedDocument,
    LegacyDocUnsupportedError,
    LocalResumeParser,
    UnreadableDocumentError,
    UnsupportedDocumentError,
)

logger = get_logger(__name__)

#: How much of the processor's time one document may take, on Linux, its process
#: included. A CV takes two or three seconds, whatever it is made of. Waiting is
#: not counted: on a busy server every file is slow, and none is at fault.
SECONDS: Final = 20

#: How long we wait for one at all.
PATIENCE: Final = 60

#: The most address space one process may take, on Linux. A page of the
#: largest size we draw needs about a quarter of it.
MEMORY: Final = 1_000_000_000

#: How many this server reads or draws at once, and how many of them may be one
#: sender's: a person, or before there is an account an address, which may be a
#: college hall. So nobody can keep the others from being read. The API's
#: `mem_limit` (deploy/docker-compose.prod.yml) has room for this many.
AT_ONCE: Final = 3
EACH: Final = 2

_ROOT: Final = Path(__file__).resolve().parents[3]
_REFUSALS: Final = {
    refusal.code: refusal
    for refusal in (
        DocumentTooLongError,
        EncryptedDocumentError,
        LegacyDocUnsupportedError,
        UnreadableDocumentError,
        UnsupportedDocumentError,
    )
}


class Turns:
    """Whose document is next. Take the turn first and the file after it: those
    who wait hold neither its bytes nor a database connection."""

    def __init__(self, *, at_once: int, each: int) -> None:
        self._places = asyncio.Semaphore(at_once)
        self._each = each
        self._senders: WeakValueDictionary[str, asyncio.Semaphore] = WeakValueDictionary()

    @asynccontextmanager
    async def take(self, sender: str) -> AsyncIterator[None]:
        own = self._senders.get(sender)
        if own is None:
            own = self._senders[sender] = asyncio.Semaphore(self._each)
        async with own, self._places:
            yield


#: The API's. A worker reads one document at a time as it is.
turns: Final = Turns(at_once=AT_ONCE, each=EACH)


class ApartResumeParser(LocalResumeParser):
    """`LocalResumeParser`, in a process of its own."""

    def extract(
        self,
        *,
        content: bytes,
        mime: str,
        bucket: str | None = None,
        key: str | None = None,
    ) -> ExtractedDocument:
        read = _run("read", content, mime)
        if "refused" in read:
            raise _REFUSALS[read["refused"]](params=read["params"])
        hidden = read.pop("hidden")
        return ExtractedDocument(
            **read, hidden=HiddenTextReport(**{**hidden, "reasons": tuple(hidden["reasons"])})
        )


def draw(content: bytes) -> tuple[list[str], bool]:
    """`preview.render_pdf`, in a process of its own."""
    pages, truncated = _run("draw", content, "application/pdf")["drawn"]
    return pages, truncated


def _command(job: str, mime: str) -> list[str]:
    return [sys.executable, "-m", "app.modules.resume.apart", job, mime]


def _run(job: str, content: bytes, mime: str) -> dict[str, Any]:
    """The answer, as JSON and never as a pickle: what opened a stranger's file
    is not trusted to say what this process should run."""
    try:
        done = subprocess.run(  # noqa: S603 -- our own module; `mime` is one we allow
            _command(job, mime),
            input=content,
            stdout=subprocess.PIPE,
            timeout=PATIENCE,
            cwd=_ROOT,
            check=True,
        )
        answer: dict[str, Any] = json.loads(done.stdout)
    except (subprocess.SubprocessError, ValueError) as exc:
        logger.warning(
            "document_given_up", job=job, mime=mime, size=len(content), error=type(exc).__name__
        )
        raise UnreadableDocumentError(params={"mime": mime}) from exc
    return answer


def _answer(job: str, content: bytes, mime: str) -> dict[str, Any]:
    if job == "draw":
        from app.modules.resume.preview import render_pdf

        return {"drawn": render_pdf(content)}
    try:
        return asdict(LocalResumeParser().extract(content=content, mime=mime))
    except AppError as exc:
        return {"refused": exc.code, "params": exc.params}


def _hold_down() -> None:
    """Of everything on the host, this is the first to wait and the first to go."""
    if sys.platform == "linux":
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))
        resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS))
        os.nice(10)
        with suppress(OSError):
            Path("/proc/self/oom_score_adj").write_text("1000")


def _main() -> None:
    # Only the answer goes where the answer is read: a library that prints, and
    # our own log, go to the server's log.
    answers = os.fdopen(os.dup(1), "w", encoding="ascii")
    os.dup2(2, 1)
    _hold_down()
    configure_logging()
    with answers:
        json.dump(_answer(sys.argv[1], sys.stdin.buffer.read(), sys.argv[2]), answers)


if __name__ == "__main__":
    _main()
