"""A CV's education text against the seed catalogue, by cosine similarity.

Run against `data/education_taxonomy.csv` itself, so a catalogue rename
that the matcher can no longer follow fails here, not on a candidate's
onboarding screen. These cases are also what `MIN_SIMILARITY` and
`MIN_MARGIN` were calibrated on (2026-12-03).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.modules.education_taxonomy.matching import (
    MIN_SIMILARITY,
    best_match,
    canonical,
    cosine,
    features,
    match_course,
    similarity,
)
from app.modules.education_taxonomy.seed import load_csv

ROWS = load_csv(Path(__file__).resolve().parents[2] / "data" / "education_taxonomy.csv")


def _column(index: int) -> list[str]:
    return list(dict.fromkeys(row[index] for row in ROWS))


QUALIFICATIONS = [(name, name) for name in _column(0)]
COURSES = [
    (course, (course, qualification))
    for course, qualification in dict.fromkeys((r[1], r[0]) for r in ROWS)
]


def _specializations(course: str) -> list[tuple[str, str]]:
    names = dict.fromkeys(r[2] for r in ROWS if r[1] == course)
    return [(name, name) for name in names]


def test_the_catalogue_loaded() -> None:
    assert len(QUALIFICATIONS) >= 9 and len(COURSES) > 50


def test_identical_text_is_similarity_one_and_unrelated_text_is_low() -> None:
    assert similarity("B.Tech / B.E.", "B.Tech / B.E.") == pytest.approx(1.0)
    assert similarity("Mechanical", "Fashion Design") < MIN_SIMILARITY
    assert cosine(features(""), features("anything")) == 0.0


@pytest.mark.parametrize(
    ("text", "words"),
    [
        ("Bachelor of Technology", ["btech"]),
        ("B. Tech", ["btech"]),
        ("B.E.", ["be"]),
        ("Post Graduate", ["masters"]),
        ("Higher Secondary (HSC)", ["12th", "12th"]),
        ("Electronics & Communication Engg", ["electronics", "communication"]),
    ],
)
def test_canonical_words(text: str, words: list[str]) -> None:
    assert canonical(text) == words


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Graduation", "Graduation (Bachelors)"),
        ("Bachelor's degree", "Graduation (Bachelors)"),
        ("Post Graduate", "Post Graduation (Masters)"),
        ("Masters", "Post Graduation (Masters)"),
        ("PhD", "Doctorate / PhD"),
        ("HSC", "12th Pass"),
        ("Senior Secondary", "12th Pass"),
        ("Class XII", "12th Pass"),
        ("Intermediate", "12th Pass"),
        ("SSC", "10th Pass"),
        ("Matriculation", "10th Pass"),
        ("Diploma", "Diploma / Polytechnic"),
        ("ITI", "ITI / Vocational"),
    ],
)
def test_qualifications(text: str, expected: str) -> None:
    assert best_match(text, QUALIFICATIONS) == expected


@pytest.mark.parametrize("text", ["B.Tech", "Bachelor of Technology", "MBA", "Something odd"])
def test_a_degree_is_not_mistaken_for_a_level(text: str) -> None:
    """The level comes from the course's parent, never from a near miss."""
    assert best_match(text, QUALIFICATIONS) is None


@pytest.mark.parametrize(
    ("text", "course", "guess"),
    [
        ("B.Tech", "B.Tech / B.E.", ""),
        ("B.E.", "B.Tech / B.E.", ""),
        ("Bachelor of Technology in Mechanical Engineering", "B.Tech / B.E.", "Mechanical"),
        ("B.Tech CSE", "B.Tech / B.E.", "computer science"),
        ("BSc Computer Science", "B.Sc", "computer science"),
        ("B. Com", "B.Com", ""),
        ("Bachelor of Commerce (Hons)", "B.Com", "Hons"),
        ("Bachelor of Arts", "B.A.", ""),
        ("MBA in Finance", "MBA / PGDM", "Finance"),
        ("Post Graduate Diploma in Management", "MBA / PGDM", ""),
        ("M.Sc Agriculture", "M.Sc Agriculture", ""),
        ("MCA", "MCA", ""),
        ("Chartered Accountant", "CA (Chartered Accountant)", ""),
    ],
)
def test_courses(text: str, course: str, guess: str) -> None:
    found, tail = match_course(text, COURSES)
    assert found is not None and found[0] == course
    if guess == "Mechanical":
        assert tail.startswith("Mechanical")
    else:
        assert tail == guess


@pytest.mark.parametrize(
    "text", ["Computer Science", "12th", "Something odd", "", "Zymurgy in Brewing Studies"]
)
def test_text_that_names_no_course(text: str) -> None:
    assert match_course(text, COURSES) == (None, "")


@pytest.mark.parametrize(
    ("course", "text", "expected"),
    [
        ("B.Tech / B.E.", "Computer Science", "Computer Science & Engineering"),
        ("B.Tech / B.E.", "CSE", "Computer Science & Engineering"),
        ("B.Tech / B.E.", "IT", "Information Technology"),
        ("B.Tech / B.E.", "Mechanical Engineering", "Mechanical"),
        ("B.Tech / B.E.", "Electronics and Communication", "Electronics & Communication"),
        ("B.Tech / B.E.", "EEE", "Electrical & Electronics"),
        ("B.Tech / B.E.", "AI & ML", "Artificial Intelligence & Machine Learning"),
        ("B.Tech / B.E.", "Civil Engg", "Civil"),
        ("B.Sc", "Physics", "Physics"),
        ("MBA / PGDM", "Marketing", "Marketing"),
    ],
)
def test_specializations(course: str, text: str, expected: str) -> None:
    assert best_match(text, _specializations(course)) == expected


def test_two_equally_good_options_are_no_answer() -> None:
    options = [("Accounting & Finance", 1), ("Accounting & Taxation", 2)]
    assert best_match("Accounting", options) is None
