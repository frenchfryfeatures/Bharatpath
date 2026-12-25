"""Local text extraction from real PDF and DOCX bytes.

The documents here are generated, not fixtures, so the test says exactly what
it put in and what it expects back. Textract will implement the same protocol;
these tests then become the comparison that shows what changing engine does to
the extracted text -- which, per invariant 1, changes the score.
"""

from __future__ import annotations

import io
import zipfile
import zlib

import docx
import pypdf
import pytest
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.core.errors import AppError
from app.modules.resume.domain import DOCX
from app.modules.resume.hidden_text import HiddenTextReport
from app.modules.resume.parser import (
    MAX_DOCX_BYTES,
    MAX_DOCX_PARAGRAPHS,
    MAX_DOCX_PARTS,
    MAX_DOCX_READS,
    MAX_DOCX_TAGS,
    MAX_DOCX_XML_BYTES,
    MAX_PAGES,
    MAX_PDF_STREAM_BYTES,
    MAX_TEXT_CHARS,
    DocumentTooLongError,
    EncryptedDocumentError,
    ExtractedDocument,
    LegacyDocUnsupportedError,
    LocalResumeParser,
    ResumeParser,
    UnreadableDocumentError,
    UnsupportedDocumentError,
    get_resume_parser,
    readable,
)

parser = LocalResumeParser()


def _pdf(pages: list[str], *, password: str | None = None) -> bytes:
    writer = pypdf.PdfWriter()
    for text in pages:
        page = writer.add_blank_page(width=612, height=792)
        writer.pages[-1]  # keep the reference explicit
        page.merge_page(_text_page(text))
    if password:
        writer.encrypt(password)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _text_page(text: str) -> pypdf.PageObject:
    """A page carrying a real text-drawing operator, so extract_text sees it."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    page = pypdf.PageObject.create_blank_page(width=612, height=792)
    content = DecodedStreamObject()
    content.set_data(stream)
    page[NameObject("/Contents")] = content
    font = DictionaryObject()
    font[NameObject("/Type")] = NameObject("/Font")
    font[NameObject("/Subtype")] = NameObject("/Type1")
    font[NameObject("/BaseFont")] = NameObject("/Helvetica")
    resources = DictionaryObject()
    fonts = DictionaryObject()
    fonts[NameObject("/F1")] = font
    resources[NameObject("/Font")] = fonts
    page[NameObject("/Resources")] = resources
    return page


def _docx_bytes(paragraphs: list[str], table: list[list[str]] | None = None) -> bytes:
    document = docx.Document()
    for p in paragraphs:
        document.add_paragraph(p)
    if table:
        t = document.add_table(rows=len(table), cols=len(table[0]))
        for r, row in enumerate(table):
            for c, value in enumerate(row):
                t.cell(r, c).text = value
    buf = io.BytesIO()
    document.save(buf)
    return buf.getvalue()


# --- the interface --------------------------------------------------------
def test_the_local_parser_satisfies_the_protocol() -> None:
    assert isinstance(get_resume_parser(), ResumeParser)


def test_the_version_pins_every_library_that_changes_the_output() -> None:
    """Invariant 1: a score must be replayable. A pypdf upgrade changes the
    extracted text, so it must change this string -- otherwise two different
    scores look like they came from the same engine."""
    v = parser.version
    assert pypdf.__version__ in v
    assert docx.__version__ in v
    assert parser.name == "local"


# --- pdf ------------------------------------------------------------------
def test_pdf_text_is_extracted() -> None:
    result = parser.extract(content=_pdf(["Priya Sharma Senior Engineer"]), mime="application/pdf")
    assert "Priya Sharma" in result.text
    assert result.page_count == 1
    assert result.parser == "local"


def test_every_page_is_read() -> None:
    result = parser.extract(
        content=_pdf(["Page One Alpha", "Page Two Beta"]), mime="application/pdf"
    )
    assert "Alpha" in result.text and "Beta" in result.text
    assert result.page_count == 2


def test_an_encrypted_pdf_gets_its_own_code() -> None:
    """A password-protected CV is a candidate mistake with an obvious remedy,
    so it must not read as corruption."""
    with pytest.raises(EncryptedDocumentError) as exc:
        parser.extract(content=_pdf(["secret"], password="hunter2"), mime="application/pdf")
    assert exc.value.code == "resume_document_encrypted"


def test_a_corrupt_pdf_is_refused_not_crashed() -> None:
    with pytest.raises(UnreadableDocumentError):
        parser.extract(content=b"%PDF-1.7\nnot really a pdf", mime="application/pdf")


# --- too long for a CV (2026-10-02) -------------------------------------------
def test_a_cv_at_the_page_limit_is_read_in_full() -> None:
    pages = [f"Page {n} Marker" for n in range(MAX_PAGES)]
    result = parser.extract(content=_pdf(pages), mime="application/pdf")
    assert result.page_count == MAX_PAGES
    assert f"Page {MAX_PAGES - 1} Marker" in result.text


def test_a_pdf_past_the_page_limit_is_refused_not_truncated() -> None:
    """A book used to be cut to 40 pages and scored. It is refused now, with
    the limit in `params` so the app can say it in the candidate's language."""
    pages = [f"Chapter {n}" for n in range(MAX_PAGES + 1)]
    with pytest.raises(DocumentTooLongError) as exc:
        parser.extract(content=_pdf(pages), mime="application/pdf")
    assert exc.value.code == "resume_too_long"
    assert exc.value.status_code == 422
    assert exc.value.params == {"max_pages": MAX_PAGES}


def test_a_docx_past_the_length_limit_is_refused() -> None:
    """A .docx has no page count, so a book saved as one is caught by length."""
    paragraph = "It was a bright cold day in April, and the clocks were striking. " * 20
    paragraphs = [paragraph] * (MAX_TEXT_CHARS // len(paragraph) + 2)
    with pytest.raises(DocumentTooLongError):
        parser.extract(content=_docx_bytes(paragraphs), mime=DOCX)


def test_a_long_cv_within_the_limit_is_accepted() -> None:
    paragraph = "Led a team of eight engineers building payment systems. " * 10
    paragraphs = [paragraph] * (MAX_TEXT_CHARS // len(paragraph) // 2)
    result = parser.extract(content=_docx_bytes(paragraphs), mime=DOCX)
    assert len(result.text) <= MAX_TEXT_CHARS


def test_ocr_refuses_no_more_pages_than_the_local_parser() -> None:
    """Otherwise a long scan the local parser would refuse could be read,
    and billed per page, by Textract instead."""
    from app.settings import Settings

    assert Settings.model_fields["resume_textract_max_pages"].default == MAX_PAGES


def test_a_document_past_the_length_limit_is_not_searched_for_hidden_text(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """It is refused either way, and drawing its pages is the slow part."""
    from app.modules.resume import parser as module

    searched: list[object] = []
    for search in ("find_hidden_text", "find_hidden_runs"):
        monkeypatch.setattr(module, search, lambda *args, **_: searched.append(args))
    long = "Led a team of eight engineers. " * (MAX_TEXT_CHARS // 30)
    for content, mime in ((_pdf([long]), "application/pdf"), (_docx_bytes([long]), DOCX)):
        with pytest.raises(DocumentTooLongError):
            parser.extract(content=content, mime=mime)
    assert searched == []


def test_a_pdf_page_that_unpacks_too_large_is_refused() -> None:
    """What a page unpacks to is held in memory whole, and the size of the file
    says little about it."""
    page = _text_page("Rahul Verma, Backend Engineer, Pune")
    stream = DecodedStreamObject()
    stream.set_data(page["/Contents"].get_data() + b" " * MAX_PDF_STREAM_BYTES)
    page[NameObject("/Contents")] = stream.flate_encode()
    writer = pypdf.PdfWriter()
    writer.add_page(page)
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(UnreadableDocumentError):
        parser.extract(content=buf.getvalue(), mime="application/pdf")


# --- how much one Word file may ask of the server (2026-12-24) --------------------
def _word(body: str = "", extra: dict[str, bytes] | None = None) -> bytes:
    """An ordinary Word file, with `body` (raw XML) put before its one paragraph."""
    source = zipfile.ZipFile(io.BytesIO(_docx_bytes(["Rahul Verma, Backend Engineer, Pune"])))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as out:
        for name in source.namelist():
            data = source.read(name)
            if name == "word/document.xml":
                data = data.replace(b"<w:body>", b"<w:body>" + body.encode(), 1)
            out.writestr(name, data)
        for name, data in (extra or {}).items():
            out.writestr(name, data)
    return buf.getvalue()


def _table(*rows: str) -> str:
    return "<w:tbl>" + "".join(f"<w:tr>{row}</w:tr>" for row in rows) + "</w:tbl>"


def _cell(properties: str = "", content: str = "<w:p/>") -> str:
    return f"<w:tc><w:tcPr>{properties}</w:tcPr>{content}</w:tc>"


@pytest.mark.parametrize(
    "body",
    [
        "<w:p/>" * (MAX_DOCX_PARAGRAPHS + 1),
        _table(_cell(content="<w:p/>" * (MAX_DOCX_PARAGRAPHS + 1))),
        "<w:p>" + "<w:r/>" * (MAX_DOCX_READS + 1) + "</w:p>",
        _table(_cell(f'<w:gridSpan w:val="{MAX_DOCX_READS + 1}"/>')),
        _table(_cell('<w:vMerge w:val="restart"/>'), *[_cell("<w:vMerge/>")] * 400),
        _table(_cell('<w:vMerge w:val="restart"/>') * 600, *[_cell("<w:vMerge/>") * 600] * 3),
    ],
    ids=[
        "paragraphs",
        "paragraphs in a cell",
        "runs",
        "a very wide cell",
        "a very tall cell",
        "a very wide row of tall cells",
    ],
)
def test_a_docx_with_more_in_it_than_any_cv_is_too_long(body: str) -> None:
    """The text alone does not show it: these hold hardly a word, and python-docx
    reads a merged cell again for every column and row it covers."""
    with pytest.raises(DocumentTooLongError) as exc:
        parser.extract(content=_word(body), mime=DOCX)
    assert exc.value.params == {"max_pages": MAX_PAGES}


@pytest.mark.parametrize(
    ("body", "extra"),
    [
        ("", {"word/media/image1.bmp": b"\0" * (MAX_DOCX_BYTES + 1)}),
        ("<!--" + " " * MAX_DOCX_XML_BYTES + "-->", {}),
        ("<w:x/>" * (MAX_DOCX_TAGS + 1), {}),
        ("", {f"customXml/part{n}.xml": b"" for n in range(MAX_DOCX_PARTS)}),
    ],
    ids=["a part", "the text's own part", "tags", "the number of parts"],
)
def test_a_docx_that_unpacks_too_large_is_refused_unopened(
    body: str, extra: dict[str, bytes], monkeypatch: pytest.MonkeyPatch
) -> None:
    """With the refusal a file we cannot use already gets, which says to paste
    the text instead."""
    content = _word(body, extra)
    opened: list[object] = []
    monkeypatch.setattr(docx, "Document", opened.append)
    with pytest.raises(UnreadableDocumentError) as exc:
        parser.extract(content=content, mime=DOCX)
    assert exc.value.code == "resume_unreadable_document"
    assert opened == []


def test_the_size_a_part_states_is_not_taken_for_its_size() -> None:
    """A zip says how large each part is; what counts is how much comes out."""
    name, said = "word/media/image1.bmp", 10
    content = bytearray(_word(extra={name: b"\0" * (MAX_DOCX_BYTES + 1)}))
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        listed = content.rindex(name.encode()) - 46  # its entry in the list at the end
        local = archive.getinfo(name).header_offset
    for start in (listed + 16, local + 14):  # checksum, packed size, size
        content[start : start + 4] = zlib.crc32(b"\0" * said).to_bytes(4, "little")
        content[start + 8 : start + 12] = said.to_bytes(4, "little")
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        assert archive.getinfo(name).file_size == said

    with pytest.raises(UnreadableDocumentError):
        parser.extract(content=bytes(content), mime=DOCX)


def test_a_picture_is_not_counted_as_tags() -> None:
    """A dark grey picture is the same byte as `<`, over and over."""
    content = _word(extra={"word/media/image1.bmp": b"BM" + b"<" * (MAX_DOCX_TAGS + 1)})
    assert "Rahul Verma" in parser.extract(content=content, mime=DOCX).text


def test_a_cv_laid_out_in_merged_cells_reads_as_it_always_did() -> None:
    """The ceilings refuse; they never change the text of a file they let through."""
    side = "<w:p><w:r><w:t>Skills</w:t></w:r></w:p>"
    jobs = [f"<w:p><w:r><w:t>{name}</w:t></w:r></w:p>" for name in ("Infosys", "Wipro", "TCS")]
    body = _table(
        _cell('<w:gridSpan w:val="3"/>', "<w:p><w:r><w:t>Work</w:t></w:r></w:p>"),
        _cell('<w:vMerge w:val="restart"/>', side) + _cell('<w:gridSpan w:val="2"/>', jobs[0]),
        _cell("<w:vMerge/>") + _cell('<w:gridSpan w:val="2"/>', jobs[1]),
        _cell("<w:vMerge/>") + _cell('<w:gridSpan w:val="2"/>', jobs[2]),
    )
    result = parser.extract(content=_word(body), mime=DOCX)
    assert result.text.splitlines() == [
        "Rahul Verma, Backend Engineer, Pune",
        "Work",
        "Skills | Infosys",
        "Skills | Wipro",
        "Skills | TCS",
    ]


def test_a_docx_whose_table_makes_no_sense_is_refused_not_crashed() -> None:
    """Opened without complaint, and only found damaged while it is read."""
    content = _word(_table(_cell("<w:vMerge/>")))  # continues a cell that is not there
    with pytest.raises(UnreadableDocumentError):
        parser.extract(content=content, mime=DOCX)


# --- docx -----------------------------------------------------------------
def test_docx_paragraphs_are_extracted() -> None:
    result = parser.extract(content=_docx_bytes(["Rahul Verma", "Backend Engineer"]), mime=DOCX)
    assert "Rahul Verma" in result.text and "Backend Engineer" in result.text


def test_docx_table_content_is_not_lost() -> None:
    """A large share of CV templates lay the whole document out in a
    borderless table. `document.paragraphs` returns nothing for those, and the
    failure is silent: an empty resume that scores as no experience at all."""
    content = _docx_bytes(
        [],
        table=[["Experience", "2019-2024"], ["Infosys", "Senior Developer"]],
    )
    result = parser.extract(content=content, mime=DOCX)
    for expected in ("Experience", "2019-2024", "Infosys", "Senior Developer"):
        assert expected in result.text, f"{expected!r} lost from a table"


def test_a_merged_heading_is_not_repeated_across_its_cells() -> None:
    result = parser.extract(content=_docx_bytes([], table=[["Skills", "Skills"]]), mime=DOCX)
    assert result.text.count("Skills") == 1


def test_a_corrupt_docx_is_refused_not_crashed() -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", "not xml at all <<<")
    with pytest.raises(UnreadableDocumentError):
        parser.extract(content=buf.getvalue(), mime=DOCX)


# --- unsupported ----------------------------------------------------------
@pytest.mark.parametrize(
    ("read", "kept"),
    [
        (chr(0xD83D) + chr(0xDCDE), chr(0x1F4DE)),
        (chr(0xD83D), ""),
        (chr(0xDCDE), ""),
        (chr(0), ""),
        (chr(1) + chr(12), chr(1) + chr(12)),
    ],
    ids=["two-halves", "first-half", "second-half", "nul", "storable"],
)
def test_what_a_file_gives_can_always_be_saved(read: str, kept: str) -> None:
    """Some PDFs give each half of an emoji, a phone icon say, as a character
    of its own. Postgres stores neither half and no NUL, so such a resume was
    read and then never saved (2026-12-24). **Nothing else may change**: this
    is the text a score is computed from."""
    line = "Priya Sharma, analyst. Five years with SQL and reporting in Pune. "
    document = ExtractedDocument(
        text=f"{read} 98\n{line * 4}",
        page_count=1,
        parser="local",
        parser_version="x",
        hidden=HiddenTextReport(text=f"SQL{read}"),
    )
    accepted = readable(document)
    assert accepted.text == f"{kept} 98\n{line * 4}"
    assert accepted.hidden == HiddenTextReport(text=f"SQL{kept}")


def test_legacy_doc_is_refused_with_an_actionable_code() -> None:
    with pytest.raises(LegacyDocUnsupportedError) as exc:
        parser.extract(content=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", mime="application/msword")
    assert exc.value.code == "resume_legacy_doc_unsupported"


def test_an_unknown_mime_is_refused() -> None:
    with pytest.raises(UnsupportedDocumentError):
        parser.extract(content=b"\x89PNG", mime="image/png")


def test_errors_carry_no_pre_rendered_english() -> None:
    """The candidate reads this in their own language (plan.md N9), so the
    error must carry a code and substitution params -- never a sentence."""
    for exc_type in (LegacyDocUnsupportedError, EncryptedDocumentError, DocumentTooLongError):
        err: AppError = exc_type()
        assert err.code and " " not in err.code
        assert isinstance(err.params, dict)
