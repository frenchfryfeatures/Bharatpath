"""Contact details are taken out of text in five places before anybody, or any
model, is shown it. Each removes the ordinary ones, and none of them keeps the
server busy over one long text (2026-12-24)."""

from __future__ import annotations

import time
from collections.abc import Callable

import pytest

from app.modules.assistant.domain import scrub
from app.modules.external_jobs.adapters import description_text
from app.modules.interview.domain import redact_contacts
from app.modules.jobs.semantic import clean as job_search
from app.modules.resume.comparison import writing

CLEANERS: dict[str, Callable[[str], str]] = {
    "interview": redact_contacts,
    "comparison": lambda text: writing({"summary": text}),
    "company-listing": description_text,
    "assistant": scrub,
    "job-search": job_search,
}
everywhere = pytest.mark.parametrize("clean", CLEANERS.values(), ids=CLEANERS.keys())


@everywhere
@pytest.mark.parametrize(
    "address",
    [
        "asha@example.com",
        "asha.verma+jobs@example.co.in",
        # Nothing after the hyphen is left standing, and a name may be this long.
        "hr_team@mail.my-example.co.in",
        "a" * 64 + "@example.com",
    ],
)
def test_an_ordinary_email_address_is_removed_whole(
    clean: Callable[[str], str], address: str
) -> None:
    cleaned = clean(f"Store manager in Pune. Write to {address} for more.")
    assert "@" not in cleaned and "example" not in cleaned and ".in" not in cleaned
    assert "Store manager in Pune." in cleaned and "for more." in cleaned


@everywhere
def test_a_phone_number_is_removed(clean: Callable[[str], str]) -> None:
    cleaned = clean("Store manager in Pune. Call 9876543210 for more.")
    assert "9876" not in cleaned
    assert "Store manager in Pune." in cleaned and "for more." in cleaned


@pytest.mark.parametrize("name", ["interview", "comparison", "assistant", "job-search"])
def test_a_link_is_removed(name: str) -> None:
    cleaned = CLEANERS[name]("My work is at https://example.com/asha?tab=2 for more.")
    assert "example" not in cleaned and "tab" not in cleaned
    assert "My work is at" in cleaned and "for more." in cleaned


@everywhere
@pytest.mark.parametrize("shape", ["a", "a.b-c+d_", "a.", "9", "a@", "@"])
def test_a_long_text_with_no_space_is_cleaned_in_a_moment(
    clean: Callable[[str], str], shape: str
) -> None:
    text = (shape * 30_000)[:30_000]

    def seconds() -> float:
        started = time.perf_counter()
        clean(text)
        return time.perf_counter() - started

    # The best of a few: what is measured is the pattern, not a busy machine.
    assert min(seconds() for _ in range(5)) < 0.05
