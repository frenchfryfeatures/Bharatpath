"""A file we could read nothing from is refused, not accepted as a blank CV.

A phone photo saved as a PDF parses cleanly and holds no text. Accepted, it
becomes a resume with nothing in it: the candidate pays, and there is nothing
to score. Refused, they are told while they can still paste the text instead.
"""

from __future__ import annotations

import io

import pypdf
import pytest
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.modules.resume.onboarding_service import read_document
from app.modules.resume.parser import UnreadableDocumentError

CV = (
    "Priya Sharma, Senior Backend Engineer, Bengaluru",
    "Infosys, Senior Developer, 2019 to 2024",
    "Skills: Python, PostgreSQL, Kubernetes, AWS, Redis, FastAPI",
)


def _pdf(*lines: str, pages: int = 1) -> bytes:
    """A valid PDF. With no lines it is what a photo looks like."""
    page = pypdf.PageObject.create_blank_page(width=612, height=792)
    if lines:
        shown = " ".join(f"({line}) Tj 0 -18 Td" for line in lines)
        content = DecodedStreamObject()
        content.set_data(f"BT /F1 12 Tf 72 720 Td {shown} ET".encode())
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        fonts = DictionaryObject({NameObject("/F1"): font})
        page[NameObject("/Contents")] = content
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): fonts})
    writer = pypdf.PdfWriter()
    for _ in range(pages):
        writer.add_page(page)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize(
    "photo",
    [_pdf(), _pdf("Scanned by CamScanner"), _pdf("Scanned by CamScanner", pages=4)],
    ids=["no text at all", "a scanner app's mark", "that mark on every page"],
)
async def test_a_file_with_no_readable_text_is_refused(photo: bytes) -> None:
    with pytest.raises(UnreadableDocumentError) as refused:
        await read_document(photo)

    # The code the apps turn into "try pasting the text instead".
    assert refused.value.code == "resume_unreadable_document"


async def test_a_very_short_cv_is_still_a_cv() -> None:
    """The paste box takes one of this length, so a file does too."""
    short = "Ravi Kumar, electrician, Pune. Ten years of house wiring. 98765 43210"

    _, document = await read_document(_pdf(short))

    assert "Ravi Kumar" in document.text


async def test_a_real_cv_is_still_read() -> None:
    mime, document = await read_document(_pdf(*CV))

    assert mime == "application/pdf"
    assert "Priya Sharma" in document.text
