"""Render private resume previews locally, without a third-party viewer."""

from __future__ import annotations

import base64
import io

from app.modules.resume.hidden_text_render import page_scale
from app.modules.resume.pdfium_lock import PDFIUM_LOCK

#: For all the pages together, which are held at once and sent as one answer
#: (2026-12-24). Twenty ordinary pages are 23 million, and three of the largest
#: 27.
MAX_PREVIEW_PIXELS = 30_000_000


def render_pdf(content: bytes) -> tuple[list[str], bool]:
    import pypdfium2 as pdfium

    pages: list[str] = []
    with PDFIUM_LOCK, pdfium.PdfDocument(content) as document:
        count = len(document)
        drawn = 0.0
        for index in range(min(count, 20)):
            page = document[index]
            width, height = (max(side, 1) for side in page.get_size())
            # 900 across, and less for a page so tall that it would pass the
            # ceiling (2026-12-24).
            scale = page_scale(width, height, min(1.5, 900 / width))
            drawn += width * scale * height * scale
            if drawn > MAX_PREVIEW_PIXELS:
                page.close()
                break
            bitmap = None
            try:
                bitmap = page.render(scale=scale)
                image = bitmap.to_pil()
                buffer = io.BytesIO()
                image.save(buffer, format="PNG", optimize=True)
                pages.append(base64.b64encode(buffer.getvalue()).decode("ascii"))
            finally:
                if bitmap is not None:
                    bitmap.close()
                page.close()
    return pages, count > len(pages)
