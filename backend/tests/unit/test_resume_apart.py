"""Every resume is read and drawn in a process of its own (2026-12-24).

What the library that opens a file does with it cannot be known beforehand, so
it is given a time and a memory of its own, and the server keeps its own.
"""

from __future__ import annotations

import asyncio
import io
import subprocess
import sys
import time

import docx
import pypdf
import pytest

from app.core.errors import AppError
from app.modules.resume import apart
from app.modules.resume.domain import DOCX
from app.modules.resume.parser import LocalResumeParser, UnreadableDocumentError, get_resume_parser
from app.modules.resume.preview import render_pdf
from tests.unit.test_hidden_text import build_pdf
from tests.unit.test_unreadable_upload import CV, _pdf

PDF = "application/pdf"
IDLE = [sys.executable, "-c", "import time; time.sleep(60)"]


def _word(*, merged: bool = False) -> bytes:
    document = docx.Document()
    document.add_paragraph("Priya Sharma, Bengaluru 📞 98765 43210")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Infosys"
    if merged:
        table.cell(0, 0).merge(table.cell(0, 1))
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def _locked() -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize(
    ("content", "mime"),
    [
        (_pdf(*CV), PDF),
        (_pdf(), PDF),
        (build_pdf("BT /F1 12 Tf 1 1 1 rg 72 700 Td (python python python) Tj ET"), PDF),
        (_word(), DOCX),
        (_word(merged=True), DOCX),
    ],
    ids=["a CV", "a photo", "white text", "Word", "Word with a merged heading"],
)
def test_a_file_reads_the_same_apart(content: bytes, mime: str) -> None:
    """The text is what a score is computed from (invariant 1): where it is
    read may not change a character of it, nor what was found hidden."""
    here = LocalResumeParser().extract(content=content, mime=mime)
    assert apart.ApartResumeParser().extract(content=content, mime=mime) == here


@pytest.mark.parametrize(
    ("content", "mime"),
    [
        (_locked(), PDF),
        (_pdf("One more page of a book", pages=11), PDF),
        (b"%PDF-1.4 and nothing else", PDF),
        (b"\xd0\xcf\x11\xe0", "application/msword"),
        (b"GIF89a", "image/gif"),
    ],
    ids=["a password", "too long", "broken", "an old .doc", "not a document"],
)
def test_a_refusal_is_the_same_one_apart(content: bytes, mime: str) -> None:
    with pytest.raises(AppError) as here:
        LocalResumeParser().extract(content=content, mime=mime)
    with pytest.raises(AppError) as there:
        apart.ApartResumeParser().extract(content=content, mime=mime)
    assert type(there.value) is type(here.value)
    assert (there.value.code, there.value.params) == (here.value.code, here.value.params)


def test_a_preview_draws_the_same_apart() -> None:
    content = _pdf(*CV, pages=2)
    assert apart.draw(content) == render_pdf(content)


def test_every_way_in_reads_apart() -> None:
    parser = get_resume_parser()
    assert isinstance(getattr(parser, "_primary", parser), apart.ApartResumeParser)


def test_a_reader_that_is_kept_waiting_is_waited_for(monkeypatch: pytest.MonkeyPatch) -> None:
    """On a busy server every file is slow, and none of them is at fault."""
    monkeypatch.setattr(apart, "SECONDS", 1)
    late = 'import time; time.sleep(2); print(\'{"drawn": [["a page"], false]}\')'
    monkeypatch.setattr(apart, "_command", lambda *_: [sys.executable, "-c", late])
    assert apart.draw(_pdf(*CV)) == (["a page"], False)


def test_a_file_that_takes_too_long_is_stopped(monkeypatch: pytest.MonkeyPatch) -> None:
    """With the refusal that says to paste the text instead, and nothing of it
    left running."""
    started: list[subprocess.Popen[bytes]] = []
    real = subprocess.Popen

    def watched(*args: object, **kwargs: object) -> subprocess.Popen[bytes]:
        started.append(real(*args, **kwargs))  # type: ignore[call-overload]
        return started[-1]

    monkeypatch.setattr(subprocess, "Popen", watched)
    monkeypatch.setattr(apart, "PATIENCE", 1)
    monkeypatch.setattr(apart, "_command", lambda *_: IDLE)
    before = time.monotonic()
    with pytest.raises(UnreadableDocumentError):
        apart.ApartResumeParser().extract(content=_pdf(*CV), mime=PDF)
    with pytest.raises(UnreadableDocumentError):
        apart.draw(_pdf(*CV))
    assert time.monotonic() - before < 20
    assert [child.poll() is None for child in started] == [False, False]


@pytest.mark.parametrize("ending", ["raise SystemExit(3)", "print('not an answer')", "pass"])
def test_a_reader_that_ends_without_an_answer_is_a_file_we_cannot_read(
    ending: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """What is left when the system stops one that took too much memory."""
    monkeypatch.setattr(apart, "_command", lambda *_: [sys.executable, "-c", ending])
    with pytest.raises(UnreadableDocumentError):
        apart.ApartResumeParser().extract(content=_pdf(*CV), mime=PDF)


@pytest.mark.skipif(sys.platform != "linux", reason="the servers and CI are Linux")
@pytest.mark.parametrize(
    ("does", "allowed"),
    [
        ("bytearray(apart.MEMORY // 3)", True),
        ("bytearray(apart.MEMORY * 2)", False),
        ("time.sleep(6)", True),
        ("sum(iter(int, 1))", False),
    ],
    ids=["some memory", "too much memory", "waiting", "computing without end"],
)
def test_a_reader_has_a_memory_and_a_working_time_of_its_own(does: str, allowed: bool) -> None:
    held = (
        "import time; from app.modules.resume import apart; apart.SECONDS = 5; apart._hold_down(); "
    )
    ended = subprocess.run([sys.executable, "-c", held + does], check=False, timeout=60)
    assert (ended.returncode == 0) is allowed


async def test_one_sender_never_holds_every_place() -> None:
    """A college hall is one address, so it has more than one place; and
    whatever it sends, there is one left for somebody else."""
    turns = apart.Turns(at_once=3, each=2)
    inside: list[str] = []
    leave = asyncio.Event()

    async def read(sender: str) -> None:
        async with turns.take(sender):
            inside.append(sender)
            await leave.wait()

    waiting = [asyncio.create_task(read("hall")) for _ in range(5)]
    await asyncio.sleep(0)
    waiting.append(asyncio.create_task(read("somebody else")))
    await asyncio.sleep(0.05)
    assert inside == ["hall", "hall", "somebody else"]
    leave.set()
    await asyncio.gather(*waiting)
    assert inside.count("hall") == 5
