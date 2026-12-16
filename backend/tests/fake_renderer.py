"""A stand-in for `resume-renderer`, used by every test not marked `renderer`.

It records what the API sent -- template, style and whether a photo went
with it -- and answers with a small, valid, text-bearing PDF of the view's
strings, so tests that read a downloaded or pushed resume with pypdf, or
rasterise it with pdfium, still see the candidate's words. Characters
outside Latin-1 come back as "?": what the real layouts draw, and how, is
`tests/integration/test_resume_renderer.py`'s business, against the real
service.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

LINES_PER_PAGE = 60


def _strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, dict):
        return [s for k, v in value.items() if k not in {"headings", "url"} for s in _strings(v)]
    if isinstance(value, list):
        return [s for item in value for s in _strings(item)]
    return []


def _escape(line: str) -> str:
    raw = line.encode("latin-1", "replace").decode("latin-1")
    return raw.replace("\\", "\\\\").replace("(", r"\(").replace(")", r"\)")


def text_pdf(lines: list[str]) -> bytes:
    """A plain A4 PDF, one string per line, Helvetica."""
    pages = [lines[i : i + LINES_PER_PAGE] for i in range(0, len(lines), LINES_PER_PAGE)] or [[]]
    objects: list[bytes] = []
    kids = " ".join(f"{3 + 2 * i} 0 R" for i in range(len(pages)))
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode())
    font_ref = 3 + 2 * len(pages)
    for i, page in enumerate(pages):
        shown = "".join(f"({_escape(line)}) Tj T* " for line in page)
        stream = f"BT /F1 9 Tf 40 800 Td 12 TL {shown}ET"
        data = stream.encode("latin-1")
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            f"/Resources << /Font << /F1 {font_ref} 0 R >> >> /Contents {4 + 2 * i} 0 R >>".encode()
        )
        objects.append(b"<< /Length %d >>\nstream\n" % len(data) + data + b"\nendstream")
    objects.append(
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
    )
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(out)


@dataclass
class FakeRenderer:
    calls: list[dict[str, Any]] = field(default_factory=list)

    async def post(self, body: dict[str, Any], *, template_key: str) -> bytes:
        self.calls.append({**body, "template_key": template_key})
        return text_pdf(_strings(body["view"]))

    @property
    def last(self) -> dict[str, Any]:
        return self.calls[-1]
