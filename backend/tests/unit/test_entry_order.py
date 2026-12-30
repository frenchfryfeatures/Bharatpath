"""Which job and which study come first, everywhere (2026-12-29)."""

from __future__ import annotations

import copy
from typing import Any

from app.modules.candidate import professional
from app.modules.education_taxonomy.domain import QUALIFICATION_ORDER, level_rank
from app.modules.resume.structuring import INSTRUCTIONS
from app.modules.resume_builder.domain import content_hash, scoring_fields

PHD, MASTERS, BACHELORS = QUALIFICATION_ORDER[:3]


def _job(company: str, start: str = "", **more: Any) -> dict[str, Any]:
    return {"company": company, "job_title": "Clerk", "start_date": start, **more}


def _doc(**fields: Any) -> dict[str, Any]:
    return professional.checked(fields)


def _names(doc: dict[str, Any], section: str, key: str) -> list[str]:
    return [row[key] for row in doc[section]]


def test_the_current_job_is_first_then_the_latest_and_internships_follow() -> None:
    doc = _doc(
        experience=[
            _job("Placement", "2024-05", employment_type="Internship"),
            _job("Undated"),
            _job("Old", "2015-01", end_date="2017-02"),
            _job("Year only", "2019", end_date="2020"),
            _job("Now", "2018-03", is_current=True),
            _job("Undated too"),
        ]
    )
    ordered = professional.in_order(doc, [])
    assert _names(ordered, "experience", "company") == [
        "Now",
        "Year only",
        "Old",
        "Undated",
        "Undated too",
        "Placement",
    ]
    assert professional.summary_index(doc["experience"]) == 4


def test_a_placement_speaks_for_the_profile_only_when_there_is_no_job() -> None:
    placement = _job("Zoho", "2024-05", employment_type="Internship", is_current=True)
    job = _job("Titan", "2020-01", end_date="2021-01")
    assert professional.summary_index(_doc(experience=[placement, job])["experience"]) == 1
    assert professional.summary_index(_doc(experience=[placement])["experience"]) == 0
    assert professional.summary_index([]) == 0


def test_a_phd_still_running_comes_before_a_masters_that_ended() -> None:
    education = [
        {"qualification": "B.Sc", "end_date": "2017"},
        {"qualification": "M.Sc", "end_date": "2019"},
        {"qualification": "PhD", "start_date": "2020"},
    ]
    doc = _doc(education=education)
    ordered = professional.in_order(doc, [BACHELORS, MASTERS, PHD])
    assert _names(ordered, "education", "qualification") == ["PhD", "M.Sc", "B.Sc"]


def test_of_two_studies_at_one_level_the_later_is_first() -> None:
    doc = _doc(
        education=[
            {"qualification": "B.Com", "end_date": "2014"},
            {"qualification": "LLB", "end_date": "2018-05"},
        ]
    )
    assert professional.study_order(doc["education"], [BACHELORS, BACHELORS]) == [1, 0]


def test_one_unknown_level_keeps_the_students_order() -> None:
    doc = _doc(education=[{"qualification": "Wood work"}, {"qualification": "PhD"}])
    assert professional.study_order(doc["education"], ["", PHD]) == [0, 1]
    # Nor may a list of another length ever drop a study.
    assert professional.study_order(doc["education"], []) == [0, 1]


def test_every_level_of_our_list_has_its_place() -> None:
    ranks = [level_rank(name) for name in QUALIFICATION_ORDER]
    assert None not in ranks
    ranked = sorted(QUALIFICATION_ORDER, key=lambda name: -(level_rank(name) or 0))
    assert ranked[:4] == [PHD, MASTERS, BACHELORS, "Professional Qualification"]
    assert set(ranked[4:6]) == {"Diploma / Polytechnic", "ITI / Vocational"}
    assert ranked[6:] == ["12th Pass", "10th Pass", "Below 10th"]
    assert level_rank("Wood work") is None and level_rank("") is None


def test_putting_a_document_in_order_leaves_its_content_hash_and_scored_text() -> None:
    doc = _doc(
        experience=[_job("Old", "2015-01"), _job("Now", "2020-01", is_current=True)],
        education=[{"qualification": "B.Com"}, {"qualification": "M.Com"}],
        projects=[{"name": "Second"}, {"name": "First"}],
    )
    before = copy.deepcopy(doc)
    said, scored = content_hash(doc), scoring_fields(doc)
    ordered = professional.in_order(doc, [BACHELORS, MASTERS])
    assert _names(ordered, "education", "qualification") == ["M.Com", "B.Com"]
    # Projects have no order of their own to be put in: the student's stays.
    assert _names(ordered, "projects", "name") == ["Second", "First"]
    assert doc == before
    assert (content_hash(doc), scoring_fields(doc)) == (said, scored)


def test_the_reader_is_told_to_mark_an_internship() -> None:
    assert "Internship" in INSTRUCTIONS
