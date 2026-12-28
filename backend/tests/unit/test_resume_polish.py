"""Resume lines made from the student's own words: better written, never more."""

from typing import Any

import pytest

from app.modules.resume.polish import MAX_LINES, MAX_NEW_SKILLS, safe_lines, safe_skills, wanting


def _entry(words: str, **more: Any) -> dict[str, Any]:
    return {"section": "experience", "entry": 0, "title": "", "company": "", **more, "words": words}


def test_only_what_was_told_in_words_is_sent() -> None:
    document = {
        "full_name": "Priya Sharma",
        "contacts": {"phone": "+919876543210"},
        "experience": [
            {"job_title": "Cashier", "company": "Shop", "description": "billing and stock"},
            {"job_title": "Clerk", "description": "typing", "highlights": ["Typed letters."]},
            {"job_title": "Helper", "description": "  "},
        ],
        "projects": [{"name": "Map", "description": "made a map of the campus"}],
    }
    found = wanting(document)
    assert [(e["section"], e["entry"]) for e in found] == [("experience", 0), ("projects", 0)]
    assert "Priya" not in str(found) and "98765" not in str(found)


@pytest.mark.parametrize(
    ("words", "line"),
    [
        ("handled billing", "Handled billing for 40 customers a day."),
        ("handled billing", "Handled billing for forty percent of the store."),
        ("handled billing", "Doubled the speed of billing."),
        ("handled billing for 30 people", "Handled billing for 300 people."),
        ("handled billing", "Led a team of three in billing."),
        ("call me on 9876543210", "Took calls on 9876543210."),
        ("mail priya@example.com", "Answered priya@example.com."),
        ("handled billing", "Improved your chances with better billing."),
        ("handled billing", ""),
        ("handled billing", "x" * 241),
    ],
)
def test_a_line_that_says_more_than_they_did_is_dropped(words: str, line: str) -> None:
    assert safe_lines(_entry(words), [line]) == []


@pytest.mark.parametrize(
    ("words", "line"),
    [
        ("billing for 40 customers daily", "Handled billing for 40 customers a day."),
        ("worked with 3,000 records", "Checked 3000 records."),
        ("team of three, made reports", "Made reports in a team of 3."),
        ("cut costs by 20%", "Cut costs by 20 percent."),
        ("taught children maths", "Taught maths to children."),
        ("in 2023 i kept the stock register", "Kept the stock register."),
    ],
)
def test_their_own_facts_written_better_are_kept(words: str, line: str) -> None:
    assert safe_lines(_entry(words), [line]) == [line]


def test_a_number_they_gave_is_never_lost() -> None:
    entry = _entry("billing for 40 customers, trained 5 people")
    assert safe_lines(entry, ["Handled billing for 40 customers.", "Trained staff."]) == []
    both = ["Handled billing for 40 customers.", "Trained 5 people."]
    assert safe_lines(entry, both) == both


def test_lines_are_tidied_and_limited() -> None:
    made = ["- Kept  stock.", "Kept stock.", *[f"Did task {c}." for c in "abcdef"], None, 4]
    lines = safe_lines(_entry("kept stock and did tasks"), made)
    assert lines[0] == "Kept stock." and len(lines) == MAX_LINES
    assert safe_lines(_entry("kept stock"), "text") == []


def test_new_skills_only_and_a_few() -> None:
    raw = [
        "excel",
        "Tally",
        "tally",
        "+91 98765 43210",
        "Age 24",
        *[f"Tool {c}" for c in "abcdefgh"],
    ]
    skills = safe_skills(raw, {"skills": ["Excel"]})
    assert skills[0] == "Tally" and len(skills) == MAX_NEW_SKILLS
    assert "excel" not in skills and "Age 24" not in skills and "+91 98765 43210" not in skills
