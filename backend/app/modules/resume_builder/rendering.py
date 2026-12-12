"""Drawing a resume: the `resume-renderer` service to PDF, pdfium to PNG.

Since 2026-12-03 the layouts are Reactive Resume's (MIT), run as a small
internal Node service built from five of its packages (`resume-renderer/`,
`docs/reactive-resume-integration.md`). It replaced the four Typst
templates. This module is the only caller.

* **The service decides nothing.** What may be printed is settled before a
  request leaves here: the draft is validated by the service layer, every
  value is pre-formatted by `domain.template_view`, the style is resolved
  from our own catalogue, and the photo is sent only when the candidate
  switched it on.
* **It runs offline, on our host.** It reads fonts from a mirror baked into
  its image and refuses every outbound request, so a CV never leaves the
  host (N2) and a PDF never depends on a CDN.
* **Byte-identical output.** The same draft, template and style give the
  same PDF bytes; the renderer sets no creation date and stable ids.
* **Preview pages are rasterised here** with pdfium (110 ppi, like
  `GET /candidate/profile/resume/preview`), under `PDFIUM_LOCK`.
"""

from __future__ import annotations

import asyncio
import base64
import io
from typing import Any, Final

import httpx
import pypdfium2 as pdfium
from fastapi import status

from app.core.errors import AppError
from app.core.logging import get_logger
from app.modules.resume.pdfium_lock import PDFIUM_LOCK
from app.modules.resume_builder import domain
from app.settings import get_settings

logger = get_logger(__name__)

#: Pixels per inch for a PNG preview page: an A4 page is 909 x 1286.
PREVIEW_PPI: Final = 110
#: Pages a preview returns. The draft limit keeps a resume well under this.
MAX_PREVIEW_PAGES: Final = 10


class ResumeRenderError(AppError):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    code = "resume_render_failed"
    title = "The resume could not be drawn"


class ResumeRendererUnavailableError(AppError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "resume_renderer_unavailable"
    title = "Resume layouts are unavailable for a moment. Try again shortly."


def picture_data_url(content: bytes, mime: str) -> str | None:
    """The photo as the renderer takes it, or None for a type it does not."""
    if mime not in {"image/jpeg", "image/png"}:
        return None
    return f"data:{mime};base64,{base64.b64encode(content).decode('ascii')}"


async def pdf(
    template_key: str,
    view: dict[str, Any],
    *,
    style: dict[str, Any] | None = None,
    picture: str | None = None,
) -> bytes:
    """The resume as a PDF. `picture` is a data URL from
    `picture_data_url`, given only when the candidate chose to show it."""
    body = {
        "template": domain.engine_template(template_key),
        "view": view,
        "style": domain.engine_style(template_key, style),
        "picture": picture,
    }
    return await _post(body, template_key=template_key)


async def _post(body: dict[str, Any], *, template_key: str) -> bytes:
    """The one HTTP call. Tests replace it (`tests/fake_renderer.py`) unless
    marked `renderer`, which run against the real service."""
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=settings.resume_renderer_timeout_seconds) as client:
            response = await client.post(f"{settings.resume_renderer_url}/render", json=body)
    except httpx.HTTPError as exc:
        logger.error("resume_renderer_unreachable", error=type(exc).__name__)
        raise ResumeRendererUnavailableError() from exc
    if response.status_code != 200 or response.headers.get("content-type") != "application/pdf":
        # The draft was validated here, so this is a renderer bug, never the
        # candidate's doing. The body is a code, never the CV.
        logger.error("resume_render_failed", template=template_key, status=response.status_code)
        raise ResumeRenderError()
    return response.content


def _rasterise(document: bytes) -> tuple[list[str], int]:
    with PDFIUM_LOCK, pdfium.PdfDocument(document) as pdf_doc:
        count = len(pdf_doc)
        pages: list[str] = []
        for index in range(min(count, MAX_PREVIEW_PAGES)):
            page = pdf_doc[index]
            try:
                image = page.render(scale=PREVIEW_PPI / 72).to_pil()
            finally:
                page.close()
            buffer = io.BytesIO()
            image.save(buffer, format="PNG", optimize=True)
            pages.append(base64.b64encode(buffer.getvalue()).decode("ascii"))
        return pages, count


async def preview(
    template_key: str,
    view: dict[str, Any],
    *,
    style: dict[str, Any] | None = None,
    picture: str | None = None,
) -> tuple[list[str], int]:
    """Each page as base64 PNG, and how many pages there are."""
    document = await pdf(template_key, view, style=style, picture=picture)
    return await asyncio.to_thread(_rasterise, document)
