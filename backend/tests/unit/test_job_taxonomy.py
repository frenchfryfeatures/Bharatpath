import io
import threading
import tracemalloc
import zipfile
from importlib import import_module
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.errors import AppError
from app.modules.taxonomy import tabular
from app.modules.taxonomy.domain import clean_name, normalize
from app.modules.taxonomy.schemas import OptionWrite, Reorder
from app.modules.taxonomy.seed import counts, load_source
from app.modules.taxonomy.tabular import read_sheets, write_table


def test_supplied_seed_has_verified_counts_and_independent_department_priorities():
    data = load_source(Path(__file__).parents[2] / "data/job_taxonomy.json")
    assert counts(data) == (31, 29, 110, 507)
    codes = {department["code"] for department in data["departments"]}
    assert all(set(industry["priorities"]) <= codes for industry in data["industries"])
    assert len({normalize(department["name"]) for department in data["departments"]}) == 29


def test_duplicate_key_ignores_case_whitespace_and_unicode_width():
    assert normalize("  SOFTWARE   Engineering ") == normalize("Software Engineering")
    assert normalize("\uff33\uff41\uff4c\uff45\uff53") == normalize("Sales")
    assert OptionWrite(name="  Data    Science ").name == "Data Science"


@pytest.mark.parametrize("value", ["", "  ", "x" * 161, "<script>alert(1)</script>", "a\u202eb"])
def test_names_reject_blank_overlong_markup_and_control_characters(value):
    with pytest.raises(ValueError):
        clean_name(value)


def test_api_payload_validation():
    for payload in (
        {"name": "A", "type": "Unknown"},
        {"name": "A", "parent_id": "not-an-id"},
        {"name": "A", "sort_order": -1},
    ):
        with pytest.raises(ValidationError):
            OptionWrite.model_validate(payload)
    with pytest.raises(ValidationError):
        Reorder(ids=[], versions={})


@pytest.mark.parametrize("format", ["csv", "xlsx"])
def test_tabular_round_trip_preserves_unicode_names_and_ids(format):
    rows = [["id", "name"], ["abc", "Research & Development"], ["def", "विक्रय"]]
    assert next(iter(read_sheets(write_table(rows, format), f"test.{format}").values())) == rows


def test_csv_export_does_not_execute_formulas():
    rows = read_sheets(write_table([["name"], ["=1+1"]], "csv"), "test.csv")["Options"]
    assert rows[1][0] == "'=1+1"


def test_import_rejects_large_files():
    with pytest.raises(ValueError):
        read_sheets(b"x" * 2_000_001, "test.xlsx")


SHEET = b"xl/worksheets/sheet1.xml"


def _workbook(rows="", sheets=1, kind=zipfile.ZIP_DEFLATED):
    """The exported template, with its rows (raw XML) and sheets as asked."""
    source = zipfile.ZipFile(io.BytesIO(write_table([["id"]], "xlsx")))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", kind) as archive:
        for name in source.namelist():
            text = source.read(name).decode()
            if name == SHEET.decode():
                head, _, tail = text.partition("<sheetData>")
                text = f"{head}<sheetData>{rows}{tail[tail.index('</sheetData>') :]}"
            sheet = '<sheet name="Options" sheetId="1" r:id="rId1"/>'
            archive.writestr(name, text.replace(sheet, sheet * sheets))
    return out.getvalue()


@pytest.mark.parametrize(
    "place",
    ["ZZZ1", "CW1", "1", "A", "A0", "", "É1", "$A$1", "A1&#10;", f"A{tabular.MAX_ROWS + 1}"],
)
def test_import_rejects_a_cell_outside_the_table(place):
    """Its row is filled up to the column it names, so the name is checked
    first (2026-12-24)."""
    cell = f'<row><c r="{place}"><v>1</v></c></row>'
    with pytest.raises(ValueError, match="The cell"):
        read_sheets(_workbook(cell), "test.xlsx")


@pytest.mark.parametrize(
    "workbook",
    [
        ("test.xlsx", _workbook("<row/>" * (tabular.MAX_ROWS + 1))),
        ("test.xlsx", _workbook("<c/>" * (tabular.MAX_TAGS + 1))),
        ("test.xlsx", _workbook('<c a="" b=""/>' * (tabular.MAX_TAGS // 3 + 1))),
        ("test.xlsx", _workbook(sheets=tabular.MAX_SHEETS + 1)),
        ("test.csv", b"\n" * (tabular.MAX_ROWS + 1)),
    ],
    ids=["rows", "tags", "attributes", "sheets", "lines"],
)
def test_import_rejects_more_than_an_import_ever_holds(workbook):
    name, content = workbook
    with pytest.raises(ValueError, match="too"):
        read_sheets(content, name)


@pytest.mark.parametrize("kind", [zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2])
def test_import_unpacks_no_more_than_it_allows(kind):
    """A zip says how large each part is; what counts is how much comes out."""
    size = 3 * tabular.MAX_UNPACKED
    content = bytearray(_workbook(" " * size, kind=kind))
    for start in (content.rindex(SHEET) - 46 + 24, content.index(SHEET) - 30 + 22):
        content[start : start + 4] = (1_000).to_bytes(4, "little")  # the size it states
    tracemalloc.start()
    try:
        with pytest.raises((ValueError, zipfile.BadZipFile)):
            read_sheets(bytes(content), "test.xlsx")
        assert tracemalloc.get_traced_memory()[1] < size
    finally:
        tracemalloc.stop()


def test_a_full_import_is_read_as_it_was_written():
    """The most an import takes, in the wider of the two templates."""
    rows = [[f"{column} {row}" for column in range(9)] for row in range(2_001)]
    assert read_sheets(write_table(rows, "xlsx"), "test.xlsx") == {"Options": rows}


@pytest.mark.parametrize("module", ["taxonomy", "education_taxonomy"])
async def test_an_import_is_read_off_the_event_loop(module, monkeypatch):
    """Everybody else's requests wait for whatever runs on it."""
    transfer = import_module(f"app.modules.{module}.transfer")
    threads = []

    def read(content, filename):
        threads.append(threading.current_thread())
        raise ValueError("stop here")

    monkeypatch.setattr(transfer, "read_sheets", read)
    with pytest.raises(AppError):
        await transfer.import_rows(None, None, b"", "test.xlsx", None)
    assert threads and threads[0] is not threading.current_thread()
