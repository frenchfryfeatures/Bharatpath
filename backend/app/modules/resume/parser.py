"""Text extraction from an uploaded CV.

An interface with one implementation today. Textract is deferred -- it bills
per page, and while **N2 (may CV text leave India?) is unanswered**, keeping
extraction in-process is the answer that cannot be wrong. See CLAUDE.md.

**Every extraction records which engine produced it.** That is not
bookkeeping. Invariant 1 requires a score to be reproducible from the stored
extraction chain, and a different parser yields different text and therefore a
different score. Storing `parser` and `parser_version` is what lets a replay
say *"this score came from pypdf 6.18"* rather than silently producing a
different number later. Changing parser is a **re-score**, not an upgrade.
"""

from __future__ import annotations

import io
import zipfile
from contextlib import AbstractContextManager, nullcontext
from dataclasses import dataclass, fields, replace
from typing import Any, Final, Protocol, runtime_checkable

import docx
import pypdf
from fastapi import status

from app.core.errors import AppError
from app.core.logging import get_logger
from app.modules.resume.domain import DOCX, LEGACY_DOC, MIN_CV_CHARS
from app.modules.resume.hidden_text import (
    NOT_ANALYSED,
    HiddenTextReport,
    find_hidden_runs,
    find_hidden_text,
)
from app.settings import Settings, get_settings

logger = get_logger(__name__)

#: Bump when the extraction *logic* changes in a way that alters output --
#: not when an unrelated line moves. Library versions are appended
#: automatically, so a pypdf upgrade is already visible without touching this.
#:
#: 2: hidden-text analysis added. **`text` is
#: unchanged**, so this is not a re-score -- the bump records that the
#: extractor now produces a field older extractions do not have, which is
#: what lets a reader tell "analysed, clean" from "never analysed".
EXTRACTOR_REVISION: Final = "2"

#: A CV is a handful of pages. A document past this is either not a CV (a
#: book, a thesis) or an attempt to burn worker time and a model call, and it
#: is **refused, not truncated**. Truncating would score the first pages of a
#: book as if they were a CV and send that number to employers.
#:
#: Refusing changes no accepted document's text -- anything within the limit
#: was always read in full -- so this is not a re-score and
#: `EXTRACTOR_REVISION` stays as it is.
MAX_PAGES: Final = 10

#: The same limit for a document with no page count. A .docx is paginated by
#: whatever renders it, so its length is measured in characters instead:
#: about ten dense pages. Applied to PDFs too, which catches ten pages of
#: very small type.
MAX_TEXT_CHARS: Final = 30_000

#: The most one stream of a PDF, a page's drawing or a font, may unpack to
#: (2026-12-24; pypdf allows 75 MB). A page with this much drawing is past
#: pypdf's own limit on operators, and the largest font anyone embeds is 23 MB.
MAX_PDF_STREAM_BYTES: Final = 25_000_000

#: How much a Word file may unpack to (2026-12-24). It is a zip, so what was
#: uploaded says little about how large it is once open, and python-docx opens
#: all of it at once. A CV full of photographs stays well inside these.
MAX_DOCX_BYTES: Final = 50_000_000
#: The most any one of its XML parts may be, the text itself included.
MAX_DOCX_XML_BYTES: Final = 20_000_000
MAX_DOCX_PARTS: Final = 2_000
#: Tags and attributes in all its XML. Each takes a hundred bytes or more once
#: open, however few it took to write. About 12 MB of Word's own XML.
MAX_DOCX_TAGS: Final = 1_000_000

#: A long CV has a few hundred paragraphs, those in its tables included.
MAX_DOCX_PARAGRAPHS: Final = 5_000
#: Runs, rows and cells, with a merged cell counted again for every column and
#: row it covers, because python-docx reads it again for each.
MAX_DOCX_READS: Final = 50_000


# Distinct codes rather than English prose. The client renders the message in
# the candidate's language (plan.md N9 lists six to eight), so an error that
# carries a pre-written English sentence is untranslatable by construction --
# which is why `AppError` takes `params` for substitution and not a string.
class UnsupportedDocumentError(AppError):
    """A type we accept at upload but cannot read."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "resume_unsupported_document"
    title = "Unsupported document"


class LegacyDocUnsupportedError(UnsupportedDocumentError):
    """Legacy OLE2 `.doc`. Separate from the general case because the client
    can tell the candidate exactly what to do: save as PDF or .docx."""

    code = "resume_legacy_doc_unsupported"
    title = "Legacy Word document"


class UnreadableDocumentError(AppError):
    """The right type, but truncated or corrupt."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "resume_unreadable_document"
    title = "Document could not be read"


class DocumentTooLongError(AppError):
    """Longer than any CV (`MAX_PAGES`, `MAX_TEXT_CHARS`). A final answer:
    OCR would read the same document and bill for every page of it, so the
    fallback never retries this one."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "resume_too_long"
    title = "Document is too long for a CV"


class EncryptedDocumentError(UnreadableDocumentError):
    """Password protected. A candidate mistake with an obvious remedy, so it
    gets its own code rather than reading as corruption."""

    code = "resume_document_encrypted"
    title = "Document is password protected"


@dataclass(frozen=True, slots=True)
class ExtractedDocument:
    text: str
    page_count: int
    parser: str
    parser_version: str
    #: Text the document renders but a reader cannot see.
    #:
    #: **Additive, and `text` above is unchanged by it.** pypdf's ordinary
    #: extraction returns hidden and visible text alike -- it has no notion of
    #: the difference -- so `text` is byte-identical to what it was before
    #: this field existed, no score moves, and nothing needs re-scoring.
    #:
    #: `NOT_ANALYSED` when the parser cannot tell (Textract, which re-renders
    #: the page and so cannot see how text was drawn). That is deliberately
    #: distinct from an empty result: "nobody looked" is not "nothing found".
    hidden: HiddenTextReport = NOT_ANALYSED


@runtime_checkable
class ResumeParser(Protocol):
    """What a parser must provide. `TextractResumeParser` will implement this
    unchanged -- that is the point of it being a protocol."""

    @property
    def name(self) -> str: ...

    @property
    def version(self) -> str: ...

    def extract(
        self,
        *,
        content: bytes,
        mime: str,
        bucket: str | None = None,
        key: str | None = None,
    ) -> ExtractedDocument:
        """`bucket`/`key` locate the same document in S3.

        Textract reads multi-page PDFs from S3 rather than from an inline
        byte array -- the synchronous, bytes-in API handles single-page images
        only. The local parser ignores them.
        """
        ...


def _refuse_if_too_long(text: str) -> None:
    if len(text.strip()) > MAX_TEXT_CHARS:
        raise DocumentTooLongError(params={"max_pages": MAX_PAGES})


def _pypdf_ceilings() -> AbstractContextManager[Any]:
    """pypdf's own ceilings, with `MAX_PDF_STREAM_BYTES` for a stream.

    Only the settings the installed pypdf has: its version is not pinned, and
    one it renamed must not refuse every PDF there is.
    """
    settings = getattr(pypdf, "Configuration", None)
    has = {f.name for f in fields(settings)} if settings else set()
    ours: dict[str, Any] = {
        name: MAX_PDF_STREAM_BYTES
        for name in (
            "zlib_maximum_output_length",
            "lzw_maximum_output_length",
            "run_length_maximum_output_length",
            "brotli_maximum_output_length",
            "array_based_stream_maximum_output_length",
        )
        if name in has
    }
    return pypdf.apply_configuration(**ours) if ours else nullcontext()


def _refuse_if_it_unpacks_too_large(content: bytes) -> None:
    """Look through a Word file before python-docx unpacks it all into memory.

    Every part is read to its end, a piece at a time, and counted as it comes:
    the size a zip states for a part is only what its maker wrote there.
    """
    too_large = UnreadableDocumentError(params={"mime": DOCX})
    # Every part has one of these in the list at the end of the file, so the
    # parts are counted without building that list.
    if content.count(b"PK\x01\x02") > MAX_DOCX_PARTS:
        raise too_large
    unpacked = tags = 0
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        for part in archive.infolist():
            if part.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                # Word writes no other kind, and no other can be read in pieces.
                raise too_large
            # More than we allow, or the part would be cut off at the size it states.
            part.file_size = MAX_DOCX_BYTES + 1
            size, is_xml = 0, True
            with archive.open(part) as stream:
                while piece := stream.read(65_536):
                    if size == 0:
                        # A picture or a font holds the bytes of a tag by chance.
                        start = piece.lstrip(b"\xef\xbb\xbf\xff\xfe\x00 \t\r\n")
                        is_xml = start[:1] in (b"<", b"")
                    size += len(piece)
                    unpacked += len(piece)
                    if is_xml:
                        tags += piece.count(b"<") + piece.count(b"=") + piece.count(b"&")
                    if (
                        unpacked > MAX_DOCX_BYTES
                        or tags > MAX_DOCX_TAGS
                        or (is_xml and size > MAX_DOCX_XML_BYTES)
                    ):
                        raise too_large


def _refuse_if_there_is_too_much_to_read(document: Any) -> None:
    """Count what the two walks over a Word file will read, before either.

    Its text does not show it: thousands of empty paragraphs hold none, and
    python-docx reads a merged cell again for every column and row it covers,
    climbing back up the rows each time.
    """
    too_long = DocumentTooLongError(params={"max_pages": MAX_PAGES})
    body = document.element
    if body.xpath("count(.//w:p)") > MAX_DOCX_PARAGRAPHS:
        raise too_long
    reads = body.xpath("count(.//w:r) + count(.//w:tbl) + count(.//w:tr)")
    if reads > MAX_DOCX_READS:
        raise too_long
    for table in document.tables:
        above: dict[int, float] = {}  # what the cell starting at each column took
        for row in table._tbl.tr_lst:
            here: dict[int, float] = {}
            column = row.grid_before
            for place, cell in enumerate(row.tc_lst):
                if cell.vMerge == "continue":
                    # Climbing one row passes every cell before this one, twice.
                    here[column] = above.get(column, 0) + 1 + place / 10
                else:
                    here[column] = max(1, cell.grid_span) * cell.xpath(
                        "1 + count(.//w:p) + count(.//w:r) + string-length(.) div 1000"
                    )
                reads += here[column]
                if reads > MAX_DOCX_READS:
                    raise too_long
                column += cell.grid_span
            above = here


class LocalResumeParser:
    """pypdf and python-docx, in-process. No network, no per-page cost.

    A file somebody sent us is read through `apart.ApartResumeParser`, which
    runs this in a process of its own."""

    name = "local"

    @property
    def version(self) -> str:
        """Pins everything that can change the output. A pypdf upgrade
        produces a different version string, so scores extracted before and
        after are distinguishable rather than silently mixed."""
        return f"{EXTRACTOR_REVISION}+pypdf{pypdf.__version__}+docx{docx.__version__}"

    def extract(
        self,
        *,
        content: bytes,
        mime: str,
        bucket: str | None = None,
        key: str | None = None,
    ) -> ExtractedDocument:
        hidden = NOT_ANALYSED
        if mime == "application/pdf":
            with _pypdf_ceilings():
                text, pages, hidden = self._pdf(content)
        elif mime == DOCX:
            text, pages, hidden = self._docx(content)
        elif mime == "application/msword":
            # Legacy OLE2 .doc. Refused at upload; this branch remains for
            # files accepted before that rule, so they fail with the same
            # actionable code rather than a generic one.
            raise LegacyDocUnsupportedError()
        else:
            raise UnsupportedDocumentError(params={"mime": mime})

        return ExtractedDocument(
            text=text.strip(),
            page_count=pages,
            parser=self.name,
            parser_version=self.version,
            hidden=hidden,
        )

    def _pdf(self, content: bytes) -> tuple[str, int, HiddenTextReport]:
        try:
            reader = pypdf.PdfReader(io.BytesIO(content))
            if reader.is_encrypted:
                # A password-protected CV is a user mistake, not an attack.
                # It needs a message they can act on, not a 500.
                raise EncryptedDocumentError()
            # Counted before a single page is read, so a book costs nothing.
            if len(reader.pages) > MAX_PAGES:
                raise DocumentTooLongError(params={"max_pages": MAX_PAGES})
            pages = reader.pages
            # **This line produces the scored text and must stay as it is.**
            # The hidden-text pass below is separate and additive; folding the
            # two into one traversal would risk changing `text` by a character
            # and silently moving every score (invariant 1).
            text = "\n".join(page.extract_text() or "" for page in pages)
            _refuse_if_too_long(text)
        except AppError:
            raise
        except Exception as exc:  # pypdf raises a wide range on malformed input
            logger.warning("pdf_extract_failed", error=str(exc))
            raise UnreadableDocumentError(params={"mime": "application/pdf"}) from exc

        # Outside the try, deliberately: `find_hidden_text` never raises, and
        # putting it inside would let a detector bug surface to the candidate
        # as an unreadable CV.
        return text, len(reader.pages), find_hidden_text(pages, content=content)

    def _docx(self, content: bytes) -> tuple[str, int, HiddenTextReport]:
        try:
            _refuse_if_it_unpacks_too_large(content)
            document = docx.Document(io.BytesIO(content))
            _refuse_if_there_is_too_much_to_read(document)
            text = self._docx_text(document)
            _refuse_if_too_long(text)
        except AppError:
            raise
        except Exception as exc:
            logger.warning("docx_extract_failed", error=str(exc))
            raise UnreadableDocumentError(params={"mime": DOCX}) from exc

        # .docx has no page count without rendering it; pagination is decided
        # by the renderer, not stored in the file. 0 means "not applicable".
        return text, 0, find_hidden_runs(document)

    @staticmethod
    def _docx_text(document: Any) -> str:
        parts = [p.text for p in document.paragraphs]

        # **Tables are not optional.** A large share of CV templates lay the
        # whole document out in a borderless table, and `document.paragraphs`
        # returns nothing for those -- the failure mode is a silently empty
        # resume that scores as though the candidate had no experience.
        for table in document.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells]
                # A row's cells repeat across a horizontal merge; collapsing
                # neighbours keeps a merged heading from appearing four times.
                deduped = [c for i, c in enumerate(cells) if c and (i == 0 or c != cells[i - 1])]
                if deduped:
                    parts.append(" | ".join(deduped))
        return "\n".join(parts)


#: Below this, extracted text is treated as nothing at all. A CV with fewer
#: characters than this is not a CV -- it is a scan whose text layer holds a
#: stray header, which is exactly the case OCR exists to rescue.
MIN_USEFUL_CHARS: Final = 120


def _storable(text: str) -> str:
    """Without the two things Postgres cannot store: NUL, and half an emoji.

    Some PDFs give each half of an emoji, a phone icon say, as a character of
    its own. Halves standing together are joined; one alone goes. Nothing else
    is touched, because this is the text a score is computed from.
    """
    whole = text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "ignore")
    return whole.replace("\0", "")


def readable(document: ExtractedDocument) -> ExtractedDocument:
    """The document, once every parser has had its turn -- or a refusal.

    An empty result is a *success* to pypdf and to Textract alike, so it is
    judged here, where a document is accepted. Accepted anyway, a photo of a
    CV becomes a resume with nothing in it that somebody then pays to score.

    A line is counted once: a scanner app prints its name on every page.
    """
    document = replace(
        document,
        text=_storable(document.text),
        hidden=replace(document.hidden, text=_storable(document.hidden.text)),
    )
    lines = {line.strip() for line in document.text.splitlines()}
    if sum(map(len, lines)) < MIN_CV_CHARS:
        raise UnreadableDocumentError()
    return document


class FallbackResumeParser:
    """Local libraries first; OCR only when they cannot read the document.

    The interesting trigger is not an exception -- it is **success with no
    text**. A phone photo saved as a PDF parses cleanly and yields an empty
    string, so a parser that only fell back on errors would score that
    candidate as having no experience and never notice. Short output is
    therefore treated the same as failure.

    Cost follows from that ordering: a normal CV never reaches Textract, so
    the per-page bill is paid only for documents that genuinely need OCR.
    """

    name = "local+textract"

    def __init__(self, primary: ResumeParser, fallback: ResumeParser | None) -> None:
        self._primary = primary
        self._fallback = fallback

    @property
    def version(self) -> str:
        fallback = self._fallback.version if self._fallback else "off"
        return f"{self._primary.version}|{fallback}"

    def extract(
        self,
        *,
        content: bytes,
        mime: str,
        bucket: str | None = None,
        key: str | None = None,
    ) -> ExtractedDocument:
        reason: str
        try:
            result = self._primary.extract(content=content, mime=mime, bucket=bucket, key=key)
        except DocumentTooLongError:
            # Never OCR'd: Textract would read the same pages and bill each one.
            raise
        except AppError as exc:
            if self._fallback is None or mime in (DOCX, LEGACY_DOC):
                # Textract reads no Word file: asked, it would only hide the reason.
                raise
            reason = exc.code
        else:
            if len(result.text) >= MIN_USEFUL_CHARS or self._fallback is None:
                # The common path: a normal CV, read for nothing.
                return result
            reason = "empty_extraction"

        if not bucket or not key:
            # Nothing to OCR from. Re-run the primary so the caller gets the
            # real reason rather than a confusing "no location" error.
            logger.warning("ocr_skipped_no_s3_location", mime=mime, reason=reason)
            return self._primary.extract(content=content, mime=mime)

        logger.info("ocr_fallback", mime=mime, reason=reason)
        return self._fallback.extract(content=content, mime=mime, bucket=bucket, key=key)


def get_resume_parser(settings: Settings | None = None) -> ResumeParser:
    """The single place a parser is chosen."""
    from app.modules.resume.apart import ApartResumeParser

    settings = settings or get_settings()
    if not settings.resume_textract_fallback_enabled:
        # Deliberate: with OCR off, a scanned CV fails loudly rather than
        # being scored as an empty resume.
        return ApartResumeParser()

    from app.modules.resume.textract import TextractResumeParser

    return FallbackResumeParser(ApartResumeParser(), TextractResumeParser(settings))
