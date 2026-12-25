"""What a resume's work history does to the profile's fresher/experienced answer.

The answer decides which jobs a candidate may apply to ("freshers only" asks
for zero months) and whether the profile demands a salary. So one college
internship on a CV must not turn a fresh graduate into an experienced hire.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.modules.candidate import professional
from app.modules.candidate.career import CareerDetails, match_terms, missing_required
from app.modules.jobs.domain import meets_experience

EMPTY = professional.checked({})


def _with_jobs(*jobs: dict[str, Any]) -> dict[str, Any]:
    return professional.checked({**EMPTY, "experience": list(jobs)})


INTERNSHIP = {
    "job_title": "Accounts Intern",
    "company": "Joshi & Co",
    "employment_type": "Internship",
    "start_date": "2026-01",
    "end_date": "2026-03",
}
JOB = {
    "job_title": "Accountant",
    "company": "Kulkarni Traders",
    "employment_type": "Full-time",
    "start_date": "2024-01",
    "end_date": "2025-12",
}


@pytest.mark.parametrize("stated", ["FRESHER", ""])
def test_internships_alone_leave_a_candidate_a_fresher(stated: str) -> None:
    details = professional.project(CareerDetails(work_status=stated), EMPTY, _with_jobs(INTERNSHIP))

    assert details.work_status == "FRESHER"
    assert (details.experience_years, details.experience_months) == (0, 0)
    assert details.company_name == ""
    assert "annual_salary" not in missing_required(details)


def test_a_fresher_with_an_internship_may_still_apply_to_a_freshers_only_job() -> None:
    details = professional.project(
        CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(INTERNSHIP)
    )

    assert meets_experience(
        have_months=match_terms(details).experience_months, minimum_months=0, freshers_only=True
    )


@pytest.mark.parametrize(
    ("job_title", "employment_type"),
    [
        ("Software Engineering Intern", ""),
        ("Marketing", "Internship"),
        ("Summer Internship - Finance", ""),
        ("Apprentice Electrician", ""),
        ("Audit Assistant", "Articleship"),
    ],
)
def test_an_internship_is_recognised_from_its_title_or_its_type(
    job_title: str, employment_type: str
) -> None:
    row = {**INTERNSHIP, "job_title": job_title, "employment_type": employment_type}

    details = professional.project(CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(row))

    assert details.work_status == "FRESHER"


@pytest.mark.parametrize(
    "job_title",
    [
        "Internal Auditor",
        "International Sales Executive",
        # Full-time first jobs in India, whatever the word looks like.
        "Management Trainee",
        "Graduate Engineer Trainee",
    ],
)
def test_a_real_job_is_never_taken_for_an_internship(job_title: str) -> None:
    row = {**JOB, "job_title": job_title}

    details = professional.project(CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(row))

    assert details.work_status == "EXPERIENCED"
    assert details.experience_years == 2


def test_a_job_beside_an_internship_still_makes_a_candidate_experienced() -> None:
    details = professional.project(CareerDetails(), EMPTY, _with_jobs(JOB, INTERNSHIP))

    assert details.work_status == "EXPERIENCED"
    assert details.company_name == "Kulkarni Traders"


def test_a_candidate_who_says_they_are_experienced_is_believed() -> None:
    """Their own statement wins; the internship then fills in what they did."""
    details = professional.project(
        CareerDetails(work_status="EXPERIENCED"), EMPTY, _with_jobs(INTERNSHIP)
    )

    assert details.work_status == "EXPERIENCED"
    assert details.company_name == "Joshi & Co"
