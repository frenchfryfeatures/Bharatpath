"""`tests/plain_text.py`: looking for a short number in a page or a log entry.

"824" is part of about one random id in two hundred, and "12.5" of a time that
falls on 12 and a half seconds, so a plain search fails now and then with
nothing wrong (run 51766878669, 2026-12-25).
"""

from __future__ import annotations

import json

import pytest

from tests.plain_text import without_ids_and_times

ID = "a8247a0a-b763-49b1-b827-2797c092959d"


def test_a_number_inside_an_id_is_not_the_number() -> None:
    text = json.dumps({"resume_version_id": ID, "score_id": ID.upper()})

    assert "824" in text
    assert "824" not in without_ids_and_times(text)


@pytest.mark.parametrize(
    "moment",
    [
        "2026-12-25T10:12:12.512345Z",
        "2026-12-25T10:12:12.512345+00:00",
        "2026-12-25 10:12:12.5",
    ],
)
def test_a_number_inside_a_time_is_not_the_number(moment: str) -> None:
    text = json.dumps({"started_at": moment})

    assert "12.5" in text
    assert "12.5" not in without_ids_and_times(text)


@pytest.mark.parametrize(
    "leak",
    [
        {"id": ID, "score": 824},
        {"id": ID, "note": "score 824"},
        {"id": f"{ID}-824"},
        {ID: "824"},
        {"at": "2026-12-25T10:12:12Z 824"},
    ],
)
def test_the_number_itself_is_still_found(leak: dict[str, object]) -> None:
    assert "824" in without_ids_and_times(json.dumps(leak))


def test_a_decimal_is_still_found() -> None:
    text = json.dumps({"at": "2026-12-25T10:12:12.512345Z", "value": 12.5, "said": "12.50"})

    assert without_ids_and_times(text).count("12.5") == 2
