"""Resume intake end to end: presign, complete, paste, manual.

S3 is faked at the `app.core.storage` boundary -- these tests are about the
transaction boundary and the trust rules, and both must hold in CI where there
are no AWS credentials. The storage layer itself is exercised against real S3
by `scripts/verify_ocr_fallback.py`.
"""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

import pytest
from sqlalchemy import text

from app.core import storage
from app.modules.resume.domain import upload_key
from tests.conftest import _seed_url, sessions

pytestmark = pytest.mark.integration


def _real_pdf() -> bytes:
    """A structurally valid PDF carrying real text.

    A blob that merely starts with `%PDF-` sniffs as a PDF and then fails to
    parse, which correctly sends it down the OCR path -- but that makes these
    tests about Textract rather than about intake.
    """
    import io

    import pypdf
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    # Comfortably more than MIN_USEFUL_CHARS. A shorter CV would be treated as
    # an empty extraction and routed to OCR -- correct behaviour, but it would
    # make these tests depend on Textract.
    lines = [
        b"Priya Sharma - Senior Backend Engineer, Bengaluru",
        b"Infosys, Senior Developer, 2019 to 2024",
        b"Built payment services handling high request volumes.",
        b"B.Tech Computer Science, VIT Vellore, 2015",
        b"Skills: Python, PostgreSQL, Kubernetes, AWS",
    ]
    stream = (
        b"BT /F1 12 Tf 72 720 Td "
        + b" ".join(b"(" + line + b") Tj 0 -18 Td" for line in lines)
        + b" ET"
    )

    page = pypdf.PageObject.create_blank_page(width=612, height=792)
    content = DecodedStreamObject()
    content.set_data(stream)
    page[NameObject("/Contents")] = content
    font = DictionaryObject()
    font[NameObject("/Type")] = NameObject("/Font")
    font[NameObject("/Subtype")] = NameObject("/Type1")
    font[NameObject("/BaseFont")] = NameObject("/Helvetica")
    fonts = DictionaryObject()
    fonts[NameObject("/F1")] = font
    resources = DictionaryObject()
    resources[NameObject("/Font")] = fonts
    page[NameObject("/Resources")] = resources

    writer = pypdf.PdfWriter()
    writer.add_page(page)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


PDF = _real_pdf()


class FakeS3:
    """S3 as `app.core.storage` uses it. Bytes really move, a copy honours its
    If-Match, a read honours its limit and a link does only what it was signed
    for. Records deletions, because cleaning up a rejected upload is a
    requirement and not an optimisation."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.deleted: list[str] = []
        self.content_types: dict[str, str] = {}
        self.metadata: dict[str, dict[str, str]] = {}
        #: Every upload link handed out, and the one key it can write.
        self.upload_links: dict[str, str] = {}

    def install(self, monkeypatch: pytest.MonkeyPatch) -> None:
        """Stand in for every call that would reach S3, or sign with whatever
        AWS credentials the machine has: a developer's pass, CI's none fails."""
        for name in (
            "head_object",
            "read_head_bytes",
            "read_whole_object",
            "copy_object",
            "delete_object",
            "delete_prefix",
            "download_object",
            "presign_put",
            "presign_get",
            "put_object",
        ):
            monkeypatch.setattr(storage, name, getattr(self, name))

    def send(self, url: str, body: bytes) -> str:
        """What a client does with an upload link, as often as it likes while
        the link lives. The link alone decides where the bytes land."""
        key = self.upload_links[url]
        self.objects[key] = body
        return key

    def during_the_check(
        self, monkeypatch: pytest.MonkeyPatch, happens: Callable[[], Awaitable[None]]
    ) -> None:
        """Run `happens` once, when the next file has been taken in and is about
        to be looked at."""

        async def look(*, bucket: str, key: str, count: int) -> bytes:
            monkeypatch.setattr(storage, "read_head_bytes", self.read_head_bytes)
            await happens()
            return await self.read_head_bytes(bucket=bucket, key=key, count=count)

        monkeypatch.setattr(storage, "read_head_bytes", look)

    @staticmethod
    def _etag(body: bytes) -> str:
        return hashlib.sha256(body).hexdigest()[:32]

    async def head_object(self, *, bucket: str, key: str) -> dict[str, Any] | None:
        blob = self.objects.get(key)
        if blob is None:
            return None
        return {
            "size_bytes": len(blob),
            "etag": self._etag(blob),
            "content_type": self.content_types.get(key),
            "last_modified": datetime.now(UTC),
            "metadata": self.metadata.get(key, {}),
        }

    async def read_head_bytes(self, *, bucket: str, key: str, count: int) -> bytes:
        return self.objects.get(key, b"")[:count]

    async def read_whole_object(self, *, bucket: str, key: str, max_bytes: int) -> bytes:
        body = self.objects.get(key, b"")
        if len(body) > max_bytes:
            raise storage.ObjectTooLargeError
        return body

    async def copy_object(self, *, bucket: str, source: str, key: str, if_match: str) -> bool:
        body = self.objects.get(source)
        if body is None or self._etag(body) != if_match:
            return False
        self.objects[key] = body
        return True

    async def delete_object(self, *, bucket: str, key: str) -> None:
        self.deleted.append(key)
        self.objects.pop(key, None)

    async def delete_prefix(self, *, bucket: str, prefix: str, keys: list[str]) -> None:
        for key in [k for k in self.objects if k.startswith(prefix)]:
            await self.delete_object(bucket=bucket, key=key)

    async def presign_put(
        self, *, bucket: str, key: str, expires_in: int, content_length: int | None = None
    ) -> str:
        url = f"https://s3.test/{bucket}/{key}?sig=x"
        self.upload_links[url] = key
        return url

    async def put_object(
        self,
        *,
        bucket: str,
        key: str,
        body: bytes,
        content_type: str,
        metadata: dict[str, str] | None = None,
    ) -> None:
        self.objects[key] = body
        self.content_types[key] = content_type
        self.metadata[key] = metadata or {}

    async def download_object(self, *, bucket: str, key: str, path: str) -> None:
        await asyncio.to_thread(Path(path).write_bytes, self.objects[key])

    async def presign_get(
        self,
        *,
        bucket: str,
        key: str,
        expires_in: int,
        content_type: str | None,
        filename: str | None = None,
    ) -> str:
        said = {"expires": expires_in, "type": content_type or "", "filename": filename or ""}
        return f"https://s3.test/{bucket}/{key}?{urlencode(said)}"


def opens_as(url: str) -> str:
    """The type a `FakeS3` link says the file is."""
    return parse_qs(urlparse(url).query, keep_blank_values=True)["type"][0]


@pytest.fixture
def fake_s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    fake = FakeS3()
    fake.install(monkeypatch)
    return fake


@pytest.fixture
async def candidate() -> uuid.UUID:
    """A user row to hang resumes off. Seeded as the migrator, like every
    other fixture -- the app role is genuinely subject to RLS."""
    user_id = uuid.uuid4()
    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO users (id, cognito_sub, pool, phone, status, locale) "
                "VALUES (:id, :sub, 'CANDIDATE', :phone, 'ACTIVE', 'en')"
            ),
            {
                "id": str(user_id),
                "sub": f"local|{user_id}",
                "phone": f"+9199{uuid.uuid4().int % 10**8:08d}",
            },
        )
    return user_id


@pytest.fixture
def local_parser_only(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pin extraction to the in-process parser.

    **Without this a test that feeds in an unreadable PDF calls AWS.** That is
    the parser behaving correctly -- a document pypdf cannot read is exactly
    what the OCR fallback exists for -- but it makes the test depend on
    credentials, on the network, and on Textract's account state, and it bills
    per page if it ever succeeds. Today it "passes" only because this account
    returns SubscriptionRequiredException.

    Pinned at `get_resume_parser` rather than by overriding the setting,
    because the task resolves the parser through that function and the seam is
    the same one production switches on.
    """
    from app.modules.resume import parser as parser_module

    monkeypatch.setattr(
        parser_module,
        "get_resume_parser",
        lambda settings=None: parser_module.LocalResumeParser(),
    )


async def _uploaded(fake: FakeS3, user_id: uuid.UUID, body: bytes) -> uuid.UUID:
    """A ticket, and the file sent with it. Not completed yet."""
    from app.modules.resume import service

    upload_id, url, _ = await service.issue_upload_ticket(user_id=user_id)
    fake.send(url, body)
    return upload_id


async def _complete(user_id: uuid.UUID, upload_id: uuid.UUID) -> tuple[uuid.UUID, str]:
    """Returns `(resume_file_id, scan_status)`. The service also returns the
    parse status; the tests that care about it read it back through
    `get_file_status`, which is what a client actually polls."""
    from app.modules.resume import service

    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        file_id, scan_status, _parse_status = await service.complete_upload(
            session, user_id=user_id, upload_id=upload_id
        )
        return file_id, scan_status


# --- the transaction boundary --------------------------------------------
async def test_presigning_writes_no_row(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    """The plan's requirement, stated as an absence: an abandoned upload must
    leave nothing behind, so there is nothing to clean up."""
    from app.modules.resume import service

    await service.issue_upload_ticket(user_id=candidate)

    factory = sessions(_seed_url())
    async with factory() as session:
        count = await session.scalar(
            text("SELECT count(*) FROM resume_files WHERE user_id = :u"), {"u": candidate}
        )
    assert count == 0


async def test_completing_an_upload_that_never_arrived_is_a_404(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    from app.modules.resume.service import UploadNotFoundError

    with pytest.raises(UploadNotFoundError):
        await _complete(candidate, uuid.uuid4())


async def test_a_rejected_upload_creates_no_row_and_deletes_the_object(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """A partial record is the failure mode the boundary exists to prevent.
    The object goes too: holding a rejected file is storage we pay for and
    personal data we have no reason to keep."""
    from app.modules.resume.service import UploadRejectedError

    upload_id = await _uploaded(fake_s3, candidate, b"\x89PNG\r\n\x1a\n" + b"not a cv" * 20)

    with pytest.raises(UploadRejectedError) as exc:
        await _complete(candidate, upload_id)
    assert exc.value.code == "upload_unrecognised_type"

    factory = sessions(_seed_url())
    async with factory() as session:
        count = await session.scalar(
            text("SELECT count(*) FROM resume_files WHERE id = :i"), {"i": upload_id}
        )
    assert count == 0, "a rejected upload left a partial row"
    assert fake_s3.objects == {}, "the rejected object was left in the bucket"


async def test_a_valid_upload_creates_the_row_and_an_event(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    upload_id = await _uploaded(fake_s3, candidate, PDF)

    file_id, scan_status = await _complete(candidate, upload_id)
    assert file_id == upload_id, "the row id must be the upload id"
    assert scan_status == "PENDING", "no scanner is wired; CLEAN would be a lie"

    factory = sessions(_seed_url())
    async with factory() as session:
        mime = await session.scalar(
            text("SELECT mime FROM resume_files WHERE id = :i"), {"i": file_id}
        )
        events = await session.scalar(
            text("SELECT count(*) FROM outbox WHERE aggregate_id = :a"), {"a": str(file_id)}
        )
    assert mime == "application/pdf"
    assert events == 1, "the row and its event must be written together"


async def test_completing_twice_does_not_create_a_second_row(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The client retries; the outbox is at-least-once. One upload, one row."""
    upload_id = await _uploaded(fake_s3, candidate, PDF)

    first, _ = await _complete(candidate, upload_id)
    second, _ = await _complete(candidate, upload_id)
    assert first == second


# --- a file stays the file we checked (2026-12-24) -------------------------
OTHER = PDF.replace(b"Priya", b"Anita")


async def test_what_a_link_writes_later_never_reaches_the_kept_file(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The link lives on for a while after the upload is completed. The resume
    people open must stay the one that was checked and is about to be read."""
    from app.modules.resume import service

    kept: dict[str, bytes] = {}
    upload_id, url, _ = await service.issue_upload_ticket(user_id=candidate)
    kept[upload_key(user_id=candidate, upload_id=upload_id)] = PDF
    fake_s3.send(url, PDF)
    first = await _complete(candidate, upload_id)
    assert fake_s3.objects == kept, "moved, and nothing left where the link writes"

    fake_s3.send(url, OTHER)
    assert await _complete(candidate, upload_id) == first, "a repeat is the same answer"
    assert kept.items() <= fake_s3.objects.items()


async def test_the_copy_is_what_is_checked(
    candidate: uuid.UUID, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sent again in the middle of the check: what is looked at is already out
    of the sender's reach, so the answer is about the file that is kept."""
    from app.modules.resume import service

    upload_id, url, _ = await service.issue_upload_ticket(user_id=candidate)
    fake_s3.send(url, PDF)

    async def sent_again() -> None:
        fake_s3.send(url, b"<html>not a resume</html>")

    fake_s3.during_the_check(monkeypatch, sent_again)
    await _complete(candidate, upload_id)
    assert fake_s3.objects[upload_key(user_id=candidate, upload_id=upload_id)] == PDF


async def test_a_second_completion_waits_for_the_first(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """Side by side, the second could move another file over the one the first
    has just checked. It waits, and then has nothing left to do."""
    from app.modules.resume import service

    upload_id, url, _ = await service.issue_upload_ticket(user_id=candidate)
    fake_s3.send(url, PDF)
    async with sessions(_seed_url())() as session, session.begin():
        first = await service.complete_upload(session, user_id=candidate, upload_id=upload_id)
        fake_s3.send(url, OTHER)
        second = asyncio.create_task(_complete(candidate, upload_id))
        await asyncio.sleep(0.3)
        assert not second.done()
    assert await second == first[:2]
    assert fake_s3.objects[upload_key(user_id=candidate, upload_id=upload_id)] == PDF


async def test_a_completion_cut_off_before_it_was_saved_can_be_repeated(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The file had been moved already. Told that nothing arrived, a candidate
    would be asked to upload a resume we hold."""
    from app.modules.resume import service

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    with pytest.raises(ConnectionError):
        async with sessions(_seed_url())() as session, session.begin():
            await service.complete_upload(session, user_id=candidate, upload_id=upload_id)
            raise ConnectionError
    assert (await _complete(candidate, upload_id))[0] == upload_id


async def test_every_link_to_a_resume_says_the_type_we_found(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """A browser believes the type it is told, so it is told ours."""
    from app.modules.resume import service
    from app.tasks.parse_resume import _parse

    file_id, _ = await _complete(candidate, await _uploaded(fake_s3, candidate, PDF))
    version = uuid.UUID((await _parse(str(file_id)))["resume_version_id"])
    async with sessions(_seed_url())() as session:
        own = await service.profile_resume_url(
            session, user_id=candidate, resume_version_id=version
        )
        shared = await service.submitted_resume(
            session, user_id=candidate, resume_version_id=version
        )
    assert opens_as(own or "") == "application/pdf"
    assert opens_as(shared.file_url if shared and shared.file_url else "") == "application/pdf"


async def test_a_preview_reads_no_more_than_an_upload_may_hold(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The API draws it, in the memory everybody shares. The text we read is
    still there to show."""
    from app.modules.resume import service
    from app.settings import get_settings
    from app.tasks.parse_resume import _parse

    file_id, _ = await _complete(candidate, await _uploaded(fake_s3, candidate, PDF))
    version = uuid.UUID((await _parse(str(file_id)))["resume_version_id"])
    kept = upload_key(user_id=candidate, upload_id=file_id)
    fake_s3.objects[kept] += b"x" * get_settings().resume_max_upload_bytes
    async with sessions(_seed_url())() as session:
        shown = await service.profile_resume_preview(
            session, user_id=candidate, resume_version_id=version
        )
    assert shown["pages"] == [] and "Priya Sharma" in shown["text"]


# --- nothing is trusted from the client -----------------------------------
async def test_one_candidate_cannot_complete_another_candidates_upload(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The key is rebuilt from the caller, so B asking for A's upload id looks
    for an object under B's own prefix and finds nothing."""
    from app.modules.resume.service import UploadNotFoundError

    upload_id = await _uploaded(fake_s3, candidate, PDF)

    intruder = uuid.uuid4()
    with pytest.raises(UploadNotFoundError):
        await _complete(intruder, upload_id)


async def test_an_oversized_upload_is_refused(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    """Size comes from S3, not from the client, so a presigned PUT that
    ignored the cap is still caught."""
    from app.modules.resume.service import UploadRejectedError
    from app.settings import get_settings

    cap = get_settings().resume_max_upload_bytes
    upload_id = await _uploaded(fake_s3, candidate, b"%PDF-" + b"x" * cap)

    with pytest.raises(UploadRejectedError) as exc:
        await _complete(candidate, upload_id)
    assert exc.value.code == "upload_too_large"
    assert fake_s3.objects == {}


async def test_a_renamed_zip_is_refused(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    import io
    import zipfile

    from app.modules.resume.service import UploadRejectedError

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("payload.exe", "MZ")

    upload_id = await _uploaded(fake_s3, candidate, buf.getvalue())

    with pytest.raises(UploadRejectedError):
        await _complete(candidate, upload_id)


# --- paste and manual -----------------------------------------------------
async def test_pasted_text_is_stored_normalised(candidate: uuid.UUID) -> None:
    """Invariant 1: what is scored must be exactly what is stored, so
    normalisation happens once on the way in."""
    from app.modules.resume import service
    from app.modules.resume.schemas import PasteTextRequest

    payload = PasteTextRequest(
        text="  Priya Sharma \r\n\r\n\r\n\r\n  " + "Engineer at Infosys. " * 5
    )
    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        row = await service.create_pasted_version(session, user_id=candidate, text=payload.text)
        stored = row.parsed["raw_text"]

    assert stored == payload.text
    assert "\r" not in stored
    assert "\n\n\n" not in stored


# Invariant 5 -- the manual form must not collect a candidate's years lived or
# the date they were born -- is NOT asserted here. `scripts/check_no_age_fields.py`
# already scans every file in the repository on every CI run, which is strictly
# stronger than one schema check.
#
# It also cannot be asserted here: a test listing the forbidden field names has
# to write them down, and the scanner then flags the test itself. That is the
# scanner working correctly, not a false positive -- it is why the check lives
# in one place instead of being restated per module.


async def test_manual_entry_stores_the_parser_shape(candidate: uuid.UUID) -> None:
    from app.modules.resume import service
    from app.modules.resume.schemas import ManualExperience, ManualResumeRequest

    payload = ManualResumeRequest(
        full_name="Rahul Verma",
        experience=[
            ManualExperience(
                employer="Infosys", title="Senior Developer", start_year=2019, end_year=2024
            )
        ],
        skills=["Python", "PostgreSQL"],
    )
    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        row = await service.create_manual_version(session, user_id=candidate, payload=payload)

    assert row.source == "MANUAL"
    assert row.parsed["full_name"] == "Rahul Verma"
    assert row.parsed["extractor"]["parser"] == "manual"


async def test_an_end_year_before_the_start_year_is_refused() -> None:
    from pydantic import ValidationError as PydanticValidationError

    from app.modules.resume.schemas import ManualExperience, ManualResumeRequest

    with pytest.raises(PydanticValidationError):
        ManualResumeRequest(
            full_name="X",
            experience=[ManualExperience(employer="A", title="B", start_year=2024, end_year=2019)],
        )


# --- the parse task -------------------------------------------------------
async def test_parsing_is_idempotent(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    """At-least-once delivery hands the same upload over twice. Two versions
    would mean two scores for one CV."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    first = await _parse(str(file_id))
    second = await _parse(str(file_id))

    assert first["status"] == "parsed"
    assert second["status"] == "already_parsed"
    assert first["resume_version_id"] == second["resume_version_id"]


async def test_parsing_records_which_engine_produced_the_text(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """Invariant 1 again: a replay has to be able to say what produced a
    score, and a different parser means a different score."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)
    await _parse(str(file_id))

    factory = sessions(_seed_url())
    async with factory() as session:
        parsed = await session.scalar(
            text("SELECT parsed FROM resume_versions WHERE resume_file_id = :f"),
            {"f": file_id},
        )
    assert parsed["extractor"]["parser"]
    assert parsed["extractor"]["parser_version"]


async def test_parsing_a_missing_file_is_not_an_error(fake_s3: FakeS3) -> None:
    """The relay can deliver an event for a row that has since been deleted.
    That is ordinary, and must not poison the queue."""
    from app.tasks.parse_resume import _parse

    assert (await _parse(str(uuid.uuid4())))["status"] == "missing"


async def test_an_infected_file_is_never_parsed(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    """No scanner is wired yet, so this proves the gate itself works by
    setting the status directly -- the line that enforces it does not change
    when a real scanner lands."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        await session.execute(
            text("UPDATE resume_files SET scan_status = 'INFECTED' WHERE id = :i"),
            {"i": file_id},
        )

    result = await _parse(str(file_id))
    assert result["status"] == "blocked"

    async with factory() as session:
        versions = await session.scalar(
            text("SELECT count(*) FROM resume_versions WHERE resume_file_id = :f"),
            {"f": file_id},
        )
    assert versions == 0, "an infected file was parsed"


# --- 202 and status polling ---------------------------------------------
async def _status(user_id: uuid.UUID, file_id: uuid.UUID) -> tuple[Any, Any]:
    from app.modules.resume import service

    factory = sessions(_seed_url())
    async with factory() as session:
        return await service.get_file_status(session, user_id=user_id, resume_file_id=file_id)


async def test_a_completed_upload_starts_queued(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    """The 202 means accepted, not finished. Until the worker has run there is
    nothing to report but that."""
    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    row, version = await _status(candidate, file_id)
    assert row.parse_status == "QUEUED"
    assert row.parse_error_code is None
    assert version is None


async def test_a_successful_parse_polls_done(candidate: uuid.UUID, fake_s3: FakeS3) -> None:
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)
    await _parse(str(file_id))

    row, version = await _status(candidate, file_id)
    assert row.parse_status == "DONE"
    assert row.parse_error_code is None
    assert version is not None


async def test_an_unreadable_document_polls_failed_with_a_reason(
    candidate: uuid.UUID, fake_s3: FakeS3, local_parser_only: None
) -> None:
    """**The gap this column exists to close.** A truncated PDF sniffs as a
    PDF, is accepted, and then cannot be parsed. Without a terminal state the
    candidate polls an endpoint that will never produce a version and never
    say why -- so the app either spins forever or lies about progress.

    The code travels instead of a sentence, because the client renders the
    message in the candidate's own language.
    """
    from app.tasks.parse_resume import _parse

    # Sniffs as a PDF on its header and then fails in the reader. Long enough
    # to clear the size floor, junk enough that no text layer exists.
    unreadable = b"%PDF-1.4\n" + b"\x00" * 4096
    upload_id = await _uploaded(fake_s3, candidate, unreadable)
    file_id, _ = await _complete(candidate, upload_id)

    result = await _parse(str(file_id))
    assert result["status"] == "unparseable"

    row, version = await _status(candidate, file_id)
    assert row.parse_status == "FAILED"
    assert row.parse_error_code == "resume_unreadable_document"
    assert row.parse_error_code == result["code"]
    assert version is None, "a failed parse produced a version"


async def test_pasted_and_edited_text_have_the_ceiling_a_file_has(candidate: uuid.UUID) -> None:
    """The paste box took two million characters: the model is paid to read
    them, and a book pasted in place of a CV was scored."""
    from app.modules.resume import service
    from app.modules.resume.parser import MAX_TEXT_CHARS, DocumentTooLongError
    from app.modules.resume.schemas import ResumeEditRequest

    allowed = "x" * MAX_TEXT_CHARS
    async with sessions(_seed_url())() as session, session.begin():
        with pytest.raises(DocumentTooLongError):
            await service.create_pasted_version(session, user_id=candidate, text=allowed + "x")

        version = await service.create_pasted_version(session, user_id=candidate, text=allowed)
        with pytest.raises(DocumentTooLongError):
            await service.edit_version(
                session,
                user_id=candidate,
                resume_version_id=version.id,
                payload=ResumeEditRequest(text=allowed + "x"),
            )


async def test_a_scan_with_no_text_polls_failed_not_done(
    candidate: uuid.UUID, fake_s3: FakeS3, local_parser_only: None
) -> None:
    """With OCR off, a phone photo saved as a PDF reads as an empty string and
    used to finish DONE: a resume with nothing in it, ready to be paid for."""
    import io

    import pypdf

    from app.tasks.parse_resume import _parse

    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=612, height=792)
    photo = io.BytesIO()
    writer.write(photo)

    upload_id = await _uploaded(fake_s3, candidate, photo.getvalue())
    file_id, _ = await _complete(candidate, upload_id)

    await _parse(str(file_id))

    row, version = await _status(candidate, file_id)
    assert row.parse_status == "FAILED"
    assert row.parse_error_code == "resume_unreadable_document"
    assert version is None, "a blank document produced a version"


async def test_a_document_too_long_for_a_cv_polls_failed_and_is_never_scored(
    candidate: uuid.UUID, fake_s3: FakeS3, local_parser_only: None
) -> None:
    """A whole book was parsed, scored 700 and reached employers (2026-10-02).
    Past `MAX_PAGES` it is refused before any text is read, so there is no
    version, no model call and no score."""
    import io

    import pypdf

    from app.modules.resume.parser import MAX_PAGES
    from app.tasks.parse_resume import _parse

    writer = pypdf.PdfWriter()
    for _ in range(MAX_PAGES + 1):
        writer.add_blank_page(width=612, height=792)
    book = io.BytesIO()
    writer.write(book)

    upload_id = await _uploaded(fake_s3, candidate, book.getvalue())
    file_id, _ = await _complete(candidate, upload_id)

    result = await _parse(str(file_id))
    assert result == {"status": "unparseable", "code": "resume_too_long"}

    row, version = await _status(candidate, file_id)
    assert row.parse_status == "FAILED"
    assert row.parse_error_code == "resume_too_long"
    assert version is None, "a document too long for a CV produced a version"


async def test_a_file_given_up_on_polls_failed_and_a_finished_one_stays_done(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """What the worker does about a file that keeps taking it down
    (2026-12-24). An earlier start may have finished after all."""
    from app.tasks.parse_resume import _count_start, _forget_starts, _mark_unavailable, _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    assert [await _count_start(str(file_id)) for _ in range(4)] == [1, 2, 3, 4]
    await _forget_starts(str(file_id))
    assert await _count_start(str(file_id)) == 1
    await _forget_starts(str(file_id))

    await _mark_unavailable(str(file_id), "resume_unreadable_document")
    row, _version = await _status(candidate, file_id)
    assert (row.parse_status, row.parse_error_code) == ("FAILED", "resume_unreadable_document")

    await _parse(str(file_id))
    await _mark_unavailable(str(file_id), "resume_unreadable_document")
    row, version = await _status(candidate, file_id)
    assert row.parse_status == "DONE"
    assert version is not None


async def test_an_infected_file_polls_blocked_rather_than_failed(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """BLOCKED and FAILED are different advice. A file the scanner holds may
    be perfectly readable, and telling the candidate to re-upload it would
    send them round a loop that ends the same way."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        await session.execute(
            text("UPDATE resume_files SET scan_status = 'INFECTED' WHERE id = :i"),
            {"i": file_id},
        )

    await _parse(str(file_id))

    row, _version = await _status(candidate, file_id)
    assert row.parse_status == "BLOCKED"
    assert row.parse_error_code is None


async def test_a_missing_object_is_a_parse_failure_not_a_scan_failure(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """Two different facts, and they used to share one column. Reading
    `scan_status = FAILED` later would say the scanner failed, which is not
    what happened and would send an investigation the wrong way."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, scan_before = await _complete(candidate, upload_id)

    # The object disappears between upload and parse -- a lifecycle rule, or a
    # deletion request that landed first.
    fake_s3.objects.pop(upload_key(user_id=candidate, upload_id=upload_id))
    assert (await _parse(str(file_id)))["status"] == "object_missing"

    row, _version = await _status(candidate, file_id)
    assert row.parse_status == "FAILED"
    assert row.parse_error_code == "resume_object_missing"
    assert row.scan_status == scan_before, "a missing object was recorded as a scan failure"


async def test_an_object_too_large_to_read_fails_for_good(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """The worker never reads more than an upload may hold, whatever is stored
    now. That is an answer, not a fault to try again."""
    from app.settings import get_settings
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)
    fake_s3.objects[upload_key(user_id=candidate, upload_id=upload_id)] = PDF + b"x" * (
        get_settings().resume_max_upload_bytes
    )

    assert await _parse(str(file_id)) == {"status": "unparseable", "code": "upload_too_large"}

    row, version = await _status(candidate, file_id)
    assert (row.parse_status, row.parse_error_code) == ("FAILED", "upload_too_large")
    assert version is None


async def test_redelivery_of_a_parsed_file_leaves_it_done(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """At-least-once delivery hands the same file over again. The second run
    creates no version, and must not walk the status back to something the
    client would resume polling."""
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)
    await _parse(str(file_id))
    await _parse(str(file_id))

    row, _version = await _status(candidate, file_id)
    assert row.parse_status == "DONE"


async def test_a_parse_status_and_its_error_code_cannot_disagree(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """Held by a CHECK constraint, not by the code that writes it. A FAILED
    with no code tells the candidate nothing, and a code beside DONE is a
    previous attempt's error surfacing as a current one."""
    from sqlalchemy.exc import IntegrityError

    upload_id = await _uploaded(fake_s3, candidate, PDF)
    file_id, _ = await _complete(candidate, upload_id)

    factory = sessions(_seed_url())
    with pytest.raises(IntegrityError):
        async with factory() as session, session.begin():
            await session.execute(
                text("UPDATE resume_files SET parse_status = 'FAILED' WHERE id = :i"),
                {"i": file_id},
            )

    with pytest.raises(IntegrityError):
        async with factory() as session, session.begin():
            await session.execute(
                text(
                    "UPDATE resume_files SET parse_status = 'DONE', "
                    "parse_error_code = 'resume_unreadable_document' WHERE id = :i"
                ),
                {"i": file_id},
            )


async def test_recompleting_a_parsed_upload_reports_its_real_state(
    candidate: uuid.UUID, fake_s3: FakeS3
) -> None:
    """Completing an upload is idempotent, so a client with a flaky connection
    can send it again after the worker has already run.

    It must not be told QUEUED then. A client that believed it would start
    polling for work that is finished -- and on a failed parse it would poll
    for work that is never going to finish.
    """
    from app.modules.resume import service
    from app.tasks.parse_resume import _parse

    upload_id = await _uploaded(fake_s3, candidate, PDF)

    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        _, _, first_parse_status = await service.complete_upload(
            session, user_id=candidate, upload_id=upload_id
        )
    assert first_parse_status == "QUEUED"

    await _parse(str(upload_id))

    async with factory() as session, session.begin():
        _, _, retried_parse_status = await service.complete_upload(
            session, user_id=candidate, upload_id=upload_id
        )
    assert retried_parse_status == "DONE"


async def test_worker_name_check_counts_files_once(
    candidate: uuid.UUID, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.candidate.name_check import notice
    from app.modules.resume import structuring
    from app.tasks.parse_resume import _parse

    async def extract(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"status": "READY", "data": {"full_name": "Priya Sharma"}}

    monkeypatch.setattr(structuring, "structure_resume", extract)
    factory = sessions(_seed_url())
    async with factory() as session, session.begin():
        await session.execute(
            text("INSERT INTO candidate_profiles (user_id,full_name) VALUES (:id,'Asha Singh')"),
            {"id": candidate},
        )
    for expected in ("selected your own", "second", "under review"):
        upload_id = await _uploaded(fake_s3, candidate, PDF)
        file_id, _ = await _complete(candidate, upload_id)
        first = await _parse(str(file_id))
        assert (await _parse(str(file_id)))["status"] == "already_parsed"
        async with factory() as session:
            message = await notice(session, candidate, uuid.UUID(first["resume_version_id"]))
            assert message and expected in message
