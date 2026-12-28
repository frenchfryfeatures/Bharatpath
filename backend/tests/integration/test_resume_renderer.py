"""The resume builder's layouts, drawn by the real `resume-renderer` (2026-12-03).

Every other test talks to `tests/fake_renderer.py`. These need the service
running (`cd resume-renderer && npm run dev`, or `scripts/dev_all.sh`):
**skipped locally when it is not, and a failure in CI**, which starts it.

What they hold: every template draws an empty and a full draft; a
candidate's text is printed and never run; only web and mail links are
linked; the same draft gives the same bytes; Indian scripts are drawn; the
photo is printed when it is sent and absent when it is not; and our own
layouts never look like hidden text to our own detector.
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
from typing import Any

import httpx
import pypdf
import pytest
from PIL import Image

from app.modules.resume.hidden_text import find_hidden_text
from app.modules.resume_builder import domain, rendering
from app.settings import get_settings
from tests.unit.test_resume_builder import FULL, HOSTILE_NAME, _doc

pytestmark = pytest.mark.renderer


@pytest.fixture(scope="module", autouse=True)
def live_renderer() -> None:
    url = get_settings().resume_renderer_url
    try:
        healthy = httpx.get(f"{url}/health", timeout=3).status_code == 200
    except httpx.HTTPError:
        healthy = False
    if healthy:
        return
    message = f"resume-renderer is not running at {url}"
    if os.environ.get("CI"):
        pytest.fail(message)
    pytest.skip(message)


def _pdf(key: str, doc: dict[str, Any], **kwargs: Any) -> bytes:
    return asyncio.run(rendering.pdf(key, domain.template_view(doc), **kwargs))


def _text_and_links(document: bytes) -> tuple[str, list[str]]:
    reader = pypdf.PdfReader(io.BytesIO(document))
    text = "".join(page.extract_text() for page in reader.pages)
    links = [
        str(annot.get_object().get("/A", {}).get("/URI"))
        for page in reader.pages
        for annot in (page.get("/Annots") or [])
        if annot.get_object().get("/A", {}).get("/URI")
    ]
    return text, links


def _images(document: bytes) -> int:
    reader = pypdf.PdfReader(io.BytesIO(document))
    return sum(len(page.images) for page in reader.pages)


def _photo() -> str:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 120, 90)).save(buffer, "JPEG")
    picture = rendering.picture_data_url(buffer.getvalue(), "image/jpeg")
    assert picture is not None
    return picture


@pytest.mark.parametrize("key", domain.TEMPLATE_KEYS)
def test_every_template_draws_an_empty_and_a_full_draft(key: str) -> None:
    assert _pdf(key, {}).startswith(b"%PDF")
    text, links = _text_and_links(_pdf(key, _doc()))
    flat = " ".join(text.split()).casefold()  # some layouts capitalise headings and names
    for shown in ("Priya Sharma", "Reliance Retail", "Fergusson College"):
        assert shown.casefold() in flat, (key, shown)
    assert any(link.startswith("https://linkedin.com/in/priya") for link in links), (key, links)


@pytest.mark.parametrize("key", domain.TEMPLATE_KEYS)
def test_a_template_prints_what_it_is_handed_and_runs_none_of_it(key: str) -> None:
    hostile = _doc(
        full_name=HOSTILE_NAME,
        summary="<b>not bold</b> <script>alert(1)</script> & done",
        contacts={
            "email": "x@y.z",
            "linkedin": "javascript:alert(1)",
            "others": [{"label": "f", "url": "file:///etc/passwd"}],
        },
    )
    text, links = _text_and_links(_pdf(key, hostile))
    flat = "".join(text.split())
    assert "<script>alert(1)</script>" in flat
    assert "<b>notbold</b>" in flat
    assert all(link.startswith(("https://", "mailto:")) for link in links), links


@pytest.mark.parametrize("key", domain.TEMPLATE_KEYS)
@pytest.mark.parametrize("section", ["skills", "interests"])
def test_a_word_list_runs_on_one_after_another_and_is_not_bold(key: str, section: str) -> None:
    """One bold skill per row filled pages with a long list (2026-12-12)."""
    words = ("Zythum", "Quokka", "Vellum")
    fonts: dict[str, set[str]] = {}

    def note(chunk: str, _cm: Any, _tm: Any, font: Any, _size: float) -> None:
        for word in words:
            if font and word.casefold() in chunk.casefold():
                fonts.setdefault(word, set()).add(str(font.get("/BaseFont")))

    document = _pdf(key, _doc(**{section: [f"{word} Mapping" for word in words]}))
    pages = pypdf.PdfReader(io.BytesIO(document)).pages
    flat = " ".join(" ".join(page.extract_text(visitor_text=note) for page in pages).split())
    assert "zythum mapping | quokka mapping | vellum mapping" in flat.casefold(), (key, flat)
    assert set(fonts) == set(words), (key, fonts)
    assert not any("bold" in name.casefold() for seen in fonts.values() for name in seen), (
        key,
        fonts,
    )


@pytest.mark.parametrize("key", ["classic", "sidebar", "prestige"])
def test_the_same_draft_draws_the_same_bytes(key: str) -> None:
    """No creation date, stable ids: a resume is a function of its draft."""
    style = {"font": "Lora", "accent": "maroon"}
    assert _pdf(key, _doc(), style=style) == _pdf(key, _doc(), style=style)


def test_indian_scripts_are_drawn() -> None:
    names = "प्रिया প্রিয়া பிரியா"
    text, _ = _text_and_links(_pdf("modern", _doc(full_name=names)))
    assert "प" in text and "প" in text and "ப" in text


@pytest.mark.parametrize("font", domain.FONT_FAMILIES)
def test_every_font_we_offer_is_mirrored(font: str) -> None:
    """A font the renderer cannot load would print a fallback face."""
    assert _pdf("modern", _doc(), style={"font": font}).startswith(b"%PDF")


@pytest.mark.parametrize(
    ("typed", "printed"),
    [
        ("Microsoft® Excel, AWS™, ©2024", "Microsoft® Excel, AWS™, ©2024"),
        ("● Led a team ✓ on time", "• Led a team • on time"),
        ("\uf0b7 A bullet copied out of Word", "• A bullet copied out of Word"),
        ("Cut cost 10L → 6L", "Cut cost 10L -> 6L"),
        ("Sales ↑20%, returns ↓ 5%", "Sales up 20%, returns down 5%"),
        ("Shipped 🚀 it 👨‍💻👍🏽 in 1️⃣ week 🇮🇳", "Shipped it in 1 week"),
        ("English ★★★★☆", "English ****"),
        ("Uptime ≥ 99.9%", "Uptime ≥ 99.9%"),
    ],
)
def test_a_symbol_does_not_stop_the_resume(typed: str, printed: str) -> None:
    """Any of these used to fail the whole resume: each asks for a font the
    offline renderer does not hold, even where the resume's own font has it."""
    text, _ = _text_and_links(_pdf(domain.TEMPLATE_KEYS[0], _doc(summary=f"Zq {typed} qZ")))
    assert f"Zq {printed} qZ" in " ".join(text.split())


def test_a_script_we_hold_no_font_for_costs_only_its_own_words() -> None:
    """Malayalam, Odia and Urdu: "?" where the letters go, which the live
    preview shows, and everything else as usual."""
    text, _ = _text_and_links(_pdf(domain.TEMPLATE_KEYS[0], _doc(summary="Teacher മലയാളം Kochi")))
    assert "Teacher ?" in text and "Kochi" in text


def test_the_photo_is_printed_only_when_it_is_sent() -> None:
    for template in domain.TEMPLATES:
        without = _images(_pdf(template.key, _doc()))
        with_photo = _images(_pdf(template.key, _doc(), picture=_photo()))
        if template.supports_photo:
            assert with_photo > without, template.key
        else:
            assert with_photo == without, template.key


def test_a_preview_is_one_png_per_page() -> None:
    long = _doc(experience=FULL["experience"] * 12)
    pages, count = asyncio.run(rendering.preview("sidebar", domain.template_view(long)))
    assert count >= 2 and len(pages) == count
    assert all(base64.b64decode(p).startswith(b"\x89PNG") for p in pages)


def test_every_builder_template_is_clean_to_our_hidden_text_detector() -> None:
    """A detector that flagged our own layouts would flag the candidates who
    use them -- and HIGH hides them from employers before anyone looks."""
    for key in domain.TEMPLATE_KEYS:
        pdf = _pdf(key, _doc())
        report = find_hidden_text(pypdf.PdfReader(io.BytesIO(pdf)).pages, content=pdf)
        assert report.text == "", key


PLACEMENT = {
    "job_title": "Data Trainee",
    "company": "Zomato",
    "employment_type": "Internship",
    "start_date": "2021-05",
}


@pytest.mark.parametrize("key", domain.TEMPLATE_KEYS)
def test_an_internship_is_drawn_under_its_own_heading_after_the_jobs(key: str) -> None:
    doc = _doc(experience=[*FULL["experience"], PLACEMENT], interests=[])
    for style in ({}, {"section_order": ["experience", "summary", "education"]}):
        text, _ = _text_and_links(_pdf(key, doc, **({"style": style} if style else {})))
        flat = " ".join(text.split()).casefold()
        places = [flat.index(word) for word in ("reliance retail", "internships", "zomato")]
        assert places == sorted(places), (key, style, places)
        assert flat.index("zomato") < flat.index("fergusson"), (key, style)
