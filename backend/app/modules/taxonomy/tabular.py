"""Small CSV / OOXML adapter. No macros, formulas, links or code are evaluated."""

import csv
import io
import posixpath
import re
from typing import Any
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

MAX_BYTES = 2_000_000
# What a file may hold (2026-12-24), all the sheets of a workbook together. An
# import takes 2,000 rows of nine columns, so a real one is far inside these.
MAX_UNPACKED = 15_000_000
MAX_TAGS = 500_000  # with their attributes
MAX_SHEETS = 20
MAX_ROWS = 10_000
MAX_COLUMNS = 100
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _column(place: str) -> int:
    """The column of the cell named `place` ("B7" is 2). Refused here, because
    the caller fills the row up to it."""
    named = re.fullmatch(r"([A-Z]{1,3})([0-9]+)", place)
    column = 0
    for letter in named[1] if named else "":
        column = column * 26 + ord(letter) - 64
    if not named or column > MAX_COLUMNS or not 1 <= int(named[2]) <= MAX_ROWS:
        raise ValueError(f"The cell {place[:12]} is outside the rows and columns of an import.")
    return column


def read_sheets(content: bytes, filename: str) -> dict[str, list[list[str]]]:
    if len(content) > MAX_BYTES:
        raise ValueError("Choose a file smaller than 2 MB.")
    if filename.lower().endswith(".csv"):
        lines: list[list[str]] = []
        for line in csv.reader(io.StringIO(content.decode("utf-8-sig"))):
            if len(lines) == MAX_ROWS:
                raise ValueError("The file has too many rows.")
            lines.append(line)
        return {"Options": lines}
    if not filename.lower().endswith(".xlsx"):
        raise ValueError("Choose an XLSX or CSV file.")
    with ZipFile(io.BytesIO(content)) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > MAX_UNPACKED:
            raise ValueError("The workbook is too large after extraction.")
        tags = 0

        def xml(path: Any) -> Any:
            nonlocal tags
            if archive.getinfo(path).compress_type not in (ZIP_STORED, ZIP_DEFLATED):
                # Excel writes no other kind, and no other is unpacked up to a limit.
                raise ValueError("The workbook is packed in a way we do not read.")
            with archive.open(path) as part:
                # The size it states is only what its maker wrote there.
                data = part.read(MAX_UNPACKED).decode("utf-8-sig")
            tags += data.count("<") + data.count("=")
            if tags > MAX_TAGS:
                raise ValueError("The workbook has too much in it.")
            if "<!DOCTYPE" in data.upper() or "<!ENTITY" in data.upper():
                raise ValueError("Workbook entities are not supported.")
            return ET.fromstring(data)  # noqa: S314 -- DOCTYPE/entities refused above; ZIP size bounded

        shared = []
        if "xl/sharedStrings.xml" in archive.namelist():
            shared = [
                "".join(n.itertext()) for n in xml("xl/sharedStrings.xml").findall("s:si", NS)
            ]
        relations = {r.attrib["Id"]: r.attrib["Target"] for r in xml("xl/_rels/workbook.xml.rels")}
        result = {}
        sheets = xml("xl/workbook.xml").findall("s:sheets/s:sheet", NS)
        if len(sheets) > MAX_SHEETS:
            raise ValueError("The workbook has too many sheets.")
        read = 0
        for sheet in sheets:
            ref = sheet.attrib[
                "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
            ]
            path = posixpath.normpath(posixpath.join("xl", relations[ref]))
            if relations[ref].startswith("/"):
                path = relations[ref].lstrip("/")
            if not path.startswith("xl/"):
                raise ValueError("Invalid workbook path.")
            rows = []
            for row in xml(path).findall("s:sheetData/s:row", NS):
                read += 1
                if read > MAX_ROWS:
                    raise ValueError("The workbook has too many rows.")
                cells: list[str] = []
                for cell in row.findall("s:c", NS):
                    index = _column(cell.attrib.get("r", "A1"))
                    while len(cells) < index:
                        cells.append("")
                    value = cell.findtext("s:v", "", NS)
                    if cell.attrib.get("t") == "s":
                        value = shared[int(value)]
                    elif cell.attrib.get("t") == "inlineStr":
                        value = "".join(cell.find("s:is", NS).itertext())
                    cells[index - 1] = value
                rows.append(cells)
            result[sheet.attrib["name"]] = rows
        return result


def write_table(rows: list[list[str]], format: str) -> bytes:
    if format == "csv":
        output = io.StringIO()
        # Prevent spreadsheet formula injection when exports are opened in Excel.
        csv.writer(output).writerows(
            [["'" + c if c.startswith(("=", "+", "-", "@")) else c for c in row] for row in rows]
        )
        return output.getvalue().encode("utf-8-sig")
    binary_output = io.BytesIO()
    with ZipFile(binary_output, "w") as archive:
        archive.writestr(
            "[Content_Types].xml",
            (
                '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/packag'
                'e/2006/content-types"><Default Extension="rels" ContentType="application/vn'
                'd.openxmlformats-package.relationships+xml"/><Default Extension="xml" Conte'
                'ntType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType'
                '="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xm'
                'l"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application'
                '/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
            ),
        )
        archive.writestr(
            "_rels/.rels",
            (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relati'
                'onships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/of'
                'ficeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><'
                "/Relationships>"
            ),
        )
        archive.writestr(
            "xl/workbook.xml",
            (
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
                ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationshi'
                'ps"><sheets><sheet name="Options" sheetId="1" r:id="rId1"/></sheets></workb'
                "ook>"
            ),
        )
        archive.writestr(
            "xl/_rels/workbook.xml.rels",
            (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relati'
                'onships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/of'
                'ficeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                "</Relationships>"
            ),
        )
        body = []
        for number, row in enumerate(rows, 1):
            cells = "".join(
                f'<c r="{chr(65 + i)}{number}" t="inlineStr"><is>'
                f'<t xml:space="preserve">{escape(value)}</t></is></c>'
                for i, value in enumerate(row)
            )
            body.append(f'<row r="{number}">{cells}</row>')
        archive.writestr(
            "xl/worksheets/sheet1.xml",
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            + "".join(body)
            + "</sheetData></worksheet>",
        )
    return binary_output.getvalue()
